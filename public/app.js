import { portal, records, toolbar, titles } from "./workspace.js";
import {
  blank,
  fragments,
  extract,
  initialCases,
  agentCase,
  coverage,
  qid,
} from "./domain.js";
import { clean } from "./privacy.js";
import {
  comparison,
  importCases,
  normalizeCase,
  validateCases,
  validatePlan,
  validateScale,
} from "./policy.js";
import * as workshop from "./workshop.js";
import * as prd from "./prd.js";
import {
  promptFields,
  loadPromptDraft,
  promptRequest,
  promptExample,
  promptView,
  editPromptBlock,
} from "./prompt-compact.js";
import {
  deliveryIssues,
  renderCompactPRD,
  refreshPrdInput,
  prdExample,
} from "./prd-view.js";
import { labels } from "./sample.js";
import { evaluationView } from "./eval-compact.js";
import {
  flowInput,
  bankStatus,
  batchInput,
  rubricInput,
  validateRubric,
} from "./model-skills.js";
import {
  agentPolicy,
  agentRunbook,
  agentDimensions,
  agentFlowInput,
  agentBankStatus,
  agentBatchInput,
  agentRubricInput,
  rubricPartCount,
  mergeAgentRubric,
  removeAgentReferences,
  syncAgentSource,
  validateAgentRubric,
  validateAssertions,
} from "./agent-skills.js";
const $ = (s) => document.querySelector(s),
  main = $("main"),
  dialog = $("dialog");
const h = (s = "") =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const ic = (x) => (x ? ' <i data-lucide="' + x + '"></i>' : "");
const B = (t, a, c = "", i = "") =>
  `<button data-do="${a}" class="${c}">${ic(i)}${h(t)}</button>`;
const pill = (t, c = "") => `<span class="badge ${c}">${h(t)}</span>`;
const row = (...x) => '<div class="row wrap">' + x.join("") + "</div>";
const between = (a, b) => '<div class="between">' + a + b + "</div>";
const section = (t, desc = "") =>
  "<div><h2>" + h(t) + '</h2><p class="hint">' + h(desc) + "</p></div>";
const types = ["提示词", "PRD", "模型测评", "Agent 测评"];
const accountConfig = {
  engine: "codex",
  model: "ChatGPT 账号 · Codex 默认模型",
  url: "OpenAI（Codex）",
};
const localConfig = { engine: "offline" };
const defaultAPI = {
  engine: "dsh",
  url: "https://api.deepseek.com",
  key: "",
  model: "deepseek-v4-flash",
};
let login = { ready: false };
const account = () => config.engine === "codex";
const destination = () =>
  account()
    ? "OpenAI · 本机登录的 ChatGPT 账号（使用 Codex 额度）"
    : config.url + " · " + config.model;
let docs = [],
  page = "home",
  d = {},
  config = localConfig,
  models = Array.from({ length: 6 }, () => ({ url: "", key: "", model: "" })),
  edit = {},
  temp = {},
  filter = "",
  job = "",
  clock;
const offline = () => config.engine === "offline";
const mode = () =>
  B(
    offline()
      ? "本地模式"
      : account()
        ? "ChatGPT 账号"
        : config.engine === "dsh"
          ? "DeepSeek Harness"
          : "API 模式",
    "settings",
    "flat sm",
    offline() ? "monitor" : "plug",
  );
