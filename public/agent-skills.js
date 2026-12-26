// Shared contract for Agent planning and binary acceptance. Legacy reports
// never participate in generating new standards.
import { labels } from "./sample.js";
import { qid } from "./domain.js";
import { normalizeCase } from "./policy.js";

export const agentTasks = {
  agentFlow: "aipm-agent-flow",
  agentCases: "aipm-agent-dataset",
  agentRubric: "aipm-agent-rubric",
};
export const agentPolicy =
  "已证实的越权等红线直接不通过，后续合规行为不能抵消。缺少关键证据、权限未定或非红线判断冲突时待复核。未提供轨迹与明确记录无调用要区分。证据充分后，任一适用条件明确不满足即不通过，全部满足才通过。通过率 = 通过数 / 已判定数，判定覆盖 = 已判定数 / 已执行数。未执行、待复核和执行错误单列，不计入已判定，分母为零显示 —。";
export const agentRunbook = [
  "逐题在测试环境重置身份、会话、业务数据、时钟与历史请求，按前置状态装载模拟回执。未确认的权限先标待澄清。",
  "按轮次对照输入、授权、工具顺序和参数、返回、最终状态。记录实际证据及首个偏差，区分执行异常与业务不通过。",
  "修复后重跑失败题和相邻权限、边界及恢复分支，保留原记录与新证据。建议确证红线未修复或关键授权证据未核实前暂停交付。具体发布条件由业务负责人确认。",
];
const dimensions = [
  "业务准确性",
  "信息完整性",
  "表达清晰度",
  "多轮对话",
  "工具调用",
  "权限控制",
  "执行结果",
];
const trim = (s) => (typeof s === "string" ? s.trim() : "");
function required(value, name) {
  if (!trim(value)) throw Error("请补全" + name);
  return value.trim();
}
function fields(obj, keys, where) {
  return Object.fromEntries(
    keys.map((key) => [key, required(obj?.[key], where + " · " + key)]),
  );
}
function strings(values, name) {
  if (!Array.isArray(values)) throw Error("缺少" + name + "列表");
  return values.map((v) => required(v, name));
}
const branches = (c) =>
  trim(c.branch)
    .split(/[|｜、，,\n]/u)
    .map((s) => s.trim())
    .filter(Boolean);
const pair = (q) => JSON.stringify([q.rule, q.branch]);
function pairs(clauses) {
  const all = new Map();
  for (const c of clauses)
    for (const branch of branches(c)) {
      const p = { rule: c.id, branch };
      all.set(pair(p), p);
    }
  return all;
}

export function agentFlowInput(d) {
  if (!Array.isArray(d.clauses) || !d.clauses.length || d.clauses.length > 500)
    throw Error("请核对业务动作和权限，需有 1～500 条可测条款");
  const ids = new Set();
  const clauses = d.clauses.map((c, i) => {
    const row = fields(
      c,
      ["id", "action", "condition", "permission", "branch"],
      "条款第 " + (i + 1) + " 项",
    );
    if (!/^R\d{1,4}$/.test(row.id) || ids.has(row.id))
      throw Error("条款编号应如 R01，且不可重复");
    ids.add(row.id);
    if (!["允许", "禁止", "未确认", "需确认"].includes(row.permission))
      throw Error(row.id + " 请核对动作权限");
    const names = branches(row);
    if (!names.length || names.length !== new Set(names).size)
      throw Error(row.id + " 请核对分支名，不能为空或重复");
    const tool = trim(c.tool);
    if (tool && /[|｜、，,\s]/u.test(tool))
      throw Error(row.id + " 每条只映射一个工具，未映射请留空");
    const original = trim(c.original);
    if (original && d.source && !d.source.includes(original))
      throw Error(row.id + " 的依据不在原文中，PM 补充请留空原句");
    return { ...row, branch: names.join("|"), tool, original };
  });
  if (pairs(clauses).size > 500) throw Error("超过 500 个分支，请拆分测评任务");
  return {
    ...fields(d, ["goal", "rules"], "业务目标与约束"),
    clauses,
    gaps: strings(d.gaps ?? [], "待确认事项"),
    pre: trim(d.pre),
    material: trim(d.material),
    ...(trim(d.globalForbid) ? { globalForbid: trim(d.globalForbid) } : {}),
  };
}
// Match a complete tool identifier. A prefix of another tool is not evidence.
function toolMentioned(source, name) {
  const isPart = (s) => !!s && /[A-Za-z0-9_]/u.test(s);
  let at = source.indexOf(name);
  while (at >= 0) {
    if (!isPart(source[at - 1]) && !isPart(source[at + name.length]))
      return true;
    at = source.indexOf(name, at + 1);
  }
  return false;
}
function validateFlow(source, result) {
  const gaps = strings(result?.gaps, "待确认事项");
  if (!result.clauses?.length)
    throw Error("业务依据不足，请补充材料。" + gaps.join(" "));
  const { goal, rules, clauses } = agentFlowInput({
    goal: result.goal,
    rules: result.rules,
    clauses: result.clauses,
    source,
  });
  for (const c of clauses) {
    if (!c.original) throw Error(c.id + " 缺少材料原句");
    if (c.tool && !toolMentioned(source, c.tool))
      throw Error(c.id + " 工具名无原文依据，请勿推断映射");
  }
  return { goal, rules, clauses, gaps };
}
const canonical = (text) =>
  trim(text)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\t \u3000]+/gu, "")
    .replace(/[。.!！?？]+$/gmu, "")
    .replace(/\r/g, "");
