// AIPM's material-first PRD session. The generic prompt writer keeps its own
// conversation protocol in workshop.js. See skills/aipm-prd/workshop/LICENSE.
import {
  labels,
  extract,
  fallback,
  gaps,
  permissionGaps,
  scenarioCards,
  risky,
  unsure,
} from "./prd-intake.js";
import {
  renderPrd,
  checkPrd,
  checkExtraction,
  requirementMap,
} from "./prd-delivery.js";
export { labels, checkPrd };

const schema = "aipm-prd/2";
const text = (s) => (typeof s === "string" ? s.trim() : "");
const materialOf = (d) =>
  Object.fromEntries(
    ["idea", "role", "flow", "output", "rules", "permission", "failure"]
      .filter((k) => text(d[k]))
      .map((k) => [k, text(d[k])]),
  );
export const current = (d) => d.prd?.source === JSON.stringify(materialOf(d));
const preference = (d) =>
  ["standard", "compact"].includes(d.prdVersion) ? d.prdVersion : "auto";
const normalize = (s) =>
  text(s)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/^[a-c][.、:)]\s*/, "")
    .replace(/[\s\p{P}\p{S}]/gu, "")
    .replace(/(仅仅|只)(?:是)?/g, "仅")
    .replace(/(人工|手动)/g, "人工");
const invalid = () => {
  throw Error("访谈返回不完整，请重试或选择本地整理。材料和上次回答已保留。");
};

function card(q, facts) {
  const focus = q?.focus;
  if (
    !Object.hasOwn(labels, focus) ||
    focus === "metadata" ||
    !/^[a-z][a-z0-9_]{0,49}$/.test(text(q.id)) ||
    Object.hasOwn(Object.prototype, q.id) ||
    (Object.hasOwn(labels, q.id) && q.id !== focus)
  )
    invalid();
  const options = Array.isArray(q.options) ? q.options.map(text) : [];
  const choices = new Set(options.map(normalize));
  if (
    options.length !== 3 ||
    choices.size !== 3 ||
    choices.has("") ||
    options.some((o) => unsure(o) || /AI\s*推荐/.test(o)) ||
    ![0, 1, 2].includes(q.recommended) ||
    ![q.reason, q.text, q.scene, q.label, q.impact].every(text) ||
    typeof q.blocking !== "boolean"
  ) {
    // An invalid tailored question cannot be silently recast as a different decision.
    if (q.id === focus && !facts[focus]) return fallback(focus, facts);
    invalid();
  }
  return {
    id: q.id,
    focus,
    label: text(q.label),
    scene: text(q.scene),
    text: text(q.text),
    options,
    recommended: q.recommended,
    reason: text(q.reason),
    impact: text(q.impact),
    blocking:
      q.blocking ||
      focus === "boundaries" ||
      /授权|不可逆|代为提交|付款|删除权限/.test(q.label),
  };
}
function plan(material, preferred, result) {
  const raw = result?.facts;
  if (
    !raw ||
    Object.keys(labels)
      .slice(0, 6)
      .some((k) => typeof raw[k] !== "string") ||
    !Array.isArray(result.questions) ||
    !text(result.title)
  )
    invalid();
  const facts = Object.fromEntries(
    Object.keys(labels).map((k) => [k, text(raw[k])]),
  );
  if (result.remote && !result.legacy) {
    const issues = checkExtraction(facts, material);
    if (issues.length) throw Error("提取结果与材料不符 · " + issues[0]);
  }
  const questions = [];
  const add = (q) => {
    if (q.id === q.focus && facts[q.focus]) return;
    if (
      questions.some(
        (p) => p.id === q.id || normalize(p.text) === normalize(q.text),
      )
    )
      return;
    questions.push(q);
  };
  for (const q of result.questions) {
    if (
      q &&
      q.id === q.focus &&
      Object.hasOwn(facts, q.focus) &&
      facts[q.focus]
    )
      continue;
    add(card(q, facts));
  }
  // Model output cannot mark a session ready while a mandatory dimension is empty.
  // A specific, material-aware question can cover a broad dimension.
  for (const k of gaps(facts, preferred)) {
    if (
      !questions.some((q) => q.focus === k) &&
      (!result.remote ||
        ["goal", "users", "boundaries", "core_loop"].includes(k))
    )
      add(fallback(k, facts));
  }
  if (!result.remote) for (const q of scenarioCards(facts)) add(q);
  if (facts.boundaries && !unsure(facts.boundaries)) {
    for (const q of permissionGaps(facts)) {
      const action = q.label.split("的")[0];
      if (
        !questions.some(
          (p) =>
            p.focus === "boundaries" && (p.text + p.label).includes(action),
        )
      )
        add(q);
    }
  }
  const source = JSON.stringify(material);
  return {
    source,
    remote: !!result.remote,
    title: text(result.title),
    original: { ...facts },
    facts,
    questions,
    answers: {},
    change: "",
  };
}

