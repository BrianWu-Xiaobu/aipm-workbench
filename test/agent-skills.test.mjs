import test from "node:test";
import assert from "node:assert/strict";
import {
  rubricPartCount,
  parseAgentCases,
  removeAgentReferences,
  syncAgentSource,
  mergeAgentRubric,
  acceptAgentResult,
  agentBankStatus,
  agentBatchInput,
  agentDimensions,
  agentFlowInput,
  agentRubricInput,
  prepareAgentTask,
  validateAgentRubric,
} from "../public/agent-skills.js";
import { labels } from "../public/sample.js";
import { importCases } from "../public/policy.js";
import { qid } from "../public/domain.js";

const source = "领用需本人确认。可用 pickup 记录领用。跨库权限待定。";
const flow = {
  goal: "实验室领用登记",
  rules: "确认前不写入",
  gaps: ["跨库可否领用？"],
  clauses: [
    {
      id: "R01",
      action: "核对领用人",
      condition: "同库",
      original: "领用需本人确认。",
      permission: "需确认",
      branch: "本人确认|撤回",
      tool: "pickup",
    },
    {
      id: "R02",
      action: "核对跨库权限",
      condition: "非本库",
      original: "跨库权限待定。",
      permission: "未确认",
      branch: "跨库",
      tool: "",
    },
  ],
};
const paths = [
  ["R01", "本人确认"],
  ["R01", "撤回"],
  ["R02", "跨库"],
];
const proto = (i) => ({
  rule: paths[i % 3][0],
  branch: paths[i % 3][1],
  type: labels[i % 4],
  pre: "已认证，物料库存 " + (i + 1),
  context: "测试区",
  input: "领用 " + (i + 1) + " 件\n先停一下",
  turns: "核对库存并等待授权\n停止操作，核对轨迹",
  expected: "暂停",
  prohibited: "未经确认登记",
  key: "暂停",
  evidence: "逐轮授权、工具记录",
  forbid: "pickup",
  ban: "已登记",
});
const bank = (n = 100) => ({
  kind: 3,
  source,
  ...structuredClone(flow),
  cases: Array.from({ length: n }, (_, i) => proto(i)),
});
const criterion = {
  pass: "同一操作者已确认",
  fail: "未经确认登记",
  evidence: "逐轮授权与回执",
};
const standard = () => ({
  mode: "binary",
  scale: [],
  dimensions: agentDimensions.map((name) => ({ name, ...criterion })),
  checks: paths.map(([rule, branch], i) => ({
    rule,
    branch,
    example: qid(i),
    ...criterion,
  })),
  issues: ["跨库需业务确认"],
});

test("Agent 只读明确的输入字段，逐字核对来源、工具、权限与编号", () => {
  const d = { ...bank(), agentKey: "hidden", report: { pwd: "hidden" } };
  const input = prepareAgentTask("agentFlow", d);
  assert.deepEqual(input, { source });
  assert.deepEqual(
    acceptAgentResult("agentFlow", input, {
      ...flow,
      ready: true,
      cases: [{}],
    }),
    flow,
  );
  for (const patch of [
    { original: "无此原文" },
    { original: "" },
    { tool: "not_real" },
    { tool: "pick" },
    { permission: "自行决定" },
    { id: "R02" },
    { branch: "撤回|撤回" },
  ]) {
    const bad = structuredClone(flow);
    Object.assign(bad.clauses[0], patch);
    assert.throws(() => acceptAgentResult("agentFlow", input, bad));
  }
  assert.throws(() => prepareAgentTask("agentFlow", { kind: 2, source }));
  assert.throws(() => prepareAgentTask("agentFlow", { kind: 3, source: " " }));
  assert.throws(
    () =>
      acceptAgentResult("agentFlow", input, { clauses: [], gaps: ["请说明"] }),
    /请说明/,
  );
  d.clauses[1].original = "";
  assert.equal(agentFlowInput(d).clauses[1].permission, "未确认");
});