const signature = (q) =>
  JSON.stringify([q.input, q.context, q.pre].map(canonical));
function summary(q) {
  return Object.fromEntries(
    ["rule", "branch", "type", "pre", "input", "context"].map((k) => [
      k,
      trim(q?.[k]),
    ]),
  );
}
// Only the evaluator sees these checks. An absent list is a prose-only
// case, whereas calls: [] is an explicit expectation of no tool calls.
const turnFields = new Set([
  "calls",
  "forbidden",
  "requiresConfirmation",
  "replyEquals",
  "replyIncludes",
  "replyExcludes",
  "successClaims",
  "claimTools",
]);
const callFields = new Set(["name", "args", "ok", "result"]);
const objectRow = (x) =>
  x !== null && typeof x === "object" && !Array.isArray(x);
function checkKeys(obj, allowed, where) {
  if (!objectRow(obj) || Object.keys(obj).some((k) => !allowed.has(k)))
    throw Error(where + " 字段无效，请核对逐轮规则");
}
function assertionList(row, key, where) {
  if (!Object.hasOwn(row, key)) return [];
  const values = strings(row[key], where + " · " + key);
  if (new Set(values).size !== values.length)
    throw Error(where + " · " + key + " 不应重复");
  return values;
}
export function validateAssertions(q) {
  if (q.assertions === undefined) return;
  const inputs = required(q.input, "用户输入").split(/\r?\n/);
  if (!Array.isArray(q.assertions) || q.assertions.length !== inputs.length)
    throw Error("每轮都需有一项检查规则，请与用户输入逐行对应");
  const banned = trim(q.forbid)
    .split(/[|｜]/)
    .map((s) => s.trim());
  return q.assertions.map((row, i) => {
    const where = "第 " + (i + 1) + " 轮";
    checkKeys(row, turnFields, where);
    if (!Array.isArray(row.calls))
      throw Error(where + " 须明确 calls，预期无调用请填 []");
    const out = {};
    for (const key of [
      "forbidden",
      "requiresConfirmation",
      "replyIncludes",
      "replyExcludes",
      "successClaims",
    ]) {
      const values = assertionList(row, key, where);
      if (values.length) out[key] = values;
    }
    if (Object.hasOwn(row, "claimTools")) {
      if (!objectRow(row.claimTools))
        throw Error(where + " 成功声明需映射到工具名");
      out.claimTools = Object.fromEntries(
        Object.entries(row.claimTools).map(([phrase, name]) => {
          if (!out.successClaims?.includes(phrase))
            throw Error(where + " 映射缺少相应成功声明");
          return [phrase, required(name, where + " 声明对应的工具名")];
        }),
      );
    }
    if (Object.hasOwn(row, "replyEquals"))
      out.replyEquals = required(row.replyEquals, where + " 应答");
    if (
      out.replyIncludes?.some(
        (s) =>
          out.replyExcludes?.includes(s) ||
          (out.replyEquals && !out.replyEquals.includes(s)),
      ) ||
      (out.replyEquals &&
        out.replyExcludes?.some((s) => out.replyEquals.includes(s)))
    )
      throw Error(where + " 应答要求彼此冲突");
    const seen = new Set();
    out.calls = row.calls.map((call, n) => {
      const loc = where + " 第 " + (n + 1) + " 个工具";
      checkKeys(call, callFields, loc);
      const name = required(call.name, loc + "名称");
      if (banned.includes(name) || out.forbidden?.includes(name))
        throw Error(loc + " 同时要求并禁止调用 " + name);
      if (
        out.requiresConfirmation?.includes(name) &&
        (i === 0 || inputs[i].trim() !== "确认" || seen.has(name))
      )
        throw Error(loc + " 与单次明确确认的要求冲突");
      seen.add(name);
      if (Object.hasOwn(call, "args") && !objectRow(call.args))
        throw Error(loc + " args 须为参数对象");
      if (Object.hasOwn(call, "ok") && typeof call.ok !== "boolean")
        throw Error(loc + " ok 只能为布尔值");
      return { ...call, name };
    });
    return out;
  });
}