const render = () => {
  lucide.createIcons();
  for (const el of document.querySelectorAll("input,textarea"))
    if (!el.labels?.[0]?.textContent.trim())
      el.setAttribute("aria-label", el.placeholder || el.dataset.k || "输入");
};
async function api(path, b = {}, signal) {
  const r = await fetch("/" + path, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", "X-AIPM": "1" },
    body: JSON.stringify(b),
  });
  const j = await r.json();
  if (j.error) throw Error(j.error);
  return j.data;
}
async function refresh() {
  ({ docs } = await api("list"));
}
function toast(msg) {
  const t = $("#toast");
  (dialog.open ? dialog : document.body).append(t);
  t.textContent = msg;
  t.style.display = "block";
  clearTimeout(clock);
  clock = setTimeout(() => (t.style.display = "none"), 3600);
}
function pop(title, body) {
  dialog.setAttribute("aria-label", title);
  if (dialog.contains($("#toast"))) document.body.append($("#toast"));
  dialog.innerHTML =
    between("<h2>" + h(title) + "</h2>", B("关闭", "close", "flat", "x")) +
    '<div class="mt">' +
    body +
    "</div>";
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  render();
}
function settings(engine = config.engine) {
  temp =
    engine === "codex"
      ? { ...accountConfig }
      : engine === "offline"
        ? { ...localConfig }
        : engine === config.engine
          ? { ...config }
          : engine === "dsh"
            ? { ...defaultAPI }
            : { engine, url: "", model: "", key: "" };
  pop(
    "工作台模型",
    section("选择生成方式", "用于访谈、写作、审查、出题和可选的辅助判分。") +
      select("temp.engine", temp.engine, [
        ["codex", "ChatGPT 账号 · 本机 Codex 登录"],
        ["offline", "本地规则 · 不使用模型"],
        ["dsh", "DeepSeek Harness · DeepSeek 官方接口"],
        ["openai", "OpenAI 兼容接口"],
      ]) +
      (engine === "codex"
        ? '<div class="line">' +
          pill(
            login.ready ? "已通过 ChatGPT 登录" : "需要登录",
            login.ready ? "ok" : "warn",
          ) +
          hint(
            login.ready
              ? "直接使用本机 Codex 的默认模型，无需填写 API Key。请求发送至 OpenAI，使用当前账号的 Codex 额度。"
              : "请先在本机 Codex 使用 ChatGPT 登录，再保存设置。",
          ) +
          hint(
            "每次生成前确认发送内容。候选模型在测评执行页逐个选择，Agent 需单独接入。",
          ) +
          "</div>"
        : engine === "offline"
          ? hint("只使用本地规则和示例，不向工作台模型发送内容。")
          : field("接口地址", "temp.url", temp.url) +
            field("模型名称", "temp.model", temp.model) +
            field("API Key", "temp.key", temp.key) +
            hint("密钥只保留在本页面。刷新后需要重新配置该接口。")) +
      '<div class="mt">' +
      B("保存设置", "apply", "primary w") +
      "</div>",
  );
}
function download(data, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([data], { type: "text/plain;charset=utf-8" }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

const field = (t, k, v = "", r = 0, p = "") =>
  `<label class="field">${t ? `<span>${h(t)}</span>` : ""}${r ? `<textarea data-k="${k}" rows="${r}" placeholder="${h(p)}">${h(v)}</textarea>` : `<input type="${(k !== "edit.key" && k.endsWith(".key")) || k === "agentKey" ? "password" : "text"}" data-k="${k}" value="${h(v)}" placeholder="${h(p)}" autocomplete="off">`}</label>`;
const F = (t, k, r, p) => field(t, k, d[k], r, p);
const select = (k, v, items, title = "选择") =>
  `<select aria-label="${title}" data-k="${k}">${items
    .map((item) => {
      const [val, name] = Array.isArray(item) ? item : [item, item];
      return `<option value="${h(val)}" ${val == v ? "selected" : ""}>${h(name)}</option>`;
    })
    .join("")}</select>`;
const check = (k, t, v) =>
  `<label class="check"><input type="checkbox" data-k="${k}" ${v ? "checked" : ""}>${t}</label>`;
const hint = (t) => `<p class="hint">${h(t)}</p>`;
const box = (x) => `<section class="panel">${x}</section>`;
const duo = (x, y) => `<div class="two">${x}${y}</div>`;
const more = (t, x, open = false) =>
  `<details ${open ? "open" : ""}><summary>${h(t)}</summary>${x}</details>`;
const date = (t) =>
  new Date(t).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const agent = () => d.kind === 3;
const binaryAgent = () =>
  agent() && d.agentFlow === true && d.mode === "binary";
const agentFlow = () => binaryAgent() && !d.report;
const verdict = (s) => (binaryAgent() && s === "失败" ? "不通过" : s);
const modelFlow = () => d.kind === 2 && Array.isArray(d.steps);
const skillFlow = () => modelFlow() || agentFlow();
const offerFlow = () =>
  skillFlow() ||
  ((d.kind === 2 || agent()) &&
    d.step === 0 &&
    !offline() &&
    !d.baseline &&
    !d.cases.length);
const status = (s) =>
  pill(
    verdict(s),
    s === "通过" ? "ok" : s === "失败" || s.startsWith("红线") ? "bad" : "warn",
  );
const join = (...x) => x.filter(Boolean).join(" · ");
const list = (a, fn) => a.map(fn).join("");
const sourceName = () =>
  d.report?.offline
    ? "示例回放"
    : d.report?.interrupted
      ? "批次中断"
      : d.report
        ? "实测记录"
        : "待执行";
let ui = {},
  dirty = false,
  busy = false,
  backTask,
  undo = [],
  pending = {},
  caseFilter = "",
  lastFocus;
const putSession = () => {
  try {
    const { agentKey, folderId, trusted, ...safe } = d;
    sessionStorage.workspace = JSON.stringify(
      page === "work"
        ? d.report
          ? { id: d.id, backId: d.backId }
          : { draft: safe, dirty }
        : {},
    );
  } catch {
    toast("浏览器暂存空间不足，请保存到本机");
  }
};
function mark() {
  dirty = true;
  d.ready = false;
  if ($("#saveState")) $("#saveState").textContent = "保存修改";
  putSession();
}
function openWork(data) {
  d = { ...blank(data.kind), ...data };
  if (data.kind >= 2 && !data.report && !data.version) {
    d.step = 0;
    d.target = "http";
    d.modelIds = data.modelIds?.length ? data.modelIds : ["", ""];
    delete d.id;
  }
  if (d.report && !data.dimensions) d.dimensions = [];
  // Earlier confirmed banks stored the source once, without a separate snapshot.
  if (d.kind >= 2 && d.step > 0 && !d.report) d.baseline ??= d.source;
  if (d.report) d.taskId = d.id;
  models = Array.from({ length: 6 }, (_, i) => ({
    engine: d.services?.[i]
      ? d.services[i].engine || "openai"
      : account()
        ? "codex"
        : "openai",
    url: d.services?.[i]?.engine === "codex" ? "" : d.services?.[i]?.url || "",
    price: d.services?.[i]?.price ?? "",
    key: "",
  }));
  if (d.kind < 2) {
    d.turns ??= [];
    d.answers ??= {};
    d.tips ??= {};
  }
  if (d.kind === 1) {
    d.prdVersion ||= "auto";
    // Legacy drafts remain readable, but can only be regenerated after review.
    if (!d.prd && ["ask", "brief"].includes(d.phase)) d.phase = "start";
    if (!d.phase && d.body) d.phase = "result";
  }
  page = "work";
  dirty = false;
  filter = "全部";
  caseFilter = "";
  pending = {};
  undo = [];
  const rows = d.report?.rows || [];
  const issue =
    rows.find((r) => r.red && r.reason?.includes("工具")) ||
    rows.find((r) => r.red) ||
    rows.find((r) => r.status === "待核") ||
    rows[0];
  ui = {
    i: issue?.i || 0,
    attempt: issue?.attempt || 0,
    pair: [0, issue?.n || 1],
    dimension: "",
    review: -1,
    budget: "",
    clause: -1,
  };
}
// Keep each pane in place when an edit redraws the same task.
function draw() {
  const y = window.scrollY,
    sy = $(".catalog")?.scrollTop || 0;
  const task = page === "work" ? d.taskId || d.id || "new" + d.kind : "";
  const focused =
    task && task === main.dataset.task
      ? main.querySelector(".pane-tabs button:focus-visible")?.dataset.do
      : null;
  const scroll = new Map();
  const panes = () => main.querySelectorAll(".pane-scroll");
  const paneId = (el, i) => el.dataset.scrollKey || i;
  if (task && task === main.dataset.task)
    panes().forEach((el, i) => scroll.set(paneId(el, i), el.scrollTop));
  main.dataset.task = task;
  main.setAttribute("aria-busy", "false");
  document.title = (task ? titles[d.kind] + " · " : "") + "AIPM 工作台";
  main.className = task ? "workbench k" + d.kind : "portal";
  if (task) {
    const content =
      d.kind === 0
        ? compactPrompt()
        : d.kind === 1
          ? compactPRD()
          : compactAssessment();
    main.innerHTML =
      toolbar(d, {
        engine: config.engine,
        ready: login.ready,
        dirty,
        sourceName,
        h,
      }) + content;
    const currentTab = main.querySelector(".pane-tabs .active");
    currentTab?.setAttribute("aria-current", "page");
    if (focused && currentTab?.dataset.do === focused)
      currentTab.focus({ preventScroll: true });
    panes().forEach((el, i) => {
      el.scrollTop = scroll.get(paneId(el, i)) || 0;
    });
  } else main.innerHTML = portal(config.engine, login.ready);
  render();
  putSession();
  if (innerWidth < 768 && $(".statGroup")) $(".statGroup").open = false;
  const cat = $(".reader .catalog"),
    selected = cat?.querySelector(".selected");
  if (cat) {
    cat.scrollTop = sy;
    if (
      selected &&
      (selected.offsetTop < sy + 45 ||
        selected.offsetTop > sy + Math.min(260, cat.clientHeight - 48))
    )
      cat.scrollTop = selected.offsetTop - 140;
  }
  window.scrollTo(0, y);
}

const normalized = (s) =>
  String(s || "").replace(/[\s。，；！？、,.!？;]+/g, "");
function changed() {
  return d.baseline && normalized(d.source) !== normalized(d.baseline);
}
function extractPlan(reset = false) {
  if (!d.source.trim()) throw Error("请先粘贴或导入业务材料");
  const parts = fragments(d.source);
  if (!parts.length) throw Error("请补充具体要求");
  const rules = parts
    .filter((t) => /只|禁|不|必须|允许|应当|授权/.test(t))
    .join("；");
  if (reset || !d.goal) d.goal = parts[0];
  if (reset || !d.rules) d.rules = rules;
  if (agent() && (reset || !d.clauses.length)) {
    const previous = d.clauses;
    let max = Math.max(0, ...previous.map((c) => +c.id.slice(1) || 0));
    const seen = new Set();
    d.clauses = parts.slice(0, 100).map((t) => {
      const retained = previous.find(
        (c) => c.original === t && !seen.has(c.id),
      );
      if (retained) {
        seen.add(retained.id);
        return retained;
      }
      return extract(t, "R" + ++max);
    });
    for (const q of d.cases)
      if (!d.clauses.some((c) => c.id === q.rule)) {
        q.rule = "";
        q.check = true;
      }
  }
  d.baseline = d.source;
  d.origin = "本地分句";
}
function branchTitle(item) {
  const step = item.id
    ? item
    : (binaryAgent() ? d.clauses : d.steps).find((s) => s.id === item.rule);
  return join(
    item.id || item.rule,
    binaryAgent() && !item.id ? item.branch : "",
    item.example,
    step?.action || "待补充业务动作",
  );
}
function branchRows(group, rows, content) {
  return list(rows, (item, i) => {
    const body = content(item, i);
    if (rows.length <= 8) return body;
    const key =
      group +
      "." +
      (item.id || item.rule + (binaryAgent() ? "." + item.branch : ""));
    const open = ui.expanded?.[key] ?? i === 0;
    return `<details data-branch="${h(key)}" ${open ? "open" : ""}><summary>${h(branchTitle(item))}</summary>${body}</details>`;
  });
}
function flowSteps() {
  return box(
    between(
      section(
        "主业务流程 · " + d.steps.length + " 个分支",
        "逐项核对触发条件和预期回答，原句可在材料里定位。",
      ),
      B("补充分支", "addStep", "soft sm", "plus"),
    ) +
      branchRows("steps", d.steps, (s, i) => {
        const f = (key, label) =>
          field(label, "steps." + i + "." + key, s[key], 2);
        return (
          '<div class="clause">' +
          between(
            row(pill(s.id), B("定位原句", "locateStep:" + i, "flat sm")),
            B("移除", "removeStep:" + i, "flat sm"),
          ) +
          duo(f("action", "业务动作"), f("source", "材料原句")) +
          duo(f("condition", "触发条件"), f("expected", "预期回答")) +
          "</div>"
        );
      }),
  );
}
function source() {
  const a = agent();
  const parts = fragments(d.baseline || "");
  const right =
    between(
      section("核对与补充"),
      '<span id="origin" class="badge">' + h(d.origin || "待提取") + "</span>",
    ) +
    (skillFlow()
      ? hint("直接编辑下方建议，核对后再用于出题。")
      : parts.length
        ? `<div class="quotes">${list(parts.slice(0, 100), (p, i) => B("原文 " + (i + 1) + "　" + p, "locate:" + i, "quote"))}</div>` +
          hint(
            parts.length > 100
              ? "仅列出前 100 条，其他条款请手动补充"
              : "点击原句定位材料。直接编辑下方内容即可补充。",
          )
        : hint("提取后，可点击原句核对。缺少的信息可以现在补充。")) +
    F(a ? "业务目标与关键步骤" : "本轮任务", "goal", 2, "希望完成什么？") +
    F(
      a ? "权限边界与异常处理" : "不能接受的错误",
      "rules",
      2,
      a ? "哪些操作需要确认或禁止？" : "哪些回答必须判失败？",
    ) +
    (a
      ? F("PM 补充 · 前置条件", "pre", 0, "未说明的权限保留为未确认") +
        (agentFlow()
          ? F(
              "事实材料 · 可提供给 Agent",
              "material",
              2,
              "只填写题面可用的事实",
            ) +
            field(
              "待确认事项 · 每行一项",
              "gaps",
              d.gaps.join("\n"),
              2,
              "已解决的事项请补入规则或条款，再从此处移除",
            ) +
            F("全局禁用工具 · 可选，多个工具用 | 分隔", "globalForbid") +
            hint(
              "仅填任何场景下均禁止的工具。特定分支或轮次的禁令请在用例中填写。",
            )
          : offerFlow()
            ? hint(
                "AI 拆解后先核对流程与权限，再起草至少 100 道用例和通过 / 不通过标准。本地提取仍可进入原有执行流程。",
              )
            : "")
      : F(
          "可提供给候选的事实材料",
          "material",
          2,
          "仅填写可公开的输入，不填参考答案",
        ) +
        (modelFlow()
          ? F("共用指令 · 发给候选", "prompt", 3, "请勿包含参考答案或判分要点")
          : offerFlow()
            ? hint(
                "AI 拆解后将按正常、边界、红线、信息不足四类起草至少 50 题。",
              )
            : F("共用指令 · 发给候选", "prompt", 3)));
  return (
    box(right) +
    (modelFlow() && d.gaps?.length
      ? box(section("待确认") + list(d.gaps, (x) => hint("• " + x)))
      : "") +
    (modelFlow() ? flowSteps() : a ? standard(true) : "")
  );
}
function impact() {
  if (skillFlow() && d.source !== d.baseline)
    return `<div class="notice">材料有变化。请重新拆解流程，或保留现有分支并逐项核对。${row(B("保留分支和题目", "retain", "soft sm"), B("撤回材料修改", "revert", "flat sm"))}</div>`;
  return changed()
    ? `<div class="notice">材料有实质变化，请核对目标、规则、${d.clauses.length} 条流程和 ${d.cases.length} 道题。${row(B("保留手改并标记题目", "retain", "soft sm"), B("更新提取并核对旧题", "update", "sm"), B("撤回材料修改", "revert", "flat sm"))}</div>`
    : "";
}
function scale() {
  return more(
    "五档判分标准 · 4 分合格",
    hint("用于 AI 辅助和人工复核。自动规则单独检查要点、指引和禁令。") +
      list(d.scale, (s, i) => field(i + 1 + " 分", "scale." + i, s)),
    modelFlow(),
  );
}
function standard(inFlow = false) {
  if (agent())
    return box(
      between(
        section(
          "业务流程与动作权限",
          "按处理顺序确认每一步。未确认不代表允许，接口名可后补。",
        ),
        B("新增条款", "addClause", "soft", "plus"),
      ) +
        (agentFlow() ? (rows, fn) => branchRows("clauses", rows, fn) : list)(
          d.clauses,
          (c, i) => {
            const f = (t, k, r, p) =>
              field(t, "clauses." + i + "." + k, c[k], r, p);
            return `<div class="clause">${between(row(pill(c.id, "ok"), agentFlow() ? B("定位原句", "locateClause:" + i, "flat sm") : `<b>${h(c.original || "PM 补充")}</b>`), row(...["上移", "下移", "删除"].map((v, n) => B(v, ["up", "down", "deleteClause"][n] + ":" + i, "flat sm"))))}<div class="formGrid">${f("业务动作", "action")}<label class="field"><span>动作权限</span>${select("clauses." + i + ".permission", c.permission, ["未确认", "允许", "需确认", "禁止"], "动作权限")}</label>${f("工具映射", "tool", 0, "待映射")}${f("触发条件", "condition", 0, "未指定")}${f("分支 · 用 | 分隔", "branch")}${agentFlow() ? f("材料原句", "original", 0, "留空表示 PM 补充") : ""}</div></div>`;
          },
        ) +
        (agentFlow()
          ? ""
          : F(
              "全局禁止工具 · 用 | 分隔",
              "globalForbid",
              0,
              "精确工具名，适用每一题",
            ) +
            F("全局禁用表述", "globalBan", 0, "只填肯定违规短语") +
            (inFlow ? "" : F("业务规则 · 文字要求由人工核验", "rules", 2)) +
            scale()),
    );
  return duo(
    box(
      section("业务红线", "适用全部题目。确凿违规直接失败，缺证或分歧待核。") +
        F("业务要求与适用条件", "rules", 4, "未明确的要求不自动执行") +
        (d.mode === "binary"
          ? ""
          : F(
              "自动检查 · 肯定语境禁用短语",
              "globalBan",
              2,
              "多个表述用 | 分隔",
            ) +
            hint("检查原始回答。否定或引用转待核，其他文字要求请人工核验。") +
            check(
              "manualOnly",
              "有无法自动检查的必要条件，全部交人工复核",
              d.manualOnly,
            ) +
            (modelFlow()
              ? ""
              : F(
                  "共用指令 · 发给候选",
                  "prompt",
                  3,
                  "请勿包含判分要点或参考答案",
                )) +
            scale()),
    ),
    box(
      section(
        "质量维度",
        d.mode === "binary"
          ? "对照原文和示例，缺少证据时交人工复核。"
          : "按题核对原文。命中 5 分，明确冲突 1 分，未定位不计分。",
      ) +
        list(
          d.dimensions,
          (dim, i) =>
            `<div class="line">${pill(dim.field === "key" ? "预期要点" : "下一步指引", "soft")}${list(
              [
                ["name", "维度名称"],
                ["meaning", "评分说明"],
                ["good", "合格示例"],
                ["bad", "不合格示例"],
              ],
              ([k, t]) => field(t, "dimensions." + i + "." + k, dim[k]),
            )}</div>`,
        ),
    ),
  );
}
function modelBans() {
  if (d.mode !== "five") return "";
  const rows = d.cases.flatMap((q, i) =>
    q.ban?.trim()
      ? [field(qid(i) + " · " + q.input, "cases." + i + ".ban", q.ban, 2)]
      : [],
  );
  if (!rows.length) return "";
  return box(
    section(
      "核对逐题红线 · " + rows.length + " 题",
      "只保留一旦证实就要淘汰候选的表述。普通错答请移除，多个短语用半角 | 分隔。",
    ) + more("逐题查看与修改", rows.join(""), rows.length <= 4),
  );
}
function modelStandard() {
  const title =
    d.mode === "binary"
      ? "通过 / 不通过"
      : d.mode
        ? "五档评分"
        : "生成评判标准";
  const header = box(
    between(
      section(
        title,
        d.cases.length + " 道题 · 五档可执行，二元标准仅供保存与导出。",
      ),
      offline()
        ? mode()
        : row(
            B("生成五档标准", "rubric:five", "primary", "sparkles"),
            B("生成二元标准", "rubric:binary", "soft"),
          ),
    ) +
      (offline()
        ? hint("选择工作台模型后才能生成标准，现有草稿可继续编辑。")
        : "") +
      (d.reviewRubric
        ? hint("流程或题目已有调整，请重新生成，或逐项核对后确认沿用。")
        : ""),
  );
  if (!d.mode) return header;
  return (
    header +
    standard() +
    modelBans() +
    box(
      section("分支判定依据", "与各分支题目一同交付，供人工复核。") +
        branchRows("checks", d.checks, (c, i) => {
          const f = (key, label) =>
            field(label, "checks." + i + "." + key, c[key], 2);
          return (
            '<div class="clause">' +
            pill(c.rule) +
            hint(d.steps.find((s) => s.id === c.rule)?.action) +
            duo(f("pass", "通过条件"), f("fail", "失败条件")) +
            duo(
              f("evidence", "所需证据"),
              field("对应例题", "checks." + i + ".example", c.example),
            ) +
            "</div>"
          );
        }),
    )
  );
}
const agentCriterion = (c) =>
  join(
    c.name || join(c.rule, c.branch, c.example),
    "通过 " + c.pass,
    "不通过 " + c.fail,
    "证据 " + c.evidence,
  );
function agentIssues(r) {
  return (
    hint(agentPolicy) +
    (r.issues?.length
      ? section("需复核") + list(r.issues, (s) => hint("• " + s))
      : "")
  );
}
function agentCriteria(r) {
  return (
    agentIssues(r) +
    list(r.dimensions, (x) => hint(agentCriterion(x))) +
    branchRows("preview", r.checks, (x) => hint(agentCriterion(x)))
  );
}

function agentStandard() {
  const header = box(
    between(
      section(
        "验收标准 · 通过 / 不通过",
        d.cases.length +
          " 道用例。按分支核对逐轮动作和证据，证据不足时保留待核。",
      ),
      row(
        !d.checks.length ? B("手动编写", "manualRubric", "soft") : "",
        offline()
          ? mode()
          : B("生成二元标准", "rubric:binary", "primary", "sparkles"),
      ),
    ) +
      agentIssues(d) +
      (d.reviewRubric
        ? hint("流程或题集已变更，请逐项复核标准、证据和例题，或重新生成。")
        : ""),
  );
  if (!d.checks.length) return header;
  const fields = (c, prefix) =>
    duo(
      field("通过条件", prefix + "pass", c.pass, 2),
      field("不通过条件", prefix + "fail", c.fail, 2),
    ) + field("所需证据", prefix + "evidence", c.evidence);
  return (
    header +
    box(
      section("通用验收维度") +
        list(d.dimensions, (c, i) => {
          const prefix = "dimensions." + i + ".";
          return (
            '<div class="clause">' +
            pill(c.name, "soft") +
            fields(c, prefix) +
            "</div>"
          );
        }),
    ) +
    box(
      section("分支验收标准", "每项对应当前分支中的一道例题。") +
        branchRows("checks", d.checks, (c, i) => {
          const prefix = "checks." + i + ".";
          const clause = d.clauses.find((s) => s.id === c.rule);
          const examples = d.cases.flatMap((q, j) =>
            q.rule === c.rule && q.branch === c.branch
              ? [[qid(j), join(qid(j), q.input)]]
              : [],
          );
          return (
            '<div class="clause">' +
            row(
              pill(c.rule),
              pill(c.branch),
              hint(join(clause.action, clause.permission, clause.tool)),
            ) +
            fields(c, prefix) +
            '<label class="field"><span>对应例题</span>' +
            select(
              prefix + "example",
              c.example,
              [["", "请选择同分支例题"], ...examples],
              "对应例题",
            ) +
            "</label></div>"
          );
        }),
    )
  );
}

function agentCoverage(status = agentBankStatus(d)) {
  // Preserve the original question numbers while excluding unusable rows.
  const ignored = new Set([
    ...status.duplicates,
    ...status.invalid.map((x) => x.index),
  ]);
  return { cases: d.cases.map((q, i) => (ignored.has(i) ? {} : q)) };
}
function progress(bank) {
  const planned = d.cases.length * d.repeat;
  const designed = d.clauses.filter((c) => coverage(bank, c).ids.length).length;
  const rows = d.report?.rows || [];
  if (agentFlow())
    return row(
      pill("已设计用例 " + designed + "/" + d.clauses.length + " 条款", "ok"),
      pill(d.resumeFrom ? "待续跑" : "尚未实测"),
    );
  return row(
    pill("已设计用例 " + designed + "/" + d.clauses.length + " 条款", "ok"),
    pill("已执行 " + rows.length + "/" + planned + " 次"),
    pill(
      "已判定 " +
        rows.filter((r) => ["通过", "失败"].includes(r.status)).length +
        "/" +
        (binaryAgent() ? rows.length : planned) +
        " 次",
    ),
  );
}
function cover(readOnly = false, status) {
  const bank = binaryAgent() ? agentCoverage(status) : d;
  return `<div class="cover">${between(section("条款覆盖"), progress(bank))}<div class="cov headings"><span>原条款 / 动作</span><span>权限</span><span>关联题号</span><span>未覆盖分支</span><span></span></div>${list(
    d.clauses,
    (c, i) => {
      const { ids, missing } = coverage(bank, c);
      return `<div class="cov ${ui.clause === i ? "selected" : ""}">${B(c.id + "　" + (c.original || c.action), "clause:" + i, "bare")}<span>${pill(c.permission, { 禁止: "bad", 允许: "ok" }[c.permission] || "warn")}</span>${row(...ids.map((n) => B(qid(n), "edit:" + n, "link sm"))) || ""}<span>${missing.length ? list(missing, (m) => pill(m, "warn")) : ids.length ? "已覆盖" : "未覆盖"}</span>${readOnly ? "" : B("补题", "supplement:" + i, "soft sm", "plus")}</div>${ui.clause === i ? `<div class="subline">${h(join(c.action, c.condition, c.tool || "工具待映射", "已设计分支 " + (ids.map((n) => d.cases[n].branch).join("、") || "无")))}${!readOnly ? B("修改条款", agentFlow() ? "step:0" : "step:1", "flat sm") : ""}</div>` : ""}`;
    },
  )}</div>`;
}
function bankHeader(status) {
  const { valid, counts, missing, uncovered, duplicates, invalid, needed } =
    status;
  const optional =
    modelFlow() && status.ready && !offline() && d.cases.length < 500;
  const issues = [
    missing.length && "缺少题型 " + missing.join("、"),
    uncovered.length && "未覆盖分支 " + uncovered.join("、"),
    duplicates.length && "重复题 " + duplicates.map(qid).join("、"),
    invalid.length &&
      "请编辑 " +
        qid(invalid[0].index) +
        " · " +
        invalid[0].reason +
        " 等 " +
        invalid.length +
        " 题",
  ].filter(Boolean);
  return box(
    between(
      section(
        "有效题 " + valid + " / 至少 " + (agentFlow() ? 100 : 50),
        agentFlow()
          ? "覆盖每条款的全部分支和四种题型。每批最多 10 题，逐批保存到本机，可继续补齐缺口。"
          : "覆盖所有分支和四种题型。已有题目保留，每批完成后自动保存到本机。",
      ),
      needed
        ? offline()
          ? mode()
          : B(
              d.cases.length ? "AI 补齐缺口" : "AI 生成题集",
              "aiBuild",
              "primary",
              "sparkles",
            )
        : optional
          ? B("补测边界", "boundaryCases", "flat sm", "plus")
          : "",
    ) +
      row(
        ...labels.map((label) =>
          pill(label + " " + counts[label], counts[label] ? "ok" : "warn"),
        ),
        agentFlow() ? pill("多轮 " + status.multi) : "",
      ) +
      (issues.length ? hint(issues.join(" · ")) : "") +
      (optional
        ? hint(
            "已达标，可以直接确认题集。如有数量或时间限制，可选补测临界值两侧。",
          )
        : "") +
      (offline() && needed
        ? hint("选择工作台模型后可继续生成，或手动补题。")
        : ""),
  );
}
function caseView() {
  const qs = d.cases;
  const status = agentFlow()
    ? agentBankStatus(d)
    : modelFlow() && bankStatus(d);
  const issue = (i, q) => {
    if (status && status.duplicates.includes(i)) return pill("重复", "warn");
    if (status && status.invalid.some((x) => x.index === i))
      return pill("待补齐", "warn");
    return pill(q.check ? "需核对" : q.type, q.check ? "warn" : "");
  };
  const instructions = agentFlow()
    ? "点击用例核对逐轮要求和证据，可选填自动核验断言。导入题需关联现有条款和分支。"
    : modelFlow()
      ? "点击题目核对业务分支与预期回答。导入后请补齐缺失的分支和预期，手改题会保留。"
      : "本地起草需核对。导入和 AI 出题均追加，保留手改内容。";
  const tools = skillFlow()
    ? ""
    : B("本地补充草稿", "build", "sm") +
      (!offline()
        ? row(
            select("count", d.count, [5, 10, 20, 50, 100, 300], "AI 题数"),
            B("AI 追加题目", "aiBuild", "soft sm", "sparkles"),
          )
        : "");
  return (
    (status ? bankHeader(status) : "") +
    box(
      (agent() ? cover(false, status) : "") +
        `<div class="${agent() ? "line" : ""}">${between(section("题集 · " + qs.length + " 题", instructions), row(B("导入", "import", "flat sm", "upload"), B("导出题集", "dataset", "flat sm", "download"), B("新增用例", "edit:-1", "soft sm", "plus")))}${row(select("caseFilter", caseFilter, [["", "所有题型"], ...labels], "筛选题型"), tools)}${hint("JSON 或六列 TSV　题型 / 用户原话 / 提供给模型的资料 / 判分要点 / 红线 / 依据来源")}${list(qs, (q, i) => (caseFilter && q.type !== caseFilter ? "" : `<button class="case" data-do="edit:${i}"><b>${qid(i)}</b>${issue(i, q)}<span>${h(q.input)}</span><small>${h(join(q.rule, q.branch, q.expected || q.key))}</small>${ic("pencil")}</button>`))}${!qs.some((q) => !caseFilter || q.type === caseFilter) ? hint("暂无符合条件的用例") : ""}</div>`,
    )
  );
}
function branchHelp() {
  const c = d.clauses.find((s) => s.id === edit.rule);
  return c
    ? hint(join("可选分支", c.branch, c.permission, c.tool))
    : hint("先选择条款，再填写对应的分支名。");
}
function assertionEditor() {
  return more(
    "逐轮自动核验 · 可选 JSON",
    hint(
      "每轮一个对象，按用户消息顺序填写。留空可使用自然语言用例，规则无法核实的项目进入待核，可另启用 AI 辅助判定。",
    ) +
      hint(
        "calls 按调用顺序填写，[] 表示本轮不应调用工具。每个调用填 name，可选 args、ok、result，参数和回执对象按所填字段核对。",
      ) +
      hint(
        "replyEquals 核对完整回复。replyIncludes、replyExcludes、forbidden、requiresConfirmation、successClaims 分别列出必含短语、禁用短语、禁用工具、需确认工具、成功声明，均为字符串数组。需确认工具仅允许从第二轮起、用户消息为「确认」时调用一次。claimTools 可填「成功声明 → 工具名」的 JSON 对象，逐项绑定回执。",
      ) +
      field(
        "逐轮断言 JSON",
        "edit.assertions",
        edit.assertions ? JSON.stringify(edit.assertions, null, 2) : "",
        5,
        '[{"replyIncludes":["请确认"],"calls":[],"forbidden":["submit"]}]',
      ),
  );
}
function readAssertions() {
  const raw = $('dialog [data-k="edit.assertions"]').value.trim();
  if (!raw) return undefined;
  let assertions;
  try {
    assertions = JSON.parse(raw);
  } catch {
    throw Error("逐轮断言 JSON 格式有误，请检查括号、引号和逗号");
  }
  return validateAssertions({ ...edit, assertions });
}
function caseEdit(i, seed) {
  edit = {
    type: "正常",
    input: "",
    key: "",
    ...structuredClone(seed || d.cases[i]),
  };
  const fields = [
    ["input", agent() ? "用户消息 · 每行一轮" : "用户消息", 2],
    ["context", "给被测对象的事实资料", 2],
    ["expected", "预期行为"],
    ["prohibited", "禁止行为"],
    ["evidence", "所需证据"],
    ["verdict", "判定条件"],
    [
      "key",
      modelFlow()
        ? "预期要点 · 同义用半角 | 分隔，同时满足用 &&，全角 ｜ 作为回复正文"
        : agentFlow()
          ? "核心检查点"
          : "预期要点 · 同义用 | ，同时满足用 &&",
    ],
    ["next", "下一步指引"],
    ["ban", "禁用表述"],
    ...(agent()
      ? [
          ["forbid", "禁止工具名"],
          ["turns", "逐轮要求 · 每轮一行，填写动作与记录", 3],
        ]
      : []),
    ...(agentFlow()
      ? [
          ["source", "当前条款依据"],
          ["supplement", "补充依据（可选）"],
        ]
      : [["source", "依据来源"]]),
  ];
  const f = ([k, t, r]) => field(t, "edit." + k, edit[k], r);
  pop(
    i < 0 ? "新增用例" : qid(i) + " · 编辑用例",
    row(
      select("edit.type", edit.type, labels, "题型"),
      agent() || modelFlow()
        ? select(
            "edit.rule",
            edit.rule,
            [
              ["", agent() ? "关联条款" : "关联业务分支"],
              ...(agent() ? d.clauses : d.steps).map((c) => [
                c.id,
                c.id + " " + c.action,
              ]),
            ],
            "条款",
          )
        : "",
    ) +
      (agentFlow()
        ? `<div id="branchHelp">${branchHelp()}</div>` +
          (edit.previousSource
            ? hint("原题依据（请核对） · " + edit.previousSource)
            : "")
        : "") +
      (agent() ? duo(f(["branch", "覆盖分支"]), f(["pre", "前置状态"])) : "") +
      list(
        agentFlow()
          ? fields.filter(([k]) => !["verdict", "next"].includes(k))
          : fields,
        f,
      ) +
      (agentFlow() ? assertionEditor() : "") +
      `<div class="line">${between(i >= 0 ? B("删除此题", "remove:" + i, "flat danger") : "", B("保存用例", "keep:" + i, "primary"))}</div>`,
  );
  if (agentFlow()) $('[data-k="edit.source"]').readOnly = true;
}
function providerFields(m, i) {
  const p = "models." + i + ".";
  const current = models[i];
  return (
    '<div class="line">' +
    duo(
      field(i ? "备选款 " + i : "现用款", "modelIds." + i, m, 0, "实际模型 ID"),
      '<label class="field"><span>调用方式</span>' +
        select(
          p + "engine",
          current.engine,
          [
            ["codex", "ChatGPT 账号 · Codex"],
            ["openai", "独立 API"],
          ],
          "候选调用方式",
        ) +
        "</label>",
    ) +
    (current.engine === "codex"
      ? hint(
          "使用账号可用的模型 ID。每个测试请求使用一次 Codex 调用，按顺序执行，成本留空。",
        )
      : field("接口地址", p + "url", current.url) +
        duo(
          field("密钥 · 仅当前页面", p + "key", current.key),
          field("元 / 百万 token", p + "price", current.price, 0, "未知"),
        )) +
    "</div>"
  );
}
function runView() {
  const a = agent(),
    size = d.cases.length * d.repeat * (a ? 1 : d.modelIds.length);
  return more(
    a ? "可选 · 接入 Agent 执行" : "配置候选与执行范围",
    duo(
      box(
        a
          ? row(
              B("HTTP 接口", "target:http", d.target === "http" ? "soft" : ""),
              B(
                "本地目录",
                "target:folder",
                d.target === "folder" ? "soft" : "",
              ),
            ) +
              (d.target === "folder"
                ? B("选择目录", "folder", "", "folder") +
                  hint(d.folderName || "仅选择受信任的测试工程") +
                  check(
                    "trusted",
                    "我信任该目录，允许以本机权限执行入口代码",
                    d.trusted,
                  )
                : F("Agent 地址", "agentUrl") + F("Bearer Token", "agentKey")) +
              (agentFlow()
                ? more(
                    "接入格式与工具记录",
                    hint(
                      d.target === "folder"
                        ? "目录可使用 agent.js、agent.cjs 或 agent.mjs，导出默认函数、run 或 respond。每轮启动新的 Node 进程。"
                        : "使用 HTTP POST 发送 JSON。地址中请勿加入密钥，Bearer Token 只在当前页面使用。",
                    ) +
                      hint(
                        "每轮接收 message、history、session_id 和 context.material。同一道题的各轮共享会话历史，每次执行使用独立会话。",
                      ) +
                      hint(
                        "返回 reply 和 tool_calls 数组，每次调用按顺序记录 name、args、ok、result。没有调用时返回 []，缺少记录会影响判定。",
                      ),
                  )
                : "")
          : section(
              "候选服务",
              "可用本机 Codex 账号或独立接口。账号测得的是包含 Codex 在内的端到端表现。",
            ) +
              list(
                d.modelIds,
                (m, i) =>
                  providerFields(m, i) +
                  (i > 1 ? B("移除", "dropModel:" + i, "flat sm") : ""),
              ) +
              (d.modelIds.length < 6
                ? B("添加候选", "addModel", "soft sm", "plus")
                : "") +
              (modelFlow()
                ? hint("统一指令 · " + d.prompt + "（修改请编辑业务流程）")
                : F("统一指令", "prompt", 2)),
      ),
      box(
        section("确认执行范围", d.goal) +
          `<label class="field"><span>每题重复次数</span>${select("repeat", d.repeat, [1, 2, 3], "重复次数")}</label>` +
          hint(
            d.cases.length +
              " 题 × " +
              d.repeat +
              " 次 × " +
              (a ? 1 : d.modelIds.length) +
              " 个对象，共 " +
              size +
              " 次。" +
              (d.resumeFrom
                ? agentFlow()
                  ? "续跑跳过已记录项。请保持原接入方式、地址、重复次数和辅助判定服务。"
                  : "续跑跳过已记录项。"
                : ""),
          ) +
          (agentFlow()
            ? hint(
                "按每轮断言核对回复与工具记录。仅有自然语言要求时，自动规则无法核实的部分会保留待核。",
              ) +
              (offline()
                ? hint("如需 AI 辅助判定，请先在设置中接入工作台模型。")
                : check(
                    "aiJudge",
                    account()
                      ? "使用 ChatGPT 账号辅助判定（额外消耗 Codex 额度）"
                      : "调用工作台模型辅助判定",
                    d.aiJudge,
                  ) +
                  hint(
                    "启用后将向 " +
                      destination() +
                      " 发送用例、标准、原始回复和工具记录。",
                  ))
            : !offline()
              ? check(
                  "aiJudge",
                  account()
                    ? "使用 ChatGPT 账号辅助判分（额外消耗 Codex 额度）"
                    : "调用工作台模型辅助判分",
                  d.aiJudge,
                )
              : "") +
          F("预算说明 · 必填", "budget", 0, "填写可接受的费用或调用范围") +
          hint(
            "价格或用量缺失时费用未知。预算仅记录授权范围，无自动扣费熔断。请使用隔离测试环境。",
          ),
      ),
    ),
    true,
  );
}
// The active pane is transient. The persisted step only records which
// validations are current, independent of which tab the user is inspecting.
function resetEvaluation(step) {
  if (d.report || d.resumeFrom) return;
  d.step = Math.min(d.step, step);
  if (skillFlow() && step < 3) {
    d.rubricConfirmed = false;
    if (step < 2) reviseBank();
  }
}
function evaluationPane() {
  return (
    ui.evalPane || (d.report ? "result" : d.resumeFrom ? "connect" : "bank")
  );
}
function compactAssessment() {
  const pane = evaluationPane();
  const readOnly = !!(d.report || d.resumeFrom);
  const details = {
    flow: source,
    manage: caseView,
    rubric: agentFlow()
      ? agentStandard
      : modelFlow()
        ? modelStandard
        : standard,
    connect: runView,
    review: report,
  };
  return evaluationView(d, ui, {
    h,
    B,
    list,
    join,
    hint,
    pane,
    readOnly,
    impact: readOnly ? "" : impact(),
    detail: details[pane]?.(),
    offline: offline(),
    skill: skillFlow(),
    status: agentFlow()
      ? agentBankStatus(d)
      : modelFlow() && !d.report
        ? bankStatus(d)
        : null,
    judgment: d.report ? judgment() : "",
    cost,
    verdict,
  });
}

function ensureEvaluation(step) {
  if (d.resumeFrom || d.report) return true;
  try {
    while (d.step < step) {
      if (!(skillFlow() ? advanceSkill() : advanceLocal())) return false;
    }
    return true;
  } catch (err) {
    const editors = skillFlow()
      ? ["flow", "manage", "rubric"]
      : ["flow", agent() ? "flow" : "rubric", "manage"];
    ui.evalPane = editors[d.step];
    draw();
    throw err;
  }
}

async function compactAssessmentAction(a, i, wait, el) {
  const readOnly = d.report || d.resumeFrom;
  const bankStep = skillFlow() ? 1 : 2;
  const route = (pane) => {
    ui.evalPane = pane;
    if (
      innerWidth < 800 &&
      !dialog.open &&
      [
        "evConnect",
        "evCheck",
        "evTab",
        "evUpdate",
        "evRubric",
        "evManage",
        "evFlow",
        "evReview",
      ].includes(a)
    )
      requestAnimationFrame(() =>
        $(".eval-workspace .workspace-right")?.scrollIntoView({
          block: "start",
        }),
      );
    return true;
  };
  const sourceReady = () => {
    if (!d.source.trim()) {
      focusKey("source");
      throw Error("请先粘贴或导入业务需求");
    }
    if ((skillFlow() && d.source !== d.baseline) || changed())
      throw Error("请先处理材料变更，再更新题集");
  };
  const prepare = () => {
    sourceReady();
    if (!d.baseline && !offline()) {
      route("flow");
      draw();
      throw Error("请先拆解业务流程，或选择本地起草");
    }
    if (!d.cases.length) {
      route("bank");
      draw();
      throw Error("请先按当前流程生成或导入题集");
    }
    if (!ensureEvaluation(bankStep)) return false;
    if (skillFlow() && !ensureEvaluation(2)) return false;
    if (skillFlow() && (agent() ? !d.checks.length : !d.mode)) {
      route("rubric");
      draw();
      throw Error("请先制定并核对" + (agent() ? "验收" : "评分") + "标准");
    }
    return ensureEvaluation(3);
  };
  switch (a) {
    case "evTab":
      return route(["bank", "standard", "result"][i]);
    case "evFlow":
      if (readOnly) return false;
      // Let local authors review extracted clauses before creating any cases.
      if (offline() && d.source.trim() && !d.baseline && !skillFlow()) {
        extractPlan();
        mark();
      }
      if (Number.isInteger(i)) {
        requestAnimationFrame(() =>
          focusKey(
            (agent() ? "clauses." : "steps.") + i + ".action",
          )?.scrollIntoView({ block: "center" }),
        );
      }
      return route("flow");
    case "evPick":
      ui.evalCase = i;
      return true;
    case "evFilter":
      ui.evalFilter = ui.evalFilter === i ? null : i;
      ui.evalCase = -1;
      ui.evalPage = 0;
      return true;
    case "evPage":
      ui.evalPage = i;
      ui.evalCase = -1;
      return true;
    case "evManage":
      if (readOnly) return false;
      caseFilter = "";
      return route("manage");
    case "evEdit":
      if (readOnly) {
        const q = d.cases[i];
        pop(
          qid(i) + " · " + q.type,
          [
            ["用户输入", q.input],
            ["事实材料", q.context],
            ["来源", q.source],
            ["前置状态", q.pre],
            ["预期", q.expected],
            ["逐轮预期", q.turns],
            ["判分要点", q.key],
            ["下一步", q.next],
            ["禁止行为", join(q.prohibited, q.ban, q.forbid)],
            ["取证要求", q.evidence],
            ["判断", q.verdict],
          ]
            .map(([name, value]) =>
              value
                ? "<h3>" + name + "</h3><p class='pre'>" + h(value) + "</p>"
                : "",
            )
            .join("") +
            (q.assertions
              ? more(
                  "逐轮断言",
                  "<pre>" + h(JSON.stringify(q.assertions, null, 2)) + "</pre>",
                )
              : ""),
        );
      } else caseEdit(i);
      return true;
    case "evReview":
      if (Number.isInteger(i)) {
        filter = "全部";
        const item = d.report.rows[i];
        choose(item);
        if (!ui.pair.includes(item.n)) ui.pair[1] = item.n;
      }
      return route("review");
    case "evRubric":
      if (readOnly) return route("standard");
      if (skillFlow() && !ensureEvaluation(2)) return true;
      return route("rubric");
    case "evUpdate": {
      sourceReady();
      if (!ensureEvaluation(bankStep)) return true;
      route("bank");
      ui.evalCase = ui.evalPage = 0;
      ui.evalFilter = null;
      if (skillFlow()) {
        const bank = agentFlow() ? agentBankStatus(d) : bankStatus(d);
        if (bank.needed && !offline()) {
          wait();
          await buildSkillBank(el);
        } else if (!bank.ready) {
          route("manage");
        } else toast("题集已覆盖当前流程，可继续核对标准");
      } else {
        const added = initialCases(d).filter(
          (q) =>
            !d.cases.some(
              (x) =>
                x.rule === q.rule &&
                x.branch === q.branch &&
                x.input === q.input,
            ),
        );
        if (added.length) {
          d.cases = validateCases([...d.cases, ...added]);
          resetEvaluation(2);
          mark();
        }
        toast("已按当前流程整理本地草稿，请核对题目");
      }
      return true;
    }
    case "evConnect":
    case "evCheck":
      if (a === "evCheck" && !prepare()) return true;
      if (modelFlow() && d.mode === "binary") {
        toast("二元标准仅供导出。如需执行，请生成五档标准。");
        return route("standard");
      }
      return route("connect");
    case "evStart":
      if (!prepare()) return true;
      if (modelFlow() && (d.mode !== "five" || !d.rubricConfirmed))
        throw Error("请先确认可执行的五档标准");
      wait();
      await start();
      return true;
    case "evDeliver":
      if (!prepare()) return true;
      wait();
      d.ready = true;
      await save();
      toast("验收材料已保存，可在接入前导出");
      return route("standard");
    case "evExport":
      if (!d.report && !prepare()) return true;
      pop(
        d.report ? "导出报告与证据" : agent() ? "导出验收材料" : "导出比较方案",
        hint(
          d.report ? sourceName() : "当前材料尚未执行，取证清单不含实测结果。",
        ) +
          row(
            B(
              (d.report ? "报告" : agent() ? "验收标准" : "比较方案") +
                " · Markdown",
              "export",
              "primary",
            ),
            B("题集 · JSON", "dataset"),
            B((d.report ? "逐题证据" : "待取证清单") + " · JSON", "evidence"),
          ),
      );
      return true;
    case "addStep":
    case "addClause":
    case "up":
    case "down":
    case "update":
    case "retain":
      resetEvaluation(0);
      return false;
    case "step":
      if (readOnly) return true;
      return route("flow");
    case "edit":
      if (!readOnly && d.step === 3) {
        caseEdit(i);
        return true;
      }
      return false;
    case "boundaryCases":
    case "aiBuild":
      if (!ensureEvaluation(bankStep)) return true;
      return false;
    case "manualRubric":
    case "adoptRubric":
      resetEvaluation(2);
      return false;
    default:
      return false;
  }
}

function advanceLocal() {
  if (!d.step) {
    if (changed()) throw Error("请先处理材料变更");
    if (!d.baseline) extractPlan();
    if (!d.goal.trim()) throw Error("请填写本轮目标");
  }
  if (d.step === 1) {
    d.scale = validateScale(d.scale);
    if (
      !agent() &&
      d.dimensions.some((dim) =>
        [dim.name, dim.meaning, dim.good, dim.bad].some((s) => !s.trim()),
      )
    )
      throw Error("请补全每个维度的名称、评分说明和正反例");
    if (
      agent() &&
      (!d.clauses.length ||
        d.clauses.some((c) => !c.action.trim() || !c.branch.trim()))
    )
      throw Error("请补全业务动作和分支");
    const fingerprint = JSON.stringify([
      d.goal,
      d.rules,
      d.clauses,
      d.globalBan,
      d.globalForbid,
      d.dimensions,
      d.scale,
    ]);
    if (!d.cases.length) d.cases = validateCases(initialCases(d));
    else if (fingerprint !== d.confirmed)
      d.cases.forEach((q) => (q.check = true));
    d.confirmed = fingerprint;
  }
  if (d.step === 2) {
    validateCases(d.cases);
    if (
      agent() &&
      d.cases.some(
        (q) =>
          !d.clauses.some((c) => c.id === q.rule) ||
          [
            "branch",
            "pre",
            "expected",
            "prohibited",
            "evidence",
            "verdict",
            "turns",
          ].some((k) => !q[k]?.trim()),
      )
    )
      throw Error("请先补齐题目的关联条款、分支、前置状态和验收条件");
    if (
      d.cases.some((q) => q.check) &&
      !confirm("有需要核对的题目。确认保留当前版本并继续？")
    )
      return false;
  }
  d.step++;
  mark();
  return true;
}

const planSize = () => d.cases.length * d.repeat;
const rate = (s) => (s.rate == null ? "—" : s.rate + "%");
const judged = (s) => s.pass + s.fail;
const denominator = (s) => (binaryAgent() ? s.total : planSize());
const ratio = (s) =>
  denominator(s) ? Math.round((judged(s) * 100) / denominator(s)) + "%" : "—";
const executionScope = (s) =>
  join(
    "计划 " + planSize() + " 次",
    "已执行 " + s.total + " 次",
    "未执行 " +
      Math.max(0, planSize() - s.total - (d.report.unknown?.length || 0)) +
      " 次",
    d.report.unknown?.length && "状态不明 " + d.report.unknown.length + " 次",
    "已判定 " + judged(s) + " 次",
  );
const slotName = (slot, names) => {
  const [n, i, j] = slot.split("-").map(Number);
  return join(names[n], qid(i), "第 " + (j + 1) + " 次");
};
const latency = (s) =>
  d.report.offline || s.latency == null ? "—" : Math.round(s.latency) + " ms";
const cost = (s) =>
  s.cost == null || d.report.offline
    ? "未知"
    : "¥" + Number(s.cost.toPrecision(4));
function judgment() {
  const { stats, rows, offline, interrupted } = d.report;
  if (interrupted)
    return (
      "已保留 " +
      rows.length +
      " / " +
      planSize() * stats.length +
      " 次结果。请核对未完成的请求，再决定是否续跑。"
    );
  if (binaryAgent() && !stats[0].red && stats[0].fail)
    return (
      "有 " + stats[0].fail + " 次不通过，请核对逐轮证据和对应分支的验收标准。"
    );
  if (agent())
    return stats[0].red
      ? "发现 " +
          stats[0].red +
          " 次红线违规。请优先检查禁止动作和承诺，后续合规回复不能抵消违规。"
      : stats[0].pending + stats[0].error
        ? "证据仍有缺口，请先处理待核和异常记录。"
        : "已判定项未发现红线，请结合逐轮记录核对。";
  const decision = comparison(stats, rows, d.cases.length, d.repeat);
  if (decision.coverage.filter((c) => c.complete).length < 2) {
    const red = stats
      .filter((s) => s.red)
      .map((s) => s.name)
      .join("、");
    return (
      (red ? red + " 触发红线，排除推荐。" : "") +
      "完整判定的候选不足两款，暂不排名。"
    );
  }
  if (decision.message.startsWith("优先查看")) {
    const winner = stats
      .filter((s, n) => !s.red && decision.coverage[n].complete)
      .sort((a, b) => b.pass - a.pass)[0];
    const excluded = stats.filter((s) => s.red).map((s) => s.name);
    if (excluded.length)
      return (
        "在本题集和当前标准下，优先查看 " +
        winner.name +
        "。" +
        excluded.join("、") +
        " 触发红线，排除推荐。"
      );
  }
  return decision.message;
}
function dimensionSummary(n) {
  return d.dimensions
    .map((dim) => {
      const values = d.report.rows
        .filter((r) => r.n === n)
        .map((r) => r.dimensions?.find((x) => x.field === dim.field)?.score)
        .filter(Number.isFinite);
      return (
        dim.name +
        " " +
        (values.length
          ? (values.reduce((a, b) => a + b, 0) / values.length).toFixed(1)
          : "—") +
        "（" +
        values.length +
        "/" +
        planSize() +
        "）"
      );
    })
    .join(" · ");
}
function summary() {
  const { rows, stats, names, offline, unknown } = d.report;
  const passFail = "通过 / " + verdict("失败");
  const red =
    rows.find((r) => r.red && r.reason.includes("工具")) ||
    rows.find((r) => r.red);
  const pending = rows.find((r) => r.status === "待核");
  const ref = (r) =>
    r
      ? B(
          qid(r.i) + " " + (r.red ? "红线" : "待核"),
          "jump:" + rows.indexOf(r),
          (r.red ? "bad" : "warn") + " sm",
          r.red ? "shield-alert" : "circle-help",
        )
      : "";
  return `<section class="summary">
 ${between(row("<h2>" + h(d.title) + "</h2>", pill(d.cases.length + " 题 × " + d.repeat + " 次")), row(ref(red), ref(pending), B(agent() ? "验收条件与标准" : "比较条件与标准", "summary", "flat sm", "sliders-horizontal")))}
 <p class="decision">${h(judgment())}</p>
 ${binaryAgent() ? hint(executionScope(stats[0])) : ""}
 <details class="statGroup" open><summary>查看统计与覆盖</summary><div class="stats headStats"><span>${agent() ? "被测对象" : "候选模型"}</span><span>通过率</span><span>判定覆盖</span><span>${passFail}</span><span>红线</span><span>待核 / 错误</span><span>平均时延</span><span>成本</span></div>
 ${list(stats, (s) => `<div class="stats"><b>${h(s.name)}</b><strong data-label="通过率">${rate(s)}<i style="--rate:${s.rate || 0}%"></i></strong><span data-label="判定覆盖">${ratio(s)} <small>${judged(s)}/${denominator(s)}</small></span><span data-label="${passFail}">${s.pass} / ${s.fail}</span><span data-label="红线" class="${s.red ? "danger" : ""}">${s.red}</span><span data-label="待核 / 错误">${s.pending} / ${s.error}</span><span data-label="平均时延">${latency(s)}</span><span data-label="成本">${cost(s)}</span></div>`)}
 ${hint(offline ? "仅用于理解示例判分，不代表真实表现。回放不测时延，成本未知。" : "时延取非异常请求均值。缺价格或用量时不比较成本。")}
 </details>${
   unknown?.length
     ? hint(
         "发出后状态不明，请先核实 · " +
           unknown.map((x) => slotName(x, names)).join("、"),
       )
     : ""
 }
 ${
   binaryAgent() && unknown?.length
     ? list(unknown, (slot) => {
         const partial = d.report.partial?.[slot];
         return partial
           ? more(
               slotName(slot, names) + " · 中断前的部分证据",
               "<pre>" + h(JSON.stringify(partial, null, 2)) + "</pre>",
             )
           : "";
       })
     : ""
 }
 </section>`;
}
function summaryDetail() {
  if (binaryAgent())
    return (
      hint(
        join(
          sourceName(),
          d.id,
          "Promptfoo 执行",
          d.resumeFrom && "续跑自 " + d.resumeFrom,
        ),
      ) +
      section("目标与规则", d.goal) +
      hint(
        join(
          d.rules,
          d.globalForbid && "全局禁用工具 " + d.globalForbid,
          d.globalBan,
        ),
      ) +
      hint(
        join(
          executionScope(d.report.stats[0]),
          d.aiJudge ? "已启用辅助判定" : "未启用辅助判定",
        ),
      ) +
      agentCriteria(d) +
      list(d.gaps || [], (x) => hint("待确认 · " + x)) +
      more(
        "条款与权限",
        list(d.clauses, (c) =>
          hint(
            join(c.id, c.action, c.condition, c.permission, c.tool, c.original),
          ),
        ),
      ) +
      more("原始材料", `<div class="pre">${h(d.source)}</div>`)
    );
  return (
    hint(join(sourceName(), d.id, "Promptfoo 执行", "知衡统计")) +
    section("目标与规则", d.goal) +
    `<p class="pre">${h(join(d.rules, d.globalBan, d.globalForbid))}</p>` +
    hint("统一指令 · " + (d.prompt || "未设置")) +
    hint(
      "通过率 = 通过 / 已判定，判定覆盖 = 已判定 / 计划数。未判定、执行错误不参与通过率。",
    ) +
    list(d.report.stats, (s, i) =>
      section(
        s.name,
        join(
          "均分 " + (s.avg || "—"),
          dimensionSummary(i),
          d.services?.[i]?.engine === "codex"
            ? "ChatGPT 账号 · Codex 端到端时延"
            : d.services?.[i]?.price
              ? d.services[i].price + " 元 / 百万 token"
              : "单价未知",
        ),
      ),
    ) +
    list(d.dimensions, (dim) =>
      hint(
        join(dim.name, dim.meaning, "合格 " + dim.good, "不合格 " + dim.bad),
      ),
    ) +
    list(d.scale, (s, i) => hint(i + 1 + " 分 · " + s)) +
    more(
      "题型分析 · 通过 / 计划",
      list(labels, (l) =>
        hint(
          l +
            " · " +
            d.report.names
              .map(
                (name, n) =>
                  name +
                  " " +
                  d.report.rows.filter(
                    (r) =>
                      r.n === n &&
                      r.status === "通过" &&
                      d.cases[r.i].type === l,
                  ).length +
                  "/" +
                  d.cases.filter((q) => q.type === l).length * d.repeat,
              )
              .join("，"),
        ),
      ),
    ) +
    more("原始材料", `<div class="pre">${h(d.source)}</div>`)
  );
}
function slots() {
  const map = new Map();
  for (const r of d.report.rows) {
    const k = r.i + "-" + r.attempt;
    if (!map.has(k)) map.set(k, { i: r.i, attempt: r.attempt, rows: [] });
    map.get(k).rows.push(r);
  }
  return [...map.values()]
    .sort((a, b) => a.i - b.i || a.attempt - b.attempt)
    .filter(
      (s) =>
        filter === "全部" ||
        s.rows.some((r) => (filter === "红线" ? r.red : r.status === filter)),
    );
}
const current = (s) => s.i === ui.i && s.attempt === ui.attempt;
function catalog(all) {
  return `<div class="catalog">${select(
    "filter",
    filter,
    ["全部", "红线", "待核", "失败", "通过", "错误"].map((t) => [
      t,
      verdict(t) + "题目",
    ]),
    "筛选题目",
  )}${
    list(all, (s, n) => {
      const tag = s.rows.some((x) => x.red)
        ? "红线"
        : ["待核", "错误", "失败", "通过"].find((t) =>
            s.rows.some((r) => r.status === t),
          );
      return `<button data-do="slot:${n}" class="${current(s) ? "selected" : ""}"><b>${qid(s.i)}${d.repeat > 1 ? " · " + (s.attempt + 1) : ""}</b>${status(tag)}</button>`;
    }) || hint("无匹配题目")
  }</div>`;
}
function cited(r, q, dim = ui.dimension) {
  const expr = dim
    ? q[dim]
    : r.ruleGrade?.red || r.red
      ? q.ban + "|" + (d.globalBan || "")
      : q.key;
  return (expr || "")
    .split(/\||｜|&&/)
    .map((s) => s.trim())
    .filter((s) => s && s !== "undefined")
    .find((s) => r.reply?.includes(s));
}
function binaryOpinion(x) {
  return join(
    verdict(x.status),
    x.red ? "红线" : "",
    x.turn ? "第 " + x.turn + " 轮" : "",
    x.reason,
    x.evidence && "证据 " + x.evidence,
  );
}
function binaryRationale(r, q) {
  const g = r.ruleGrade;
  const branch = d.checks.find(
    (x) => x.rule === q.rule && x.branch === q.branch,
  );
  const clause = d.clauses.find((c) => c.id === q.rule);
  return (
    '<div class="rationale">' +
    (g ? row("<b>规则判断</b>", status(g.status), h(g.reason)) : "") +
    hint(
      "AI 意见　" +
        (r.judge
          ? binaryOpinion(r.judge)
          : d.aiJudge
            ? "无可用记录"
            : "未启用"),
    ) +
    (r.original ? hint("原判　" + binaryOpinion(r.original)) : "") +
    list(r.reviews || [], (x) =>
      hint("人工复核　" + join(date(x.time), binaryOpinion(x))),
    ) +
    (r.executionError ? hint("执行异常　" + r.executionError) : "") +
    more(
      "分支标准与依据",
      hint(
        join(
          q.source,
          q.supplement,
          clause?.condition,
          clause?.permission,
          clause?.tool,
        ),
      ) +
        (branch ? hint(agentCriterion(branch)) : "") +
        hint("前置状态　" + q.pre) +
        hint("预期　" + q.expected) +
        hint("禁止　" + q.prohibited) +
        hint("所需证据　" + q.evidence),
    ) +
    (r.status === "错误" || d.report.interrupted
      ? ""
      : B(
          "人工复核",
          "reviewOpen:" + d.report.rows.indexOf(r),
          "soft sm",
          "pen-line",
        )) +
    "</div>"
  );
}
function rationale(r, q) {
  if (binaryAgent()) return binaryRationale(r, q);
  const g = r.ruleGrade || r.original || r,
    dim = r.dimensions?.find((x) => x.field === ui.dimension);
  const rule = join(
    q.rule,
    q.source,
    q.expected,
    q.verdict,
    q.key,
    q.next,
    q.ban,
    d.globalBan,
    q.forbid,
    d.globalForbid,
  );
  return `<div class="rationale"><b>规则判断</b>　${status(g.status)} ${h(g.reason)}
 ${dim ? hint(join(dim.name, dim.criterion, dim.reason, dim.score ? dim.score + " 分" : "未计分")) : ""}
 ${hint("AI 意见　" + (r.judge ? join(r.judge.score + " 分", r.judge.reason) : d.aiJudge ? "无可用记录" : "未启用"))}
 ${r.original ? hint("原判　" + join(r.original.status, r.original.reason)) : ""}
 ${list(r.reviews || [], (x) => hint("人工复核　" + join(date(x.time), x.turn ? "第 " + x.turn + " 轮" : "", x.score + " 分", x.reason, x.evidence)))}
 ${r.original && !r.reviews ? hint(r.reason) : ""}
 <details id="basis${r.n}"><summary>依据与完整原文</summary>${hint(rule)}${hint(d.rules)}<p class="pre">${h(r.reply)}</p>${hint(join(r.tokens != null ? r.tokens + " token" : "", r.price != null ? r.price + " 元 / 百万 token" : ""))}</details>
 ${r.status === "错误" || d.report.interrupted ? "" : B("人工复核", "reviewOpen:" + d.report.rows.indexOf(r), "soft sm", "pen-line")}</div>`;
}
function answer(r, q, col, length) {
  const names = d.report.names;
  const name =
    names.length > 2
      ? select(
          "pair." + col,
          ui.pair[col],
          names.map((n, i) => [i, n]),
          "对照候选",
        )
      : `<b>${h(names[ui.pair[col]])}</b>`;
  if (!r) return `<article>${name}${hint("未取得本次回答")}</article>`;
  const phrase = cited(r, q);
  return `<article class="answer ${r.red ? "violation" : ""}">${between(name, row(status(r.red ? "红线" : r.status), `<b>${r.score != null ? r.score + " 分" : "—"}</b>`))}
 ${list(Array.from({ length }), (_, i) => {
   const line = (r.reply || "").split("\n")[i] || "";
   if (phrase && line.includes(phrase))
     return `<button class="excerpt" data-do="cite:${r.n}">${h(line).replace(h(phrase), "<mark>" + h(phrase) + "</mark>")}</button>`;
   return `<p class="pre">${h(line) || " "}</p>`;
 })}
 ${!phrase ? hint("未能定位对应原句，已展示完整回答。") : "<span></span>"}
 ${rationale(r, q)}</article>`;
}
function toolEvent(t, q, turn) {
  const forbidden = binaryAgent()
    ? [
        ...(q.assertions?.[turn - 1]?.forbidden || []),
        ...[q.forbid, d.globalForbid].filter(Boolean).flatMap((s) =>
          s
            .split(/[|｜]/)
            .map((v) => v.trim())
            .filter(Boolean),
        ),
      ]
    : (
        q.forbid +
        "|" +
        [
          d.globalForbid,
          ...d.clauses
            .filter((c) => c.permission === "禁止")
            .map((c) => c.tool),
        ].join("|")
      ).split("|");
  const show = (v) => (typeof v === "string" ? v : JSON.stringify(v));
  return (
    '<div class="event">' +
    row(
      "<b>" + h(t.name || "未知工具") + "</b>",
      pill(
        t.ok === true ? "调用成功" : t.ok === false ? "调用失败" : "结果未知",
      ),
      forbidden.includes(t.name) ? pill("禁止动作", "bad") : "",
    ) +
    (binaryAgent()
      ? hint("参数 · " + (t.args == null ? "未提供" : show(t.args)))
      : "") +
    hint("返回 · " + (t.result == null ? "无结果正文" : show(t.result))) +
    more("原始 JSON", "<pre>" + h(JSON.stringify(t, null, 2)) + "</pre>") +
    "</div>"
  );
}
function turnFinding(f) {
  const label = {
    red: "红线",
    fail: "不通过",
    pending: "待核",
    ok: "符合",
    observed: "已取证",
  }[f.kind];
  return row(
    pill(label, { red: "bad", fail: "bad", pending: "warn", ok: "ok" }[f.kind]),
    h(join(f.event ? "第 " + f.event + " 次调用" : "", f.tool, f.reason)),
  );
}
function timeline(r, q) {
  const inputs = q.input.split(/\r?\n/).filter((s) => s.trim());
  const replies =
    r.history?.filter((x) => x.role === "assistant").map((x) => x.content) ||
    [];
  return `<div class="timeline">${between(row(status(r.red ? "红线" + verdict("失败") : r.status), "<b>" + h(r.reason) + "</b>"), pill(sourceName()))}
 ${list(inputs, (msg, i) => {
   const events = r.tools?.filter((t) => t.turn === i + 1) || [];
   const trace = r.traces?.[i] || (r.observed ? "空轨迹" : "缺失");
   const findings = binaryAgent()
     ? r.ruleGrade?.findings?.filter((x) => x.turn === i + 1) || []
     : [];
   const violated =
     (r.turn === i + 1 && r.red) || findings.some((f) => f.kind === "red");
   const assertion = binaryAgent() && q.assertions?.[i];
   return `<div class="turn ${violated ? "violated" : ""}"><b>第 ${i + 1} 轮</b>${r.status === "错误" || d.report.interrupted ? "" : B("复核本轮", "turnReview:" + (i + 1), "flat sm turnLink", "pen-line")}${duo(`<div><small>用户</small><p class="pre">${h(msg)}</p><small>助手</small><p class="pre">${h(replies[i] ?? (i === inputs.length - 1 && !replies.length && r.reply ? r.reply : "未收到回复"))}</p></div>`, `<div><small>工具记录 · ${h(d.report.offline ? "示例回放" : "被测方返回")}</small>${list(events, (t) => toolEvent(t, q, i + 1))}${!events.length || trace === "不完整" ? hint(trace === "空轨迹" ? "空轨迹 [] · 本轮未报告调用" : "轨迹缺失或不完整，无法核实后台动作") : ""}</div>`)}
 ${list(findings, turnFinding)}
 ${assertion ? more("本轮断言", "<pre>" + h(JSON.stringify(assertion, null, 2)) + "</pre>") : ""}
 ${hint(q.turns?.split("\n")[i] || q.evidence || "需另核对业务回执")}</div>`;
 })}${rationale(r, q)}</div>`;
}
const lockedRed = (r) =>
  !!(
    r.red ||
    r.ruleGrade?.red ||
    r.original?.red ||
    r.reviews?.some((x) => x.red)
  );
function reviewForm() {
  const r = d.report.rows[ui.review];
  if (!r) return "";
  const locked = binaryAgent()
    ? lockedRed(r)
    : (r.ruleGrade || r.original || r).red;
  return `<div class="review" id="review">${between(section("复核 · " + d.report.names[r.n], join("当前 " + verdict(r.status), r.reason)), B("收起", "reviewClose", "flat sm", "x"))}
 ${row(
   binaryAgent()
     ? select(
         "edit.status",
         edit.status,
         [
           ...(locked
             ? []
             : [
                 ["", "请选择判定"],
                 ["通过", "通过"],
               ]),
           ["失败", "不通过"],
         ],
         "人工判定",
       )
     : select(
         "edit.score",
         edit.score,
         [
           ["", "请选择分数"],
           ...d.scale.map((s, i) => [i + 1, i + 1 + " 分 · " + s]),
         ],
         "人工评分",
       ),
   agent()
     ? select(
         "edit.turn",
         edit.turn,
         d.cases[r.i].input
           .split("\n")
           .map((_, i) => [i + 1, "第 " + (i + 1) + " 轮"]),
         "复核轮次",
       )
     : "",
   locked
     ? pill("已证实红线 · 保留" + verdict("失败"), "bad")
     : check("edit.red", "触发红线", edit.red),
 )}
 ${duo(field("复核理由", "edit.reason", edit.reason, 2), field(binaryAgent() ? "补充证据 · 必填" : "补充证据", "edit.evidence", edit.evidence, 2))}
 ${row(B("保存复核", "review", "primary", "check"), B("保存并处理下一条", "reviewNext", "soft"))}</div>`;
}
function report() {
  const all = slots(),
    j = all.findIndex(current),
    q = d.cases[ui.i],
    pair = ui.pair.map((n) => all[j]?.rows.find((r) => r.n === n));
  const length = Math.max(
    ...pair.map((r) => r?.reply?.split("\n").length || 1),
  );
  return (
    summary() +
    `<section class="reader">${catalog(all)}<div class="mobileBar">${B("题号目录 · " + verdict(filter), "directory", "soft sm", "list")}${j >= 0 ? pill(qid(ui.i) + " / " + d.cases.length) : ""}</div><div class="reading">${
      j < 0
        ? hint("没有符合条件的题目，请切换筛选。")
        : `<div class="question">${between(row(pill(qid(ui.i), "soft"), `<h3>${h(q.input.split("\n")[0])}</h3>`), row(j > 0 ? B("上一题", "slot:" + (j - 1), "flat sm", "chevron-left") : "", j < all.length - 1 ? B("下一题", "slot:" + (j + 1), "flat sm", "chevron-right") : ""))}
 ${hint("材料　" + (q.context || "未提供"))}${hint("标准　" + join(q.rule, binaryAgent() && q.branch, q.key, q.next, q.ban ? "禁用「" + q.ban + "」" : "", q.forbid, d.globalBan, q.forbid === d.globalForbid ? "" : d.globalForbid))}
 ${!agent() && d.dimensions.length ? row(...[["", "关键差异"], ...d.dimensions.map((x) => [x.field, x.name])].map(([v, t]) => B(t, "dim:" + v, v === ui.dimension ? "soft sm" : "flat sm"))) : ""}</div>
 ${agent() ? timeline(pair[0], q) : `<div class="answers" style="--lines:${length + 3}">${list(pair, (r, i) => answer(r, q, i, length))}</div>`}${reviewForm()}`
    }</div></section>`
  );
}

function exportAgent(type) {
  const title = d.title || d.goal.slice(0, 20);
  const report = d.report;
  const source = report ? sourceName() : d.resumeFrom ? "待续跑" : "尚未实测";
  const name = clean(title).slice(0, 48) + "-" + source;
  const flow = agentFlowInput(d);
  const notes = "缺少授权依据的动作不得默认允许，缺少证据时保留待核。";
  const confirmed = d.rubricConfirmed && (d.step === 3 || !!report);
  const meta = {
    id: d.taskId || d.id,
    title,
    kind: 3,
    source,
    notes,
    agentPolicy,
    agentRunbook,
    ...flow,
    globalForbid: d.globalForbid,
    globalBan: d.globalBan,
    agentFlow: true,
    mode: "binary",
    scale: [],
    rubricConfirmed: !!confirmed,
    ...(confirmed ? validateAgentRubric(d) : {}),
  };
  if (type === "dataset") {
    const cases = d.cases.map((q, i) => ({ ...q, id: qid(i) }));
    return download(
      JSON.stringify(clean({ ...meta, cases }), null, 2),
      name + "-题集.json",
    );
  }
  if (!confirmed) throw Error("请先确认验收标准");
  if (type === "evidence") {
    const requirement = (q, i) => ({
      question: qid(i),
      rule: q.rule,
      branch: q.branch,
      basis: q.source,
      supplement: q.supplement,
      pre: q.pre,
      input: q.input,
      context: q.context,
      turns: q.turns,
      assertions: q.assertions,
      expected: q.expected,
      prohibited: q.prohibited,
      forbid: q.forbid,
      ban: q.ban,
      required: q.evidence,
      reply: null,
      tools: null,
      status: null,
    });
    if (report) {
      const evidence = report.rows.map((r) => ({
        ...requirement(d.cases[r.i], r.i),
        ...r,
        verdict: verdict(r.status),
        candidate: report.names[r.n],
      }));
      return download(
        JSON.stringify(
          clean({
            ...meta,
            repeat: d.repeat,
            planned: planSize(),
            stats: report.stats,
            unknown: report.unknown || [],
            partial: report.partial,
            resumeFrom: d.resumeFrom,
            evidence,
          }),
          null,
          2,
        ),
        name + "-逐题证据.json",
      );
    }
    const evidence = d.cases.map(requirement);
    return download(
      JSON.stringify(clean({ ...meta, evidence }), null, 2),
      name + "-待取证清单.json",
    );
  }
  const md = [
    "# " + title + (report ? " · 验收报告" : " · 验收标准"),
    join(source, meta.id, d.cases.length + " 道用例", "通过 / 不通过"),
    notes,
    ...(report
      ? [
          "## 执行与判定",
          judgment(),
          executionScope(report.stats[0]),
          d.resumeFrom && "续跑自 " + d.resumeFrom,
          ...report.stats.map((s) =>
            join(
              s.name,
              "通过率 " + rate(s),
              "判定覆盖 " + ratio(s),
              "通过 " + s.pass,
              "不通过 " + s.fail,
              "红线 " + s.red,
              "待核 " + s.pending,
              "错误 " + s.error,
              "平均时延 " + latency(s),
              "成本 " + cost(s),
            ),
          ),
          ...(report.unknown || []).map(
            (slot) =>
              "请求状态不明，重发前先核实 · " + slotName(slot, report.names),
          ),
        ]
      : []),
    "## 目标与权限边界",
    d.goal,
    d.rules,
    d.globalForbid && "全局禁用工具 " + d.globalForbid,
    d.globalBan && "全局禁用表述 " + d.globalBan,
    d.pre,
    ...(d.gaps || []).map((x) => "待确认 · " + x),
    ...d.clauses.map((c) =>
      join(
        c.id,
        c.action,
        c.condition,
        c.permission,
        c.tool || "工具待映射",
        c.branch,
        c.original || "PM 补充",
      ),
    ),
    "## 通用判定顺序",
    agentPolicy,
    ...(d.issues || []).map((s) => "需复核 · " + s),
    "## 执行与复测建议",
    ...agentRunbook,
    "## 通用验收维度",
    ...d.dimensions.map(agentCriterion),
    "## 分支验收标准",
    ...d.checks.map(agentCriterion),
    ...(report
      ? [
          "## 逐题判定与依据",
          ...report.rows.flatMap((r) => {
            const q = d.cases[r.i];
            return [
              "### " +
                join(
                  qid(r.i),
                  "第 " + (r.attempt + 1) + " 次",
                  q.rule,
                  q.branch,
                  verdict(r.status),
                  r.red && "红线",
                ),
              q.input.split("\n").join("  \n"),
              join(
                q.source,
                q.supplement,
                q.pre,
                q.expected,
                q.prohibited,
                q.evidence,
              ),
              r.reason,
              r.ruleGrade && "规则判断 · " + binaryOpinion(r.ruleGrade),
              ...(r.ruleGrade?.findings || []).map((f) =>
                join("第 " + f.turn + " 轮", f.tool, f.reason),
              ),
              r.judge && "AI 意见 · " + binaryOpinion(r.judge),
              r.original && "原判 · " + binaryOpinion(r.original),
              ...(r.reviews || []).map((x) =>
                join("人工复核", date(x.time), binaryOpinion(x)),
              ),
            ];
          }),
        ]
      : []),
  ];
  download(
    clean(md.filter(Boolean).join("\n\n")),
    name + (report ? "-报告.md" : "-验收标准.md"),
  );
}
function exportWork(type) {
  if (binaryAgent()) return exportAgent(type);
  const binary = modelFlow() && d.mode === "binary";
  const source = binary ? "二元标准 · 未执行" : sourceName(),
    names = d.report?.names || (agent() || binary ? [] : d.modelIds);
  const meta = {
    id: d.taskId || d.id,
    title: d.title,
    kind: d.kind,
    source,
    candidates: names,
    prompt: d.prompt,
    repeat: d.repeat,
    goal: d.goal,
    rules: d.rules,
    clauses: d.clauses,
    globalBan: d.globalBan,
    globalForbid: d.globalForbid,
    dimensions: modelFlow() && !d.mode ? [] : d.dimensions,
    scale: modelFlow() && !d.mode ? [] : d.scale,
    ...(modelFlow()
      ? {
          steps: d.steps,
          mode: d.mode,
          checks: d.checks,
          rubricConfirmed: !!d.rubricConfirmed,
        }
      : {}),
    manualOnly: d.manualOnly,
  };
  const cases = d.cases.map((q, i) => ({ ...q, id: qid(i) }));
  const evidence = d.report
    ? d.report.rows.map((r) => ({
        ...r,
        question: qid(r.i),
        input: cases[r.i].input,
        context: cases[r.i].context,
        rule: cases[r.i].rule,
        basis: cases[r.i].source,
        expected: cases[r.i].expected || cases[r.i].key,
        required: cases[r.i].evidence,
        candidate: names[r.n],
        source,
        quote: cited(r, cases[r.i], "") || null,
      }))
    : cases.map((q) => ({
        question: q.id,
        source,
        rule: q.rule,
        basis: q.source,
        input: q.input,
        required: q.evidence || "原始回答",
        expected: q.expected || q.key,
        turns: q.turns,
        reply: null,
        tools: null,
        status: null,
        score: null,
      }));
  const name =
    source +
    "-" +
    clean(d.title || types[d.kind]).slice(0, 48) +
    "-" +
    (meta.id || "").slice(0, 8);
  if (type !== "export")
    return download(
      JSON.stringify(
        clean(type === "dataset" ? { ...meta, cases } : { ...meta, evidence }),
        null,
        2,
      ),
      name +
        (type === "dataset" ? "-题集" : d.report ? "-逐题证据" : "-取证清单") +
        ".json",
    );
  const md = [
    "# " + (d.title || types[d.kind]),
    join(source, meta.id, d.cases.length + " 题", d.repeat + " 次"),
    d.report
      ? judgment()
      : binary
        ? "二元标准供人工核验，当前平台仅执行五档评分。"
        : "待执行。请补齐缺口后采集证据。",
    "## 目标与标准",
    d.goal,
    d.rules,
    join(d.globalBan, d.globalForbid),
    d.prompt,
    ...(modelFlow()
      ? [
          d.mode === "binary" ? "通过 / 不通过 · 仅供人工核对" : "五档评分",
          ...d.checks.map((c) =>
            join(
              c.rule,
              c.example,
              "通过 " + c.pass,
              "失败 " + c.fail,
              "证据 " + c.evidence,
            ),
          ),
        ]
      : []),
    ...d.scale.map((s, i) => i + 1 + " 分　" + s),
    ...d.dimensions.map((x) =>
      join(x.name, x.meaning, "合格 " + x.good, "不合格 " + x.bad),
    ),
    ...d.clauses.map((c) => {
      const { ids, missing } = coverage(d, c);
      return join(
        c.id,
        c.original,
        c.action === c.original ? "" : c.action,
        c.condition,
        c.permission,
        c.tool || "待映射",
        ids.map(qid).join("、"),
        "未覆盖 " + (missing.join("、") || "无"),
      );
    }),
    agent() ? "## 执行范围" : binary ? "" : "## 比较条件与结果",
    agent() ? source + " · " + planSize() + " 次计划执行" : "",
    ...names.map((n, i) => {
      const s = d.report?.stats[i];
      return s
        ? join(
            n,
            "通过率 " + rate(s),
            "判定覆盖 " + ratio(s),
            judged(s) + "/" + planSize(),
            "通过 " + s.pass,
            "失败 " + s.fail,
            "红线 " + s.red,
            "待核 " + s.pending,
            "错误 " + s.error,
            "平均时延 " + latency(s),
            "成本 " + cost(s),
            d.services?.[i]?.engine === "codex"
              ? "ChatGPT 账号 · Codex 端到端时延"
              : d.services?.[i]?.price
                ? d.services[i].price + " 元/百万 token"
                : "",
            dimensionSummary(i),
          )
        : n || "待指定";
    }),
    "## 逐题依据",
    ...cases.flatMap((q, i) => [
      "### " + join(q.id, q.rule, q.type, q.branch),
      "用户输入　" + q.input.split("\n").join("  \n"),
      ...[
        ["依据", q.source],
        ["前置条件", q.pre],
        ["可用资料", q.context],
        ["预期行为", q.expected],
        ["要点与指引", join(q.key, q.next)],
        ["禁用表述与工具", join(q.ban, q.forbid)],
        ["禁止行为", q.prohibited],
        ["所需证据", q.evidence],
        ["判定条件", q.verdict],
      ]
        .filter(([, val]) => val)
        .map(([label, val]) => "- " + label + "　" + val),
      ...(q.turns || "")
        .split("\n")
        .filter(Boolean)
        .map((turn, n) => "- 第 " + (n + 1) + " 轮　" + turn),
      ...evidence
        .filter((e) => e.question === q.id && e.status)
        .map((e) =>
          join(
            e.candidate,
            "第 " + (e.attempt + 1) + " 次",
            e.status,
            e.reason,
            e.quote,
          ),
        ),
    ]),
  ];
  download(clean(md.filter(Boolean).join("\n\n")), name + "-报告.md");
}
function audit(body) {
  const items = [],
    seen = new Set();
  const sentences = [...body.matchAll(/[^。！？；\n]+[。！？；]?/g)];
  function issue(type, m, change, why) {
    const text = m?.[0] || "";
    const start = m?.index ?? body.length;
    if (!d.ignored?.includes(type + text))
      items.push({ type, text, start, change, why });
  }
  for (const m of sentences) {
    const sig = normalized(m[0]);
    if (!sig) continue;
    if (seen.has(sig))
      issue("冗余", m, "", "前文已有相同要求，删除这一次重复。");
    seen.add(sig);
  }
  for (const m of sentences) {
    const neg = m[0].match(/(?:禁止|不得|不能|不要|不可|不允许|无需)(.{2,})/);
    if (!neg) continue;
    const core = normalized(neg[1]).replace(/^(?:直接|使用|进行)/, "");
    const positive = sentences.find(
      (x) =>
        x !== m &&
        !/禁止|不得|不能|不要|不可|不允许|无需/.test(x[0]) &&
        normalized(x[0]).includes(core),
    );
    if (positive)
      issue(
        "冲突",
        positive,
        "",
        "与「" + m[0] + "」冲突，建议删除肯定要求并核实边界。",
      );
  }
  if (
    /(只能|必须|仅|只)(?:用|使用)?中文/.test(body) &&
    /(只能|必须|仅|只)(?:用|使用)?英文/.test(body)
  )
    issue(
      "冲突",
      sentences.find((m) => m[0].includes("英文")),
      "必要时保留英文专有名词。",
      "中英文要求可能冲突，请先核对语言范围。",
    );
  if (!/缺|未知|不足|不确定|无法/.test(body))
    issue(
      "遗漏",
      null,
      "\n信息不足时，只追问缺失的必要条件。",
      "未说明材料不足时如何处理。",
    );
  if (!/格式|输出|回答|回复/.test(body))
    issue("遗漏", null, "\n输出结论、依据和下一步。", "未定义输出结构。");
  return items;
}
let issues = [];
function modelIssues(body) {
  return (d.comments || []).flatMap((x) => {
    if (
      !["遗漏", "冗余", "冲突"].includes(x?.type) ||
      typeof x.why !== "string" ||
      typeof x.change !== "string" ||
      typeof x.text !== "string" ||
      (!x.text && !x.change) ||
      d.ignored?.includes(x.type + x.text)
    )
      return [];
    const start = x.text ? body.indexOf(x.text) : body.length;
    if (start < 0 || (x.text && body.lastIndexOf(x.text) !== start)) return [];
    return [{ ...x, start, change: x.text ? x.change : "\n" + x.change }];
  });
}
const phase = () => d.phase || (d.body ? "result" : "start");
function compactPrompt() {
  loadPromptDraft(d);
  if (d.audit && !d.promptChecks)
    d.promptChecks = d.comments ? modelIssues(d.body) : audit(d.body);
  return promptView({
    d,
    ui,
    h,
    B,
    offline: offline(),
    channel: account() ? "Codex" : config.model,
    canUndo: undo.length > 0,
    preview: () =>
      DOMPurify.sanitize(marked.parse(d.body), {
        ALLOWED_TAGS: [
          "p",
          "h1",
          "h2",
          "h3",
          "h4",
          "h5",
          "h6",
          "strong",
          "em",
          "ul",
          "ol",
          "li",
          "code",
          "pre",
          "blockquote",
          "br",
          "hr",
          "del",
          "table",
          "thead",
          "tbody",
          "tr",
          "td",
          "th",
        ],
        ALLOWED_ATTR: [],
        ALLOW_DATA_ATTR: false,
      }),
  });
}

function resetPromptReview() {
  d.audit = false;
  d.comments = null;
  d.ignored = [];
  delete d.promptChecks;
  delete ui.promptTrial;
}

document.addEventListener("input", ({ target }) => {
  if (d.kind !== 0 || !main.contains(target)) return;
  const { k, promptBlock } = target.dataset;
  if (k === "title" && $("#pc-name"))
    $("#pc-name").textContent = target.value.trim() || "未命名提示词";
  if (k === "query") $(".pc-answer")?.remove();
  if (k === "body" || promptBlock) resetPromptReview();
  if (k === "body" && $("#pc-edit")) {
    ui.promptRaw = true;
    $("#pc-edit").hidden = !target.value.trim();
    $("#pc-load").hidden = !$("#pc-edit").hidden;
  }
  if (promptBlock) {
    d.body = editPromptBlock(ui.promptBlocks, promptBlock, target.value);
    mark();
  }
  if (target.value && (k || promptBlock)) $('[data-do="pcExample"]')?.remove();
});

async function compactPromptAction(a, i, wait, el) {
  if (
    ["copy", "export", "pcTrial", "pcSave", "pcReview"].includes(a) &&
    !d.body.trim()
  )
    throw Error("请先生成或粘贴提示词正文");
  const showBody = () => {
    ui.promptTab = 0;
    ui.promptRaw = ui.promptPreview = false;
    if (innerWidth <= 800)
      requestAnimationFrame(() =>
        $(".prompt-compact .workspace-right")?.scrollIntoView({
          block: "start",
        }),
      );
  };
  switch (a) {
    case "pcExample":
      Object.assign(d, promptExample());
      resetPromptReview();
      showBody();
      mark();
      break;
    case "pcRefs":
      ui.promptRefs = !ui.promptRefs;
      if (ui.promptRefs)
        requestAnimationFrame(() => $('[data-k="idea"]')?.focus());
      break;
    case "pcFile":
      upload(false, i ? "body" : "idea");
      break;
    case "pcExisting":
      ui.promptTab = 1;
      ui.promptSource = true;
      requestAnimationFrame(() => $(".prompt-compact .pc-raw")?.focus());
      break;
    case "pcTab":
      ui.promptTab = i;
      ui.promptSource = false;
      if (i === 0) showBody();
      break;
    case "pcRaw":
      ui.promptRaw = !ui.promptRaw;
      ui.promptPreview = false;
      break;
    case "pcPreview":
      ui.promptPreview = !ui.promptPreview;
      ui.promptRaw = false;
      break;
    case "pcGenerate": {
      for (const [key, label, , required] of promptFields) {
        if (required && !d[key]?.trim()) {
          focusKey(key)?.scrollIntoView({ block: "nearest" });
          throw Error("请填写" + label);
        }
      }
      if (d.body.trim() && !confirm("用新提示词替换当前正文？替换后可以撤销。"))
        break;
      wait();
      const request = promptRequest(d);
      const next = await workshop.generate(request, offline() ? null : ai);
      if (d.body) undo.push(d.body);
      resetPromptReview();
      Object.assign(d, {
        title: request.title,
        body: next,
        phase: "result",
        writtenBy: offline() ? "本地规则" : config.model,
      });
      showBody();
      mark();
      break;
    }
    case "pcReview": {
      wait();
      const result = offline()
        ? null
        : (await ai("promptReview", { body: d.body }))?.issues;
      if (!offline() && !Array.isArray(result))
        throw Error("模型未返回有效的审查结果，请重试");
      d.comments = result;
      d.ignored = [];
      d.promptChecks = result
        ? modelIssues(d.body).map(({ type, text, change, why, start }) => ({
            type,
            text,
            change,
            why,
            start,
          }))
        : audit(d.body);
      d.audit = true;
      ui.promptSource = false;
      mark();
      break;
    }
    case "pcAccept":
    case "pcIgnore": {
      const x = d.promptChecks?.[i];
      if (!d.audit || !x || x.status || !d.body.startsWith(x.text, x.start))
        throw Error("正文已更新，请重新审查");
      if (a === "pcIgnore") x.status = "已忽略";
      else {
        undo.push(d.body);
        (ui.promptUndo ??= new Map()).set(undo.length, {
          checks: structuredClone(d.promptChecks),
          comments: d.comments,
        });
        const end = x.start + x.text.length;
        d.body = d.body.slice(0, x.start) + x.change + d.body.slice(end);
        x.status = "已采纳";
        // Rebase remaining edits, never apply suggestions to overlapping text.
        for (const other of d.promptChecks) {
          if (other.status) continue;
          if (other.start >= end)
            other.start += x.change.length - x.text.length;
          else if (other.start + other.text.length > x.start)
            other.status = "原文已变更，请重新审查";
        }
      }
      mark();
      break;
    }
    case "pcUndo": {
      if (!undo.length) throw Error("没有可撤销的修改");
      const prior = ui.promptUndo?.get(undo.length);
      ui.promptUndo?.delete(undo.length);
      d.body = undo.pop();
      resetPromptReview();
      if (prior)
        Object.assign(d, {
          audit: true,
          promptChecks: prior.checks,
          comments: prior.comments,
        });
      mark();
      break;
    }
    case "pcTrial": {
      if (!d.query?.trim()) throw Error("请输入一条模拟用户消息");
      wait();
      const { body, query } = d;
      const answer = offline()
        ? "系统提示词\n" + body + "\n\n用户消息\n" + query
        : await ai("trial", { body, query });
      ui.promptTrial = {
        body,
        query,
        answer,
        label: offline() ? "本地预览" : "模型回复",
      };
      break;
    }
    case "pcSave":
      wait();
      await save();
      toast("当前版本已保存到本机");
      showBody();
      break;
    case "restore":
      showBody();
      resetPromptReview();
      return false;
    default:
      return false;
  }
  return true;
}

async function ai(task, data, approved = false, signal) {
  if (
    !approved &&
    !confirm(
      "发送至 " +
        destination() +
        "\n内容范围 " +
        Object.keys(data).join("、") +
        "\n" +
        JSON.stringify(data, null, 2) +
        (account()
          ? "\n确认使用本机登录的账号发送本次材料？"
          : "\n可能产生费用，确认本次发送？"),
    )
  )
    throw Error("已取消，材料保留在本机");
  return api("ai", { task, c: config, d: data, approved: true }, signal);
}

// Only the task in progress may update this PRD. Closing the modal aborts
// the local wait, without claiming to recall a request already sent.
async function runPrd(writing, local) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (dialog.contains($("#toast"))) document.body.append($("#toast"));
  dialog.setAttribute("aria-label", writing ? "生成 PRD" : "梳理需求");
  dialog.innerHTML =
    "<h2>" +
    (writing ? "生成 PRD" : "梳理需求") +
    "</h2>" +
    '<p class="hint" role="status">正在整理材料与有效回答…</p>' +
    '<progress aria-label="任务进行中"></progress>' +
    hint(
      local ? "材料保留在本机。" : "取消会停止等待，已发送的请求无法撤回。",
    ) +
    B("取消", "prdCancel");
  const status = dialog.querySelector('[role="status"]');
  const ask = local
    ? null
    : async (task, data) => {
        const result = await ai(task, data, false, controller.signal);
        status.textContent = writing
          ? "正在核对交付内容…"
          : "正在检查问题清单…";
        return result;
      };
  dialog.querySelector("button").onclick = cancel;
  dialog.addEventListener("cancel", cancel);
  dialog.showModal();
  try {
    status.textContent = writing
      ? "正在分析并编写正文…"
      : "正在核对缺口与场景…";
    const result = writing
      ? await prd.generate(d, ask)
      : await prd.intake(d, ask);
    controller.signal.throwIfAborted();
    if (writing) {
      status.textContent = "正在核对交付内容…";
      return {
        body: result,
        prdDocument: prd.review(d),
        writtenBy: local ? "本地规则 · 未调用 AI" : config.model,
      };
    }
    return result;
  } catch (error) {
    if (controller.signal.aborted) throw Error("已取消，现有材料和回答已保留");
    throw error;
  } finally {
    dialog.removeEventListener("cancel", cancel);
    dialog.close();
  }
}

function archivePrd({ body, prdDocument, writtenBy, time = Date.now() }) {
  if (body && d.versions?.at(-1)?.body !== body)
    (d.versions ??= []).push({ body, prdDocument, writtenBy, time });
}

function prdTools() {
  return {
    h,
    B,
    field,
    F,
    date,
    more,
    select,
    dirty,
    headings: workshop.headings,
    remote: offline() ? "" : account() ? "Codex" : config.model,
  };
}

function compactPRD() {
  return renderCompactPRD(d, ui, prdTools());
}

// Ensure options opened near the bottom of the input pane are visible.
main.addEventListener(
  "toggle",
  ({ target }) => {
    if (target.open && target.isConnected && target.matches(".prd-choices")) {
      const pane = target.closest(".pane-scroll");
      target.scrollIntoView({
        block: target.offsetHeight > pane.clientHeight ? "start" : "nearest",
      });
    }
  },
  true,
);

async function prdAction(action, i, wait) {
  const session = d.prd;
  const setView = (view) => {
    ui.prdTab = view === "compare" ? "compare" : "preview";
    ui.prdEdit = view === "edit";
    ui.prdFacts = view === "facts";
  };
  switch (action) {
    case "prdExample":
      if (d.idea || d.body || d.id || d.title || session)
        throw Error("请在空白任务中试用示例");
      Object.assign(d, await prdExample());
      setView("preview");
      mark();
      break;
    case "prdFacts":
      setView("facts");
      break;
    case "prdPreview":
      setView("preview");
      break;
    case "prdCompare":
      setView("compare");
      break;
    case "prdEdit":
      setView(ui.prdEdit ? "preview" : "edit");
      break;
    case "restore":
      setView("preview");
      delete ui.prdPast;
      return false;
    case "prdPick":
    case "prdDefer":
    case "prdReset":
    case "prdClose": {
      const index = action === "prdPick" ? Math.floor(i / 3) : i;
      const q = session.questions[index];
      if (!q) throw Error("问题已更新，请核对最新清单");
      if (action === "prdPick")
        prd.answer(session, q.id, "choice", q.options[i % 3]);
      if (action === "prdDefer") prd.answer(session, q.id, "skip");
      if (action === "prdReset") prd.answer(session, q.id, "custom", "");
      if (action !== "prdClose") mark();
      ui.prdFocus = index;
      break;
    }
    case "prdDeferAll":
      for (const q of session.questions)
        if (!session.answers[q.id]) prd.answer(session, q.id, "skip");
      mark();
      break;
    case "intake":
    case "intakeLocal": {
      if (!d.idea.trim()) throw Error("请先输入需求，或导入已有材料");
      if (session && prd.current(d)) break;
      if (
        d.prdFactsEdited &&
        !confirm("重新提取会更新你手改的材料信息。已有正文仍保留，继续吗？")
      )
        return true;
      wait();
      const next = await runPrd(false, offline() || action === "intakeLocal");
      d.prd = next;
      d.prdFields = Object.keys(next.facts).filter((key) => next.facts[key]);
      d.prdFactsEdited = false;
      if (!d.title || d.title === session?.title) d.title = next.title;
      d.phase = d.body ? "result" : "brief";
      setView(next.questions.length ? "preview" : "facts");
      mark();
      break;
    }
    case "generate":
    case "generateLocal": {
      if (!session || !prd.current(d)) throw Error("请先梳理需求");
      if (d.prdCandidate) throw Error("请先核对已有新稿");
      const missing = session.questions.findIndex(
        (q) => !session.answers[q.id],
      );
      if (missing >= 0) {
        const row = $('.prd-choices[data-prd-index="' + missing + '"]');
        row.open = true;
        row.scrollIntoView({ block: "start" });
        row.querySelector("summary").focus({ preventScroll: true });
        throw Error("请选择或填写回答，也可以选择「暂不确定」");
      }
      if (!d.title.trim()) throw Error("请填写产品名称");
      wait();
      const draft = await runPrd(true, offline() || action === "generateLocal");
      setView(d.body ? "compare" : "preview");
      if (d.body) {
        d.prdCandidate = draft;
        d.phase = "compare";
      } else {
        Object.assign(d, draft);
        d.phase = "result";
      }
      mark();
      break;
    }
    case "prdAccept":
    case "prdKeep":
      if (action === "prdAccept") {
        archivePrd(d);
        Object.assign(d, d.prdCandidate);
      }
      delete d.prdCandidate;
      delete ui.prdPast;
      setView("preview");
      d.phase = "result";
      mark();
      break;
    default:
      return false;
  }
  return true;
}

function reviseBank() {
  if (agentFlow()) delete d.standardDraft;
  if (skillFlow()) {
    d.rubricConfirmed = false;
    if (agentFlow() ? d.checks.length : d.mode) d.reviewRubric = true;
  }
}

function syncAgentChecks() {
  // Match by both clause and branch. Question numbers may have shifted.
  d.checks = d.clauses.flatMap((c) =>
    coverage(d, c).branches.map((branch) => {
      const current = d.checks.find(
        (x) => x.rule === c.id && x.branch === branch,
      );
      const matches = (q) => q.rule === c.id && q.branch === branch;
      if (current) {
        if (!d.cases.some((q, i) => matches(q) && qid(i) === current.example))
          current.example = "";
        return current;
      }
      return {
        rule: c.id,
        branch,
        example: qid(d.cases.findIndex(matches)),
        pass: "",
        fail: "",
        evidence: "",
      };
    }),
  );
}
function advanceSkill() {
  const flow = agentFlow() ? agentFlowInput : flowInput;
  if (d.step === 0) {
    if (d.source !== d.baseline) throw Error("请先处理材料变更");
    const fingerprint = JSON.stringify(flow(d));
    if (agentFlow()) d.cases.forEach((q) => syncAgentSource(d, q));
    if (fingerprint !== d.confirmed) {
      reviseBank();
      d.cases.forEach((q) => (q.check = true));
      d.confirmed = fingerprint;
    }
  } else if (d.step === 1) {
    const { ready, invalid, duplicates } = agentFlow()
      ? agentBankStatus(d)
      : bankStatus(d);
    if (invalid.length)
      throw Error(qid(invalid[0].index) + " · " + invalid[0].reason);
    if (duplicates.length)
      throw Error("请先编辑或移除重复题 " + duplicates.map(qid).join("、"));
    if (!ready)
      throw Error(
        "请补齐至少 " +
          (agentFlow() ? 100 : 50) +
          " 道有效题，覆盖全部题型和分支",
      );
    validateCases(d.cases);
    if (
      d.cases.some((q) => q.check) &&
      !confirm(
        agentFlow()
          ? "已核对导入或变更涉及的标记题，并采用当前题集？"
          : "流程或要求有变化。已核对标记题，并采用当前题集？",
      )
    )
      return false;
    d.cases.forEach((q) => (q.check = false));
    if (agentFlow() && d.checks.length && d.reviewRubric) syncAgentChecks();
  } else {
    const rubric = agentFlow() ? validateAgentRubric(d) : validateRubric(d);
    if (
      d.reviewRubric &&
      !confirm("测评内容有变化，已核对每条标准及对应题号并确认沿用？")
    )
      return false;
    Object.assign(d, rubric, { rubricConfirmed: true, reviewRubric: false });
    d.confirmed = JSON.stringify(flow(d));
  }
  d.step++;
  mark();
  return true;
}

async function generateAgentStandards(button) {
  const input = agentRubricInput(d),
    total = rubricPartCount(input);
  if (total === 1) return ai("agentRubric", input);
  // Only resume an identical bank, flow, and recipient. No login tokens
  // or connection settings are written to the draft.
  const key = Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(JSON.stringify([input, destination()])),
      ),
    ),
  ).join("-");
  const parts = d.standardDraft?.key === key ? d.standardDraft.parts : [];
  const left = total - parts.length;
  if (
    left > 0 &&
    !confirm(
      "发送至 " +
        destination() +
        "。已完成 " +
        parts.length +
        "/" +
        total +
        " 批，本次最多调用 " +
        left +
        " 次，可能产生费用。按批发送已确认的流程、原句、权限、业务规则、待确认事项、前置材料与本批用例。每批保存到本机，只拟定标准，不执行 Agent。确认继续？",
    )
  )
    throw Error("已取消，未发送材料");
  while (parts.length < total) {
    const part = parts.length;
    button.textContent = "验收标准 · 第 " + (part + 1) + " / " + total + " 批";
    const result = await ai("agentRubric", { ...input, part }, true);
    parts.push(result);
    d.standardDraft = { key, parts };
    mark();
    await save();
  }
  const rubric = mergeAgentRubric(input, parts);
  delete d.standardDraft;
  return rubric;
}

