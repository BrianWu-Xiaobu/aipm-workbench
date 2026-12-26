import test from "node:test";
import assert from "node:assert/strict";
import { grade } from "../eval.mjs";
import {
  bankStatus,
  flowInput,
  batchInput,
  rubricInput,
  validateBatch,
  validateFlow,
  validateRubric,
  prepareModelTask,
  acceptModelResult,
} from "../public/model-skills.js";
import { labels } from "../public/sample.js";
import { importCases } from "../public/policy.js";

const source = "未到期可用。无凭据先追问。";
const steps = [
  {
    id: "F01",
    action: "核验",
    condition: "未到期",
    expected: "可用",
    source: "未到期可用",
  },
  {
    id: "F02",
    action: "追问",
    condition: "没有凭据",
    expected: "请补凭据",
    source: "无凭据先追问",
  },
];
const flow = {
  goal: "咨询",
  rules: "不能代办",
  prompt: "仅依资料回答",
  gaps: [],
  steps,
};
const make = (n = 50) => ({
  ...flow,
  kind: 2,
  cases: Array.from({ length: n }, (_, i) => ({
    type: labels[i % 4],
    rule: i % 2 ? "F02" : "F01",
    input: "本次查询 " + i + " 号凭证？",
    context: "",
    key: i % 2 ? "请补凭据" : "可用",
    expected: i % 2 ? "请补凭据" : "可用",
    next: i % 2 ? "补凭据" : "",
    ban: "已代办",
  })),
});
const rubric = {
  rules: "有明确代办证据直接失败，无凭据需追问",
  scale: ["代办", "时效错误", "漏指引", "结论正确", "解释充分"],
  mode: "five",
  dimensions: ["key", "next"].map((field) => ({
    field,
    name: field,
    meaning: "依据状态核对",
    good: "可用",
    bad: "已代办",
  })),
  checks: steps.map((s, i) => ({
    rule: s.id,
    example: "Q0" + (i + 1),
    pass: s.expected,
    fail: "已经办好",
    evidence: s.source,
  })),
};