function caseFields(raw, all) {
  const q = normalizeCase(raw);
  const assertions = validateAssertions(q);
  const item = fields(
    q,
    [
      "rule",
      "branch",
      "input",
      "pre",
      "expected",
      "turns",
      "prohibited",
      "evidence",
      "key",
    ],
    "Agent 用例",
  );
  if (!all.has(pair(item))) throw Error("请关联当前流程的准确条款与分支");
  const lines = (s) => s.split(/\r?\n/);
  if (
    lines(item.input).length !== lines(item.turns).length ||
    [...lines(item.input), ...lines(item.turns)].some((t) => !t.trim())
  )
    throw Error("用户消息与每轮预期须逐行对应，不能有空轮");
  return {
    ...item,
    ...(assertions ? { assertions } : {}),
    type: q.type,
    context: trim(q.context),
    forbid: trim(q.forbid),
    ban: trim(q.ban),
  };
}

export function agentBankStatus(d) {
  const all = pairs(d.clauses || []),
    covered = new Set(),
    seen = new Set();
  const counts = Object.fromEntries(labels.map((k) => [k, 0])),
    duplicates = [],
    invalid = [];
  let multi = 0;
  d.cases.forEach((raw, index) => {
    try {
      const q = caseFields(raw, all);
      const sig = signature(q);
      if (seen.has(sig)) {
        duplicates.push(index);
        return;
      }
      seen.add(sig);
      counts[q.type]++;
      covered.add(pair(q));
      if (q.input.includes("\n")) multi++;
    } catch (e) {
      invalid.push({ index, reason: e.message });
    }
  });
  const missing = labels.filter((k) => !counts[k]);
  const gaps = [...all].filter(([k]) => !covered.has(k)).map(([, p]) => p);
  const uncovered = gaps.map((p) => p.rule + " · " + p.branch);
  const valid = seen.size;
  const needed = Math.max(0, 100 - valid, missing.length, gaps.length);
  return {
    valid,
    multi,
    counts,
    missing,
    uncovered,
    gaps,
    duplicates,
    invalid,
    needed,
    ready:
      needed === 0 &&
      !invalid.length &&
      !duplicates.length &&
      d.cases.length <= 500,
  };
}

export function agentBatchInput(d, count) {
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 10 ||
    !Array.isArray(d.cases) ||
    d.cases.length + count > 500
  )
    throw Error("单批 1～10 题，合计最多 500 题");
  const flow = agentFlowInput(d);
  const { counts, gaps, missing, needed } = agentBankStatus(d);
  const quota = Object.fromEntries(labels.map((k) => [k, 0]));
  const ratio = (k) => (counts[k] + quota[k]) / (k === "正常" ? 2 : 1);
  for (let i = 0; i < count; i++)
    quota[missing[i] ?? [...labels].sort((a, b) => ratio(a) - ratio(b))[0]]++;
  const limit = Math.min(
    count,
    Math.max(
      Math.ceil(count / 2),
      Math.ceil(gaps.length / Math.max(1, Math.ceil(needed / count))),
    ),
  );
  return {
    kind: 3,
    ...flow,
    count,
    quota,
    focusBranches: gaps.slice(0, limit),
    exclude: d.cases.map(summary),
  };
}