export async function intake(d, ask) {
  const material = materialOf(d);
  if (!material.idea) throw Error("请先填写需求或导入材料");
  const preferred = preference(d);
  const existing = d.prd;
  const same = existing && current(d);
  if (same && existing.remote === Boolean(ask)) return existing;
  const initial = ask
    ? {
        ...(await ask("prdIntake", {
          schema,
          material,
          preference: preferred,
        })),
        remote: true,
      }
    : {
        title:
          material.idea
            .replace(
              /^(?:我想|我要|请帮我|想)?(?:做|开发|设计|创建|写)?(?:一个|一款)?|^#+\s*/,
              "",
            )
            .split(/[，。！？；\n]/)[0]
            .slice(0, 30) || "产品需求",
        facts: extract(material),
        questions: [],
      };
  const next = plan(material, preferred, initial);
  if (
    next.source !== JSON.stringify(materialOf(d)) ||
    preferred !== preference(d)
  )
    throw Error("材料或版本已变化，请重新整理");
  if (existing) {
    const before = JSON.parse(existing.source);
    const append = Object.keys(before).every((k) =>
      k === "idea"
        ? material.idea.startsWith(before.idea) &&
          /^[\s。；]/.test(material.idea.slice(before.idea.length))
        : before[k] === material[k],
    );
    let kept = 0;
    if (same || append) {
      // Do not resurrect a hand-corrected fact when the underlying evidence is unchanged.
      for (const key of Object.keys(labels)) {
        if (
          existing.original?.[key] === next.facts[key] &&
          existing.facts[key] !== undefined
        )
          next.facts[key] = existing.facts[key];
      }
      for (const q of next.questions) {
        const old = existing.questions.find(
          (p) => p.id === q.id && p.focus === q.focus && p.text === q.text,
        );
        const a = existing.answers[q.id];
        if (old && a && (a.type !== "choice" || q.options.includes(a.value))) {
          next.answers[q.id] = { ...a };
          kept++;
        }
      }
    }
    const added = next.questions.filter(
      (q) => !existing.questions.some((p) => p.id === q.id),
    );
    next.change =
      (same ? "整理方式已切换，保留 " : "材料已更新，按新内容重新核对，保留 ") +
      kept +
      " 项有效回答。" +
      (added.length
        ? "新增 " +
          added.length +
          " 题，涉及" +
          added.map((q) => q.label).join("、") +
          "。"
        : "");
  }
  return next;
}

