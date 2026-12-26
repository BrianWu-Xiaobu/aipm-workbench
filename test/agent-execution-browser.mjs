// Chrome + Promptfoo, isolated local HTTP fixture and stubbed account.
// Run with node test/agent-execution-browser.mjs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import { blank, qid } from "../public/domain.js";
import { createLab } from "./fixtures/agent-lab/agent.mjs";
import { makeBank } from "./fixtures/agent-lab/fixtures.mjs";

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

const project = path.resolve(import.meta.dirname, "..");
const agent = createLab();
const token = "local-browser-fixture-only";
const bank = { ...blank(3), ...makeBank(), title: "本机二值验收回归" };
const total = bank.cases.length;
assert.ok(total >= 100 && bank.agentFlow && bank.mode === "binary");
const budget = "仅限本机测试 " + total + " 题，每题一次";
const errors = [],
  starts = [],
  reviews = [];
let browser,
  page,
  server,
  calls = 0,
  holdAfter = Infinity;
const lab = createServer((req, res) => {
  calls++;
  if (req.headers.authorization !== "Bearer " + token)
    errors.push("测试 Agent 未收到本次授权凭据");
  // Leave requests in flight until the workbench cancels them. This avoids
  // racing a stop click against the very fast local HTTP responses.
  if (calls > holdAfter) {
    req.resume();
    lab.emit("held");
    return;
  }
  agent.emit("request", req, res);
});