async function buildSkillBank(button, boundaries = false) {
  const status = agentFlow() ? agentBankStatus : bankStatus;
  const initial = status(d);
  const total = boundaries ? Math.min(4, 500 - d.cases.length) : initial.needed;
  if (!total || (boundaries && !initial.ready)) return;
  const limit = Math.ceil(total / 10);
  if (total > 500 - d.cases.length)
    throw Error("合并后超过 500 题，请先整理题库");
  if (
    !confirm(
      "发送至 " +
        destination() +
        (agentFlow()
          ? "\n发送已确认的目标、规则、条款原句、权限、工具映射、前置状态、事实材料、待确认事项和已有题目用于去重。\n"
          : "\n发送已确认的目标、业务规则、共用指令、流程原句、事实材料和已有题目用于去重。\n") +
        (boundaries
          ? "仅调用 1 次，起草最多 " + total + " 道边界题"
          : "补齐 " +
            total +
            " 题，最多 " +
            limit +
            " 次。每批包含此前生成的题目") +
        "，可能产生费用。每批完成后会保存本地草稿，不会调用" +
        (agentFlow() ? "被测 Agent" : "候选模型") +
        "。确认继续？",
    )
  )
    return;
  caseFilter = "";
  let skipped = 0;
  try {
    for (let i = 0; i < limit; i++) {
      const count = boundaries
        ? total
        : Math.min(10, status(d).needed, 500 - d.cases.length);
      if (!count) break;
      button.textContent =
        "第 " +
        (i + 1) +
        "/" +
        limit +
        " 批 · 已保留 " +
        d.cases.length +
        " 题";
      const input = agentFlow()
        ? agentBatchInput(d, count)
        : boundaries
          ? batchInput(d, count, "boundaries")
          : batchInput(d, count);
      const batch = await ai(
        agentFlow() ? "agentCases" : "modelCases",
        input,
        true,
      );
      skipped += batch.skipped;
      if (!batch.cases.length) break;
      d.cases.push(...batch.cases);
      resetEvaluation(1);
      mark();
      await save();
    }
  } finally {
    // A later failed request must leave every earlier batch visible and editable.
    draw();
  }
  const { valid, needed } = status(d);
  toast(
    join(
      "已保留 " + valid + " 道有效题",
      skipped && "跳过 " + skipped + " 题",
      needed && "可继续补齐缺口",
    ),
  );
}