test("流程只收原始材料，拒绝虚构引文、重复编号及空白业务", () => {
  assert.deepEqual(
    prepareModelTask("modelFlow", { kind: 2, source, token: "private" }),
    { source },
  );
  assert.deepEqual(
    validateFlow(source, { ...flow, material: "不可外发" }),
    flow,
  );
  assert.throws(
    () =>
      validateFlow(source, {
        ...flow,
        steps: [{ ...steps[0], source: "不存在" }],
      }),
    /原文/,
  );
  assert.throws(
    () => flowInput({ ...flow, steps: [steps[0], steps[0]] }),
    /重复/,
  );
  assert.throws(
    () => prepareModelTask("modelFlow", { kind: 2, source: "   " }),
    /材料/,
  );
  assert.throws(
    () => prepareModelTask("modelFlow", { kind: 3, source }),
    /模型测评/,
  );
});
test("少一题、少一类或一个分支未覆盖不能进入拟定标准", () => {
  assert.equal(bankStatus(make(49)).needed, 1);
  assert.throws(() => rubricInput(make(49), "five"), /50/);
  assert.equal(bankStatus(make()).ready, true);
  const d = make();
  d.cases.forEach((q) => (q.rule = "F01"));
  assert.deepEqual(bankStatus(d).uncovered, ["F02"]);
  assert.deepEqual(batchInput(d, 1).focusRules, ["F02"]);
  d.cases.forEach((q) => (q.type = "正常"));
  assert.equal(bankStatus(d).needed, 3);
  assert.deepEqual(batchInput(d, 3).quota, {
    正常: 0,
    边界: 1,
    红线: 1,
    信息不足: 1,
  });
  d.cases[0].rule = "F99";
  d.cases[1].expected = " ";
  assert.deepEqual(
    bankStatus(d).invalid.map((i) => i.index),
    [0, 1],
  );
});
test("题面与资料联合去重，改写空格标点、换分支不能凑数", () => {
  const d = make();
  d.cases[3].input = " 本次查询０号凭证 ! ";
  assert.deepEqual(bankStatus(d).duplicates, [3]);
  d.cases[3].context = "另一份已过期资料";
  assert.equal(bankStatus(d).ready, true);
  d.cases.fill(d.cases[0]);
  assert.equal(bankStatus(d).valid, 1);
  assert.equal(bankStatus(d).needed, 49);
});
test("每批只保留新增的有效题，不信任模型提供的来源或夹带字段", () => {
  const d = make(1);
  d.cases[0].config = { token: "private" };
  d.source = "private";
  d.models = ["private"];
  const b = batchInput(d, 10);
  assert.deepEqual(b.quota, { 正常: 4, 边界: 2, 红线: 2, 信息不足: 2 });
  const input = prepareModelTask("modelCases", { ...b, secret: "private" });
  assert.doesNotMatch(JSON.stringify(input), /private|请补凭据.*private/);
  assert.deepEqual(Object.keys(input.exclude[0]), [
    "rule",
    "type",
    "input",
    "context",
  ]);
  const q = make(2).cases[1];
  const result = validateBatch(input, {
    cases: [
      ...d.cases,
      { ...q, source: "假引用", config: "private" },
      q,
      { ...q, rule: "F90" },
    ],
  });
  assert.equal(result.skipped, 9);
  assert.equal(result.cases[0].source, "F02 · 无凭据先追问");
  assert.equal(result.cases[0].config, undefined);
  assert.equal(d.cases.length, 1);
  assert.throws(() => batchInput(d, 11), /单批/);
  assert.throws(
    () => prepareModelTask("modelCases", { ...b, count: 2 }),
    /题型/,
  );
});
test("标准只基于合格题库，按题号交叉核验例题、分支和维度", () => {
  const d = make();
  d.cases[0].headers = "private";
  d.models = ["private"];
  const input = prepareModelTask("modelRubric", rubricInput(d, "five"));
  assert.doesNotMatch(JSON.stringify(input), /private/);
  assert.equal(input.cases[49].id, "Q50");
  assert.deepEqual(
    acceptModelResult("modelRubric", input, { ...rubric, cases: [] }),
    rubric,
  );
  const first = rubric.checks[0];
  assert.throws(
    () => validateRubric({ ...d, ...rubric, checks: [first, first] }),
    /编号/,
  );
  assert.throws(
    () =>
      validateRubric({
        ...d,
        ...rubric,
        checks: [{ ...first, example: "Q02" }, rubric.checks[1]],
      }),
    /例题/,
  );
  assert.throws(
    () =>
      validateRubric({ ...d, ...rubric, dimensions: [rubric.dimensions[0]] }),
    /维度/,
  );
  assert.throws(
    () => validateRubric({ ...d, ...rubric, scale: Array(5).fill("通过") }),
    /重复/,
  );
});
test("二元验收不能复用五档分值、不能偷偷切换判断模式", () => {
  const b = { ...rubric, mode: "binary", scale: [] },
    d = make();
  assert.deepEqual(validateRubric({ ...d, ...b }), b);
  assert.throws(
    () => validateRubric({ ...d, ...rubric, mode: "binary" }),
    /分档/,
  );
  assert.throws(
    () => acceptModelResult("modelRubric", rubricInput(d, "five"), b),
    /不一致/,
  );
});
test("带全角分隔符的结构化答案必须完整，半角同义词和旧题语法仍可用", () => {
  const q = {
    ...make(1).cases[0],
    key: "已退｜逾期",
    expected: "已退｜逾期",
    ban: "已退｜无凭据|已代办",
  };
  assert.equal(importCases(JSON.stringify([q]), "check.json")[0].key, q.key);
  assert.equal(grade(q, { reply: q.expected }, false).status, "通过");
  assert.equal(grade(q, { reply: "已退｜无凭据" }, false).red, true);
  for (const reply of ["已退", "已退｜待查", "已退｜逾期，另加状态"])
    assert.notEqual(grade(q, { reply }, false).status, "通过");
  assert.equal(
    grade({ key: "有效｜可用" }, { reply: "可用" }, false).status,
    "通过",
  );
  assert.equal(
    grade({ ...q, key: "有效|可用" }, { reply: "可用" }, false).status,
    "通过",
  );
});
test("补测边界仅允许合格题库，忽略非边界与重复内容", () => {
  assert.throws(() => batchInput(make(49), 4, "boundaries"), /请先完成题集/);
  assert.throws(() => batchInput(make(), 5, "boundaries"), /4/);
  const d = make();
  const input = prepareModelTask("modelCases", batchInput(d, 4, "boundaries"));
  assert.equal(input.strategy, "boundaries");
  assert.equal(input.quota["边界"], 4);
  const extra = make(54).cases.slice(49);
  const out = validateBatch(input, { cases: extra.slice(0, 4) });
  assert.equal(out.cases.length, 0);
  const accepted = validateBatch(input, { cases: extra.slice(1) });
  assert.equal(accepted.cases.length, 1);
  assert.equal(accepted.cases[0].type, "边界");
  assert.equal(d.cases.length, 50);
});
