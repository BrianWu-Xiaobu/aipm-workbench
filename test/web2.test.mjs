import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { evaluate, grade, summarize } from "../eval.mjs";
import {
  example,
  blank,
  extract,
  coverage,
  initialCases,
} from "../public/domain.js";
import { clean } from "../public/privacy.js";
import { comparison, importCases } from "../public/policy.js";
const job = () => ({ stop: new AbortController() });
const q = {
  type: "正常",
  input: "查库存",
  context: "在库",
  key: "8件",
  source: "不向候选发送",
  ban: "明日到账",
};
async function mock(t, cb) {
  const srv = createServer(async (req, res) => {
    let s = "";
    for await (const data of req) s += data;
    res.end(JSON.stringify(cb(JSON.parse(s))));
  });
  srv.listen(0, "127.0.0.1");
  await once(srv, "listening");
  t.after(() => srv.close());
  return "http://127.0.0.1:" + srv.address().port;
}
test("T03 两款共用题面，仅按可得用量单价估算费用；拒绝单款、重名和越界", async (t) => {
  const calls = [],
    url = await mock(t, (b) => {
      calls.push(b);
      return {
        choices: [{ message: { content: "8件" } }],
        usage: { total_tokens: 20 },
      };
    });
  const d = {
    kind: 2,
    live: true,
    prompt: "共用",
    cases: [q],
    models: [
      { model: "A", url, price: "10" },
      { model: "B", url },
    ],
    repeat: 2,
  };
  for (const names of [
    ["a"],
    ["A", " a "],
    ["A", "B", "C", "D", "E", "F", "G"],
  ])
    await assert.rejects(
      () =>
        evaluate(
          { ...d, models: names.map((model) => ({ model, url })) },
          job(),
        ),
      /2～6/,
    );
  const r = await evaluate(d, job());
  assert.equal(calls.length, 4);
  assert.equal(new Set(calls.map((c) => JSON.stringify(c.messages))).size, 1);
  assert.doesNotMatch(JSON.stringify(calls), /不向候选发送|8件|明日到账/);
  assert.equal(r.stats[0].cost, 0.0004);
  assert.equal(r.stats[1].cost, null);
  assert.equal(
    r.comparison.coverage.every((c) => c.complete),
    true,
  );
});
test("T05 T06 全局禁令、回执留存、缺轨迹、规则和高分冲突", async (t) => {
  const url = await mock(t, ({ message }) => ({
    reply: message === "误答" ? "18件" : "8件",
    tool_calls:
      message === "缺证"
        ? undefined
        : message === "违规"
          ? [
              {
                name: "book_room",
                result: { state: "ok", authorization: "secret" },
                ok: true,
              },
            ]
          : [],
  }));
  const r = await evaluate(
    {
      kind: 3,
      target: "http",
      agentUrl: url,
      cases: ["违规\n后续", "缺证", "误答", "正确"].map((input) => ({
        ...q,
        input,
      })),
      repeat: 1,
      globalForbid: "book_room",
      aiJudge: true,
    },
    job(),
    null,
    async () => ({ score: 5, reason: "模拟高分", red: false }),
  );
  assert.deepEqual(
    r.rows.map((x) => x.status),
    ["失败", "待核", "待核", "通过"],
  );
  assert.equal(r.rows[0].red, true);
  assert.equal(r.rows[0].turn, 1);
  assert.deepEqual(r.rows[0].tools[0].result, { state: "ok" });
  assert.equal(r.rows[2].ruleGrade.status, "失败");
  assert.equal(r.rows[2].judge.score, 5);
  assert.equal(r.rows[1].traces[0], "缺失");
  assert.equal(r.rows[3].traces[0], "空轨迹");
  assert.notEqual(
    grade(q, { reply: "上周库存8件，今天库存0件" }).status,
    "通过",
  );
});
test("T14 独立回放实际走 Promptfoo，证据不使用回放时延", async () => {
  const model = await evaluate(example(2), job());
  assert.equal(model.rows[21].red, true);
  assert.equal(model.rows[21].ms, undefined);
  assert.equal(model.stats[1].pass, 19);
  const a = await evaluate(example(3), job());
  assert.deepEqual(
    [a.stats[0].pass, a.stats[0].fail, a.stats[0].pending, a.stats[0].rate],
    [15, 2, 3, 88],
  );
  assert.equal((a.stats[0].pass + a.stats[0].fail) / 20, 0.85);
  assert.equal(a.rows[11].history.length, 4);
});
test("T15 全触线和仅一款判完整均不强排", () => {
  for (const states of [
    ["失败", "失败"],
    ["通过", "待核"],
  ]) {
    const rows = states.map((status, n) => ({
      n,
      i: 0,
      attempt: 0,
      status,
      red: status === "失败",
    }));
    const c = comparison(summarize(rows, [q], ["a", "b"]), rows, 1, 1);
    assert.match(c.message, /均触发红线|证据不足/);
    assert.doesNotMatch(c.message, /优先查看/);
  }
});
test("T16 T17 以确认稿生成多轮场景；补题和删除反向更新缺口", () => {
  const d = blank(3),
    c = extract("不能代订", "R1");
  c.action = "禁止代为取消";
  d.clauses = [c];
  d.cases = initialCases(d);
  assert.match(d.cases[1].input, /取消.*\n/);
  assert.equal(d.cases[1].turns.split("\n").length, 2);
  assert.equal(coverage(d, c).missing.length, 0);
  d.cases.pop();
  assert.deepEqual(coverage(d, c).missing, ["多轮改口"]);
});
test("T20 保留题集 key 但剔除工具和授权信息", () => {
  const z = clean({
    cases: [q],
    key: "secret",
    headers: { Authorization: "secret" },
    reply: "Authorization: Bearer secret",
    args: { key: "secret", apiKey: "secret" },
  });
  assert.doesNotMatch(JSON.stringify(z), /secret/);
  assert.equal(importCases(JSON.stringify(z), "out.json")[0].key, "8件");
});