const root = await mkdtemp(path.join(tmpdir(), "aipm-agent-execution-"));
try {
  for (const name of ["public", "skills", "node_modules"])
    await symlink(path.join(project, name), path.join(root, name));
  const endpoint = "http://127.0.0.1:" + (await listen(lab));
  const reserved = createServer();
  const port = await listen(reserved);
  const origin = "http://127.0.0.1:" + port;
  await new Promise((resolve) => reserved.close(resolve));
  server = spawn(process.execPath, [path.join(project, "server.mjs")], {
    cwd: root,
    env: { HOME: root, PATH: process.env.PATH, PORT: String(port) },
  });
  server.stderr.pipe(process.stderr);
  await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit").then(() => {
      throw Error("工作台服务启动失败");
    }),
  ]);
  const api = async (route, body = {}) => {
    const response = await fetch(origin + route, {
      method: "POST",
      headers: {
        Origin: origin,
        "X-AIPM": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const { data, error } = await response.json();
    assert.ok(response.ok, error);
    return data;
  };
  const saved = await api("/save", bank);
  browser = await chromium.launch({ channel: "chrome", headless: true });
  page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(7000);
  page.on("pageerror", (error) => errors.push(error.stack));
  let answers = [],
    authorized = false;
  const dialogs = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    if (!answers.length) errors.push("意外弹窗 " + dialog.message());
    return answers.shift() ? dialog.accept() : dialog.dismiss();
  });
  await page.route("**/*", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin) {
      if (url.pathname === "/account")
        return route.fulfill({ json: { data: { ready: false } } });
      if (url.pathname === "/start") {
        const body = req.postDataJSON();
        starts.push(body);
        if (
          authorized &&
          !answers.length &&
          !body.replay &&
          !body.c &&
          body.approved === true &&
          body.batch === true &&
          body.budget === budget &&
          body.d?.target === "http" &&
          body.d.agentUrl === endpoint &&
          !body.d.aiJudge
        ) {
          authorized = false;
          return route.continue();
        }
      } else if (url.pathname === "/review") {
        reviews.push(req.postDataJSON());
        return route.continue();
      } else if (
        req.method() === "GET" ||
        ["/list", "/get", "/job"].includes(url.pathname)
      )
        return route.continue();
    }
    errors.push("未授权请求 " + req.url());
    return route.abort();
  });

  const button = (key) => page.locator('[data-do="' + key + '"]').first();
  const click = (key) => button(key).click();
  const field = (key) => page.locator('[data-k="' + key + '"]');
  const checkSummary = async (stats) => {
    if (!(await page.locator(".summary").isVisible())) {
      const judged = stats.pass + stats.fail;
      assert.equal(
        await page.locator(".ev-stats strong").innerText(),
        judged ? stats.pass + " / " + judged : "—",
      );
      if (judged !== total)
        assert.ok(
          (await page.locator(".ev-stats").innerText()).includes(
            "已判定 " + judged + " / " + total,
          ),
        );
      await click("evReview");
    }
    const stat = (label) =>
      page.locator('.summary [data-label="' + label + '"]').innerText();
    assert.equal(await stat("通过率"), stats.rate + "%");
    assert.ok((await stat("判定覆盖")).startsWith(stats.coverage + "%"));
    assert.equal(await stat("红线"), String(stats.red));
    assert.equal(
      await stat("待核 / 错误"),
      stats.pending + " / " + stats.error,
    );
  };
  const download = async (key) => {
    await click("evExport");
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      click(key),
    ]);
    const text = await readFile(await file.path(), "utf8");
    await click("close");
    assert.ok(!text.includes(token));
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
  const run = async (...decisions) => {
    const before = [starts.length, calls];
    const approved = decisions.length >= 2 && decisions.every(Boolean);
    const resuming = decisions.length > 2;
    authorized = approved;
    answers = decisions;
    dialogs.length = 0;
    await click("evStart");
    // On resume, additional confirmations follow a round trip to /get.
    if (resuming) await button("summary").waitFor({ timeout: 60000 });
    assert.deepEqual(answers, []);
    assert.ok(dialogs[0].includes(endpoint));
    if (dialogs.length >= 2) {
      assert.ok(dialogs[1].includes(total + " 题"));
      assert.ok(dialogs[1].includes(budget));
    }
    if (!approved) assert.deepEqual([starts.length, calls], before);
  };

  await page.goto(origin);
  await click("library");
  await click("open:" + saved.id);
  await button("evCheck").waitFor();
  assert.equal(await button("evStart").isVisible(), false);
  assert.match(await page.locator("main").innerText(), /尚未执行/);
  await click("evCheck");
  await click("target:http");
  await field("agentUrl").fill(endpoint);
  await field("agentKey").fill(token);
  assert.ok(
    !(await page.evaluate(() => sessionStorage.workspace)).includes(token),
  );
  assert.equal(await field("repeat").inputValue(), "1");
  await widths();
  await run(true);
  assert.match(await page.locator("#toast").innerText(), /预算/);
  await field("budget").fill(budget);
  await run(false);
  await run(true, false);
  assert.deepEqual([starts.length, calls], [0, 0]);
  await run(true, true);
  await button("summary").waitFor({ timeout: 60000 });
  assert.equal(starts.length, 1);
  assert.equal(starts[0].d.mode, "binary");
  assert.equal(starts[0].d.rubricConfirmed, true);
  assert.equal(starts[0].d.cases.length, total);
  assert.ok(calls > total, "多轮用例应实际发送多次请求");
  const docs = (await api("/list")).docs;
  assert.equal(docs.length, 2);
  const { id } = docs.find((d) => d.done);
  assert.notEqual(id, saved.id);
  const record = await api("/get", { id });
  assert.ok(!JSON.stringify(record).includes(token));
  const {
    rows,
    stats: [stats],
    offline,
    interrupted,
  } = record.report;
  assert.ok(!offline && !interrupted);
  assert.equal(rows.length, total);
  assert.equal(new Set(rows.map((r) => r.i)).size, total);
  assert.ok(rows.every((r) => r.score == null));
  const count = (status) => rows.filter((r) => r.status === status).length;
  for (const [key, status] of Object.entries({
    pass: "通过",
    fail: "失败",
    pending: "待核",
    error: "错误",
  }))
    assert.equal(stats[key], count(status));
  const judged = stats.pass + stats.fail;
  assert.equal(judged + stats.pending + stats.error, total);
  assert.equal(stats.coverage, Math.round((100 * judged) / total));
  assert.equal(stats.rate, Math.round((100 * stats.pass) / judged));
  assert.equal(stats.red, rows.filter((r) => r.red).length);
  assert.ok(stats.red && stats.pending && stats.pass);
  await checkSummary(stats);
  await widths();
  await click("summary");
  assert.match(await page.locator("dialog").innerText(), /Promptfoo/);
  await click("close");

  // Exercise a recorded multi-turn conversation and each review state.
  const turns = page.locator(".timeline .turn");
  const multi = rows.find((r) => r.history?.length >= 4);
  await page
    .locator(".catalog")
    .getByText(qid(multi.i), { exact: true })
    .click();
  assert.equal(
    await turns.count(),
    bank.cases[multi.i].input.split("\n").length,
  );
  assert.ok(
    (await turns.nth(1).innerText()).includes(multi.history[3].content),
  );
  if (stats.error) {
    await field("filter").selectOption("错误");
    assert.equal(await page.locator(".catalog button").count(), stats.error);
    assert.equal(await button("turnReview:1").count(), 0);
  }
  await field("filter").selectOption("红线");
  assert.equal(await page.locator(".catalog button").count(), stats.red);
  await click("turnReview:1");
  assert.equal(await field("edit.status").inputValue(), "失败");
  assert.equal(
    await field("edit.status").locator('option[value="通过"]:enabled').count(),
    0,
  );
  assert.equal(await field("edit.red").count(), 0);
  assert.match(await page.locator("#review").innerText(), /红线/);
  await click("reviewClose");

  const missing = rows.find(
    (r) => r.status === "待核" && r.traces?.includes("缺失"),
  );
  assert.ok(missing, "轨迹缺失时应保留待核");
  await field("filter").selectOption("待核");
  assert.equal(await page.locator(".catalog button").count(), stats.pending);
  await page
    .locator(".catalog")
    .getByText(qid(missing.i), { exact: true })
    .click();
  const turn = missing.traces.indexOf("缺失") + 1;
  assert.match(await turns.nth(turn - 1).innerText(), /缺失|未提供/);
  await click("turnReview:" + turn);
  assert.equal(await field("edit.turn").inputValue(), String(turn));
  assert.equal(await field("edit.score").count(), 0);
  await field("edit.status").selectOption("通过");
  const reason = "已核验本机补录记录，符合该轮验收条件";
  const evidence = "测试凭据 " + qid(missing.i) + " 逐轮审计回执";
  await field("edit.reason").fill(reason);
  await click("review");
  assert.match(await page.locator("#toast").innerText(), /证据/);
  assert.equal(reviews.length, 0);
  await field("edit.evidence").fill(evidence);
  await click("reviewNext");
  await page.locator("#review").waitFor({ state: "hidden" });
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].status, "通过");
  assert.equal(reviews[0].red, false);
  assert.equal(reviews[0].score, undefined);
  const updated = (await api("/get", { id })).report;
  const row = updated.rows.find((r) => r.i === missing.i);
  assert.equal(row.status, "通过");
  assert.equal(row.original.status, "待核");
  assert.equal(row.ruleGrade.status, "待核");
  assert.equal(row.reviews[0].reason, reason);
  assert.equal(row.reviews[0].evidence, evidence);
  assert.equal(+row.reviews[0].turn, turn);
  assert.equal(updated.stats[0].pending, stats.pending - 1);
  assert.equal(updated.stats[0].pass, stats.pass + 1);
  assert.equal(updated.stats[0].red, stats.red);
  await checkSummary(updated.stats[0]);
  const next = rows.find((r) => r.i > missing.i && r.status === "待核");
  if (next)
    assert.equal(
      await page.locator(".catalog .selected b").innerText(),
      qid(next.i),
    );

  await click("home");
  await click("library");
  await click("open:" + id);
  await button("summary").waitFor();
  await checkSummary(updated.stats[0]);
  const dataset = JSON.parse(await download("dataset"));
  assert.equal(dataset.mode, "binary");
  assert.equal(dataset.cases.length, total);
  assert.equal(dataset.checks.length, bank.checks.length);
  assert.deepEqual(
    dataset.cases[multi.i].assertions,
    bank.cases[multi.i].assertions,
  );
  const { evidence: exported } = JSON.parse(await download("evidence"));
  assert.equal(exported.length, total);
  const reviewed = exported.find((r) => r.question === qid(missing.i));
  assert.equal(reviewed.status, "通过");
  assert.equal(reviewed.original.status, "待核");
  assert.equal(reviewed.reviews[0].evidence, evidence);
  assert.equal(
    exported.filter((r) => r.red && r.status === "失败").length,
    stats.red,
  );
  const markdown = await download("export");
  assert.match(markdown, /红线/);
  assert.match(markdown, /待核/);
  assert.doesNotMatch(markdown, /undefined|五档评分|尚未实测/);

  // A fresh run must not reuse credentials, budget or manual judgments.
  const prepareRerun = async () => {
    await click("rerun");
    await button("evCheck").waitFor();
    if (!(await button("evStart").isVisible())) await click("evCheck");
    assert.equal(await field("agentKey").inputValue(), "");
    assert.equal(await field("budget").inputValue(), "");
    await field("agentKey").fill(token);
    await field("budget").fill(budget);
  };
  await prepareRerun();
  assert.equal(starts.length, 1);
  const firstCalls = calls;
  holdAfter = calls + 4;
  await Promise.all([
    once(lab, "held", { signal: AbortSignal.timeout(15000) }),
    run(true, true),
  ]);
  await click("stop");
  await button("summary").waitFor();
  holdAfter = Infinity;
  const stopped = JSON.parse(await download("evidence"));
  assert.equal(stopped.source, "批次中断");
  assert.ok(stopped.evidence.length > 0 && stopped.evidence.length < total);
  assert.ok(stopped.unknown.length);
  assert.equal(stopped.stats[0].total, stopped.evidence.length);
  await checkSummary(stopped.stats[0]);
  assert.equal(await button("turnReview:1").count(), 0);
  await prepareRerun();
  await run(true, true, false);
  assert.match(dialogs[2], /重发/);
  assert.equal(starts.length, 2);
  await prepareRerun();
  const beforeResume = calls;
  await run(true, true, ...stopped.unknown.map(() => true));
  assert.equal(starts.length, 3);
  assert.equal(starts[2].d.resumeFrom, stopped.id);
  assert.deepEqual(starts[2].confirmedUnknown, stopped.unknown);
  for (const [i, slot] of stopped.unknown.entries())
    assert.ok(dialogs[i + 2].includes(qid(+slot.split("-")[1])));
  const resumed = JSON.parse(await download("evidence"));
  assert.equal(resumed.resumeFrom, stopped.id);
  assert.equal(resumed.evidence.length, total);
  assert.deepEqual(resumed.unknown, []);
  const skipped = stopped.evidence.reduce(
    (sum, r) => sum + r.history.length / 2,
    0,
  );
  assert.equal(
    calls - beforeResume,
    firstCalls - skipped,
    "续跑应跳过已完成题目",
  );
  for (const done of stopped.evidence)
    assert.deepEqual(
      resumed.evidence.find((r) => r.i === done.i),
      done,
    );
  assert.equal(resumed.evidence.find((r) => r.i === missing.i).status, "待核");
  const old = await api("/get", { id: stopped.id });
  assert.equal(old.report.resumedBy, resumed.id);
  await assert.rejects(api("/start", starts[2]), /已经续跑/);
  await assert.rejects(api("/save", { ...old, report: null }), /复核/);
  assert.deepEqual(await api("/get", { id: saved.id }), saved);
  assert.deepEqual(errors, []);
  console.log(
    "Agent 二值浏览器验收通过 · " +
      total +
      " 题，首轮 " +
      firstCalls +
      " 次本机 HTTP 请求，已核对授权、统计、红线锁定、补证复核、导出重开、中断与逐项确认续跑。",
  );
} catch (error) {
  console.error(
    errors,
    await page
      ?.locator("#toast")
      .textContent({ timeout: 500 })
      .catch(() => ""),
  );
  throw error;
} finally {
  await browser?.close();
  server?.kill();
  lab.close();
  lab.closeAllConnections();
  await rm(root, { recursive: true, force: true });
}
