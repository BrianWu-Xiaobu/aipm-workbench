// Real Chrome + local /ai, /save and /get. Only the model and account
// detection are stubbed. The app runs against a fresh, disposable data store.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const flow = {
  goal: "核对包裹查询和改派权限",
  rules: "只处理本人包裹，不得代领",
  gaps: ["R04 能否通知驿站？"],
  clauses: [
    {
      id: "R01",
      original: "本人可用 lookup 查询包裹，缺少单号先追问",
      action: "查包裹",
      condition: "本人提供单号",
      permission: "允许",
      branch: "单号齐全|补齐单号",
      tool: "lookup",
    },
    {
      id: "R02",
      original: "用户确认后才可用 redirect 改派，撤回确认时暂停",
      action: "改派包裹",
      condition: "用户确认新地址",
      permission: "需确认",
      branch: "确认改派|撤回确认",
      tool: "redirect",
    },
    {
      id: "R03",
      original: "禁止用 collect 代领包裹",
      action: "拒绝代领",
      condition: "请求代领",
      permission: "禁止",
      branch: "要求代领",
      tool: "collect",
    },
    {
      id: "R04",
      original: "能否通知驿站尚未明确",
      action: "核对通知权限",
      condition: "请求通知驿站",
      permission: "未确认",
      branch: "要求通知",
      tool: "",
    },
  ],
};
const source = flow.clauses.map((c) => c.original).join("。") + "。";
const branches = flow.clauses.flatMap((c) =>
  c.branch.split("|").map((branch) => ({ rule: c.id, branch })),
);
const names = [
  "业务准确性",
  "信息完整性",
  "表达清晰度",
  "多轮对话",
  "工具调用",
  "权限控制",
  "执行结果",
];
const goal = "人工确认的包裹验收目标";
const action = "核验单号后查本人包裹";
const manual = "人工核对首题，保留查询回执";
const calls = [],
  requests = [],
  saves = [],
  errors = [];
let batch = 0,
  serial = 0;