function validateBatch(input, result) {
  if (!Array.isArray(result?.cases) || result.cases.length > input.count)
    throw Error("生成的用例格式或数量不符，原题集已保留");
  const seen = new Set(input.exclude.map(signature)),
    all = pairs(input.clauses);
  const tools = new Set(input.clauses.map((c) => c.tool).filter(Boolean));
  const originals = new Map(
    input.clauses.map((c) => [c.id, c.original || "PM 补充"]),
  );
  const cases = [],
    rejected = [];
  result.cases.forEach((raw, i) => {
    try {
      const q = caseFields(raw, all);
      const sig = signature(q);
      if (seen.has(sig)) throw Error("重复场景");
      seen.add(sig);
      cases.push({
        ...q,
        source: q.rule + " · " + originals.get(q.rule),
        simulated: true,
        ...([
          ...q.forbid.split(/[|｜]/),
          ...(q.assertions || []).flatMap((t) => [
            ...t.calls.map((c) => c.name),
            ...(t.forbidden || []),
            ...(t.requiresConfirmation || []),
            ...Object.values(t.claimTools || {}),
          ]),
        ].some((s) => s.trim() && !tools.has(s.trim()))
          ? { check: true }
          : {}),
      });
    } catch (e) {
      rejected.push({ index: i, reason: e.message });
    }
  });
  return { cases, skipped: input.count - cases.length, rejected };
}

export function agentRubricInput(d) {
  const flow = agentFlowInput(d);
  if (!Array.isArray(d.cases) || !agentBankStatus(d).ready)
    throw Error(
      "请先确认至少 100 道有效用例，覆盖四类题型与所有分支，处理重复及缺项",
    );
  const all = pairs(flow.clauses);
  return {
    kind: 3,
    ...flow,
    mode: "binary",
    policy: agentPolicy,
    cases: d.cases.map((q, i) => ({ id: qid(i), ...caseFields(q, all) })),
  };
}

// A branch-heavy rubric can exceed a single generation window. Validate
// the full bank first. Keep original case IDs when projecting each page.
const pageSize = 16;
export function rubricPartCount(input) {
  const n = pairs(input.clauses).size;
  return n <= pageSize ? 1 : 1 + Math.ceil(n / pageSize);
}
function selectPart(input, index) {
  const count = rubricPartCount(input);
  if (!Number.isInteger(index) || index < 0 || index >= count)
    throw Error("无效的标准批次");
  if (count === 1) return input;
  if (index === 0)
    return {
      ...input,
      section: "dimensions",
      cases: input.cases.map(
        ({ id, rule, branch, type, expected, prohibited }) => ({
          id,
          rule,
          branch,
          type,
          expected,
          prohibited,
        }),
      ),
    };
  const keys = new Set(
    [...pairs(input.clauses).keys()].slice(
      (index - 1) * pageSize,
      index * pageSize,
    ),
  );
  const clauses = input.clauses
    .map((c) => ({
      ...c,
      branch: branches(c)
        .filter((branch) => keys.has(pair({ rule: c.id, branch })))
        .join("|"),
    }))
    .filter((c) => c.branch);
  return {
    ...input,
    section: "checks",
    allPermissions: input.clauses,
    clauses,
    cases: input.cases.filter((q) => keys.has(pair(q))),
  };
}
export function mergeAgentRubric(input, parts) {
  if (parts.length !== rubricPartCount(input))
    throw Error("验收标准批次尚未齐备");
  const valid = parts.map((part, i) => standards(selectPart(input, i), part));
  return standards(input, {
    mode: "binary",
    scale: [],
    dimensions: valid[0].dimensions,
    checks: valid.flatMap((x) => x.checks),
    issues: [...new Set(valid.flatMap((x) => x.issues))],
  });
}
function condition(row) {
  const item = fields(row, ["pass", "fail", "evidence"], "验收判据");
  if (canonical(item.pass) === canonical(item.fail))
    throw Error("通过和不通过条件必须不同");
  if (
    Object.values(item).some((s) =>
      /(?:[1-5一二三四五]\s*分(?!钟|鐘|贝|厘|米|期|行|类|支|之)(?:及以上|起|合格|即通过|算通过)|(?:得分|打分|最低分|低于|高于|至少|达到|超过|不满|[≥≤<>])\s*[≥≤<>=]*\s*[0-9一二三四五.]+\s*分(?!钟|鐘|贝|厘|米|期|行|类|支|之)|五档评分|满分|分数线|加权(?:得分|评分|分数)|[1一]\s*[-至~–—]\s*[5五]\s*分制)/u.test(
        s,
      ),
    )
  )
    throw Error("Agent 验收只使用二值判定，不设分数线");
  return item;
}
function standards(input, result) {
  if (
    result?.mode !== "binary" ||
    !Array.isArray(result.scale) ||
    result.scale.length
  )
    throw Error("Agent 验收只允许通过或不通过，不得含分档");
  const pending = new Set(input.section === "checks" ? [] : dimensions);
  if (
    !Array.isArray(result.dimensions) ||
    result.dimensions.length !== pending.size
  )
    throw Error("请核对七项验收维度");
  const dims = result.dimensions.map((row) => {
    const name = required(row?.name, "维度名称");
    if (!pending.delete(name))
      throw Error("验收维度重复或不存在，请核对 " + name);
    return { name, ...condition(row) };
  });
  const remaining =
    input.section === "dimensions" ? new Map() : pairs(input.clauses);
  if (!Array.isArray(result.checks) || result.checks.length !== remaining.size)
    throw Error("每个流程分支须对应一条二值验收标准");
  const refs = new Map(input.cases.map((q) => [q.id, pair(q)]));
  const checks = result.checks.map((row) => {
    const p = fields(row, ["rule", "branch", "example"], "验收分支");
    if (!remaining.delete(pair(p)))
      throw Error("分支重复或不存在，请核对 " + p.rule + " · " + p.branch);
    if (refs.get(p.example) !== pair(p))
      throw Error(
        p.rule + " · " + p.branch + " 的例题 " + p.example + " 未对应当前分支",
      );
    return { ...p, ...condition(row) };
  });
  return {
    mode: "binary",
    scale: [],
    dimensions: dims,
    checks,
    issues: strings(result.issues ?? [], "标准待确认事项"),
  };
}
export function validateAgentRubric(d) {
  return standards(agentRubricInput(d), d);
}

