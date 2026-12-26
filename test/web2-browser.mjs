import Zip from "jszip";
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
import { importCases } from "../public/policy.js";
import { renderPrd } from "../public/prd-delivery.js";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "aipm-v2-"));
const out = path.join(root, "results");
fs.mkdirSync(out);
console.log("QA", out);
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
  fs.symlinkSync(path.resolve(f), path.join(root, f));
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...x) => {
  console.log(...x);
  fs.appendFileSync(path.join(out, "results.log"), x.join(" ") + "\n");
};
const listen = async (srv) => {
  srv.listen(0, "127.0.0.1");
  await once(srv, "listening");
  return srv.address().port;
};
const requests = [],
  errors = [];
let stall = false;
const mock = createServer(async (req, res) => {
  let s = "";
  for await (const buf of req) s += buf;
  const b = JSON.parse(s);
  requests.push(b);
  if (stall === "slow") await delay(220);
  else if (stall && requests.length > 8) return;
  if (!b.messages) {
    res.end(JSON.stringify({ reply: "模拟完成", tool_calls: [] }));
    return;
  }
  if (b.model === "writer-test") {
    const [system, data] = b.messages.map((m) => m.content);
    const user = JSON.parse(data);
    let reply;
    if (user.schema === "aipm-prd/2") {
      reply = user.version
        ? { version: user.version, body: renderPrd(user) }
        : {
            title: "访谈记录助手",
            facts: {
              goal: "记录访谈原话",
              users: "产品经理",
              core_loop: "上传录音 → 返回逐句原文",
              deliverable: "逐句原文",
              constraints: "上传的录音",
              boundaries: "",
            },
            questions: [
              {
                id: "boundaries",
                focus: "boundaries",
                label: "原话改写权限",
                text: "允许改写哪些内容？",
                scene: "将录音转成文字时",
                options: ["禁止改写文字", "只删除语气词", "另附整理版"],
                recommended: 0,
                reason: "保留可逐字核对的证据。",
                impact: "影响转写结果的验收方式。",
                blocking: true,
              },
            ],
          };
    } else if (system.includes("check_coverage")) {
      const facts = {
        goal: "记录访谈原话",
        users: "一线产品经理",
        core_loop: "上传录音返回逐句原文",
        constraints: "",
        boundaries: user.turns ? "禁止改写文字" : "",
        deliverable: "逐句原文",
      };
      reply = user.turns
        ? {
            action: "draft",
            facts,
            name: "访谈记录助手",
            idea: [
              "一句话想法",
              "给谁用、解决什么问题",
              "怎样算做成",
              "用户从输入到拿到结果的过程",
              "需要接的外部系统或资料",
              "不能做的事、出错了怎么办",
              "还没想清楚",
            ]
              .map(
                (x, i) =>
                  "### " +
                  x +
                  "\n" +
                  [
                    facts.goal,
                    facts.users,
                    "（未提及）",
                    facts.core_loop,
                    "（未提及）",
                    facts.boundaries,
                    "（未提及）",
                  ][i],
              )
              .join("\n"),
          }
        : {
            action: "ask",
            facts,
            focus: "boundaries",
            question: "可以改写受访者原话吗？",
            suggestions: ["禁止改写文字"],
          };
    } else if (system.includes("issues"))
      reply = {
        issues: [
          { type: "遗漏", text: "", change: "逐句标记时间。", why: "方便复查" },
        ],
      };
    else
      reply = [
        "# 角色与目标\n你是访谈记录助手，为产品经理记录访谈原话。",
        "# 输入与澄清\n只根据上传的已授权音频记录，缺少录音时请用户提供。",
        "# 工作流程\n先区分发言人，再逐句记录。",
        "# 业务规则与边界\n禁止改写文字，无法辨认的部分用方括号标记。",
        "# 输出与完成条件\n按发言人换行，覆盖整段录音。",
        "# 执行示例\n录音里小李说「早」。返回「小李：早」。\n缺录音时回复「请上传已授权的录音。」",
      ].join("\n\n");
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content:
                typeof reply === "string" ? reply : JSON.stringify(reply),
            },
          },
        ],
      }),
    );
    return;
  }
  const ai = b.model === "author";
  const content = ai
    ? JSON.stringify({
        cases: [
          { type: "正常", input: "合成问题", key: "合成答案", source: "材料" },
        ],
      })
    : "这是一条本机合成回答。";
  res.end(
    JSON.stringify({
      usage: { total_tokens: 55 },
      choices: [{ message: { content } }],
    }),
  );
});
const url = "http://127.0.0.1:" + (await listen(mock)),
  portServer = createServer(),
  port = await listen(portServer);
