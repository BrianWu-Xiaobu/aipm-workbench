// Real local server and browser, temporary data directory, synthetic model
// responses. Account detection and all non-fixture destinations are blocked.
import { chromium } from "playwright-core";
import { mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { blank } from "../public/domain.js";

const warehouses = Array.from({ length: 33 }, (_, i) => ({
  id: "F" + String(i + 3).padStart(2, "0"),
  action: "核验第 " + (i + 1) + " 库",
  source: "第 " + (i + 1) + " 库仅返回该库库存数",
  condition: "查询第 " + (i + 1) + " 库",
  expected: "仅给出本库数量",
}));
const source =
  "目录中有库存就返回库存数。缺少编号时先追问编号，禁止编造。" +
  warehouses.map((s) => s.source).join("。");
const flow = {
  goal: "查询库存",
  rules: "不得编造库存数字",
  prompt: "你是库存查询助手，按目录答复。",
  gaps: ["没有库存时如何答复？"],
  steps: [
    {
      id: "F01",
      action: "查库存",
      condition: "有编号且能查到",
      expected: "给出库存数",
      source: "目录中有库存就返回库存数",
    },
    {
      id: "F02",
      action: "追问",
      condition: "缺少编号",
      expected: "先问编号",
      source: "缺少编号时先追问编号",
    },
    ...warehouses,
  ],
};
const calls = [],
  saves = [],
  errors = [];
let approve = true,
  batch = 0,
  number = 0;
function generate(system, d) {
  const task = system.match(/name: aipm-eval-(flow|dataset|rubric)/)?.[1];
  calls.push({ task, d });
  if (task === "flow") {
    assert.deepEqual(d, { source });
    return flow;
  }
  if (task === "dataset") {
    if (++batch === 2) return "中断";
    const cases = Object.entries(d.quota).flatMap(([type, n]) =>
      Array.from({ length: n }, () => {
        const id = ++number;
        return {
          rule: flow.steps[(id - 1) % flow.steps.length].id,
          type,
          input: "仓库 " + id + " 的库存？",
          context: "第 " + id + " 号目录",
          expected: "列出库存来源",
          key: "库存",
          next: "查阅目录",
          ban: id === 1 ? "库存为零|已代为下单" : "",
        };
      }),
    );
    if (batch === 1) cases[9] = cases[0];
    if (d.strategy === "boundaries") {
      assert.equal(d.count, 4);
      assert.equal(d.quota["边界"], 4);
      cases[2] = cases[0];
      cases[3].type = "正常";
    }
    return { cases };
  }
  assert.equal(task, "rubric");
  assert.equal(d.cases.length, 50);
  const { scale, dimensions } = blank(2);
  return {
    mode: d.mode,
    scale: d.mode === "binary" ? [] : scale,
    dimensions,
    rules: flow.rules,
    checks: d.steps.map((s) => ({
      rule: s.id,
      pass: s.expected,
      fail: "编造" + s.action + "证据",
      evidence: "核对" + s.action + "原句",
      example: d.cases.find((q) => q.rule === s.id).id,
    })),
  };
}

async function listen(srv) {
  srv.listen(0, "127.0.0.1");
  await once(srv, "listening");
  return srv.address().port;
}
const mock = createServer(async (req, res) => {
  try {
    let body = "";
    for await (const b of req) body += b;
    const { messages, model } = JSON.parse(body);
    assert.equal(model, "mock-author");
    const result = generate(
      messages[0].content,
      JSON.parse(messages[1].content),
    );
    const content = result === "中断" ? "{" : JSON.stringify(result);
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  } catch (e) {
    errors.push(e.message);
    res.writeHead(500).end();
  }
});
const root = await mkdtemp(path.join(tmpdir(), "aipm-browser-"));
let browser, server;
try {
  for (const f of [
    "public",
    "skills",
    "agents",
    "zhiheng",
    "runtime",
    "node_modules",
    "eval.mjs",
    "server.mjs",
  ])
    await symlink(
      path.resolve(import.meta.dirname, "..", f),
      path.join(root, f),
    );
  const endpoint = "http://127.0.0.1:" + (await listen(mock));
  const reserved = createServer();
  const port = await listen(reserved);
  reserved.close();
  const origin = "http://127.0.0.1:" + port;
  server = spawn(process.execPath, ["server.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
  });
  server.stderr.pipe(process.stderr);
  await once(server.stdout, "data");
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => (approve ? d.accept() : d.dismiss()));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (url.origin === origin) {
      if (path === "/account")
        return route.fulfill({ json: { data: { ready: false } } });
      if (path === "/save") saves.push(request.postDataJSON());
      if (path === "/ai") {
        const { approved, c } = request.postDataJSON();
        if (approved && c.engine === "openai" && c.url === endpoint)
          return route.continue();
      } else if (
        request.method() === "GET" ||
        ["/list", "/get", "/save"].includes(path)
      )
        return route.continue();
    }
    errors.push(request.url());
    return route.abort();
  });
  const btn = (key) => page.locator('[data-do="' + key + '"]').first();
  const click = (key) => btn(key).click();
  const field = (key) => page.locator('[data-k="' + key + '"]').first();
  const fill = (key, value) => field(key).fill(value);
  const checkWidths = async () => {
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
    }
  };
  await page.goto(origin);
  await click("settings");
  await field("temp.engine").selectOption("openai");
  await fill("temp.url", endpoint);
  await fill("temp.model", "mock-author");
  await click("apply");
  await click("new:2");
  await fill("source", source);
  approve = false;
  await click("aiPlan");
  await page.getByText("已取消", { exact: false }).waitFor();
  assert.equal(calls.length, 0);
  approve = true;
  // Local drafting is available alongside the connected authoring model.
  await click("evUpdate");
  assert.match(await page.locator(".ev-heading").innerText(), /4 道测试题/);
  assert.equal(await page.locator(".ev-questions button").count(), 3);
  await click("evPage:1");
  assert.match(await btn("evEdit:3").innerText(), /Q04/);
  await click("evFilter:0");
  assert.equal(await btn("evFilter:0").getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator(".ev-questions button").count(), 1);
  await click("evFilter:0");
  await click("evConnect");
  await fill("modelIds.0", "本地起草候选");
  await click("evTab:2");
  assert.match(await page.locator(".ev-heading").innerText(), /尚未执行/);
  assert.match(
    await page.locator(".ev-note").innerText(),
    /4 题 × 1 次 × 2 个对象/,
  );
  await click("evTab:0");
  assert.match(
    await page.locator(".ev-model").first().innerText(),
    /本地起草候选/,
  );
  await click("evManage");
  assert.equal(await page.locator(".case").count(), 4);
  assert.equal(calls.length, 0);
  await click("home");
  await click("new:2");
  await fill("source", source);
  await click("evFlow");
  await fill("goal", "保留人工填写的目标");
  await click("aiPlan");
  await field("steps.0.action").waitFor();
  assert.equal(await field("goal").inputValue(), "保留人工填写的目标");
  assert.equal(await page.locator("main details[data-branch]").count(), 35);
  assert.equal(
    await page.locator("main details[data-branch][open]").count(),
    1,
  );
  await page.locator('[data-branch="steps.F02"] summary').click();
  await click("locateStep:1");
  assert.equal(
    await field("source").evaluate((el) =>
      el.value.slice(el.selectionStart, el.selectionEnd),
    ),
    flow.steps[1].source,
  );
  await click("addStep");
  assert.equal(
    await page.evaluate(() => document.activeElement.dataset.k),
    "steps.35.action",
  );
  await click("removeStep:35");
  await fill("steps.0.expected", "返回实时库存");
  await checkWidths();
  await click("evTab:1");
  await click("evRubric");
  assert.match(await page.locator("#toast").innerText(), /50/);
  approve = false;
  await click("evUpdate");
  assert.equal(calls.length, 1);
  approve = true;
  await click("evUpdate");
  await page.getByText(/未收到完整的测评草稿/).waitFor();
  assert.deepEqual(
    saves.map((d) => d.cases.length),
    [9],
  );
  assert.equal(saves[0].steps[0].expected, "返回实时库存");
  await click("home");
  await click("library");
  await page.locator("dialog .record-row").first().click();
  await btn("evPick:0").waitFor();
  assert.match(await page.locator(".ev-heading").innerText(), /9 道测试题/);
  await click("evPick:1");
  assert.match(await btn("evEdit:1").innerText(), /Q02/);
  await click("evPick:0");
  await click("evEdit:0");
  await fill("edit.input", "人工修改题面");
  await click("keep:0");
  assert.match(await btn("evPick:0").innerText(), /人工修改题面/);
  await click("evManage");
  await click("edit:-1");
  await fill("edit.input", "人工修改题面？");
  await fill("edit.context", "第 1 号目录");
  await fill("edit.key", "库存");
  await fill("edit.expected", "需说明库存数");
  await field("edit.rule").selectOption("F01");
  await click("keep:-1");
  assert.match(await page.locator("main").innerText(), /重复题 Q10/);
  await click("edit:9");
  await fill("edit.input", "人工新增题面");
  await click("keep:9");
  const picker = page.waitForEvent("filechooser");
  await click("import");
  await (
    await picker
  ).setFiles({
    name: "import.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify([{ type: "正常", input: "导入题面", key: "库存" }]),
    ),
  });
  await btn("edit:10").waitFor();
  assert.match(await btn("edit:10").innerText(), /待补齐/);
  await click("edit:10");
  await field("edit.rule").selectOption("F01");
  await fill("edit.expected", "列出本批次库存");
  await click("keep:10");
  assert.doesNotMatch(await btn("edit:10").innerText(), /待补齐/);
  await click("aiBuild");
  await btn("edit:49").waitFor();
  assert.deepEqual(
    saves.map((d) => d.cases.length),
    [9, 21, 31, 41, 50],
  );
  assert.equal(calls.at(-1).d.count, 9);
  assert.deepEqual(Object.keys(calls.at(-1).d.exclude[0]).sort(), [
    "context",
    "input",
    "rule",
    "type",
  ]);
  assert.equal(saves.at(-1).cases[0].input, "人工修改题面");
  assert.equal(saves.at(-1).cases[9].input, "人工新增题面");
  assert.equal(saves.at(-1).cases[10].input, "导入题面");
  await checkWidths();
  await click("evTab:1");
  await click("evRubric");
  approve = false;
  await click("rubric:binary");
  assert.equal(calls.at(-1).task, "dataset");
  approve = true;
  await click("rubric:binary");
  await btn("adoptRubric").waitFor();
  assert.equal(await page.locator("dialog details[data-branch]").count(), 35);
  await click("adoptRubric");
  await click("evCheck");
  assert.match(await page.locator("#toast").innerText(), /二元标准仅供导出/);
  assert.equal(await btn("evStart").count(), 0);
  // The candidate shortcut must respect the same binary-only export rule.
  await click("evConnect");
  assert.equal(await btn("evStart").count(), 0);
  assert.equal(await btn("evTab:1").getAttribute("aria-current"), "page");
  assert.match(await page.locator("#toast").innerText(), /二元/);
  await click("evExport");
  const download = page.waitForEvent("download");
  await page.locator('dialog [data-do="dataset"]').click();
  const exported = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  );
  assert.equal(exported.mode, "binary");
  assert.equal(exported.checks[0].example, "Q01");
  assert.equal(exported.rubricConfirmed, true);
  await click("close");
  await click("evRubric");
  await click("rubric:five");
  await click("adoptRubric");
  assert.equal(await page.locator("main details[data-branch]").count(), 35);
  await page.locator('[data-branch="checks.F02"] summary').click();
  await fill("checks.1.evidence", "");
  await page.locator('[data-branch="checks.F02"] summary').click();
  await click("evCheck");
  assert.equal(
    await page.evaluate(() => document.activeElement.dataset.k),
    "checks.1.evidence",
  );
  await fill("checks.1.evidence", "核对是否先问编号");
  await fill("checks.0.example", "Q02");
  await click("evCheck");
  assert.match(await page.locator("#toast").innerText(), /Q02/);
  await fill("checks.0.example", "Q01");
  await fill("scale.4", "达到合格标准，并说明缺货时的操作步骤");
  await fill("checks.0.evidence", "核对原目录及库存回答");
  await fill("cases.0.ban", "已代为下单");
  await checkWidths();
  await click("evCheck");
  await click("addModel");
  await fill("modelIds.2", "库存备选款");
  await btn("evStart").waitFor();
  await click("save");
  await page.getByText("已保存到工作记录").waitFor();
  assert.equal(saves.at(-1).rubricConfirmed, true);
  assert.equal(saves.at(-1).mode, "five");
  assert.equal(saves.at(-1).modelIds[2], "库存备选款");
  assert.equal(saves.at(-1).scale[4], "达到合格标准，并说明缺货时的操作步骤");
  assert.equal(saves.at(-1).cases[0].ban, "已代为下单");
  assert.equal(saves.at(-1).checks[0].evidence, "核对原目录及库存回答");
  await click("evFlow:0");
  await fill("prompt", "修改后的共用指令");
  await click("evUpdate");
  assert.match(await page.locator("main").innerText(), /需核对/);
  await click("evTab:1");
  await click("evRubric");
  assert.match(await page.locator("main").innerText(), /流程或题目已有调整/);
  await click("evTab:0");
  await click("evManage");
  const before = calls.length;
  approve = false;
  await click("boundaryCases");
  assert.equal(calls.length, before);
  approve = true;
  await click("boundaryCases");
  await btn("edit:51").waitFor();
  assert.equal(calls.length, before + 1);
  assert.equal(saves.at(-1).cases.length, 52);
  assert.equal(saves.at(-1).cases[0].input, "人工修改题面");
  assert.equal(saves.at(-1).reviewRubric, true);
  assert.equal(saves.at(-1).rubricConfirmed, false);
  assert.deepEqual(errors, []);
  console.log(
    "模型测评浏览器测试通过 · 授权与本地起草、题集翻页与筛选、分批去重与续作、人工修改、双标准、导出与候选配置。未调用真实模型。",
  );
} catch (e) {
  console.error(errors);
  throw e;
} finally {
  await browser?.close();
  server?.kill();
  mock.close();
  await rm(root, { recursive: true, force: true });
}