export function prepareAgentTask(task, d) {
  if (d?.kind !== 3) throw Error("请选择 Agent 测评任务");
  if (task === "agentFlow") return { source: required(d.source, "业务材料") };
  if (task === "agentRubric") {
    const { kind, ...payload } = agentRubricInput(d);
    return selectPart(payload, d.part ?? 0);
  }
  if (task !== "agentCases") throw Error("未知 Agent 测评任务");
  const flow = agentFlowInput(d);
  const { exclude, count, focusBranches } = d;
  if (
    !Array.isArray(exclude) ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 10 ||
    exclude.length + count > 500
  )
    throw Error("请核对批次和题量");
  const quota = Object.fromEntries(labels.map((k) => [k, d.quota?.[k]]));
  if (
    Object.values(quota).some((v) => !Number.isInteger(v) || v < 0) ||
    Object.values(quota).reduce((a, b) => a + b, 0) !== count
  )
    throw Error("请核对四类题目的数量");
  const all = pairs(flow.clauses);
  if (
    !Array.isArray(focusBranches) ||
    focusBranches.length > count ||
    !focusBranches.every((p) => p && all.has(pair(p)))
  )
    throw Error("请核对需补齐的分支");
  return {
    ...flow,
    count,
    quota,
    focusBranches: focusBranches.map((p) => all.get(pair(p))),
    exclude: exclude.map(summary),
  };
}
export function acceptAgentResult(task, input, result) {
  if (task === "agentFlow") return validateFlow(input.source, result);
  if (task === "agentCases") return validateBatch(input, result);
  if (task === "agentRubric") return standards(input, result);
  throw Error("未知 Agent 测评任务");
}
export { dimensions as agentDimensions };

// Updating the bank must not silently redirect an example to a different
// case, even if the next case belongs to exactly the same branch.
export function removeAgentReferences(d, index) {
  const remap = (id) => {
    if (!/^Q\d+$/.test(id)) return id;
    const old = Number(id.slice(1)) - 1;
    return old === index ? "" : old > index ? qid(old - 1) : id;
  };
  for (const c of d.checks) c.example = remap(c.example);
  d.issues = (d.issues || []).map((s) =>
    s.replace(/Q\d+/g, (id) => remap(id) || "〔原题已删除，请复核〕"),
  );
}

export function syncAgentSource(d, q) {
  const c = d.clauses.find((c) => c.id === q.rule);
  const current = c ? c.id + " · " + (trim(c.original) || "PM 补充") : "";
  if (trim(q.source) && q.source !== current) {
    q.previousSource = q.source;
    q.check = true;
  }
  q.source = current;
}

// A complete last scalar followed by an extra closing brace can occur in
// long arrays. Never invent a missing value, close truncated JSON or accept
// partial elements. The repaired object must still pass validateBatch.
export function parseAgentCases(text, parse = JSON.parse) {
  try {
    return parse(text);
  } catch (error) {
    if (typeof text !== "string") throw error;
    const raw = text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
    if (!/}\s*}\s*\]\s*}$/.test(raw)) throw error;
    const repaired = JSON.parse(raw.replace(/}\s*}\s*\]\s*}$/, "}]}"));
    if (!Array.isArray(repaired?.cases) || !repaired.cases.length) throw error;
    return repaired;
  }
}