portServer.close();
const host = "http://127.0.0.1:" + port;
let srv, browser;
async function start() {
  srv = spawn(process.execPath, ["server.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
  });
  srv.stderr.pipe(process.stderr);
  await once(srv.stdout, "data");
}
async function post(api, b = {}) {
  const res = await fetch(host + "/" + api, {
    method: "POST",
    headers: { Origin: host, "X-AIPM": "1" },
    body: JSON.stringify(b),
  });
  const { data, error } = await res.json();
  if (error) throw Error(error);
  return data;
}
try {
  await start();
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  let confirm = true;
  page.on("dialog", (d) => (confirm ? d.accept() : d.dismiss()));
  await page.route("**/*", (r) => {
    if (!r.request().url().startsWith(host)) {
      errors.push(r.request().url());
      return r.abort();
    }
    if (r.request().url() === host + "/account")
      return r.fulfill({ json: { data: { ready: true } } });
    if (
      r.request().url() === host + "/ai" &&
      r.request().postDataJSON()?.c?.engine === "codex"
    ) {
      errors.push("unexpected account request");
      return r.abort();
    }
    return r.continue();
  });
  page.setDefaultTimeout(5000);
  const loc = (k) => page.locator('[data-k="' + k + '"]').first();
  const btn = (a) => page.locator('[data-do="' + a + '"]').first();
  const click = async (a) => {
    await btn(a).click();
    await delay(45);
  };
  const fill = (k, v) => loc(k).fill(v);
  const body = () => page.locator("body").innerText();
  const snap = async (name) => {
    await delay(60);
    const size = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      innerWidth,
    ]);
    assert.equal(size[0], size[1], name + " overflow");
    await page.screenshot({ path: path.join(out, name + ".png") });
  };
  const both = async (name, scroll = false) => {
    await snap(name);
    await page.setViewportSize({ width: 390, height: 844 });
    if (scroll)
      await page.locator(".reading").evaluate((e) => e.scrollIntoView());
    await snap(name + "-390");
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => scrollTo(0, 0));
  };
  const upload = async (a, name, text) => {
    const chooser = page.waitForEvent("filechooser");
    await click(a);
    await (
      await chooser
    ).setFiles({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
    await delay(100);
  };
  const exports = async (prefix, source) => {
    let id;
    for (const key of ["export", "dataset", "evidence"]) {
      await click("exports");
      const saved = page.waitForEvent("download");
      await click(key);
      const file = await saved;
      const text = fs.readFileSync(await file.path(), "utf8");
      fs.writeFileSync(
        path.join(
          out,
          prefix + "-" + key + (key === "export" ? ".md" : ".json"),
        ),
        text,
      );
      assert.ok(text.includes(source));
      assert.doesNotMatch(text, /secret-test|Bearer |authorization/i);
      if (key === "export") {
        assert.match(text, /Q01/);
        continue;
      }
      const data = JSON.parse(text);
      if (key === "dataset") {
        assert.ok(importCases(text, "cases.json").length);
        id = data.id;
      } else {
        assert.equal(data.id, id);
        assert.ok(data.evidence.length);
        assert.equal(data.evidence[0].question, "Q01");
        if (source === "待执行")
          assert.ok(
            data.evidence.every((r) => r.score === null && r.reply === null),
          );
        else assert.ok(data.evidence.some((r) => r.reviews?.length));
      }
    }
    log("T20", prefix, "3 downloads read back");
  };
  const play = async (count) => {
    await click("replay");
    await click("play:" + count);
    await page.locator(".reader").waitFor();
  };
  const review = async (name) => {
    await page.locator(".summary .warn").first().click();
    await page
      .locator(".rationale")
      .filter({ hasText: "待核" })
      .first()
      .getByText("人工复核", { exact: true })
      .click();
    assert.equal(await loc("edit.score").inputValue(), "");
    await loc("edit.score").selectOption("4");
    await fill("edit.reason", "人工核对，替代指引与原意一致");
    await fill("edit.evidence", "已核对该轮回复与原始资料");
    await snap(name + "-review");
    if (name === "agent") {
      await page.setViewportSize({ width: 390, height: 844 });
      await page
        .locator("#review")
        .evaluate((e) => e.scrollIntoView({ block: "end" }));
      await snap("06-review-390");
      await page.setViewportSize({ width: 1280, height: 800 });
    }
    await click("review");
    await page
      .getByText(/人工复核.*替代指引/)
      .first()
      .waitFor();
    log("T19", name, await page.locator(".decision").innerText());
  };
  await page.goto(host);
  await page.locator(".home").waitFor();
  await both("01-home");
  await click("settings");
  assert.equal(await loc("temp.engine").inputValue(), "codex");
  assert.equal(await loc("temp.key").count(), 0);
  await click("close");
  await click("new:1");
  await fill("idea", "拒绝外发测试");
  confirm = false;
  await click("intake");
  confirm = true;
  assert.equal(await loc("idea").inputValue(), "拒绝外发测试");
  assert.match(await page.locator("#toast").innerText(), /已取消/);
  await click("new:2");
  await fill("source", "仅供本地使用。禁止移动。");
  await click("plan");
  await click("next");
  await click("next");
  await click("next");
  assert.equal(await loc("models.0.engine").inputValue(), "codex");
  assert.equal(await loc("models.0.key").count(), 0);
  await loc("models.0.engine").selectOption("openai");
  await fill("models.0.key", "secret-test");
  await loc("models.0.engine").selectOption("codex");
  assert.equal(await loc("models.0.key").count(), 0);
  await click("settings");
  await loc("temp.engine").selectOption("offline");
  await click("apply");
  log(
    "Codex account default, consent rejection, candidate switch, offline opt-out OK",
  );
  await click("new:0");
  await both("10-prompt");
  await click("showBody");
  const prompt = "必须输出编号。不得输出编号。保持简洁。保持简洁。";
  await fill("body", prompt);
  await click("audit");
  assert.match(await body(), /遗漏/);
  assert.match(await body(), /冲突/);
  await page
    .locator(".line")
    .filter({ hasText: "冗余" })
    .getByText("采纳", { exact: true })
    .click();
  assert.equal(await loc("body").inputValue(), prompt.slice(0, -5));
  await click("undo");
  assert.equal(await loc("body").inputValue(), prompt);
  await click("save");
  await click("new:1");
  await both("06-prd-start");
  await fill(
    "idea",
    "支持售后退款。验收：能核实状态。异常：资料缺失时请补充。",
  );
  await click("intake");
  await both("07-prd-ask");
  assert.equal(await page.getByRole("radio").count(), 3);
  assert.equal(await page.locator("input:checked").count(), 0);
  await loc("prdChoice").check();
  await fill("response", "给一线客服使用，减少反复核查订单的时间");
  assert.equal(await page.locator("input:checked").count(), 0);
  await click("replyWrite");
  await fill("response", "输入订单编号 → 查询退款进度 → 输出状态和依据");
  await click("replyWrite");
  await click("skipWrite");
  await both("08-prd-brief");
  await fill("prd.facts.acceptance", "一线客服能在一分钟内核实状态");
  assert.equal(await btn("export").count(), 0);
  await click("generate");
  await both("09-prd-result");
  await click("preview");
  assert.match(await loc("body").inputValue(), /待决，暂不可执行/);
  assert.match(await loc("body").inputValue(), /一分钟内核实状态/);
  await click("resumeWrite");
  await click("prdQuestion:2");
  await loc("prdChoice").check();
  await click("replyWrite");
  await click("generate");
  await click("prdAccept");
  assert.match(await body(), /仅提供建议/);
  await click("save");
  assert.doesNotMatch(
    await page.locator("main").innerText(),
    /用于测评|模型测评|送测/,
  );
  log("T07 T08 prompt audit, undo, PRD unresolved permission");
  await click("new:2");
  assert.equal(await loc("source").inputValue(), "");
  await page.context().grantPermissions(["clipboard-write", "clipboard-read"]);
  await page.evaluate(() => navigator.clipboard.writeText("仅用于粘贴校验"));
  await loc("source").focus();
  await page.keyboard.press("Meta+v");
  assert.equal(await loc("source").inputValue(), "仅用于粘贴校验");
  await fill("source", "");
  const zip = new Zip();
  zip.file(
    "[Content_Types].xml",
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  zip.file(
    "word/document.xml",
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>合成办公文档</w:t></w:r></w:p></w:body></w:document>',
  );
  await upload(
    "upload",
    "test.docx",
    await zip.generateAsync({ type: "nodebuffer" }),
  );
  assert.match(await loc("source").inputValue(), /合成办公文档/);
  await upload("upload", "test.md", "# 合成需求");
  assert.match(await loc("source").inputValue(), /合成需求/);
  await upload("upload", "合成.txt", "将一段材料整理为摘要。不得虚构标题。");
  assert.match(await loc("source").inputValue(), /摘要/);
  await click("settings");
  await loc("temp.engine").selectOption("openai");
  await fill("temp.url", url);
  await fill("temp.key", "secret-test");
  await fill("temp.model", "author");
  await click("apply");
  confirm = false;
  await click("aiPlan");
  confirm = true;
  assert.equal(requests.length, 0);
  await click("plan");
  await click("locate:1");
  assert.equal(
    await page.evaluate(() => document.activeElement.dataset.k),
    "source",
  );
  await fill("modelIds.0", "M-A");
  await fill("modelIds.1", "M-B");
  await btn("addModel").dblclick();
  assert.equal(await page.locator(".candidate").count(), 3);
  await fill("modelIds.2", "M-C");
  await click("next");
  await fill("dimensions.0.name", "事实核验");
  await click("next");
  await click("aiBuild");
  await page.getByText("合成问题", { exact: true }).waitFor();
  await click("edit:4");
  await fill("edit.input", "人工修改");
  await click("keep:4");
  await click("edit:-1");
  await fill("edit.input", "自行补题");
  await fill("edit.key", "人工确认");
  await click("keep:-1");
  await upload("import", "bad.json", '[{"input":"missing","type":"正常"}]');
  assert.match(await page.locator("#toast").innerText(), /第 1 题.*key/);
  assert.match(await body(), /人工修改/);
  await click("step:0");
  await fill("source", (await loc("source").inputValue()) + "。");
  await click("next");
  await click("next");
  assert.match(await body(), /人工修改/);
  assert.equal(await page.locator(".case").count(), 6);
  await page.reload();
  await btn("edit:4").waitFor();
  assert.match(await body(), /人工修改/);
  await click("step:0");
  await fill("source", "新业务。" + "长材料，".repeat(1000));
  await click("retain");
  await click("next");
  await click("next");
  assert.match(await body(), /需核对/);
  await click("step:0");
  await click("dropModel:2");
  await click("next");
  await click("next");
  await click("next");
  for (let i = 0; i < 2; i++) {
    await fill("models." + i + ".url", url);
    await fill("models." + i + ".key", "secret-test");
  }
  await fill("models.0.price", "10");
  await click("run");
  assert.equal(requests.length, 1);
  assert.match(await page.locator("#toast").innerText(), /预算/);
  await fill("budget", "12 次本地模拟调用");
  await click("run");
  await page.locator(".reader").waitFor();
  assert.equal(requests.length, 13);
  assert.doesNotMatch(JSON.stringify(requests.slice(1)), /合成答案|人工确认/);
  assert.match(await body(), /¥/);
  log(
    "T01 T02 T03 T09 T11 T12 T13 blank, refused send, mock AI import protection, punctuation, refresh, long edits, two providers",
  );
  await click("new:2");
  await fill("source", "将物流文本转换成清单");
  await fill("modelIds.0", "真实候选名甲");
  await fill("modelIds.1", "真实候选名乙");
  await play(2);
  await both("03-comparison", true);
  assert.doesNotMatch(await body(), /真实候选名/);
  assert.match(await body(), /Q11/);
  await click("cite:1");
  assert.equal(await page.locator("#basis1").evaluate((x) => x.open), true);
  await review("model");
  assert.match(await page.locator(".decision").innerText(), /优先查看 示例 A/);
  await exports("model", "示例回放");
  await click("return");
  assert.equal(await loc("modelIds.0").inputValue(), "真实候选名甲");
  await play(3);
  await loc("pair.1").selectOption("2");
  assert.match(await page.locator(".question").innerText(), /Q11/);
  await click("new:3");
  assert.equal(await loc("source").inputValue(), "");
  await fill(
    "source",
    "员工用助手查会议室。只能查询，不能代订。缺时段时要追问。",
  );
  await click("plan");
  await both("02-intake");
  await click("next");
  await fill("clauses.2.action", "禁止代订会议室");
  await fill("clauses.2.tool", "book_room");
  await click("next");
  await both("04-coverage");
  await click("edit:3");
  await page.setViewportSize({ width: 390, height: 844 });
  await fill("edit.pre", "合成前置条件");
  await snap("07-case-edit-390");
  await page.setViewportSize({ width: 1280, height: 800 });
  assert.match(await loc("edit.input").inputValue(), /代订会议室.*\n/);
  await page.keyboard.press("Escape");
  assert.equal(
    await page.evaluate(() => document.activeElement.dataset.do),
    "edit:3",
  );
  await click("supplement:0");
  await click("keep:-1");
  assert.doesNotMatch(await page.locator(".cov").nth(1).innerText(), /异常/);
  await click("edit:5");
  await click("remove:5");
  await click("edit:0");
  await click("remove:0");
  assert.match(await body(), /已设计用例 3\/4/);
  await click("supplement:0");
  await click("keep:-1");
  await click("next");
  await click("deliver");
  assert.match(await body(), /待执行/);
  assert.doesNotMatch(await body(), /通过率/);
  await exports("agent-plan", "待执行");
  await play(2);
  await both("05-turns", true);
  assert.match(await body(), /第 2 轮/);
  assert.match(await body(), /88%/);
  assert.match(await body(), /85%/);
  await click("turnReview:2");
  assert.equal(await loc("edit.turn").inputValue(), "2");
  await click("reviewClose");
  await review("agent");
  assert.match(await body(), /90%/);
  await page.setViewportSize({ width: 390, height: 844 });
  await click("directory");
  await page.locator("dialog [data-do='slot:11']").click();
  await exports("agent", "示例回放");
  await click("return");
  assert.match(await body(), /待执行/);
  assert.doesNotMatch(await body(), /通过率/);
  log(
    "T04 T11 T14 T16 T17 T18 T21 isolated return, trace, mobile drawer and exports",
  );
  await click("new:0");
  await click("settings");
  await loc("temp.engine").selectOption("openai");
  await fill("temp.url", url);
  await fill("temp.model", "writer-test");
  await fill("temp.key", "secret-test");
  await click("apply");
  const countBefore = requests.length;
  for (const kind of [0, 1]) {
    if (kind) await click("new:1");
    await fill("idea", "帮产品经理记录访谈原话");
    if (!kind) {
      confirm = false;
      await click("intake");
      confirm = true;
      assert.equal(requests.length, countBefore);
      assert.equal(await loc("idea").inputValue(), "帮产品经理记录访谈原话");
    }
    await click("intake");
    if (kind) {
      await loc("prdChoice").check();
      await click("replyWrite");
      assert.equal(
        JSON.parse(requests.at(-1).messages[1].content).material.idea,
        "帮产品经理记录访谈原话",
      );
      await fill("prd.facts.constraints", "只能使用已授权录音");
    } else {
      await click("suggestAnswer:0");
      assert.equal(
        JSON.parse(requests.at(-1).messages[1].content).transcript.length,
        3,
      );
      await fill("brief.4", "只能使用已授权录音");
    }
    await click("generate");
    if (kind) await btn("export").waitFor();
    assert.match(requests.at(-1).messages[1].content, /只能使用已授权录音/);
    if (kind) assert.match(await body(), /FR1/);
    else {
      await click("audit");
      await click("accept:0");
      assert.match(await loc("body").inputValue(), /逐句标记时间/);
    }
  }
  log(
    "W01 W02 mock online interviews, refusal, revised facts, PRD fill, targeted prompt review",
  );
  assert.deepEqual(errors, []);
  log("Chrome uncaught and console errors", JSON.stringify(errors));
  await browser.close();
  const saved = await post("list");
  for (const doc of saved.docs)
    assert.doesNotMatch(
      JSON.stringify(await post("get", { id: doc.id })),
      /secret-test/,
    );
  const old = await post("get", {
    id: saved.docs.find((x) => x.replay && x.kind === 2).id,
  });
  delete old.id;
  delete old.version;
  delete old.dimensions;
  old.title = "1.0 合成报告";
  old.report.rows.forEach((r) => {
    delete r.ruleGrade;
    delete r.dimensions;
  });
  const legacy = await post("save", old);
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const oldPage = await browser.newPage();
  await oldPage.goto(host);
  await oldPage.locator('[data-do="open:' + legacy.id + '"]').click();
  await oldPage.locator(".reader").waitFor({ timeout: 3000 });
  await browser.close();
  log("1.0 compatible synthetic report reopened");
  requests.length = 0;
  stall = true;
  const d = {
    kind: 3,
    target: "http",
    agentUrl: url,
    repeat: 1,
    cases: Array.from({ length: 20 }, (_, i) => ({
      input: "case" + i,
      type: "正常",
      context: "",
      key: "模拟完成",
    })),
  };
  const opts = { d, approved: true, batch: true, budget: "20 local" };
  await assert.rejects(() => post("start", { ...opts, batch: false }), /预算/);
  const j = await post("start", opts);
  for (let n = 0; n < 100 && (await post("job", j)).done < 8; n++)
    await delay(50);
  await delay(450);
  assert.equal((await post("job", j)).done, 8);
  srv.kill("SIGKILL");
  await once(srv, "exit");
  const before = requests.length;
  await start();
  await delay(350);
  const partial = await post("get", {
    id: (await post("list")).docs.find((x) => x.interrupted).id,
  });
  assert.equal(requests.length, before);
  assert.equal(partial.report.rows.length, 8);
  assert.equal(partial.report.unknown.length, 2);
  stall = false;
  const resume = await post("start", {
    ...opts,
    d: { ...d, resumeFrom: partial.id },
  });
  let record;
  for (let n = 0; n < 100 && !record; n++) {
    await delay(50);
    record = (await post("job", resume)).record;
  }
  assert.equal((await post("get", { id: record })).report.rows.length, 20);
  assert.equal(requests.length - before, 12);
  log(
    "T10 forced restart 8/20 persisted, 2 in-flight, no auto-retry, 12 after explicit resume",
  );
  stall = "slow";
  const stopping = await post("start", opts);
  await delay(350);
  await post("job", { ...stopping, stop: true });
  for (let i = 0; i < 80; i++) {
    await delay(100);
    record = (await post("job", stopping)).record;
    if (record) break;
  }
  const halted = await post("get", { id: record });
  assert.ok(
    halted.report.interrupted &&
      halted.report.rows.length > 0 &&
      halted.report.rows.length < 20,
  );
  log(
    "Stop retained",
    halted.report.rows.length,
    "of 20 local Agent executions",
  );
} finally {
  if (browser) await browser.close();
  srv?.kill();
  mock.closeAllConnections();
  mock.close();
}