// Read existing seven-field confirmations without adding deleted source
// content or replaying prior recommendations as user decisions.
export function legacySession(d) {
  if (d.sourceIdea != null && d.sourceIdea !== d.idea)
    throw Error("原始材料已改变，请重新核对");
  if (!Array.isArray(d.brief) || d.brief.length !== 7)
    throw Error("请先核对材料");
  const [goal, users, acceptance, core_loop, constraints, boundaries, open] =
    d.brief.map(text);
  const facts = {
    goal,
    users,
    acceptance,
    core_loop,
    constraints,
    boundaries,
    deliverable: core_loop.split(/→|->/).slice(1).at(-1)?.trim() || "",
  };
  const result = plan(materialOf(d), preference(d), {
    title: text(d.title) || goal || "产品需求",
    facts,
    questions: [],
    remote: true,
    legacy: true,
  });
  for (const q of result.questions) answer(result, q.id, "skip");
  result.legacyPending = open
    .split(/[。；\n]/)
    .map((s) => s.trim())
    .filter((s) => s && !/^(?:暂无|无|未提及)$/.test(s))
    .filter((s) => !d.resolutions?.some((r) => r.question === s))
    .map((s, i) => ({
      id: "legacy_" + i,
      focus: "scope",
      label: s.replace(/^[*-]\s*/, "").replace(/[？?]$/, ""),
      impact: "需明确规则后再验收相关环节",
      blocking: /授权|权限|代办|执行|提交/.test(s),
    }));
  return result;
}

