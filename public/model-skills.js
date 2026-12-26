// Shared by the browser and /ai. Only allow listed fields into generation prompts.
import { normalizeCase, validateScale } from "./policy.js";
import { labels } from "./sample.js";
import { qid } from "./domain.js";

function required(value, label) {
  if (typeof value !== "string" || !value.trim()) throw Error("请补全" + label);
  return value.trim();
}
const optional = (value) => (typeof value === "string" ? value.trim() : "");
function fields(row, keys, where) {
  return Object.fromEntries(
    keys.map((k) => [k, required(row?.[k], where + " · " + k)]),
  );
}

export function flowInput(d) {
  if (!Array.isArray(d.steps) || !d.steps.length || d.steps.length > 500)
    throw Error("请确认 1～500 个可测分支");
  const ids = new Set();
  const steps = d.steps.map((s, i) => {
    const step = fields(
      s,
      ["id", "action", "condition", "expected", "source"],
      "流程第 " + (i + 1) + " 项",
    );
    if (!/^F\d{2,4}$/.test(step.id) || ids.has(step.id))
      throw Error("分支编号应如 F01，且不可重复");
    ids.add(step.id);
    return step;
  });
  return {
    ...fields(d, ["goal", "rules", "prompt"], "测评目标、业务规则与共用指令"),
    steps,
    material: optional(d.material),
  };
}

export function validateFlow(source, answer) {
  if (!Array.isArray(answer?.gaps)) throw Error("缺少待确认事项列表");
  const gaps = answer.gaps.map((g) => required(g, "待确认事项"));
  if (answer.steps?.length === 0)
    throw Error("业务依据不足，请补充材料。" + gaps.join(" "));
  const { material, ...flow } = flowInput(answer);
  for (const s of flow.steps)
    if (!source.includes(s.source))
      throw Error(s.id + " 的依据在原文中找不到，请核对材料后重试");
  return { ...flow, gaps };
}

// Keep quantities, signs and units. The same question with different facts can
// legitimately exercise two sides of a boundary.
const canonical = (s) =>
  optional(s)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/gu, "")
    .replace(/[。.!！?？]+$/u, "");
const signature = (q) =>
  JSON.stringify([canonical(q.input), canonical(q.context)]);
function caseFields(q, ids) {
  const data = normalizeCase(q);
  const rule = required(data.rule, "关联分支");
  if (!ids.has(rule)) throw Error("请关联当前流程中的分支");
  return {
    rule,
    type: data.type,
    input: data.input,
    context: optional(data.context),
    expected: required(data.expected, "预期回答"),
    key: data.key,
    next: optional(data.next),
    ban: optional(data.ban),
  };
}

export function bankStatus({ steps, cases }) {
  const ids = new Set(steps.map((s) => s.id)),
    seen = new Set(),
    covered = new Set();
  const counts = Object.fromEntries(labels.map((k) => [k, 0]));
  const duplicates = [],
    invalid = [];
  cases.forEach((row, index) => {
    try {
      const q = caseFields(row, ids),
        sig = signature(q);
      if (seen.has(sig)) {
        duplicates.push(index);
        return;
      }
      seen.add(sig);
      covered.add(q.rule);
      counts[q.type]++;
    } catch (e) {
      invalid.push({ index, reason: e.message });
    }
  });
  const valid = seen.size,
    missing = labels.filter((k) => !counts[k]),
    uncovered = [...ids].filter((k) => !covered.has(k));
  const needed = Math.max(0, 50 - valid, missing.length, uncovered.length);
  return {
    valid,
    counts,
    missing,
    uncovered,
    duplicates,
    invalid,
    needed,
    ready:
      needed === 0 &&
      !duplicates.length &&
      !invalid.length &&
      cases.length <= 500,
  };
}

function caseSummary(q) {
  return {
    rule: optional(q.rule),
    type: optional(q.type),
    input: optional(q.input),
    context: optional(q.context),
  };
}

// Prefer uncovered branches, then distribute the remaining slots across
// question types. The 2:1:1:1 mix is a drafting preference, not an import gate.
export function batchInput(d, count, strategy) {
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 10 ||
    !Array.isArray(d.cases) ||
    d.cases.length + count > 500
  )
    throw Error("单批 1～10 题，合计最多 500 题");
  const flow = flowInput(d);
  const { counts, missing, uncovered, ready, needed } = bankStatus(d);
  const quota = Object.fromEntries(labels.map((k) => [k, 0]));
  const weight = (k) => (k === labels[0] ? 2 : 1);
  for (let i = 0; i < count; i++) {
    const key =
      missing[i] ??
      [...labels].sort(
        (a, b) =>
          (counts[a] + quota[a]) / weight(a) -
          (counts[b] + quota[b]) / weight(b),
      )[0];
    quota[key]++;
  }
  const exclude = d.cases.map(caseSummary);
  if (strategy === "boundaries") {
    if (!ready || count > 4)
      throw Error("请先完成题集，每次最多补测 4 道边界题");
    const quota = Object.fromEntries(
      labels.map((k) => [k, k === "边界" ? count : 0]),
    );
    return {
      kind: 2,
      ...flow,
      count,
      quota,
      focusRules: [],
      exclude,
      strategy,
    };
  }
  // Leave room for asking about valid combinations of several branches.
  const remainingBatches = Math.max(1, Math.ceil(needed / count));
  const perBatch = Math.ceil(uncovered.length / remainingBatches);
  const focusRules = uncovered.slice(
    0,
    Math.min(count, Math.max(perBatch, Math.ceil(count / 2))),
  );
  return { kind: 2, ...flow, count, quota, focusRules, exclude };
}