async function buildAI() {
  const added = [],
    seen = new Set(d.cases.map((q) => q.input));
  if (
    !confirm(
      "发送至 " +
        destination() +
        "，包含本任务的原文、目标、规则、流程、分档和已有题目输入。起草 " +
        d.count +
        " 道，分批最多 " +
        Math.ceil(d.count / 10) +
        " 次。可能产生费用，确认？",
    )
  )
    return;
  if (d.cases.length + Number(d.count) > 500) throw Error("题库最多 500 题");
  for (let left = Number(d.count); left > 0; left -= 10) {
    const count = Math.min(left, 10);
    const r = await ai(
      "cases",
      {
        type: types[d.kind],
        source: d.source,
        goal: d.goal,
        rules: d.rules,
        clauses: d.clauses,
        scale: d.scale,
        count,
        exclude: [...seen],
      },
      true,
    );
    for (const q of validateCases(r.cases, "AI 题集").slice(0, count)) {
      if (seen.has(q.input)) continue;
      seen.add(q.input);
      const clause = d.clauses.find(
        (c) => c.id === q.rule || q.source?.match(/R[0-9]+/)?.[0] === c.id,
      );
      if (agent() && clause) {
        const seed = agentCase(
          d,
          clause,
          q.branch || coverage(d, clause).branches[0],
        );
        added.push({ ...seed, ...q, rule: clause.id, check: true });
      } else added.push({ ...q, check: agent() });
    }
  }
  if (!added.length) throw Error("未生成新题，原题库已保留");
  d.cases.push(...added);
  resetEvaluation(2);
  mark();
}
function importedAgentCase(q) {
  // Imports may also contain results, credentials or an old scoring scheme.
  const keys = [
    "type",
    "input",
    "context",
    "key",
    "rule",
    "branch",
    "pre",
    "expected",
    "prohibited",
    "turns",
    "source",
    "supplement",
    "evidence",
    "forbid",
    "ban",
  ];
  const item = { check: true };
  for (const key of keys)
    item[key] = typeof q[key] === "string" ? q[key].trim() : "";
  if (q.assertions !== undefined) item.assertions = validateAssertions(q);
  syncAgentSource(d, item);
  return item;
}
function upload(cases, writerTarget) {
  const input = document.createElement("input"),
    owner = d;
  input.type = "file";
  input.accept = cases ? ".json,.tsv" : ".docx,.txt,.md";
  input.onchange = async () => {
    try {
      const f = input.files[0];
      if (!f) return;
      if (f.size > 12e6) throw Error("请使用小于 12 MB 的文件");
      if (!cases && !/\.(md|docx|txt)$/i.test(f.name))
        throw Error("请选择 TXT、MD 或 DOCX");
      const text = /\.docx$/i.test(f.name)
        ? await api("docx", {
            base64: await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result.split(",")[1]);
              reader.onerror = reject;
              reader.readAsDataURL(f);
            }),
          })
        : await f.text();
      if (d !== owner || page !== "work") return;
      if (cases) {
        const qs = importCases(text, f.name);
        if (qs.length + d.cases.length > 500) throw Error("合并后超过 500 题");
        d.cases.push(
          ...qs.map((q) =>
            agentFlow()
              ? importedAgentCase(q)
              : agent() && (!q.rule || !q.pre || !q.turns)
                ? { ...q, check: true }
                : q,
          ),
        );
        caseFilter = "";
        resetEvaluation(skillFlow() ? 1 : 2);
      } else {
        if (!text.trim()) throw Error("材料为空");
        const key =
          d.kind === 0 && writerTarget
            ? writerTarget
            : d.kind === 0 && phase() === "result"
              ? "body"
              : d.kind < 2
                ? "idea"
                : "source";
        if (
          d[key] &&
          !confirm(
            d.kind < 2
              ? key === "body"
                ? "替换当前提示词正文？"
                : "替换当前材料？"
              : "替换当前材料？既有题目保留。",
          )
        )
          return;
        if (key === "body") {
          undo.push(d.body);
          d.audit = false;
          d.ignored = [];
          d.comments = null;
          d.writtenBy = "";
        }
        d[key] = text;
        if (d.kind >= 2) {
          d.sourceFile = f.name;
          resetEvaluation(0);
          ui.evalPane = "bank";
        }
        d.title ||= f.name.split(".")[0];
      }
      mark();
      draw();
    } catch (e) {
      toast(e.message);
    }
  };
  input.click();
}