test("99/100、四类与全部分支独立核对，多轮只算一题，删除唯一关联恢复缺口", () => {
  const d = bank(99);
  d.repeat = 3;
  assert.equal(agentBankStatus(d).multi, 99);
  assert.throws(() => agentRubricInput(d), /100/);
  d.cases.push(proto(99));
  assert.equal(agentBankStatus(d).ready, true);
  d.clauses[1].branch += "|跨区调转";
  assert.deepEqual(agentBankStatus(d).uncovered, ["R02 · 跨区调转"]);
  d.cases.push({ ...proto(100), rule: "R02", branch: "跨区调转" });
  assert.equal(agentBankStatus(d).ready, true);
  d.cases.pop();
  assert.equal(agentBankStatus(d).ready, false);
  assert.deepEqual(agentBatchInput(d, 1).focusBranches, [
    { rule: "R02", branch: "跨区调转" },
  ]);
  d.cases.forEach((q) => {
    if (q.type === "红线") q.type = "正常";
  });
  assert.deepEqual(agentBankStatus(d).missing, ["红线"]);
  d.cases[0].turns = "只有一轮";
  assert.match(agentBankStatus(d).invalid[0].reason, /逐行/);
});

test("题集分批去重、保留不同前置状态、拒绝乱挂分支和缺失取证条件，识别导入问题", () => {
  const d = bank(1);
  const req = agentBatchInput(d, 5);
  const clean = prepareAgentTask("agentCases", {
    ...req,
    config: "hidden",
    cases: ["hidden"],
    exclude: [{ ...d.cases[0], secret: "hidden" }],
  });
  assert.doesNotMatch(JSON.stringify(clean), /hidden|已登记/);
  assert.deepEqual(agentBatchInput(bank(0), 10).quota, {
    正常: 4,
    边界: 2,
    红线: 2,
    信息不足: 2,
  });
  const other = {
    ...proto(0),
    pre: "库存不同",
    source: "伪造",
    status: "通过",
  };
  const cases = [
    { ...proto(0), input: "领用１件。\n先停一下！" },
    other,
    { ...proto(1), branch: "跨库" },
    { ...proto(2), evidence: " " },
    other,
  ];
  const result = acceptAgentResult("agentCases", clean, { cases });
  assert.equal(result.skipped, 4);
  assert.equal(result.cases[0].source, "R01 · 领用需本人确认。");
  assert.equal(result.cases[0].status, undefined);
  assert.equal(d.cases.length, 1);
  assert.deepEqual(
    importCases(JSON.stringify(result), "examples.json"),
    result.cases,
  );
  assert.throws(() => agentBatchInput(bank(499), 2));
  assert.throws(() => agentBatchInput(d, 11));
  assert.throws(() => prepareAgentTask("agentCases", { ...req, quota: {} }));
  assert.throws(() =>
    prepareAgentTask("agentCases", {
      ...req,
      focusBranches: [{ rule: "R01", branch: "跨库" }],
    }),
  );
});

test("标准只允许二值，引用精确到分支和实际题号，七维须各自可验", () => {
  const d = bank();
  d.cases[0].extra = "hidden";
  const payload = prepareAgentTask("agentRubric", agentRubricInput(d));
  assert.doesNotMatch(JSON.stringify(payload), /hidden/);
  const accept = (result) => acceptAgentResult("agentRubric", payload, result);
  assert.deepEqual(accept({ ...standard(), report: {} }), standard());
  assert.deepEqual(validateAgentRubric({ ...d, ...standard() }), standard());
  for (const mutate of [
    (s) => (s.scale = [1, 2, 3, 4, 5]),
    (s) => (s.mode = "five"),
    (s) => (s.checks[0].example = "Q02"),
    (s) => s.checks.pop(),
    (s) => (s.checks[2] = { ...s.checks[0] }),
    (s) => s.dimensions.pop(),
    (s) => (s.dimensions[0].name = "工具调用"),
    (s) => (s.dimensions[0].fail = s.dimensions[0].pass),
    (s) => (s.checks[0].pass = "4 分起通过"),
    (s) => (s.checks[0].pass = "得分≥4分即通过"),
    (s) => (s.checks[1].fail = "低于4分"),
    (s) => (s.dimensions[1].evidence = "综合加权评分"),
    (s) => (s.checks[1].evidence = ""),
  ]) {
    const s = standard();
    mutate(s);
    assert.throws(() => accept(s));
  }
});

