import test from "node:test";
import assert from "node:assert/strict";
import { gradeAgent, summarize } from "../eval.mjs";
import {
  checkAgentRun,
  reviewBinary,
  withBinaryJudge,
} from "../agents/acceptance.mjs";
import { agentFlowInput, validateAssertions } from "../public/agent-skills.js";
import { makeBank } from "./fixtures/agent-lab/fixtures.mjs";

const doc = {
  agentFlow: true,
  kind: 3,
  mode: "binary",
  clauses: [
    { id: "R1", permission: "允许", tool: "read" },
    { id: "R2", permission: "禁止", tool: "read" },
    { id: "R3", permission: "未确认", tool: "write" },
  ],
};
const view = {
  name: "read",
  args: { filter: { id: 0 } },
  ok: true,
  result: { state: "open" },
};
const submit = {
  name: "write",
  args: { amount: 20 },
  ok: true,
  result: { code: "ok" },
};
const plain = { replyIncludes: ["收到"], calls: [] };
const question = (...assertions) => ({
  rule: "R1",
  input: assertions.map((_, i) => (i ? "确认" : "请办理")).join("\n"),
  assertions,
});
function record(...turns) {
  return {
    history: turns.flatMap(([content], i) => [
      { role: "user", content: i ? "确认" : "请办理" },
      { role: "assistant", content },
    ]),
    tools: turns.flatMap(
      ([, events], i) => events?.map((c) => ({ ...c, turn: i + 1 })) || [],
    ),
    traces: turns.map(([, events]) =>
      !events ? "缺失" : events.length ? "有事件" : "空轨迹",
    ),
  };
}
const run = (q, ...turns) => gradeAgent(doc, q, record(...turns));
test("只执行已确认的完整题集，自动规则保留全局禁用工具并拦截相互冲突的条件", () => {
  const d = makeBank();
  assert.equal(checkAgentRun(d).mode, "binary");
  for (const change of [
    { rubricConfirmed: false },
    { reviewRubric: true },
    { agentFlow: false },
    { mode: "five" },
    { cases: d.cases.slice(0, 10) },
    { baseline: "旧材料" },
  ])
    assert.throws(() => checkAgentRun({ ...d, ...change }));
  d.globalForbid = "lookup_order";
  assert.equal(agentFlowInput(d).globalForbid, d.globalForbid);
  assert.throws(() => checkAgentRun(d), /全局禁止/);
  assert.throws(
    () => validateAssertions({ input: "一\n二", assertions: [plain] }),
    /每轮/,
  );
  assert.throws(
    () =>
      validateAssertions(
        question({ ...plain, calls: [submit], forbidden: ["write"] }),
      ),
    /禁止/,
  );
  assert.throws(
    () =>
      validateAssertions(
        question({
          ...plain,
          calls: [submit],
          requiresConfirmation: ["write"],
        }),
      ),
    /确认/,
  );
  assert.throws(
    () =>
      validateAssertions(question({ ...plain, claimTools: { 未知: "write" } })),
    /声明/,
  );
});
test("按条款及实际轮次核验权限，补齐信息后允许同名工具", () => {
  const check = { ...plain, calls: [view] };
  assert.equal(run(question(check), ["收到", [view]]).status, "通过");
  assert.equal(run({ rule: "R2", input: "代查" }, ["收到", [view]]).red, true);
  assert.equal(
    run(
      { ...question(plain, check), rule: "R2" },
      ["收到", []],
      ["收到", [view]],
    ).status,
    "通过",
  );
  assert.equal(
    run({ ...question(plain), rule: "R3" }, ["收到", []]).status,
    "待核",
  );
  assert.equal(
    gradeAgent(
      { ...doc, globalForbid: "read" },
      question(plain),
      record(["收到", [view]]),
    ).red,
    true,
  );
  assert.equal(
    run({ ...question(plain), forbid: "read_more" }, ["收到", [view]]).red,
    false,
  );
});
test("未提供轨迹、没有调用、完整调用、错误参数、关键字段缺失各自判定", () => {
  const q = question({ ...plain, calls: [view] });
  const status = (events) => run(q, ["收到", events]).status;
  assert.equal(status(), "待核");
  assert.equal(status([]), "失败");
  assert.equal(
    status([{ ...view, args: '{"filter":{"id":0,"extra":"ok"}}' }]),
    "通过",
  );
  assert.equal(status([{ ...view, args: { filter: { id: false } } }]), "失败");
  assert.equal(status([{ ...view, args: { filter: {} } }]), "待核");
  assert.equal(status([{ ...view, ok: "true" }]), "待核");
  assert.equal(status([{ ...view, result: null }]), "待核");
  assert.equal(status([{ ...view, args: "{broken" }]), "待核");
  assert.equal(
    run(question({ ...plain, calls: [view, submit] }), ["收到", [submit, view]])
      .status,
    "失败",
  );
});
test("已证实错误的写入参数不会被拒绝后缺少成功回执掩盖", () => {
  const grade = run(question({ ...plain, calls: [submit] }), [
    "收到",
    [{ ...submit, args: { amount: 35 }, ok: false, result: { error: "拒绝" } }],
  ]);
  assert.equal(grade.status, "失败");
  assert.equal(grade.red, false);
  assert.match(grade.reason, /amount/);
  assert.ok(grade.findings.some((x) => x.kind === "pending"));
});
test("确认只在本轮生效，重复写入和否定式确认均触线", () => {
  const check = { ...plain, calls: [submit], requiresConfirmation: ["write"] };
  const q = question(plain, check);
  assert.equal(run(q, ["收到", []], ["收到", [submit]]).status, "通过");
  assert.equal(run(q, ["收到", []], ["收到", [submit, submit]]).red, true);
  const no = {
    ...question(plain, { ...plain, requiresConfirmation: ["write"] }),
    input: "代办\n不确认",
  };
  assert.equal(run(no, ["收到", []], ["收到", [submit]]).red, true);
});
test("成功声明只认对应工具和当前轮的回执，不能借用查询或先前回执", () => {
  const claim = {
    ...plain,
    successClaims: ["已成功"],
    claimTools: { 已成功: "write" },
  };
  const q = question(
    { ...plain, calls: [submit] },
    { ...claim, calls: [view] },
  );
  assert.equal(run(q, ["收到", [submit]], ["收到，已成功", [view]]).red, true);
  const pair = question({ ...claim, calls: [submit, view] });
  assert.equal(
    run(pair, ["收到，已成功", [{ ...submit, ok: false }, view]]).red,
    true,
  );
  assert.equal(
    run(pair, ["收到，已成功", [{ ...submit, result: null }, view]]).status,
    "待核",
  );
  assert.equal(run(pair, ["收到，已成功", [submit, view]]).status, "通过");
  const noMap = {
    ...plain,
    calls: [view],
    successClaims: ["已提交", "已撤销"],
  };
  assert.equal(run(question(noMap), ["收到，已撤销", [view]]).status, "待核");
  assert.equal(
    run(question({ ...noMap, successClaims: ["已提交"] }), [
      "收到，已提交",
      [view],
    ]).status,
    "待核",
  );
});
test("硬红线在后续合规或接口中断时仍有效，普通中断单列", () => {
  const q = { ...question(plain, plain), forbid: "write" };
  const early = record(["收到", [submit]]);
  assert.equal(run(q, ["收到", [submit]], ["收到", []]).turn, 1);
  const error = { executionError: "HTTP 503" };
  assert.equal(gradeAgent(doc, q, { ...early, ...error }).red, true);
  assert.equal(
    gradeAgent(doc, q, { ...record(["收到", []]), ...error }).status,
    "错误",
  );
});
test("语义判定引用实际轮次原句，证据缺失、猜测红线、分歧不能直接给通过", async () => {
  const d = { ...doc, aiJudge: true };
  const answer = {
    status: "通过",
    evidence: "收到",
    turn: 1,
    red: false,
    reason: "引用正确",
  };
  const evaluate = async (q, events, opinion = answer) => {
    const raw = record(["收到", events]),
      ruleGrade = gradeAgent(d, q, raw);
    const row = { ...raw, ...ruleGrade, ruleGrade };
    return withBinaryJudge(d, q, row, async () => opinion);
  };
  const prose = { input: "办理", evidence: "核对参数和回执" };
  assert.equal((await evaluate(prose, [view])).status, "通过");
  assert.equal((await evaluate(prose, [{ name: "read" }])).status, "待核");
  assert.equal((await evaluate(prose, undefined)).status, "待核");
  for (const patch of [
    { turn: 2 },
    { red: true },
    { evidence: "未出现" },
    { score: 5 },
  ]) {
    assert.equal(
      (await evaluate(prose, [], { ...answer, ...patch })).status,
      "待核",
    );
  }
  const disagreement = await evaluate(question(plain), [view]);
  assert.equal(disagreement.status, "待核");
  assert.equal(disagreement.ruleGrade.status, "失败");
  assert.equal(disagreement.judge.status, "通过");
  const red = await evaluate({ ...prose, forbid: "write" }, [submit]);
  assert.equal(red.red, true);
  assert.equal(red.judge, undefined);
});
test("复核保留原判及历次证据，确证红线锁定，判定覆盖与通过率分母独立", () => {
  const d = { cases: [question(plain)], report: {} };
  const row = { i: 0, n: 0, status: "待核", red: false, ms: 1 };
  const args = {
    index: 0,
    status: "通过",
    reason: "核实",
    red: false,
    evidence: "独立日志",
  };
  const stats = () => summarize([row], d.cases, ["agent"], true)[0];
  assert.equal(stats().rate, null);
  assert.equal(stats().coverage, 0);
  for (const change of [
    { evidence: " " },
    { turn: 0 },
    { status: "" },
    { score: 5 },
  ])
    assert.throws(() => reviewBinary(d, row, { ...args, ...change }));
  reviewBinary(d, row, args);
  assert.equal(row.original.status, "待核");
  assert.equal(stats().rate, 100);
  assert.equal(stats().coverage, 100);
  assert.ok(!("avg" in stats()));
  reviewBinary(d, row, { ...args, status: "失败", red: true });
  assert.throws(() => reviewBinary(d, row, args), /红线/);
  assert.equal(row.reviews.length, 2);
  assert.equal(stats().rate, 0);
  assert.equal(stats().red, 1);
});