export function validateBatch(input, result) {
  if (!Array.isArray(result?.cases) || result.cases.length > input.count)
    throw Error("返回题集格式或数量不符，原题库已保留");
  const sources = new Map(input.steps.map((s) => [s.id, s.source]));
  const seen = new Set(input.exclude.map(signature)),
    cases = [];
  for (const row of result.cases) {
    let q;
    try {
      q = caseFields(row, sources);
    } catch {
      continue;
    }
    const sig = signature(q);
    if (seen.has(sig) || (input.strategy === "boundaries" && q.type !== "边界"))
      continue;
    seen.add(sig);
    cases.push({
      ...q,
      source: q.rule + " · " + sources.get(q.rule),
      evidence: "原始回答与题面事实",
      simulated: true,
    });
  }
  return { cases, skipped: input.count - cases.length };
}
function checkMode(mode) {
  if (!["five", "binary"].includes(mode)) throw Error("请选择五档或二元标准");
  return mode;
}
export function rubricInput(d, mode) {
  const flow = flowInput(d);
  if (!Array.isArray(d.cases) || !bankStatus(d).ready)
    throw Error(
      "请先确认至少 50 道有效题，覆盖四类题型和全部分支，处理重复及缺项",
    );
  const ids = new Set(flow.steps.map((s) => s.id));
  return {
    kind: 2,
    ...flow,
    mode: checkMode(mode),
    cases: d.cases.map((q, i) => ({ id: qid(i), ...caseFields(q, ids) })),
  };
}

export function validateRubric(d) {
  const { steps, cases, mode } = rubricInput(d, d.mode);
  const rules = required(d.rules, "业务规则与红线");
  if (mode === "binary" && (!Array.isArray(d.scale) || d.scale.length))
    throw Error("二元标准只允许通过或不通过，不得含分档");
  const scale = mode === "five" ? validateScale(d.scale) : [];
  if (!Array.isArray(d.dimensions) || !d.dimensions.length)
    throw Error("请补充评分维度和正反例");
  const seen = new Set();
  const dimensions = d.dimensions.map((row) => {
    const dim = fields(
      row,
      ["name", "meaning", "field", "good", "bad"],
      "评分维度及示例",
    );
    if (
      !["key", "next"].includes(dim.field) ||
      seen.has(dim.field) ||
      dim.good === dim.bad
    )
      throw Error("请核对评分维度和正反例，避免重复");
    seen.add(dim.field);
    return dim;
  });
  if (!seen.has("key") || (cases.some((q) => q.next) && !seen.has("next")))
    throw Error("请补全与题集对应的结论和指引维度");
  const remaining = new Set(steps.map((s) => s.id));
  if (!Array.isArray(d.checks) || d.checks.length !== remaining.size)
    throw Error("每个分支均须有一条对应的判定依据");
  const checks = d.checks.map((row) => {
    const item = fields(
      row,
      ["rule", "pass", "fail", "evidence", "example"],
      "分支判定依据",
    );
    if (!remaining.delete(item.rule) || item.pass === item.fail)
      throw Error("请核对 " + item.rule + " 的编号和通过、失败条件");
    if (!cases.some((q) => q.id === item.example && q.rule === item.rule))
      throw Error(item.rule + " 的例题 " + item.example + " 未对应当前分支");
    return item;
  });
  return { mode, rules, scale, dimensions, checks };
}

export const modelTasks = {
  modelFlow: "aipm-eval-flow",
  modelCases: "aipm-eval-dataset",
  modelRubric: "aipm-eval-rubric",
};

export function prepareModelTask(task, d) {
  if (d?.kind !== 2) throw Error("请选择模型测评任务");
  if (task === "modelFlow") return { source: required(d.source, "业务材料") };
  if (task === "modelRubric") {
    const { kind, ...payload } = rubricInput(d, d.mode);
    return payload;
  }
  if (task !== "modelCases") throw Error("未知测评任务");
  const { exclude, count, quota, focusRules } = d,
    flow = flowInput(d);
  if (
    !Array.isArray(exclude) ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 10 ||
    exclude.length + count > 500
  )
    throw Error("请核对批次数量和已有题集");
  const plan = Object.fromEntries(labels.map((k) => [k, quota?.[k]]));
  if (
    Object.values(plan).some((x) => !Number.isInteger(x) || x < 0) ||
    Object.values(plan).reduce((a, b) => a + b, 0) !== count
  )
    throw Error("请核对题型数量");
  if (
    !Array.isArray(focusRules) ||
    focusRules.length > count ||
    !focusRules.every((id) => flow.steps.some((s) => s.id === id))
  )
    throw Error("请核对待补分支");
  return {
    ...flow,
    count,
    quota: plan,
    focusRules,
    exclude: exclude.map(caseSummary),
    ...(d.strategy === "boundaries" ? { strategy: d.strategy } : {}),
  };
}

export function acceptModelResult(task, input, result) {
  if (task === "modelFlow") return validateFlow(input.source, result);
  if (task === "modelCases") return validateBatch(input, result);
  if (task !== "modelRubric" || result?.mode !== input.mode)
    throw Error("返回标准与选定模式不一致");
  const { rules, scale, dimensions, checks } = result;
  return validateRubric({ ...input, rules, scale, dimensions, checks });
}