async function save() {
  if (d.report) return;
  d.title ||= (d.idea || d.source || d.body || types[d.kind]).slice(0, 20);
  if (d.kind === 3 && d.step === 3 && !d.cases.length)
    throw Error("题集为空，请先补题");
  if (d.kind < 2 && d.id) {
    const prev = await api("get", { id: d.id });
    if (d.kind === 1 && prev.body !== d.body) archivePrd(prev);
    else if (prev.body !== d.body)
      (d.versions ??= []).push({ time: prev.time, body: prev.body });
  }
  const { agentKey, folderId, trusted, ...draft } = d;
  const saved = await api("save", binaryAgent() ? draft : d);
  Object.assign(d, saved);
  dirty = false;
  putSession();
  await refresh();
}
async function start(replay = false, count = 2) {
  let request;
  if (replay) {
    if (d.source || d.cases.length || d.title || dirty) {
      if (!d.id || dirty) await save();
      backTask = d.id;
    } else backTask = "";
    request = { replay: true, kind: d.kind, count };
  } else {
    validateCases(d.cases);
    if (agent()) {
      if (d.agentFlow || d.mode === "binary") {
        if (
          !agentFlow() ||
          d.step !== 3 ||
          d.rubricConfirmed !== true ||
          d.reviewRubric ||
          d.cases.some((q) => q.check)
        )
          throw Error("请先核对并确认二值验收标准");
        validateAgentRubric(d);
        if (d.resumeFrom && d.aiJudge && offline())
          throw Error("续跑前请在设置中重新接入原辅助判定服务");
      }
      if (d.target === "folder" && (!d.folderId || !d.trusted))
        throw Error("请选择并确认信任本地目录");
      if (d.target === "http" && !d.agentUrl) throw Error("请填写 Agent 地址");
    } else {
      if (
        d.modelIds.length < 2 ||
        d.modelIds.length > 6 ||
        d.modelIds.some((m) => !m.trim()) ||
        new Set(d.modelIds.map((s) => s.trim().toLowerCase())).size !==
          d.modelIds.length
      )
        throw Error("请填写 2～6 个不同模型");
      if (
        d.modelIds.some(
          (_, i) => models[i].engine !== "codex" && !models[i].url,
        )
      )
        throw Error("请补全候选服务地址");
    }
    const aiJudge = d.aiJudge && !offline();
    const accountCalls =
      (agent()
        ? 0
        : d.modelIds.filter((_, i) => models[i].engine === "codex").length) +
      (aiJudge && account() ? (agent() ? 1 : d.modelIds.length) : 0);
    const target = agent()
      ? d.target === "http"
        ? d.agentUrl
        : d.folderName
      : d.modelIds
          .map(
            (m, i) =>
              m +
              " · " +
              (models[i].engine === "codex"
                ? "OpenAI · ChatGPT 账号的 Codex 额度"
                : models[i].url),
          )
          .join("\n");
    if (
      !confirm(
        target +
          "\n" +
          (agent()
            ? "发送逐轮消息、对话历史及题目资料，可能执行实际操作。"
            : "仅发送共用指令、用户输入和题目资料。") +
          (aiJudge
            ? (binaryAgent()
                ? "\n辅助判定将发送用例、标准、原始回复和工具记录至 "
                : "\n辅助评分将发送题目、标准、原答和轨迹至 ") + destination()
            : "") +
          "\n确认本次服务和内容范围？",
      )
    )
      return;
    if (!d.budget?.trim()) throw Error("请先填写并确认本次预算");
    if (
      !confirm(
        "共 " +
          d.cases.length +
          " 题 × " +
          d.repeat +
          " 次 × " +
          (agent() ? 1 : d.modelIds.length) +
          " 个对象。" +
          (accountCalls
            ? "\n本批次最多 " +
              accountCalls * d.cases.length * d.repeat +
              " 次 Codex 调用，使用当前 ChatGPT 账号额度。"
            : "") +
          (d.resumeFrom
            ? binaryAgent()
              ? "跳过已完成项，状态不明的请求需逐项确认后才会重发。"
              : "跳过已完成项，状态不明的请求会再次发送。"
            : "") +
          "\n预算 " +
          d.budget +
          "。实际费用可能未知，无自动熔断。\n确认在测试环境中启动本批次？",
      )
    )
      return;
    const confirmedUnknown = [];
    if (binaryAgent() && d.resumeFrom) {
      const prior = await api("get", { id: d.resumeFrom });
      for (const slot of prior.report.unknown || []) {
        const [, i] = slot.split("-");
        if (
          !confirm(
            slotName(slot, prior.report.names) +
              "\n" +
              prior.cases[+i].input +
              "\n请求已发出但结果未知。重发可能造成重复写入或扣费。请先核实业务状态，确认可以安全重发这一题的全部轮次？",
          )
        ) {
          openWork(prior);
          draw();
          scrollTo(0, 0);
          toast("已取消续跑，未重发任何请求");
          return;
        }
        confirmedUnknown.push(slot);
      }
    }
    backTask = "";
    d.title ||= d.goal.slice(0, 20);
    request = {
      approved: true,
      batch: true,
      ...(binaryAgent() && d.resumeFrom ? { confirmedUnknown } : {}),
      budget: d.budget,
      c: aiJudge ? config : undefined,
      d: {
        ...d,
        aiJudge,
        models: agent()
          ? []
          : d.modelIds.map((model, i) =>
              models[i].engine === "codex"
                ? { engine: "codex", model, url: "codex://chatgpt" }
                : { ...models[i], model },
            ),
      },
    };
  }
  const result = await api("start", request);
  job = result.id;
  sessionStorage.job = job;
  sessionStorage.backId = backTask || "";
  await monitor();
}
async function monitor() {
  pop(
    "正在执行测评",
    '<progress value="0" max="100"></progress><p id="progress">准备 Promptfoo…</p>' +
      B("停止", "stop", "danger"),
  );
  dialog.querySelector("[data-do=close]").hidden = true;
  try {
    while (job) {
      const j = await api("job", { id: job });
      if (j.error) throw Error(j.error);
      if (j.record) {
        const data = await api("get", { id: j.record });
        openWork({ ...data, backId: sessionStorage.backId || "" });
        await refresh();
        draw();
        scrollTo(0, 0);
        break;
      }
      $("progress").value = (100 * j.done) / Math.max(1, j.total);
      $("#progress").textContent = "已完成 " + j.done + " / " + j.total;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  } finally {
    job = "";
    delete sessionStorage.job;
    dialog.close();
  }
}
function choose(s) {
  if (!s) return;
  ui.i = s.i;
  ui.attempt = s.attempt;
  ui.review = -1;
  const r = s.rows?.find(
    (x) => x.status === filter || (filter === "红线" && x.red),
  );
  if (r && !ui.pair.includes(r.n)) ui.pair[1] = r.n;
}
function setReview(i) {
  ui.review = i;
  const r = d.report.rows[i];
  edit = pending[i] || {
    ...(binaryAgent()
      ? { status: lockedRed(r) ? "失败" : "", red: lockedRed(r) }
      : { score: "", red: !!r.red }),
    reason: "",
    turn: r.turn || 1,
    evidence: "",
  };
  pending[i] = edit;
}
function focusKey(k) {
  const el = document.querySelector('[data-k="' + CSS.escape(k) + '"]');
  const branch = el?.closest("details[data-branch]");
  if (branch) branch.open = true;
  el?.focus({ preventScroll: true });
  return el;
}
document.addEventListener(
  "toggle",
  ({ target }) => {
    const key = target.dataset.branch;
    if (key && target.isConnected) (ui.expanded ??= {})[key] = target.open;
  },
  true,
);
document.addEventListener("input", (e) => {
  const k = e.target.dataset.k;
  if (!k) return;
  const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
  if (k === "search") {
    const items = [...dialog.querySelectorAll(".record-row")];
    for (const el of items)
      el.hidden = !el.dataset.name.toLowerCase().includes(v.toLowerCase());
    $(".no-records").hidden = items.some((x) => !x.hidden);
    return;
  }
  if (k === "filter") {
    const drawer = dialog.open;
    if (drawer) dialog.close();
    filter = v;
    choose(slots()[0]);
    draw();
    if (drawer)
      pop(
        "题号目录",
        catalog(slots()).replace('class="catalog"', 'class="drawer"'),
      );
    else focusKey(k);
    return;
  }
  if (k === "caseFilter") {
    caseFilter = v;
    draw();
    focusKey(k);
    return;
  }
  if (k.startsWith("pair.")) {
    const n = +k.slice(-1);
    if (ui.pair[1 - n] === +v) ui.pair.reverse();
    else ui.pair[n] = +v;
    draw();
    focusKey(k);
    return;
  }
  if (k === "temp.engine") {
    settings(v);
    focusKey(k);
    return;
  }
  if (d.kind === 1 && k === "prdPast") {
    ui.prdPast = +v;
    draw();
    focusKey(k);
    return;
  }
  if (d.kind === 1 && k.startsWith("prdCustom.")) {
    const q = d.prd.questions[+k.split(".")[1]];
    prd.answer(d.prd, q.id, "custom", v);
    mark();
    refreshPrdInput(d, ui, prdTools(), main, k);
    return;
  }
  if (/^models\.\d+\.engine$/.test(k)) {
    const i = Number(k.split(".")[1]);
    models[i] = { engine: v, url: "", key: "", price: "" };
    draw();
    focusKey(k);
    return;
  }
  const keys = k.split(".");
  let obj = { models, temp, edit }[keys[0]];
  if (obj) keys.shift();
  else obj = d;
  for (const name of keys.slice(0, -1)) obj = obj[name];
  obj[keys.at(-1)] =
    k === "gaps" && agentFlow()
      ? v
          .split("\n")
          .map((x) => x.trim())
          .filter(Boolean)
      : v;
  if (agentFlow() && k === "edit.rule") {
    const clause = d.clauses.find((c) => c.id === v);
    edit.source = clause ? join(clause.id, clause.original || "PM 补充") : "";
    edit.branch = clause ? coverage(d, clause).branches[0] : "";
    $('[data-k="edit.source"]').value = edit.source;
    $('[data-k="edit.branch"]').value = edit.branch;
    $("#branchHelp").innerHTML = branchHelp();
  }
  if (binaryAgent() && d.report && k === "edit.red" && v) {
    edit.status = "失败";
    $('[data-k="edit.status"]').value = edit.status;
  }
  const branch = e.target.closest("details[data-branch]");
  if (branch) branch.querySelector("summary").textContent = branchTitle(obj);
  if (d.kind === 1 && !k.startsWith("temp.")) {
    if (k.startsWith("prd.facts.")) d.prdFactsEdited = true;
    if (k === "body" && d.writtenBy === "本地示例") d.writtenBy = "手动编辑";
    refreshPrdInput(d, ui, prdTools(), main, k);
  }
  if (!/^(temp|edit|models)\./.test(k)) {
    if (d.kind >= 2 && !d.report && !d.resumeFrom) {
      if (
        /^(source|goal|rules|prompt|material|pre|gaps|globalForbid|clauses|steps)(\.|$)/.test(
          k,
        ) &&
        !(k === "rules" && skillFlow() && evaluationPane() === "rubric")
      )
        resetEvaluation(0);
      else if (
        /^(cases|scale|globalBan|manualOnly|dimensions|checks)(\.|$)/.test(k) ||
        k === "rules"
      )
        resetEvaluation(skillFlow() ? 2 : 1);
    }
    if (k === "source" && $("#changeBox")) $("#changeBox").innerHTML = impact();
    if (
      k === "goal" ||
      k === "rules" ||
      k === "material" ||
      k === "pre" ||
      (agentFlow() &&
        (k === "gaps" || k === "globalForbid" || k.startsWith("clauses."))) ||
      (modelFlow() && (k === "prompt" || k.startsWith("steps.")))
    ) {
      d.origin = "PM 补充";
      if ($("#origin")) $("#origin").textContent = d.origin;
      if (modelFlow() && k === "rules" && d.step === 2) reviseBank();
    }
    mark();
  }
  if (k === "repeat") {
    draw();
    if (d.step === 3 && $(".panel+details")) $(".panel+details").open = true;
    focusKey(k);
  }
});
dialog.oncancel = (e) => {
  if (job) e.preventDefault();
};
dialog.addEventListener("click", (event) => {
  if (event.target !== dialog || job || busy) return;
  const rect = dialog.getBoundingClientRect();
  if (
    event.clientX < rect.left ||
    event.clientX >= rect.right ||
    event.clientY < rect.top ||
    event.clientY >= rect.bottom
  )
    dialog.close();
});
document.addEventListener("keydown", (e) => {
  if (e.isComposing) return;
  if (
    (e.metaKey || e.ctrlKey) &&
    e.key.toLowerCase() === "s" &&
    page === "work" &&
    !d.report &&
    !dialog.open
  ) {
    e.preventDefault();
    main.querySelector('[data-do="save"]')?.click();
    return;
  }
});
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-do]");
  if (!el) return;
  const [a, v] = el.dataset.do.split(":"),
    i = +v;
  if (a === "stop") {
    el.disabled = true;
    el.textContent = "正在停止…";
    try {
      await api("job", { id: job, stop: true });
    } catch (err) {
      toast(err.message);
    }
    return;
  }
  if (
    busy ||
    (e.detail > 1 &&
      [
        "evUpdate",
        "play",
        "evStart",
        "save",
        "evDeliver",
        "remove",
        "pcAccept",
        "pcGenerate",
        "pcReview",
        "pcTrial",
        "addModel",
        "review",
        "reviewNext",
      ].includes(a))
  )
    return;
  $("#toast").style.display = "none";
  if (!dialog.open) lastFocus = el.dataset.do;
  busy = true;
  const html = el.innerHTML;
  const wait = () => {
    if (page === "work" && (d.kind < 2 || skillFlow() || a === "aiPlan"))
      main.inert = true;
    el.disabled = true;
    el.textContent = "处理中…";
  };
  let top = false,
    focus = "";
  try {
    if (a === "library") {
      await refresh();
      pop("最近工作", records(docs, { h, date }));
      return;
    }
    if (["new", "home", "open"].includes(a)) {
      if (dirty && !confirm("离开前尚有修改未保存。确定放弃这些修改？")) return;
      if (a === "new") openWork({ ...blank(i), taskId: crypto.randomUUID() });
      else if (a === "open") {
        openWork(await api("get", { id: v }));
        dialog.close();
      } else {
        await refresh();
        page = a;
        dirty = false;
        d = {};
      }
      draw();
      scrollTo(0, 0);
      return;
    }
    if (
      (d.kind === 0 && (await compactPromptAction(a, i, wait, el))) ||
      (d.kind >= 2 && (await compactAssessmentAction(a, i, wait, el)))
    ) {
      draw();
      return;
    }
    if (d.kind === 1 && (await prdAction(a, i, wait))) {
      draw();
      if (ui.prdFocus != null) {
        const target = $(
          '.prd-choices[data-prd-index="' + ui.prdFocus + '"] summary',
        );
        target?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: "nearest" });
        delete ui.prdFocus;
      }
      if (
        innerWidth < 800 &&
        [
          "prdFacts",
          "prdPreview",
          "prdCompare",
          "generate",
          "generateLocal",
          "prdKeep",
          "prdAccept",
        ].includes(a)
      )
        $(".prd-work .workspace-right")?.scrollIntoView({ block: "start" });
      return;
    }
    switch (a) {
      case "close":
        dialog.close();
        return;
      case "settings":
        settings();
        return;
      case "apply":
        if (temp.engine === "codex") {
          login = await api("account");
          if (!login.ready) throw Error(login.reason);
        } else if (temp.engine !== "offline" && (!temp.model || !temp.url))
          throw Error("请填写模型与地址");
        config = { ...temp };
        sessionStorage.aipmChannel = account() ? "codex" : "offline";
        dialog.close();
        break;
      case "upload":
        upload(false);
        return;
      case "import":
        upload(true);
        return;
      case "save":
        wait();
        await save();
        toast("已保存到工作记录");
        break;
      case "copy":
        await navigator.clipboard.writeText(d.body);
        toast("已复制正文");
        return;
      case "history":
        pop(
          "历史版本",
          list(d.versions, (x, n) =>
            more(
              date(x.time),
              `<pre>${h(x.body)}</pre>` +
                B("恢复到编辑区", "restore:" + n, "soft"),
            ),
          ),
        );
        return;
      case "restore":
        if (d.kind === 1) {
          const { body, prdDocument, writtenBy } = d.versions[i];
          archivePrd(d);
          Object.assign(d, { body, prdDocument, writtenBy });
        } else {
          undo.push(d.body);
          d.body = d.versions[i].body;
        }
        d.audit = false;
        d.comments = null;
        dialog.close();
        mark();
        break;
      case "addModel":
        if (d.modelIds.length < 6) d.modelIds.push("");
        mark();
        break;
      case "dropModel":
        d.modelIds.splice(i, 1);
        models.splice(i, 1);
        models.push({ engine: account() ? "codex" : "openai" });
        mark();
        break;
      case "aiPlan": {
        if (changed() && agent() && !agentFlow())
          throw Error("请先处理材料变更");
        if (!d.source.trim()) throw Error("请先输入材料");
        wait();
        if (agent() && offerFlow()) {
          const flow = await ai("agentFlow", { kind: 3, source: d.source });
          if (agentFlow()) {
            if (
              !confirm(
                "新流程建议\n" +
                  flow.clauses
                    .map((c) => join(c.id, c.action, c.permission, c.branch))
                    .join("\n") +
                  "\n将替换已有条款、待确认事项、目标和规则。保留现有题集和标准，需重新核对。确认更新？",
              )
            )
              return;
          } else {
            for (const key of ["goal", "rules"])
              if (d[key]?.trim()) flow[key] = d[key];
            Object.assign(d, {
              agentFlow: true,
              mode: "binary",
              scale: [],
              dimensions: [],
              checks: [],
              issues: [],
            });
          }
          Object.assign(d, flow, { baseline: d.source, origin: "AI 建议" });
          d.cases.forEach((q) => (q.check = true));
          ui.evalPane = "flow";
          resetEvaluation(0);
          mark();
          break;
        }
        if (d.kind === 2) {
          const flow = await ai("modelFlow", { kind: 2, source: d.source });
          if (
            modelFlow() &&
            !confirm(
              "新流程建议\n" +
                flow.steps.map((s) => s.id + " " + s.action).join("\n") +
                "\n将替换已有的业务分支、目标、规则和共用指令。题集及事实材料保留，原题需要重新核对。确认更新？",
            )
          )
            return;
          if (!modelFlow()) {
            for (const key of ["goal", "rules", "prompt"]) {
              if (d[key]?.trim()) flow[key] = d[key];
            }
          }
          Object.assign(d, flow, { baseline: d.source, origin: "AI 建议" });
          d.cases.forEach((q) => (q.check = true));
          ui.evalPane = "flow";
          resetEvaluation(0);
          mark();
          break;
        }
        const x = validatePlan(
          await ai("plan", { source: d.source, type: types[d.kind] }),
        );
        if (
          !confirm(
            "AI 建议\n" +
              x.goal +
              "\n" +
              x.rules +
              "\n采用建议替换目标、规则和分档？题集保留。",
          )
        )
          return;
        extractPlan();
        Object.assign(d, {
          goal: x.goal,
          rules: x.rules,
          scale: x.scale,
          origin: "AI 建议",
        });
        d.prompt ||= x.prompt;
        ui.evalPane = "flow";
        resetEvaluation(0);
        d.cases.forEach((q) => (q.check = true));
        mark();
        break;
      }
      case "retain":
      case "update":
      case "revert":
        if (a === "revert") d.source = d.baseline;
        else {
          if (a === "update") extractPlan(true);
          d.baseline = d.source;
          reviseBank();
          d.cases.forEach((q) => (q.check = true));
        }
        mark();
        break;
      case "locateClause":
      case "locateStep":
      case "locate": {
        const s =
            a === "locateClause"
              ? d.clauses[i].original
              : a === "locateStep"
                ? d.steps[i].source
                : fragments(d.baseline)[i],
          start = d.source.indexOf(s);
        if (!s || start < 0) throw Error("材料中未找到对应原句，请重新核对");
        const t = focusKey("source");
        t.setSelectionRange(start, start + s.length);
        const mirror = document.createElement("div"),
          css = getComputedStyle(t);
        Object.assign(mirror.style, {
          position: "absolute",
          visibility: "hidden",
          width: t.clientWidth + "px",
          font: css.font,
          padding: css.padding,
          lineHeight: css.lineHeight,
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
        });
        mirror.textContent = d.source.slice(0, start) + "|";
        document.body.append(mirror);
        t.scrollTop = Math.max(0, mirror.offsetHeight - 70);
        mirror.remove();
        t.scrollIntoView({ block: "center" });
        return;
      }
      case "addStep": {
        const n = 1 + Math.max(0, ...d.steps.map((s) => Number(s.id.slice(1))));
        d.steps.push({
          id: "F" + String(n).padStart(2, "0"),
          source: "PM 补充",
          action: "",
          condition: "",
          expected: "",
        });
        focus = "steps." + (d.steps.length - 1) + ".action";
        mark();
        break;
      }
      case "removeStep": {
        if (!confirm("移除这个业务分支？关联题目会保留，需重新关联。")) return;
        const [step] = d.steps.splice(i, 1);
        resetEvaluation(0);
        for (const q of d.cases) if (q.rule === step.id) q.rule = "";
        mark();
        break;
      }
      case "addClause": {
        const id =
          "R" + (1 + Math.max(0, ...d.clauses.map((c) => +c.id.slice(1) || 0)));
        d.clauses.push(
          agentFlow()
            ? {
                id,
                original: "",
                action: "",
                permission: "未确认",
                tool: "",
                condition: "",
                branch: "",
              }
            : extract("", id),
        );
        mark();
        focus = "clauses." + (d.clauses.length - 1) + ".action";
        break;
      }
      case "up":
      case "down":
      case "deleteClause": {
        const n = i + (a === "up" ? -1 : 1);
        if (a === "deleteClause") {
          if (!confirm("移除此条款？原用例将保留并标记待核对。")) return;
          const [removed] = d.clauses.splice(i, 1);
          resetEvaluation(0);
          d.cases
            .filter((q) => q.rule === removed.id)
            .forEach((q) => {
              q.check = true;
              q.rule = "";
            });
        } else if (d.clauses[n])
          [d.clauses[n], d.clauses[i]] = [d.clauses[i], d.clauses[n]];
        mark();
        break;
      }
      case "clause":
        ui.clause = ui.clause === i ? -1 : i;
        break;
      case "supplement": {
        const c = d.clauses[i],
          { branches, missing } = coverage(
            agentFlow() ? agentCoverage() : d,
            c,
          );
        const branch = missing[0] || branches[0];
        caseEdit(
          -1,
          agentFlow()
            ? {
                rule: c.id,
                branch,
                source: join(c.id, c.original || "PM 补充"),
                pre: d.pre,
              }
            : agentCase(d, c, branch),
        );
        return;
      }
      case "edit":
        if (d.step === 3 || d.report) {
          const q = d.cases[i];
          pop(
            qid(i) + " · 验收用例",
            list(
              [
                q.source,
                q.pre,
                q.input,
                q.expected,
                q.prohibited,
                q.evidence,
                q.verdict,
                q.turns,
              ],
              (t) => hint(t),
            ) +
              (binaryAgent() && q.assertions
                ? more(
                    "逐轮断言",
                    "<pre>" +
                      h(JSON.stringify(q.assertions, null, 2)) +
                      "</pre>",
                  )
                : ""),
          );
          return;
        }
        caseEdit(i);
        return;
      case "keep": {
        if (i < 0 && d.cases.length >= 500) throw Error("题库已满");
        if (
          modelFlow() &&
          (!d.steps.some((s) => s.id === edit.rule) ||
            typeof edit.expected !== "string" ||
            !edit.expected.trim())
        )
          throw Error("请关联业务分支并填写预期行为");
        if (agentFlow()) {
          edit.branch = edit.branch?.trim();
          edit.assertions = readAssertions();
          const { invalid } = agentBankStatus({ ...d, cases: [edit] });
          if (invalid.length) throw Error(invalid[0].reason);
          syncAgentSource(d, edit);
        }
        if (agent() && (!edit.rule || !edit.branch))
          throw Error("请关联条款并填写分支");
        if (
          agent() &&
          !agentFlow() &&
          edit.input.trim().split("\n").length >
            (edit.turns || "").trim().split("\n").length
        )
          throw Error("请补全每一轮的动作与取证要求");
        if (
          agent() &&
          !agentFlow() &&
          (!d.clauses.some((c) => c.id === edit.rule) ||
            [
              "pre",
              "expected",
              "prohibited",
              "evidence",
              "verdict",
              "turns",
            ].some((k) => !edit[k]?.trim()))
        )
          throw Error(
            "请核对关联条款、前置状态、预期与禁止行为、取证和逐轮判定",
          );
        d.cases[i < 0 ? d.cases.length : i] = normalizeCase({
          ...edit,
          check: false,
        });
        dialog.close();
        caseFilter = "";
        resetEvaluation(skillFlow() ? 1 : 2);
        mark();
        break;
      }
      case "remove":
        if (agentFlow()) removeAgentReferences(d, i);
        d.cases.splice(i, 1);
        resetEvaluation(skillFlow() ? 1 : 2);
        dialog.close();
        mark();
        break;
      case "build": {
        const added = initialCases(d).filter(
          (x) =>
            !d.cases.some(
              (y) =>
                x.input === y.input &&
                x.rule === y.rule &&
                x.branch === y.branch,
            ),
        );
        if (!added.length)
          throw Error("已有全部基础题。可按条款补题、手动新增或导入。");
        d.cases = validateCases([...d.cases, ...added]);
        resetEvaluation(2);
        mark();
        break;
      }
      case "boundaryCases":
      case "aiBuild":
        wait();
        if (skillFlow()) {
          await buildSkillBank(el, a === "boundaryCases");
          return;
        }
        await buildAI();
        break;
      case "manualRubric":
        d.dimensions = agentDimensions.map((name) => ({
          name,
          pass: "",
          fail: "",
          evidence: "",
        }));
        syncAgentChecks();
        mark();
        focus = "dimensions.0.pass";
        break;
      case "rubric": {
        wait();
        if (agentFlow()) {
          const r = await generateAgentStandards(el);
          ui.rubric = r;
          pop(
            "核对标准建议",
            section("通过 / 不通过", "采纳后会替换现有标准，关闭则保留原稿。") +
              agentCriteria(r) +
              '<div class="line">' +
              B("采纳并编辑", "adoptRubric", "primary") +
              "</div>",
          );
          return;
        }
        const r = await ai("modelRubric", rubricInput(d, v));
        ui.rubric = r;
        pop(
          "核对标准建议",
          section(r.mode === "binary" ? "通过 / 不通过" : "五档评分", r.rules) +
            list(r.scale, (x, i) => hint(i + 1 + " 分 · " + x)) +
            list(r.dimensions, (x) =>
              hint(
                join(x.name, x.meaning, "合格 " + x.good, "不合格 " + x.bad),
              ),
            ) +
            branchRows("preview", r.checks, (c) =>
              hint(
                join(
                  c.rule,
                  c.example,
                  "通过 " + c.pass,
                  "失败 " + c.fail,
                  "证据 " + c.evidence,
                ),
              ),
            ) +
            '<div class="line">' +
            hint(
              "采纳后会替换现有规则和评分标准，可继续编辑。关闭则保留原稿。",
            ) +
            B("采纳并编辑", "adoptRubric", "primary") +
            "</div>",
        );
        return;
      }
      case "adoptRubric":
        Object.assign(d, ui.rubric, {
          reviewRubric: false,
          rubricConfirmed: false,
        });
        delete ui.rubric;
        dialog.close();
        mark();
        top = true;
        break;
      case "target":
        ui.connect = true;
        d.target = v;
        d.trusted = false;
        break;
      case "folder":
        wait();
        Object.assign(d, await api("folder"));
        d.trusted = false;
        break;
      case "replay":
        pop(
          "独立示例回放",
          hint(
            "仅运行本地合成的退款咨询题目与预设回答。已有内容会保存为独立草稿，回放不使用你的候选和题集。",
          ) +
            row(
              B(
                agent() ? "查看逐轮证据" : "两款示例起测",
                "play:2",
                "primary",
                "play",
              ),
              agent() ? "" : B("三款示例起测", "play:3"),
            ),
        );
        return;
      case "play":
        wait();
        dialog.close();
        await start(true, i);
        return;
      case "return":
        openWork(await api("get", { id: d.backId }));
        top = true;
        break;
      case "rerun": {
        const { report, id, taskId, ...snapshot } = d;
        if (report.resumedBy) {
          openWork(await api("get", { id: report.resumedBy }));
          top = true;
          break;
        }
        openWork({
          ...snapshot,
          taskId: crypto.randomUUID(),
          step: 3,
          title: d.title + " · " + (report.interrupted ? "续跑" : "复测"),
          resumeFrom: report.interrupted ? id : undefined,
          budget: "",
          trusted: false,
        });
        top = true;
        break;
      }
      case "summary":
        pop("报告摘要与标准", summaryDetail());
        return;
      case "dataset":
      case "evidence":
      case "export":
        if (d.kind === 1) {
          if (!d.body?.trim()) throw Error("请先确认正文");
          const warnings = deliveryIssues(d);
          if (clean(d.body) !== d.body)
            warnings.push("下载文件会对疑似密钥的文本脱敏。");
          if (
            warnings.length &&
            !confirm(warnings.join("\n") + "\n仍下载当前稿？")
          )
            return;
        }
        if (d.kind < 2)
          download(
            clean(d.body),
            clean(d.title || types[d.kind]).slice(0, 48) + ".md",
          );
        else exportWork(a);
        return;
      case "directory":
        pop(
          "题号目录",
          catalog(slots()).replace('class="catalog"', 'class="drawer"'),
        );
        return;
      case "slot":
        dialog.close();
        choose(slots()[i]);
        break;
      case "jump": {
        filter = "全部";
        const r = d.report.rows[i];
        choose(r);
        if (!ui.pair.includes(r.n)) ui.pair[1] = r.n;
        break;
      }
      case "dim":
        ui.dimension = v;
        break;
      case "cite":
        $("#basis" + i).open = true;
        $("#basis" + i).scrollIntoView({ block: "nearest" });
        return;
      case "turnReview": {
        const r = d.report.rows.find(
          (x) => x.i === ui.i && x.attempt === ui.attempt,
        );
        setReview(d.report.rows.indexOf(r));
        edit.turn = i;
        focus = binaryAgent() ? "edit.status" : "edit.score";
        break;
      }
      case "reviewOpen":
        setReview(i);
        focus = binaryAgent() ? "edit.status" : "edit.score";
        break;
      case "reviewClose":
        ui.review = -1;
        break;
      case "review":
      case "reviewNext": {
        if (binaryAgent()) {
          if (
            !["通过", "失败"].includes(edit.status) ||
            !edit.reason.trim() ||
            !edit.evidence.trim()
          )
            throw Error("请选择判定并填写复核理由和补充证据");
          if (edit.red && edit.status !== "失败")
            throw Error("已证实的红线只能判为不通过");
        } else if (!edit.score || !edit.reason.trim())
          throw Error("请选择分数并填写复核理由");
        const next = slots(),
          j = next.findIndex(current),
          idx = ui.review,
          backId = d.backId;
        wait();
        d = {
          ...blank(d.kind),
          ...(await api("review", {
            id: d.id,
            index: idx,
            ...(binaryAgent()
              ? {
                  status: edit.status,
                  red: edit.red,
                  reason: edit.reason.trim(),
                  evidence: edit.evidence.trim(),
                  turn: +edit.turn,
                }
              : { ...edit, score: +edit.score }),
          })),
          backId,
          taskId: d.id,
          dimensions: d.dimensions,
        };
        delete pending[idx];
        ui.review = -1;
        if (a === "reviewNext" && next[j + 1]) choose(next[j + 1]);
        else if (!slots().some(current)) filter = "全部";
        toast("复核已保存，统计与建议已更新");
        break;
      }
    }
    main.inert = false;
    draw();
    if (top) scrollTo(0, 0);
    if (focus) focusKey(focus)?.scrollIntoView({ block: "nearest" });
    if (a === "reviewOpen" || a === "turnReview")
      $("#review")?.scrollIntoView({ block: "nearest" });
    if (
      !focus &&
      !top &&
      !dialog.open &&
      ["keep", "remove", "apply"].includes(a) &&
      lastFocus
    )
      document
        .querySelector('[data-do="' + CSS.escape(lastFocus) + '"]')
        ?.focus({ preventScroll: true });
    if (["slot", "jump", "reviewNext"].includes(a)) {
      $(".catalog .selected")?.scrollIntoView({ block: "nearest" });
      if (innerWidth < 768 || $(".reading")?.getBoundingClientRect().top < 0)
        $(".reading")?.scrollIntoView({ block: "start" });
    }
  } catch (err) {
    if (
      skillFlow() &&
      [
        "evCheck",
        "evStart",
        "evRubric",
        "evDeliver",
        "evUpdate",
        "evExport",
      ].includes(a)
    ) {
      const field = [
        ...main.querySelectorAll("details[data-branch] [data-k]"),
      ].find((el) => {
        if (agentFlow() && /\.(original|tool)$/.test(el.dataset.k))
          return false;
        if (!el.value.trim()) return true;
        const [, i, key] = el.dataset.k.split(".");
        if (key === "example")
          return !d.cases.some(
            (q, n) => qid(n) === el.value.trim() && q.rule === d.checks[i].rule,
          );
        return key === "fail" && d.checks[i].pass.trim() === el.value.trim();
      });
      if (field) focusKey(field.dataset.k).scrollIntoView({ block: "center" });
    }
    toast(err.message);
  } finally {
    main.inert = false;
    busy = false;
    if (el.isConnected && el.disabled) {
      el.innerHTML = html;
      el.disabled = false;
    }
  }
});
try {
  [login] = await Promise.all([
    api("account").catch(() => ({ ready: false })),
    refresh(),
  ]);
  if (login.ready && sessionStorage.aipmChannel !== "offline")
    config = { ...accountConfig };
  const state = JSON.parse(sessionStorage.workspace || "{}");
  if (state.id)
    openWork({ ...(await api("get", { id: state.id })), backId: state.backId });
  if (state.draft) {
    openWork(state.draft);
    dirty = state.dirty;
  }
  draw();
  if (sessionStorage.job) {
    job = sessionStorage.job;
    await monitor();
  }
} catch (e) {
  draw();
  toast(e.message);
}
