import { labels } from "./sample.js";

const columns = [
  "题型",
  "用户原话",
  "提供给模型的资料",
  "判分要点",
  "红线",
  "依据来源",
];
const aliases = new Map(
  labels.flatMap((label) => [
    [label, label],
    [label + "题", label],
  ]),
);
for (const label of ["资料缺失", "资料缺失题", "信息缺失", "信息缺失题"])
  aliases.set(label, "信息不足");

export function validateScale(scale) {
  if (!Array.isArray(scale) || scale.length !== 5)
    throw Error("评分标准格式不完整，须提供 5 个分档");
  const clean = scale.map((s) => {
    if (typeof s !== "string")
      throw Error("评分标准分档须为文字说明，不能使用数字或非文本格式");
    const t = s.trim();
    if (!t) throw Error("评分标准分档不能为空，请补全 5 档具体表现");
    if (/^[+-]?\d+(?:\.\d+)?(?:\s*分)?$/.test(t))
      throw Error("评分标准分档须填写具体表现，不能仅填数字或分值");
    return t;
  });
  if (new Set(clean).size !== 5)
    throw Error("评分标准 5 个分档不能重复，请区分各档表现");
  return clean;
}
export function validatePlan(o) {
  if (!o || typeof o !== "object" || Array.isArray(o))
    throw Error("生成格式不完整，请重试");
  const goal = typeof o.goal === "string" ? o.goal.trim() : "";
  const rules = typeof o.rules === "string" ? o.rules.trim() : "";
  if (!goal || !rules) throw Error("生成格式不完整，请重试");
  const scale = validateScale(o.scale);
  const prompt = typeof o.prompt === "string" ? o.prompt : "";
  return { ...o, goal, rules, scale, prompt };
}

// Model-flow questions use ASCII | for alternatives. A literal full-width
// bar may be required punctuation in the business answer. Older banks and
// Agent rules still accept either separator.
export function alternatives(value, q) {
  if (typeof value !== "string") return [];
  const literal = /^F\d{2,4}$/.test(q?.rule) && typeof q.expected === "string";
  return value.split(literal ? "|" : /[|｜]/).map((x) => x.trim()).filter(Boolean);
}

export function normalizeCase(q, where = "用例") {
  if (!q || typeof q !== "object" || Array.isArray(q))
    throw Error(where + " 应为用例对象");
  for (const [k, name] of [
    ["input", "用户输入"],
    ["key", "预期要点"],
  ]) {
    if (typeof q[k] !== "string" || !q[k].trim())
      throw Error(where + " 缺少" + name + "（" + k + "），请填写非空文本");
  }
  for (const k of ["context", "ban", "forbid", "next", "source", "type"])
    if (q[k] !== undefined && typeof q[k] !== "string")
      throw Error(where + " 的 " + k + " 应为文本");
  const type = aliases.get(q.type?.trim());
  if (!type) throw Error(where + " 题型无效，请填正常、边界、红线或信息不足");
  const result = { ...q, type };
  for (const k of ["input", "key", "next", "ban", "forbid"])
    if (k in result) result[k] = result[k].trim();
  if (result.ban) {
    const bans = new Set(alternatives(result.ban, result));
    for (const field of [result.key, result.next]) {
      if (!field) continue;
      for (const group of field.split(/\s*&&\s*/).filter(Boolean)) {
        const opts = alternatives(group, result);
        if (opts.length && opts.every((o) => bans.has(o)))
          throw Error(where + " 判分要点与禁用红线冲突，无法同时满足");
      }
    }
  }
  return result;
}
export function validateCases(cases, source = "题库") {
  if (!Array.isArray(cases) || !cases.length || cases.length > 500)
    throw Error(source + " 请选择 1～500 道题");
  return cases.map((q, i) =>
    normalizeCase(q, source + " 第 " + (i + 1) + " 题"),
  );
}
export function importCases(text, filename) {
  text = text.replace(/^\uFEFF/, "");
  if (/\.json$/i.test(filename)) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw Error("JSON 解析失败，请检查引号、逗号和括号");
    }
    return validateCases(parsed?.cases ?? parsed, "JSON");
  }
  if (!/\.tsv$/i.test(filename)) throw Error("请使用 JSON 或六列 TSV");
  // Keep tabs at end of line: the optional source cell can be empty.
  const lines = text.split(/\r\n?|\n/);
  const header = lines
    .shift()
    .split("\t")
    .map((t) => t.trim());
  if (header.length !== 6 || columns.some((v, i) => header[i] !== v))
    throw Error("TSV 第 1 行须为六列表头：" + columns.join("、"));
  const cases = [];
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) continue;
    const cells = line.split("\t"),
      where = "TSV 第 " + (i + 2) + " 行";
    if (cells.length !== 6)
      throw Error(
        where + " 需要 6 列，实际 " + cells.length + " 列，请用制表符分隔",
      );
    const [type, input, context, key, ban, source] = cells;
    cases.push(
      normalizeCase({ type, input, context, key, ban, source }, where),
    );
  }
  if (!cases.length || cases.length > 500)
    throw Error("TSV 请选择 1～500 道题");
  return cases;
}

// Compare only identical, fully adjudicated sets of (case, repeat) pairs.
// Keep rows/stats in their original order: the numeric provider index is evidence.
export function comparison(stats, rows, count, repeat) {
  const planned = count * Number(repeat);
  const coverage = stats.map((s, n) => {
    const own = rows.filter((r) => r.n === n);
    const slots = new Set(
      own
        .filter(
          (r) =>
            Number.isInteger(r.i) &&
            r.i >= 0 &&
            r.i < count &&
            Number.isInteger(r.attempt) &&
            r.attempt >= 0 &&
            r.attempt < repeat &&
            (r.status === "通过" || r.status === "失败"),
        )
        .map((r) => r.i + ":" + r.attempt),
    );
    return {
      name: s.name,
      judged: slots.size,
      planned,
      complete: planned > 0 && own.length === planned && slots.size === planned,
    };
  });
  const eligible = stats.filter((s, n) => coverage[n].complete);
  const clean = eligible.filter((s) => !s.red).sort((a, b) => b.pass - a.pass);
  let message;
  if (eligible.length < 2)
    message =
      "证据不足，至少两个候选完成相同题目和全部重复轮次的判定后再比较。";
  else if (!clean.length) message = "可比候选均触发红线，建议修正后复测。";
  else if (clean[0].pass === clean[1]?.pass)
    message = "无红线候选的最高通过率并列，请结合逐题证据复核。";
  else
    message =
      "优先查看 " +
      clean[0].name +
      "。在完整判定的候选中，该组没有触发红线，通过率最高。";
  const incomplete = coverage.filter((c) => !c.complete);
  if (incomplete.length)
    message +=
      " 证据不足，暂不排名：" +
      incomplete
        .map((c) => c.name + "（已判 " + c.judged + "/" + planned + "）")
        .join("、") +
      "。";
  return { coverage, message };
}