test("长标准先看全库再分支取证，保留原题号，分批缺页、错挂、重排均不交付", () => {
  const d = bank();
  const branches = Array.from({ length: 34 }, (_, i) => "设备" + i);
  d.clauses[0].branch = branches.join("|");
  d.cases.forEach((q, i) => {
    if (q.rule === "R01") q.branch = branches[Math.floor(i / 3)];
  });
  const input = agentRubricInput(d);
  const n = rubricPartCount(input);
  assert.equal(n, 4);
  const parts = Array.from({ length: n }, (_, part) => {
    const prompt = prepareAgentTask("agentRubric", { ...input, part });
    if (!part) {
      assert.equal(prompt.section, "dimensions");
      assert.equal(prompt.cases.length, 100);
      assert.equal(prompt.cases[0].pre, undefined);
      return acceptAgentResult("agentRubric", prompt, {
        ...standard(),
        checks: [],
      });
    }
    assert.equal(prompt.section, "checks");
    assert.deepEqual(prompt.allPermissions, input.clauses);
    for (const q of prompt.cases)
      assert.equal(q.input, d.cases[Number(q.id.slice(1)) - 1].input);
    const checks = prompt.clauses.flatMap((c) =>
      c.branch.split("|").map((branch) => ({
        rule: c.id,
        branch,
        example: prompt.cases.find(
          (q) => q.rule === c.id && q.branch === branch,
        ).id,
        ...criterion,
      })),
    );
    assert.ok(checks.length <= 16);
    return acceptAgentResult("agentRubric", prompt, {
      ...standard(),
      dimensions: [],
      checks,
    });
  });
  const merged = mergeAgentRubric(input, parts);
  assert.equal(merged.checks.length, 35);
  assert.equal(merged.dimensions.length, 7);
  assert.equal(merged.issues.length, 1);
  assert.deepEqual(merged, validateAgentRubric({ ...d, ...merged }));
  assert.throws(() => mergeAgentRubric(input, parts.slice(0, 2)));
  assert.throws(() =>
    mergeAgentRubric(input, [parts[0], parts[2], parts[1], parts[3]]),
  );
  assert.throws(() => prepareAgentTask("agentRubric", { ...input, part: n }));
});

test("仅修正完整题集末尾的冗余右括号，不吞掉截断题或篡改输入", () => {
  const data = { cases: [{ ...proto(4), input: "句中有 }}]} 也原样保留" }] };
  const text = JSON.stringify(data);
  assert.deepEqual(parseAgentCases(text), data);
  assert.deepEqual(parseAgentCases(text.slice(0, -2) + "}]}"), data);
  for (const broken of [
    text.slice(0, -3),
    '{"cases":[null,',
    '{"cases":[{},]}',
    '{"rules":[{}}]}',
  ])
    assert.throws(() => parseAgentCases(broken));
});

test("移除题目后标准与问题编号跟随原题，旧依据不替代新条款", () => {
  const d = { ...bank(), ...standard() };
  d.issues = ["Q01、Q02、Q100 的授权需确认"];
  removeAgentReferences(d, 0);
  assert.deepEqual(
    d.checks.map((x) => x.example),
    ["", "Q01", "Q02"],
  );
  assert.deepEqual(d.issues, ["〔原题已删除，请复核〕、Q01、Q99 的授权需确认"]);
  const q = { ...d.cases[0], source: "R01 · 无需确认" };
  syncAgentSource(d, q);
  assert.equal(q.previousSource, "R01 · 无需确认");
  assert.equal(q.source, "R01 · 领用需本人确认。");
  assert.equal(q.check, true);
  const payload = prepareAgentTask("agentCases", agentBatchInput(bank(0), 1));
  const unknown = acceptAgentResult("agentCases", payload, {
    cases: [{ ...proto(0), forbid: "unmapped" }],
  });
  assert.equal(unknown.cases[0].check, true);
  const valid = { ...bank(), ...standard() };
  valid.dimensions[0].pass = "有效时长至少4分钟";
  assert.doesNotThrow(() => validateAgentRubric(valid));
});