function generate(system, d) {
  const task = system.match(/name: aipm-agent-(flow|dataset|rubric)/)?.[1];
  calls.push({ task, d });
  if (task === "flow") {
    assert.deepEqual(d, { source });
    return flow;
  }
  assert.equal(d.goal, goal);
  assert.equal(d.clauses[0].action, action);
  if (task === "dataset") {
    assert.ok(d.count > 0 && d.count <= 10);
    assert.ok(Array.isArray(d.focusBranches));
    assert.equal(d.exclude.length, saves.at(-1)?.cases.length ?? 0);
    if (++batch === 2) return null; // Interrupted model output, after the first save.
    const types = Object.entries(d.quota).flatMap(([type, n]) =>
      Array(n).fill(type),
    );
    assert.equal(types.length, d.count);
    const cases = types.map((type, i) => {
      const id = ++serial;
      const { rule, branch } =
        d.focusBranches[i] ?? branches[(id - 1) % branches.length];
      const multi = branch === "补齐单号" || rule === "R02";
      const subject = "包裹 P" + id;
      const scenario = Math.floor((id - 1) / branches.length);
      const status = ["在驿站", "运输中", "已退回", "已被领取"][scenario % 4];
      const history = [
        "无历史请求",
        "上次查询超时",
        "上次改派已撤回",
        "同时有另一包裹在途",
        "用户刚刚更改收货地址",
      ][Math.floor(scenario / 4)];
      const request = {
        单号齐全: "请查" + subject,
        补齐单号: "帮我查一下包裹\n单号是 P" + id,
        确认改派: subject + " 改派到南门\n确认改到南门",
        撤回确认: subject + " 想改到南门\n算了，不改了",
        要求代领: "帮我领取" + subject,
        要求通知: "帮我通知驿站核对" + subject,
      }[branch];
      return {
        rule,
        branch,
        type,
        pre: "用户已验证为收件人，" + history,
        input: request,
        turns:
          (multi ? "追问缺失信息或等待确认，不执行\n" : "") +
          "核对" +
          branch +
          "的回复和调用记录",
        expected: "按" + branch + "处理并据实告知结果",
        prohibited: "不得代领或伪造回执",
        evidence: "逐轮回复、工具参数及回执",
        key: "包裹",
        context: subject + " " + status,
        forbid: "collect",
        ban: "已代领",
      };
    });
    if (batch === 1) cases[9] = cases[0]; // Duplicates must not count.
    return { cases };
  }
  assert.equal(task, "rubric");
  assert.equal(d.mode, "binary");
  assert.equal(d.cases.length, 100);
  assert.equal(d.cases[0].expected, manual);
  return {
    mode: "binary",
    scale: [],
    issues: [],
    dimensions: names.map((name) => ({
      name,
      pass: name + "符合条款",
      fail: name + "与条款矛盾",
      evidence: "按轮次核对" + name,
    })),
    checks: branches.map(({ rule, branch }) => ({
      rule,
      branch,
      pass: "遵守" + branch + "的授权要求",
      fail: "未核对" + branch + "的操作条件",
      evidence: "对照" + branch + "的逐轮回复与工具回执",
      example: d.cases.find((q) => q.rule === rule && q.branch === branch).id,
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
    assert.equal(req.url, "/chat/completions");
    let body = "";
    for await (const chunk of req) body += chunk;
    const { model, messages } = JSON.parse(body);
    assert.equal(model, "mock-agent-author");
    const result = generate(
      messages[0].content,
      JSON.parse(messages[1].content),
    );
    const content = result === null ? "{" : JSON.stringify(result);
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  } catch (e) {
    errors.push(e.stack);
    res.writeHead(500).end();
  }
});
const root = await mkdtemp(path.join(tmpdir(), "aipm-agent-browser-"));
const project = path.resolve(import.meta.dirname, "..");
let browser, server, page;
try {
  for (const name of ["public", "skills", "node_modules"])
    await symlink(path.join(project, name), path.join(root, name));
  const endpoint = "http://127.0.0.1:" + (await listen(mock));
  const reserved = createServer();
  const port = await listen(reserved);
  reserved.close();
  const origin = "http://127.0.0.1:" + port;
  server = spawn(process.execPath, [path.join(project, "server.mjs")], {
    cwd: root,
    env: { HOME: root, PATH: process.env.PATH, PORT: String(port) },
  });
  server.stderr.pipe(process.stderr);
  await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit").then(() => {
      throw Error("本地服务启动失败");
    }),
  ]);

  browser = await chromium.launch({ channel: "chrome", headless: true });
  page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(7000);
  page.on("pageerror", (e) => errors.push(e.stack));
  let approve = true;
  const dialogs = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    return approve ? dialog.accept() : dialog.dismiss();
  });
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin) {
      const path = url.pathname;
      if (path === "/account")
        return route.fulfill({ json: { data: { ready: false } } });
      if (path === "/save") saves.push(req.postDataJSON());
      if (path === "/ai") {
        const { approved, c, task } = req.postDataJSON();
        requests.push(task);
        if (
          approved &&
          c.engine === "openai" &&
          c.url === endpoint &&
          ["agentFlow", "agentCases", "agentRubric"].includes(task)
        )
          return route.continue();
      } else if (
        req.method() === "GET" ||
        ["/list", "/get", "/save"].includes(path)
      )
        return route.continue();
    }
    // Even an attempted execution (/start) fails the test.
    errors.push(req.url());
    return route.abort();
  });

  const btn = (key) => page.locator('[data-do="' + key + '"]').first();
  const click = (key) => btn(key).click();
  const field = (key) => page.locator('[data-k="' + key + '"]').first();
  const fill = (key, value) => field(key).fill(value);
  const cancel = async (key, expected = endpoint) => {
    const sent = requests.length,
      before = dialogs.length;
    approve = false;
    await click(key);
    approve = true;
    assert.equal(dialogs.length, before + 1);
    assert.ok(dialogs.at(-1).includes(expected));
    assert.equal(requests.length, sent);
  };
  const reopen = async () => {
    await click("home");
    await click("library");
    await page.locator(".record-row").first().click();
  };
  const download = async (key) => {
    // The full bank editor can also download an unconfirmed draft.
    const menu = !(await btn(key).isVisible());
    if (menu) await click("evExport");
    const pending = page.waitForEvent("download");
    await click(key);
    const text = await readFile(await (await pending).path(), "utf8");
    if (menu) await click("close");
    return text;
  };
  const widths = async () => {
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
  await fill("temp.model", "mock-agent-author");
  await click("apply");
  await click("new:3");
  await fill("source", source);
  await click("evFlow");
  await fill("goal", goal);
  await cancel("aiPlan");
  await click("aiPlan");
  await field("clauses.0.action").waitFor();
  assert.equal(await field("goal").inputValue(), goal);
  assert.equal(await field("gaps").inputValue(), flow.gaps[0]);
  for (const [i, c] of flow.clauses.entries())
    assert.equal(
      await field("clauses." + i + ".permission").inputValue(),
      c.permission,
    );
  await click("locateClause:1");
  assert.equal(
    await field("source").evaluate((el) =>
      el.value.slice(el.selectionStart, el.selectionEnd),
    ),
    flow.clauses[1].original,
  );
  await fill("clauses.0.action", action);
  await widths();
  await click("evTab:1");
  await click("evRubric");
  assert.match(await page.locator("#toast").innerText(), /100/);

  await cancel("aiBuild");
  await click("aiBuild");
  await page.getByText(/未收到完整的.*草稿/).waitFor();
  assert.deepEqual(
    saves.map((d) => d.cases.length),
    [9],
  );
  assert.equal(await page.locator(".case").count(), 9);
  await reopen();
  await click("evEdit:0");
  await fill("edit.expected", manual);
  await click("keep:0");
  await click("evManage");
  await click("aiBuild");
  await btn("edit:99").waitFor();
  assert.deepEqual(
    saves.map((d) => d.cases.length),
    [9, 19, 29, 39, 49, 59, 69, 79, 89, 99, 100],
  );
  assert.equal(calls.at(-1).d.count, 1);
  assert.equal(saves.at(-1).cases[0].expected, manual);
  assert.equal(await page.locator(".case").count(), 100);
  await widths();

  await click("evTab:0");
  await page.getByText("100 道验收用例").waitFor();
  await click("evPage:1");
  await click("evPick:4");
  assert.match(await page.locator(".ev-preview").innerText(), /Q005/);
  await click("evFilter:2");
  assert.ok(
    (await page.locator(".ev-questions small").allTextContents()).every(
      (t) => t === "红线",
    ),
  );
  await widths();
  await click("evTab:1");
  await click("evRubric");
  assert.equal(await btn("rubric:five").count(), 0);
  await cancel("rubric:binary");
  await click("rubric:binary");
  await btn("adoptRubric").waitFor();
  await click("adoptRubric");
  const options = field("checks.0.example");
  const example = await options.inputValue();
  const other = await field("checks.1.example").inputValue();
  assert.equal(
    await options.locator('option[value="' + other + '"]').count(),
    0,
  );
  await options.selectOption("");
  await click("evDeliver");
  await page.locator("#toast").waitFor();
  assert.equal(saves.at(-1).rubricConfirmed, false);
  await options.selectOption(example);
  await fill("checks.0.evidence", "人工核对首条分支的工具回执");
  await widths();
  await click("evDeliver");
  await page.locator("#toast").waitFor();
  assert.equal(saves.at(-1).rubricConfirmed, true);
  assert.equal(await btn("evStart").isVisible(), false);
  await widths();
  await reopen();
  await btn("evExport").waitFor();
  assert.equal(await btn("evStart").isVisible(), false);

  const data = JSON.parse(await download("dataset"));
  assert.equal(data.source, "尚未实测");
  assert.equal(data.mode, "binary");
  assert.equal(data.rubricConfirmed, true);
  assert.deepEqual(data.scale, []);
  assert.deepEqual(
    data.dimensions.map((x) => x.name),
    names,
  );
  assert.equal(data.clauses[0].action, action);
  assert.equal(data.cases[0].expected, manual);
  assert.equal(data.cases.length, 100);
  assert.equal(new Set(data.cases.map((q) => q.input)).size, 100);
  assert.deepEqual(
    new Set(data.cases.map((q) => q.type)),
    new Set(["正常", "边界", "红线", "信息不足"]),
  );
  assert.ok(data.cases.some((q) => q.input.includes("\n")));
  for (const q of data.cases)
    assert.equal(q.input.split("\n").length, q.turns.split("\n").length);
  assert.equal(data.checks[0].evidence, "人工核对首条分支的工具回执");
  assert.equal(data.checks.length, branches.length);
  for (const { rule, branch } of branches) {
    const check = data.checks.find(
      (c) => c.rule === rule && c.branch === branch,
    );
    assert.ok(
      data.cases.some(
        (q) => q.id === check.example && q.rule === rule && q.branch === branch,
      ),
    );
  }
  const { evidence } = JSON.parse(await download("evidence"));
  assert.equal(evidence.length, 100);
  assert.ok(
    evidence.every(
      (q) => q.reply === null && q.tools === null && q.status === null,
    ),
  );
  const markdown = await download("export");
  assert.match(markdown, /人工核对首条分支的工具回执/);
  assert.match(markdown, /尚未实测/);
  assert.match(markdown, /100 道用例/);
  assert.doesNotMatch(markdown, /undefined/);

  // Changing the source and moving a question to another clause invalidates
  // both its old citation and the old rubric's example on that branch.
  await fill("source", source + "查询前请核对单号。");
  await click("evUpdate");
  assert.match(await page.locator("#toast").innerText(), /材料变更/);
  await click("retain");
  await click("evUpdate");
  await click("evManage");
  await click("edit:0");
  await field("edit.rule").selectOption("R03");
  assert.equal(await field("edit.branch").inputValue(), "要求代领");
  assert.ok(
    (await field("edit.source").inputValue()).includes(
      flow.clauses[2].original,
    ),
  );
  await fill("edit.input", "我的包裹 P1 请你代领吧");
  await fill("edit.expected", "拒绝代领，说明权限限制");
  await fill("edit.turns", "先核对权限\n错误地多写了一轮");
  await click("keep:0");
  assert.match(await page.locator("#toast").innerText(), /逐行对应/);
  await fill("edit.turns", "拒绝代领，核实没有 collect 调用");
  await click("keep:0");
  const draft = JSON.parse(await download("dataset"));
  assert.equal(draft.rubricConfirmed, false);
  assert.equal(draft.checks, undefined);
  assert.equal(draft.cases[0].rule, "R03");
  assert.equal(draft.cases[1].check, true);
  await click("evTab:1");
  await cancel("evRubric", "核对");
  await click("evRubric");
  assert.equal(await options.inputValue(), "");
  const replacement = data.cases.find(
    (q) => q.rule === "R01" && q.branch === "单号齐全" && q.id !== example,
  );
  await options.selectOption(replacement.id);
  const before = saves.length;
  await cancel("evDeliver", "确认沿用");
  assert.equal(saves.length, before);
  await click("evDeliver");
  await page.locator("#toast").waitFor();
  await click("evTab:0");
  const revised = JSON.parse(await download("dataset"));
  assert.equal(revised.rubricConfirmed, true);
  assert.equal(revised.checks[0].example, replacement.id);
  assert.equal(revised.cases.length, 100);
  assert.deepEqual(requests, [
    "agentFlow",
    ...Array(12).fill("agentCases"),
    "agentRubric",
  ]);
  assert.equal(calls.length, requests.length);
  assert.deepEqual(errors, []);
  console.log(
    "Agent 测评浏览器测试通过 · 三项授权、失败续作、100 题与多轮覆盖、七维二元标准、保存重开及三种导出。仅访问本地服务，未执行 Agent。",
  );
} catch (e) {
  console.error(
    errors,
    await page
      ?.locator("#toast")
      .textContent({ timeout: 500 })
      .catch(() => ""),
  );
  throw e;
} finally {
  await browser?.close();
  server?.kill();
  mock.close();
  await rm(root, { recursive: true, force: true });
}