export function answer(session, id, type, value = "") {
  const q = session.questions.find((item) => item.id === id);
  if (!q || !["custom", "choice", "skip"].includes(type))
    throw Error("题目或回答方式已失效");
  value = text(value);
  if (type === "choice" && !q.options.includes(value))
    throw Error("选项已失效，请重新选择");
  if (type === "skip" || unsure(value))
    session.answers[id] = { type: "skip", value: "" };
  else if (!value) delete session.answers[id];
  else session.answers[id] = { type, value };
}
export function counts(session) {
  let confirmed = 0,
    skipped = 0;
  for (const q of session.questions) {
    const a = session.answers[q.id];
    if (a?.type === "skip") skipped++;
    else if (text(a?.value)) confirmed++;
  }
  const total = session.questions.length;
  return { total, confirmed, skipped, remaining: total - confirmed - skipped };
}
export function recommend(facts, decisions = []) {
  const scenario = [
    facts.goal,
    facts.scope,
    facts.core_loop,
    facts.boundaries,
    facts.constraints,
    facts.purpose,
    ...decisions.map((x) => x.value),
  ].join("。");
  if (facts.purpose === "局部文案调整")
    return [
      "compact",
      "仅调整界面文案，核对改动前后的展示与原操作是否保持一致即可。",
    ];
  if (/退款|支付|扣款|转账|付款/.test(scenario) && risky(scenario))
    return [
      "standard",
      "涉及资金写入风险，需写清审批人、回执核验和防止重复执行的条件。",
    ];
  if (risky(scenario))
    return [
      "standard",
      "涉及会改变业务状态的操作，需要逐项约定授权、确认和回执。",
    ];
  if (/试点|验证方向|方向评审|讨论范围|是否立项/.test(facts.purpose))
    return ["compact", "这次主要决定是否试点，先对齐范围、风险和判断依据。"];
  if (
    /研发|开发|实施交付|安排验收|跨部门|协调多方|多角色|协同|协作|分级权限|审批|复核人|管理员|状态流转|转交|异步|审计|对接|回执|外部系统|外部依赖|多分支|分阶段|跨系统|接口调用|分权限|长任务|后台处理|接入/.test(
      scenario.replace(/(?:无需|不|未)(?:需要)?(?:接入|对接)?外部系统/g, ""),
    )
  )
    return [
      "standard",
      "需要对齐实施、角色交接或系统依赖，应展开状态、权限与分支验收。",
    ];
  return [
    "compact",
    "当前重点是核对主要路径与交付结果，可先用一张表评审范围和验收。",
  ];
}
export function review(d) {
  const { title, facts: base, questions, answers } = d.prd;
  const facts = { ...base },
    decisions = [],
    pending = [...(d.prd.legacyPending || [])];
  const defer = ({ id, focus, label, impact, blocking }) =>
    pending.push({ id, focus, label, impact, blocking });
  for (const q of questions) {
    const a = answers[q.id];
    if (!a || a.type === "skip" || !text(a.value) || unsure(a.value)) {
      defer(q);
      continue;
    }
    if (
      q.id === q.focus ||
      (!facts[q.focus] &&
        ["users", "core_loop", "goal", "boundaries"].includes(q.focus) &&
        questions.filter((p) => p.focus === q.focus).length === 1)
    )
      facts[q.focus] = text(a.value);
    else
      decisions.push({
        id: q.id,
        focus: q.focus,
        label: q.label,
        value: text(a.value),
      });
  }
  for (const k of Object.keys(labels)) {
    facts[k] = text(facts[k]);
    const unknown = unsure(facts[k]);
    if (unknown) facts[k] = "";
    if (
      !facts[k] &&
      (unknown || ["goal", "users", "core_loop", "boundaries"].includes(k)) &&
      k !== "metadata" &&
      !questions.some((q) => q.focus === k)
    )
      defer(fallback(k, facts));
  }
  // A partial answer can confirm one condition while explicitly deferring another.
  for (const item of [
    ...Object.entries(facts).map(([focus, value]) => ({
      id: focus,
      focus,
      label: labels[focus],
      value,
    })),
    ...decisions,
  ]) {
    const part = item.value
      .split(/[。，,；;\n]/)
      .find((s) => /待定|待确认|未确定|尚未明确|暂不确定/.test(s));
    if (!part) continue;
    const label =
      part
        .replace(
          /(?:仍|还|暂时)?(?:待定|待确认|未确定|尚未明确|暂不确定)[。！]?$/,
          "",
        )
        .trim() || item.label;
    const blocking =
      item.focus === "boundaries" || /授权|权限|外发|审批|不可逆/.test(part);
    defer({
      id: item.id + "_pending",
      focus: item.focus,
      label,
      blocking,
      impact: blocking
        ? "获得明确许可前不能执行相应操作"
        : "需补齐依据后才能验收相关分支",
    });
  }
  // A later answer can introduce a new risky step. Never treat a previous
  // restriction on another step as an implicit grant for the new action.
  if (
    !pending.some((q) => q.focus === "boundaries") &&
    facts.boundaries &&
    !/只读|不代办|禁止代办|仅提供建议|不执行任何|不改变原操作/.test(
      facts.boundaries,
    )
  ) {
    for (const q of permissionGaps(facts)) {
      if (
        !decisions.some(
          (d) =>
            d.focus === "boundaries" &&
            (d.label + d.value).includes(q.label.split("的")[0]),
        )
      )
        defer(q);
    }
  }
  const [recommended, reason] = recommend(facts, decisions);
  const map = requirementMap(facts);
  return {
    title: text(d.title) || title,
    version: preference(d) === "auto" ? recommended : preference(d),
    recommended,
    reason,
    facts,
    decisions,
    pending,
    requirementIds: Object.keys(map),
    requirementMap: map,
  };
}
export function writeInput(d) {
  if (!current(d)) throw Error("原始材料已改变，请重新核对");
  if (counts(d.prd).remaining) throw Error("请完成作答或标为暂不确定");
  const { recommended, reason, ...confirmed } = review(d);
  return { schema, material: materialOf(d), ...confirmed };
}
export async function generate(d, ask) {
  const input = writeInput(d);
  const snapshot = JSON.stringify(input);
  const result = ask
    ? await ask("prdWrite", input)
    : { version: input.version, body: renderPrd(input) };
  if (snapshot !== JSON.stringify(writeInput(d)))
    throw Error("核对结果已变化，未应用过期正文");
  if (result?.version !== input.version || typeof result.body !== "string")
    throw Error("成稿版本或正文不完整，请重试");
  const errors = checkPrd(result.body, input);
  if (errors.length)
    throw Error("交付自检未通过 · " + errors.slice(0, 3).join("。"));
  return result.body;
}
