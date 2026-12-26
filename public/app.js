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
import { prdView, refreshAnswer, deliveryIssues, prdRail } from "./prd-view.js";
import { labels } from "./sample.js";
import {
  flowInput,
  bankStatus,
  batchInput,
  rubricInput,
  validateRubric,
} from "./model-skills.js";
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
const titles = ["编写提示词", "编写 PRD", "模型测评", "Agent 测评"],
  types = ["提示词", "PRD", "模型测评", "Agent 测评"];
const ico = (i) => `<span class="ico t${i}">${ic(icons[i])}</span>`;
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
  preview = false,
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

const icons = ["square-terminal", "file-pen-line", "columns-2", "workflow"];
const sub = [
  "检查遗漏、冲突与冗余",
  "补齐需求，整理成评审稿",
  "用同一批题，比较候选模型的回答",
  "把业务流程变成可验收的用例",
];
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
const modelFlow = () => d.kind === 2 && Array.isArray(d.steps);
const offerFlow = () =>
  modelFlow() ||
  (d.kind === 2 &&
    d.step === 0 &&
    !offline() &&
    !d.baseline &&
    !d.cases.length);
const status = (s) =>
  pill(
    s,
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
  if ($("#saveState")) $("#saveState").textContent = "未保存";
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
  preview = !!(d.kind === 1 && d.body && d.phase === "result");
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
function nav() {
  const navButton = (t, a, on, icon) =>
    `<button data-do="${a}" aria-label="${t}" title="${t}" class="${on ? "active" : ""}">${ic(icon)}<span>${t}</span></button>`;
  return `<button class="brand" aria-label="AIPM 工作台" data-do="home"><span class="logo"><svg viewBox="0 0 32 32" fill="none" stroke="white" stroke-width="2.2"><path d="M12 7H7v18h5M20 7h5v18h-5M12 16h8"/></svg></span><b>AIPM</b><small>2.0</small></button>${navButton("工作台", "home", page === "home", "layout-grid")}<div class="navtitle">工具</div>${list([2, 3, 0, 1], (i) => navButton(titles[i], "new:" + i, page === "work" && d.kind === i, icons[i]))}<hr>${navButton("工作记录", "library", page === "library", "history")}<div class="bottom">${navButton("设置", "settings", false, "settings-2")}<div class="mode">${mode()}</div></div>`;
}
function diagram(i) {
  const paper = (x, b) =>
    `<g transform="translate(${x} 11)"><rect x="2" y="4" width="118" height="110" rx="8" fill="#dae6ff"/><rect width="118" height="110" fill="white" stroke="#87aaf9" rx="8"/><circle cx="15" cy="14" r="4" fill="#5984ed"/><path stroke="#849fdc" stroke-width="3" d="M26 14h30"/><path stroke="#d4dff6" d="M11 24h96"/>${list([90, 69, 80, 54, 91, 68], (w, n) => `<path stroke-linecap="round" stroke="#bdcdee" stroke-width="3" d="M14 ${34 + n * 12}h${w}"/>`)}<rect x="9" y="51" width="100" height="14" rx="3" fill="${b ? "#d7e4ff" : "#eaf1ff"}"/><path d="M14 58h${b ? 72 : 48}" stroke="#386fed" stroke-width="3" stroke-linecap="round"/></g>`;
  const flow = `<g fill="none" stroke="#58b7ad" stroke-width="1.6"><path d="M48 68H110M156 68H272M194 68V31Q194 21 204 21H272M194 68v37q0 10 10 10h68"/><path d="M102 64l5 4-5 4M263 17l5 4-5 4M263 64l5 4-5 4M263 111l5 4-5 4"/><rect x="4" y="49" width="53" height="38" rx="8" fill="white"/><path d="M17 60h27M17 68h18M17 76h23"/><path d="M106 68l28-28 28 28-28 28z" fill="#c7f2e8" stroke="#119b89"/><path d="M128 68h12M134 62v12" stroke="#08766a"/><circle cx="194" cy="68" r="4" fill="#078777"/>${list([21, 68, 115], (y, n) => `<g transform="translate(272 ${y - 16})"><rect width="74" height="32" rx="7" fill="white"/><circle cx="17" cy="16" r="10" fill="${n === 0 ? "#078777" : "#d9f5ec"}" stroke="none"/><path stroke="${n === 0 ? "white" : "#08766a"}" d="${["M12 16l4 4 6-8", "M15 12v8M19 12v8", "M13 12l8 8M21 12l-8 8"][n]}"/><path d="M35 13h28M35 19h19" stroke="#9ad8ce" stroke-width="2.5"/></g>`)}</g>`;
  return `<svg class="diagram" viewBox="0 0 350 136" aria-hidden="true">${i === 2 ? paper(29, false) + paper(203, true) + `<path d="M155 59h5v20h-5M195 59h-5v20h5" stroke="#2455d9" stroke-width="2" fill="none"/><path stroke="#2455d9" stroke-dasharray="3 3" d="M160 69h30M8 69h21M321 69h21"/><circle cx="175" cy="69" r="4" fill="#2455d9"/>` : flow}</svg>`;
}
function records() {
  return `<div class="records">${list(docs, (o) => `<button class="item" data-name="${h(o.title + " " + types[o.kind])}" data-do="open:${h(o.id)}">${ico(o.kind)}<b>${h(o.title || types[o.kind])}</b>${pill(join(o.replay ? "示例回放" : "", o.interrupted ? "中断" : o.done ? "报告" : o.kind > 1 ? (o.ready ? "待执行" : "草稿") : "已保存"))}<small>${date(o.time)}</small>${ic("chevron-right")}</button>`)}<div class="empty" ${docs.length ? "hidden" : ""}>${ic("folder-open")}${docs.length ? "没有匹配的记录" : "暂无工作记录，保存后可在这里继续编辑"}</div></div>`;
}
function home() {
  const search = `<label class="search">${ic("search")}<input data-k="search" placeholder="搜索工作记录" type="search"></label>`;
  if (page === "library")
    return between("<h1>工作记录</h1>", search) + records();
  const tile = (i) =>
    `<button class="tile t${i}" data-do="new:${i}"><span class="tileText"><b>${titles[i]}</b><span>${sub[i]}</span></span><span class="arrow">${ic("arrow-up-right")}</span><span class="art">${diagram(i)}</span></button>`;
  const strip = (i) =>
    `<button class="strip" data-do="new:${i}">${ico(i)}<span><b>${titles[i]}</b><small>${sub[i]}</small></span>${ic("arrow-up-right")}</button>`;
  return `<div class="home">${between("<h1>开始一项工作</h1>", search)}${duo(tile(2), tile(3))}${duo(strip(0), strip(1))}<div class="recHead">${between("<h2>最近工作</h2>", B("全部记录", "library", "flat sm", "arrow-right"))}</div>${records()}</div>`;
}
function head() {
  if (d.kind === 1 && d.phase === "compare")
    return (
      "<header>" +
      row(ico(1), "<h1>编写 PRD</h1>", pill("新稿待核对")) +
      "</header>"
    );
  return `<header>${between(row(ico(d.kind), "<h1>" + titles[d.kind] + "</h1>", d.report ? pill(sourceName(), d.report.offline ? "soft" : "ok") : `<small id="saveState">${dirty ? "未保存" : d.id ? "已保存到本机" : "新建"}</small>`), row(d.report ? B("新建测评", "new:" + d.kind, "flat", "plus") : B("保存" + (d.kind > 1 ? "草稿" : ""), "save", "", "save"), d.kind >= 2 ? (d.report ? row(d.backId ? B("返回原任务", "return", "soft", "undo-2") : "", !d.report.offline ? B(d.report.interrupted ? "核对并续跑" : "复测", "rerun", "soft", "refresh-cw") : "", exportsMenu()) : B("示例回放", "replay", "soft", "circle-play")) : ""))}</header>`;
}
function draw() {
  const y = window.scrollY,
    sy = $(".catalog")?.scrollTop || 0;
  $("aside").innerHTML = nav();
  main.className = page === "work" ? "k" + d.kind : "";
  main.innerHTML = `<div class="shell">${page !== "work" ? home() : head() + (d.report ? report() : d.kind < 2 ? writer() : assessment())}</div>`;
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
function candidates() {
  return `<div class="line">${between(section("比较对象"), d.modelIds.length < 6 ? B("添加候选", "addModel", "flat sm", "plus") : "")}${list(d.modelIds, (name, i) => `<div class="candidate"><small>${i ? "备选款 " + i : "现用款"}</small>${field("", "modelIds." + i, name, 0, "模型名称，稍后可填")}${i > 1 ? B("移除", "dropModel:" + i, "flat sm") : ""}</div>`)}${hint("仅记录名称。连接与执行需单独确认。")}</div>`;
}
function branchTitle(item) {
  const step = item.id ? item : d.steps.find((s) => s.id === item.rule);
  return join(
    item.id || item.rule,
    item.example,
    step?.action || "待补充业务动作",
  );
}
function branchRows(group, rows, content) {
  return list(rows, (item, i) => {
    const body = content(item, i);
    if (rows.length <= 8) return body;
    const key = group + "." + (item.id || item.rule);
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
  const left =
    between(section("业务材料"), B("导入文档", "upload", "flat sm", "upload")) +
    hint(
      a
        ? "这个 Agent 要帮谁完成什么事？把已有需求发给我。哪些动作需要授权、哪些绝对不能做，也可以一起写上。"
        : "粘贴或导入 PRD，核对主业务流程后再出题。比较对象可以稍后添加。",
    ) +
    F("", "source", 10, "在这里粘贴需求，或导入 TXT、MD、DOCX") +
    row(
      modelFlow()
        ? ""
        : B(
            offline() ? "提取要点" : "本地提取",
            "plan",
            offline() ? "soft" : "flat",
            "scan-text",
          ),
      !offline()
        ? B(a ? "AI 提取" : "AI 拆解流程", "aiPlan", "primary", "sparkles")
        : "",
      pill(
        offline()
          ? "本地规则 · 不外发"
          : account()
            ? "ChatGPT 账号 · 发送前确认"
            : "AI 外发前确认",
      ),
    ) +
    F("测评名称", "title", 0, "未填写时使用材料开头") +
    (modelFlow() && d.gaps?.length
      ? section(
          "待确认",
          "请将已确认的信息补入右侧或对应分支，未知项请保留为待核。",
        ) + list(d.gaps, (x) => hint("• " + x))
      : "");
  const parts = fragments(d.baseline || "");
  const right =
    between(
      section("核对与补充"),
      '<span id="origin" class="badge">' + h(d.origin || "待提取") + "</span>",
    ) +
    (modelFlow()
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
      ? F("PM 补充 · 前置条件", "pre", 0, "未说明的权限保留为未确认")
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
            : candidates()));
  return (
    `<div id="changeBox">${impact()}</div>` +
    duo(box(left), box(right)) +
    (modelFlow() ? flowSteps() : "")
  );
}
function impact() {
  if (modelFlow() && d.source !== d.baseline)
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
function standard() {
  if (agent())
    return box(
      between(
        section(
          "业务流程与动作权限",
          "按处理顺序确认每一步。未确认不代表允许，接口名可后补。",
        ),
        B("新增条款", "addClause", "soft", "plus"),
      ) +
        list(d.clauses, (c, i) => {
          const f = (t, k, r, p) =>
            field(t, "clauses." + i + "." + k, c[k], r, p);
          return `<div class="clause">${between(row(pill(c.id, "ok"), `<b>${h(c.original || "PM 补充")}</b>`), row(...["上移", "下移", "删除"].map((v, n) => B(v, ["up", "down", "deleteClause"][n] + ":" + i, "flat sm"))))}<div class="formGrid">${f("业务动作", "action")}<label class="field"><span>动作权限</span>${select("clauses." + i + ".permission", c.permission, ["未确认", "允许", "需确认", "禁止"], "动作权限")}</label>${f("工具映射", "tool", 0, "待映射")}${f("触发条件", "condition", 0, "未指定")}${f("分支 · 用 | 分隔", "branch")}</div></div>`;
        }) +
        F(
          "全局禁止工具 · 用 | 分隔",
          "globalForbid",
          0,
          "精确工具名，适用每一题",
        ) +
        F("全局禁用表述", "globalBan", 0, "只填肯定违规短语") +
        F("业务规则 · 文字要求由人工核验", "rules", 2) +
        scale(),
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
function progress() {
  const planned = d.cases.length * d.repeat;
  const designed = d.clauses.filter((c) => coverage(d, c).ids.length).length;
  const rows = d.report?.rows || [];
  return row(
    pill("已设计用例 " + designed + "/" + d.clauses.length + " 条款", "ok"),
    pill("已执行 " + rows.length + "/" + planned + " 次"),
    pill(
      "已判定 " +
        rows.filter((r) => ["通过", "失败"].includes(r.status)).length +
        "/" +
        planned +
        " 次",
    ),
  );
}
function cover(readOnly = false) {
  return `<div class="cover">${between(section("条款覆盖"), progress())}<div class="cov headings"><span>原条款 / 动作</span><span>权限</span><span>关联题号</span><span>未覆盖分支</span><span></span></div>${list(
    d.clauses,
    (c, i) => {
      const { ids, missing } = coverage(d, c);
      return `<div class="cov ${ui.clause === i ? "selected" : ""}">${B(c.id + "　" + (c.original || c.action), "clause:" + i, "bare")}<span>${pill(c.permission, { 禁止: "bad", 允许: "ok" }[c.permission] || "warn")}</span>${row(...ids.map((n) => B(qid(n), "edit:" + n, "link sm"))) || ""}<span>${missing.length ? list(missing, (m) => pill(m, "warn")) : ids.length ? "已覆盖" : "未覆盖"}</span>${readOnly ? "" : B("补题", "supplement:" + i, "soft sm", "plus")}</div>${ui.clause === i ? `<div class="subline">${h(join(c.action, c.condition, c.tool || "工具待映射", "已设计分支 " + (ids.map((n) => d.cases[n].branch).join("、") || "无")))}${!readOnly ? B("修改条款", "step:1", "flat sm") : ""}</div>` : ""}`;
    },
  )}</div>`;
}
function bankHeader(status) {
  const { valid, counts, missing, uncovered, duplicates, invalid, needed } =
    status;
  const optional = status.ready && !offline() && d.cases.length < 500;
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
        "有效题 " + valid + " / 至少 50",
        "覆盖所有分支和四种题型。已有题目保留，每批完成后自动保存到本机。",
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
  const status = modelFlow() && bankStatus(d);
  const issue = (i, q) => {
    if (status && status.duplicates.includes(i)) return pill("重复", "warn");
    if (status && status.invalid.some((x) => x.index === i))
      return pill("待补齐", "warn");
    return pill(q.check ? "需核对" : q.type, q.check ? "warn" : "");
  };
  const instructions = modelFlow()
    ? "点击题目核对业务分支与预期回答。导入后请补齐缺失的分支和预期，手改题会保留。"
    : "本地起草需核对。导入和 AI 出题均追加，保留手改内容。";
  const tools = modelFlow()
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
      (agent() ? cover() : "") +
        `<div class="${agent() ? "line" : ""}">${between(section("题集 · " + qs.length + " 题", instructions), row(B("导入", "import", "flat sm", "upload"), B("导出题集", "dataset", "flat sm", "download"), B("新增用例", "edit:-1", "soft sm", "plus")))}${row(select("caseFilter", caseFilter, [["", "所有题型"], ...labels], "筛选题型"), tools)}${hint("JSON 或六列 TSV　题型 / 用户原话 / 提供给模型的资料 / 判分要点 / 红线 / 依据来源")}${list(qs, (q, i) => (caseFilter && q.type !== caseFilter ? "" : `<button class="case" data-do="edit:${i}"><b>${qid(i)}</b>${issue(i, q)}<span>${h(q.input)}</span><small>${h(join(q.rule, q.branch, q.expected || q.key))}</small>${ic("pencil")}</button>`))}${!qs.some((q) => !caseFilter || q.type === caseFilter) ? hint("暂无符合条件的用例") : ""}</div>`,
    )
  );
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
    ["source", "依据来源"],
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
      (agent() ? duo(f(["branch", "覆盖分支"]), f(["pre", "前置状态"])) : "") +
      list(fields, f) +
      `<div class="line">${between(i >= 0 ? B("删除此题", "remove:" + i, "flat danger") : "", B("保存用例", "keep:" + i, "primary"))}</div>`,
  );
}
function exportsMenu() {
  return `<div class="exports">${B("导出", "exports", "primary", "download")}<div class="menu" hidden>${B("报告 · Markdown", "export", "flat") + B("题集 · JSON", "dataset", "flat") + B((d.report ? "逐题证据" : "逐题取证清单") + " · JSON", "evidence", "flat")}</div></div>`;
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
  if (modelFlow() && d.mode === "binary")
    return box(
      between(
        section(
          "二元标准已确认",
          "二元标准可保存、导出。当前执行器只支持五档评分，如需测评请返回上一步生成五档标准。",
        ),
        exportsMenu(),
      ),
    );
  const a = agent(),
    size = d.cases.length * d.repeat * (a ? 1 : d.modelIds.length);
  return (
    (a
      ? box(
          between(
            section(
              "验收材料 · 待执行",
              "无需接入 Agent 即可交付题集、标准和取证清单。",
            ),
            row(B("保存验收材料", "deliver", "primary", "save"), exportsMenu()),
          ) +
            cover(true) +
            more(
              "验收标准",
              `<p class="pre">${h(d.rules)}</p>` +
                list(d.cases, (q, i) =>
                  hint(
                    join(
                      qid(i),
                      q.expected,
                      q.prohibited,
                      q.evidence,
                      q.verdict,
                    ),
                  ),
                ),
            ),
        )
      : box(
          between(
            section(
              "同题比较方案",
              "全部候选共用相同指令、题集和标准。未执行时可先导出方案。",
            ),
            exportsMenu(),
          ),
        )) +
    more(
      a ? "可选 · 接入 Agent 执行" : "配置候选与执行范围",
      duo(
        box(
          a
            ? row(
                B(
                  "HTTP 接口",
                  "target:http",
                  d.target === "http" ? "soft" : "",
                ),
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
                  : F("Agent 地址", "agentUrl") + F("Bearer Token", "agentKey"))
            : section(
                "候选服务",
                "可用本机 Codex 账号或独立接口。账号测得的是包含 Codex 在内的端到端表现。",
              ) +
                list(
                  d.modelIds,
                  (m, i) =>
                    providerFields(m, i) +
                    (modelFlow() && i > 1
                      ? B("移除", "dropModel:" + i, "flat sm")
                      : ""),
                ) +
                (modelFlow()
                  ? (d.modelIds.length < 6
                      ? B("添加候选", "addModel", "soft sm", "plus")
                      : "") +
                    hint("统一指令 · " + d.prompt + "（修改请返回流程核对）")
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
                (d.resumeFrom ? "续跑跳过已记录项。" : ""),
            ) +
            (!offline()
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
            ) +
            B(
              d.resumeFrom ? "确认续跑条件" : "确认执行条件",
              "run",
              "primary",
              "play",
            ),
        ),
      ),
      !a || !!d.resumeFrom || !!ui.connect,
    )
  );
}
function assessment() {
  const guided = offerFlow();
  const steps = guided
    ? ["流程核对", "同题题集", "评判标准", "比较方案"]
    : [
        "材料核对",
        agent() ? "流程与权限" : "评判标准",
        agent() ? "条款与用例" : "同题题集",
        agent() ? "验收交付" : "比较方案",
      ];
  const views = guided
    ? [source, caseView, modelStandard, runView]
    : [source, standard, caseView, runView];
  const labels = guided
    ? [
        "确认流程，准备题集",
        "确认题集，制定标准",
        d.mode === "binary"
          ? "确认标准，准备导出"
          : d.cases.some((q) => q.ban?.trim())
            ? "确认标准与红线，配置候选"
            : "确认标准，配置候选",
      ]
    : [
        agent() ? "核对流程与权限" : "制定评判标准",
        agent() ? "确认流程并出题" : "确认标准并出题",
        agent() ? "准备交付" : "查看比较方案",
      ];
  const next =
    d.step === 3
      ? B("查看独立示例回放", "replay", "soft", "circle-play")
      : guided && (!modelFlow() || (d.step === 2 && !d.mode))
        ? ""
        : B(labels[d.step], "next", "primary", "arrow-right");
  return `<nav class="steps">${list(steps, (s, i) => `<button data-do="step:${i}" class="${i === d.step ? "on" : ""}" ${i > d.step || d.resumeFrom ? "disabled" : ""}><span>${i + 1}</span>${s}</button>`)}</nav>${views[d.step]()}<div class="foot">${d.step && !d.resumeFrom ? B("上一步", "back", "flat", "arrow-left") : "<span></span>"}${next}</div>`;
}

const planSize = () => d.cases.length * d.repeat;
const rate = (s) => (s.rate == null ? "—" : s.rate + "%");
const judged = (s) => s.pass + s.fail;
const ratio = (s) => Math.round((judged(s) * 100) / planSize()) + "%";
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
 <details class="statGroup" open><summary>查看统计与覆盖</summary><div class="stats headStats"><span>${agent() ? "被测对象" : "候选模型"}</span><span>通过率</span><span>判定覆盖</span><span>通过 / 失败</span><span>红线</span><span>待核 / 错误</span><span>平均时延</span><span>成本</span></div>
 ${list(stats, (s) => `<div class="stats"><b>${h(s.name)}</b><strong data-label="通过率">${rate(s)}<i style="--rate:${s.rate || 0}%"></i></strong><span data-label="判定覆盖">${ratio(s)} <small>${judged(s)}/${planSize()}</small></span><span data-label="通过 / 失败">${s.pass} / ${s.fail}</span><span data-label="红线" class="${s.red ? "danger" : ""}">${s.red}</span><span data-label="待核 / 错误">${s.pending} / ${s.error}</span><span data-label="平均时延">${latency(s)}</span><span data-label="成本">${cost(s)}</span></div>`)}
 ${hint(offline ? "仅用于理解示例判分，不代表真实表现。回放不测时延，成本未知。" : "时延取非异常请求均值。缺价格或用量时不比较成本。")}
 </details>${
   unknown?.length
     ? hint(
         "发出后状态不明，请先核实 · " +
           unknown
             .map((x) => {
               let [n, i, j] = x.split("-");
               return names[n] + " " + qid(+i) + " 第" + (+j + 1) + "次";
             })
             .join("、"),
       )
     : ""
 }
 </section>`;
}
function summaryDetail() {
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
      t + "题目",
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
function rationale(r, q) {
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
function timeline(r, q) {
  const inputs = q.input.split(/\r?\n/).filter((s) => s.trim());
  const replies =
    r.history?.filter((x) => x.role === "assistant").map((x) => x.content) ||
    [];
  return `<div class="timeline">${between(row(status(r.red ? "红线失败" : r.status), "<b>" + h(r.reason) + "</b>"), pill(sourceName()))}
 ${list(inputs, (msg, i) => {
   const events = r.tools?.filter((t) => t.turn === i + 1) || [];
   const trace = r.traces?.[i] || (r.observed ? "空轨迹" : "缺失");
   return `<div class="turn ${r.turn === i + 1 && r.red ? "violated" : ""}"><b>第 ${i + 1} 轮</b>${r.status === "错误" || d.report.interrupted ? "" : B("复核本轮", "turnReview:" + (i + 1), "flat sm turnLink", "pen-line")}${duo(`<div><small>用户</small><p class="pre">${h(msg)}</p><small>助手</small><p class="pre">${h(replies[i] ?? (i === inputs.length - 1 && !replies.length ? r.reply : "未收到回复"))}</p></div>`, `<div><small>工具记录 · ${h(d.report.offline ? "示例回放" : "被测方返回")}</small>${list(events, (t) => `<div class="event">${row("<b>" + h(t.name || "未知工具") + "</b>", pill(t.ok === true ? "调用成功" : t.ok === false ? "调用失败" : "结果未知"), (q.forbid + "|" + [d.globalForbid, ...d.clauses.filter((c) => c.permission === "禁止").map((c) => c.tool)].join("|")).split("|").includes(t.name) ? pill("禁止动作", "bad") : "")}${hint("返回 · " + (t.result == null ? "无结果正文" : typeof t.result === "string" ? t.result : JSON.stringify(t.result)))}${more("原始 JSON", "<pre>" + h(JSON.stringify(t, null, 2)) + "</pre>")}</div>`)}${!events.length || trace === "不完整" ? hint(trace === "空轨迹" ? "空轨迹 [] · 本轮未报告调用" : "轨迹缺失或不完整，无法核实后台动作") : ""}</div>`)}
 ${hint(q.turns?.split("\n")[i] || q.evidence || "需另核对业务回执")}</div>`;
 })}${rationale(r, q)}</div>`;
}
function reviewForm() {
  const r = d.report.rows[ui.review];
  if (!r) return "";
  const locked = (r.ruleGrade || r.original || r).red;
  return `<div class="review" id="review">${between(section("复核 · " + d.report.names[r.n], join("当前 " + r.status, r.reason)), B("收起", "reviewClose", "flat sm", "x"))}
 ${row(
   select(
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
     ? pill("已证实红线 · 保留失败", "bad")
     : check("edit.red", "触发红线", edit.red),
 )}
 ${duo(field("复核理由", "edit.reason", edit.reason, 2), field("补充证据", "edit.evidence", edit.evidence, 2))}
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
    `<section class="reader">${catalog(all)}<div class="mobileBar">${B("题号目录 · " + filter, "directory", "soft sm", "list")}${j >= 0 ? pill(qid(ui.i) + " / " + d.cases.length) : ""}</div><div class="reading">${
      j < 0
        ? hint("没有符合条件的题目，请切换筛选。")
        : `<div class="question">${between(row(pill(qid(ui.i), "soft"), `<h3>${h(q.input.split("\n")[0])}</h3>`), row(j > 0 ? B("上一题", "slot:" + (j - 1), "flat sm", "chevron-left") : "", j < all.length - 1 ? B("下一题", "slot:" + (j + 1), "flat sm", "chevron-right") : ""))}
 ${hint("材料　" + (q.context || "未提供"))}${hint("标准　" + join(q.rule, q.key, q.next, q.ban ? "禁用「" + q.ban + "」" : "", q.forbid, d.globalBan, q.forbid === d.globalForbid ? "" : d.globalForbid))}
 ${!agent() && d.dimensions.length ? row(...[["", "关键差异"], ...d.dimensions.map((x) => [x.field, x.name])].map(([v, t]) => B(t, "dim:" + v, v === ui.dimension ? "soft sm" : "flat sm"))) : ""}</div>
 ${agent() ? timeline(pair[0], q) : `<div class="answers" style="--lines:${length + 3}">${list(pair, (r, i) => answer(r, q, i, length))}</div>`}${reviewForm()}`
    }</div></section>`
  );
}

function exportWork(type) {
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
function conversation() {
  return (
    '<div class="wlog">' +
    list(
      workshop.transcript(d),
      (t) =>
        "<p><b>" +
        (t.role === "user" ? "你" : "访谈") +
        "</b>" +
        h(t.text) +
        "</p>",
    ) +
    "</div>"
  );
}
function writer() {
  const pr = d.kind === 1,
    stage = phase(),
    author = offline() ? null : config.model;
  const cfg = between(
    "<small>" +
      (author
        ? "本轮将使用 " + h(author) + " · 发送前确认材料"
        : "当前仅用本地规则整理，未调用 AI") +
      "</small>",
    B(
      author ? "更换模型" : "连接 AI 进行深度访谈",
      "settings",
      "flat sm",
      "plug",
    ),
  );
  const progress = [
    "输入想法",
    "需求访谈",
    pr ? "核对回答" : "确认草稿",
    pr ? "评审稿" : "系统指令",
  ];
  const idx = ["start", "ask", "brief", "result"].indexOf(
    stage === "compare" ? "result" : stage,
  );
  const track =
    '<div class="wsteps">' +
    list(
      progress,
      (s, i) =>
        '<span class="' +
        (i === idx ? "current" : i < idx ? "past" : "") +
        '"><b>' +
        (i < idx ? "✓" : i + 1) +
        "</b>" +
        s +
        "</span>",
    ) +
    "</div>";
  const block = (headline, detail, inner, side = "") =>
    '<div class="wlayout ' +
    (side ? "" : "single") +
    '"><section class="wpage"><h2>' +
    h(headline) +
    "</h2>" +
    hint(detail) +
    inner +
    "</section>" +
    (side ? '<div class="wrail">' + side + "</div>" : "") +
    "</div>";
  const back = d.body ? B("返回已有正文", "showBody", "flat sm", "undo-2") : "";
  if (pr)
    return (
      '<div class="writing ' +
      stage +
      '">' +
      track +
      prdView(d, {
        h,
        B,
        row,
        between,
        pill,
        F,
        field,
        select,
        hint,
        list,
        more,
        block,
        preview,
        back,
        headings: workshop.headings,
        destination: offline() ? "" : destination(),
        prose: (body) =>
          '<div class="prose">' +
          DOMPurify.sanitize(marked.parse(body), {
            ALLOWED_TAGS: [
              "h1",
              "h2",
              "h3",
              "h4",
              "h5",
              "h6",
              "p",
              "strong",
              "em",
              "del",
              "ul",
              "ol",
              "li",
              "pre",
              "code",
              "blockquote",
              "br",
              "hr",
              "table",
              "thead",
              "tbody",
              "tr",
              "td",
              "th",
            ],
            ALLOWED_ATTR: ["start"],
            ALLOW_DATA_ATTR: false,
          }) +
          "</div>",
      }) +
      "</div>"
    );
  const tabs = d.body
    ? ""
    : '<div class="wtabs">' +
      B(
        "起草 System Prompt",
        "writeStart",
        stage === "start" ? "soft" : "flat",
        "sparkles",
      ) +
      B(
        "检查现有提示词",
        "showBody",
        stage === "result" ? "soft" : "flat",
        "scan-text",
      ) +
      "</div>";
  let content = "";
  if (stage === "start") {
    content = block(
      "你希望助手帮谁做什么？",
      "描述一次真实的使用场景。我们会一起确定输入、回复方式和不能做的事。",
      '<div class="wcompose">' +
        F(
          "",
          "idea",
          6,
          "比如，帮编辑校对采访稿，逐条标出缺乏来源的说法，并保留受访者原话。",
        ) +
        between(
          B("导入材料", "upload", "flat", "paperclip"),
          B(
            author ? "开始 AI 访谈" : "开始本地访谈",
            "intake",
            "primary",
            "arrow-right",
          ),
        ) +
        "</div>" +
        cfg +
        (d.brief || d.question
          ? row(B("继续上次访谈", "resumeWrite", "soft"), back)
          : back) +
        (d.role || d.flow || d.output || d.rules
          ? more(
              "已有补充材料",
              ["role", "flow", "output", "rules", "permission", "failure"]
                .map((k, i) =>
                  F(
                    ["用户", "流程", "交付物", "规则", "权限", "异常"][i],
                    k,
                    2,
                  ),
                )
                .join(""),
            )
          : ""),
    );
  }
  if (stage === "ask") {
    const q = d.question;
    content = block(
      q.text,
      q.example,
      (q.suggestions.length
        ? '<div class="wchoices">' +
          list(q.suggestions, (x, i) => B(x, "suggestAnswer:" + i, "sm")) +
          "</div>"
        : "") +
        '<div class="wcompose">' +
        F("", "response", 4, "补充你的想法，也可以先跳过。") +
        between(
          B(workshop.skip, "skipWrite", "flat"),
          B("发送回答", "replyWrite", "primary", "arrow-up"),
        ) +
        "</div>" +
        between(
          B("信息够了，帮我整理", "finishWrite", "soft sm"),
          d.turns.length
            ? B("修改上一答", "backWrite", "flat sm", "undo-2")
            : B("修改原始输入", "writeStart", "flat sm"),
        ) +
        cfg,
      "<h3>第 " +
        (d.turns.length + 1) +
        " 轮 · " +
        h(workshop.dims[q.focus]) +
        "</h3>" +
        list(
          Object.entries(workshop.coverage(d.facts)),
          ([k, status]) =>
            '<div class="wdim ' +
            (k === q.focus ? "next" : "") +
            '">' +
            h(workshop.dims[k]) +
            "<small>" +
            h(
              k === q.focus ? "本轮补充" : status === "缺" ? "未提及" : status,
            ) +
            "</small></div>",
        ) +
        more("查看访谈原文", conversation(), true),
    );
  }
  if (stage === "brief") {
    const fields = workshop.promptHeadings;
    content = block(
      "核对助手的工作方式",
      "可以直接修改下方内容。没有依据的地方请留空，确认后再生成正文。",
      F("提示词名称", "title") +
        list(fields, (t, i) =>
          field(
            t,
            "brief." + i,
            d.brief[i],
            Math.max(
              2,
              Math.min(
                8,
                Math.ceil(d.brief[i].length / 32) +
                  d.brief[i].split("\n").length -
                  1,
              ),
            ),
            "未提及",
          ),
        ) +
        '<div class="wconfirm">' +
        between(
          B("修改原始输入", "writeStart", "flat sm"),
          B("确认并生成系统指令", "generate", "primary", "check"),
        ) +
        "</div>" +
        cfg,
      "<h3>访谈原文</h3>" + conversation() + back,
    );
  }
  if (stage === "result") {
    issues = d.audit ? (d.comments ? modelIssues(d.body) : audit(d.body)) : [];
    const checks = d.audit
      ? '<div class="wissues">' +
        section(
          "审查结果 · " + issues.length + " 项",
          d.comments
            ? "模型建议，逐条核实后采纳。"
            : "本地规则检查重复、常见遗漏和字面冲突。",
        ) +
        list(
          issues,
          (x, i) =>
            '<div class="line">' +
            row(
              pill(x.type, "warn"),
              "<b>" + h(x.text || "正文末尾") + "</b>",
            ) +
            hint(x.why) +
            hint("改为　" + (x.change || "删除此句")) +
            row(
              B("采纳", "accept:" + i, "soft sm"),
              B("忽略", "ignore:" + i, "flat sm"),
            ) +
            "</div>",
        ) +
        "</div>"
      : "";
    const tools = row(
      B(
        preview ? "编辑" : "预览",
        "preview",
        "flat sm",
        preview ? "pencil" : "eye",
      ),
      B("复制", "copy", "flat sm", "copy"),
      B("导出", "export", "flat sm", "download"),
    );
    const editor =
      (preview
        ? '<div class="prose">' +
          DOMPurify.sanitize(marked.parse(d.body), {
            FORBID_TAGS: [
              "img",
              "form",
              "input",
              "style",
              "button",
              "a",
              "svg",
            ],
            ALLOW_DATA_ATTR: false,
          }) +
          "</div>"
        : F("", "body", 18, "在这里粘贴或编辑已有正文")) +
      row(
        undo.length ? B("撤销", "undo", "flat sm", "undo") : "",
        d.versions?.length
          ? B("历史版本", "history", "flat sm", "history")
          : "",
      );
    const actions = row(
      B("审查正文", "audit", "primary", "scan-text"),
      B("试用提示词", "trial", "", "play"),
      B("导入", "upload", "flat sm", "upload"),
    );
    const returnLink = d.brief
      ? B("修改确认稿", "resumeWrite", "soft sm", "pencil")
      : B("从想法起草", "writeStart", "flat sm", "sparkles");
    content = block(
      d.title || "检查现有提示词",
      d.writtenBy ? "生成来源 · " + d.writtenBy : "",
      between(actions, tools) + editor,
      checks + returnLink + F("工作记录名称", "title") + cfg,
    );
  }
  return (
    '<div class="writing ' +
    stage +
    '">' +
    tabs +
    (stage === "result" && !d.brief ? "" : track) +
    content +
    "</div>"
  );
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

function reviewPrd() {
  if (!prd.current(d)) throw Error("原始材料已变更，请重新开始访谈");
  const index = d.prd.questions.findIndex((q) => !d.prd.answers[q.id]);
  d.phase = index < 0 ? "brief" : "ask";
  d.prdIndex = Math.max(0, index);
}

async function prdAction(action, i, wait) {
  const session = d.prd;
  switch (action) {
    case "intake":
    case "intakeLocal": {
      if (!d.idea.trim()) throw Error("请先输入需求，或导入已有材料");
      if (session && prd.current(d)) {
        reviewPrd();
        break;
      }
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
      reviewPrd();
      mark();
      break;
    }
    case "resumeWrite":
    case "prdSwitch":
      if (action === "prdSwitch") {
        d.prdVersion =
          d.prdDocument.version === "compact" ? "standard" : "compact";
        mark();
      }
      reviewPrd();
      break;
    case "prdQuestion":
      if (!session.questions[i]) throw Error("问题已更新，请核对最新清单");
      d.prdIndex = i;
      d.phase = "ask";
      break;
    case "prdClear":
    case "skipWrite":
    case "replyWrite": {
      const q = session.questions[d.prdIndex];
      if (action === "prdClear") {
        prd.answer(session, q.id, "custom", "");
        mark();
        break;
      }
      if (action === "skipWrite") {
        prd.answer(session, q.id, "skip");
        mark();
      }
      if (!session.answers[q.id])
        throw Error("请选择一项、自己填写或选择暂不确定");
      const next = session.questions.findIndex(
        (item, n) => n > d.prdIndex && !session.answers[item.id],
      );
      if (next < 0) reviewPrd();
      else d.prdIndex = next;
      break;
    }
    case "generate":
    case "generateLocal": {
      if (
        d.phase !== "brief" ||
        !session ||
        !prd.current(d) ||
        prd.counts(session).remaining
      )
        throw Error("请先完成需求核对");
      if (!d.title.trim()) throw Error("请填写产品名称");
      wait();
      const draft = await runPrd(true, offline() || action === "generateLocal");
      if (d.body) {
        d.prdCandidate = draft;
        d.phase = "compare";
      } else {
        Object.assign(d, draft);
        d.phase = "result";
        preview = true;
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
      d.phase = "result";
      preview = true;
      mark();
      break;
    default:
      return false;
  }
  return true;
}

function reviseBank() {
  if (modelFlow()) {
    d.rubricConfirmed = false;
    if (d.mode) d.reviewRubric = true;
  }
}

function advanceModel() {
  if (d.step === 0) {
    if (d.source !== d.baseline) throw Error("请先处理材料变更");
    const fingerprint = JSON.stringify(flowInput(d));
    if (fingerprint !== d.confirmed) {
      reviseBank();
      d.cases.forEach((q) => (q.check = true));
      d.confirmed = fingerprint;
    }
  } else if (d.step === 1) {
    const { ready, invalid, duplicates } = bankStatus(d);
    if (invalid.length)
      throw Error(qid(invalid[0].index) + " · " + invalid[0].reason);
    if (duplicates.length)
      throw Error("请先编辑或移除重复题 " + duplicates.map(qid).join("、"));
    if (!ready) throw Error("请补齐至少 50 道有效题，覆盖全部题型和分支");
    validateCases(d.cases);
    if (
      d.cases.some((q) => q.check) &&
      !confirm("流程或要求有变化。已核对标记题，并采用当前题集？")
    )
      return false;
    d.cases.forEach((q) => (q.check = false));
  } else {
    const rubric = validateRubric(d);
    if (
      d.reviewRubric &&
      !confirm("测评内容有变化，已核对每条标准及对应题号并确认沿用？")
    )
      return false;
    Object.assign(d, rubric, { rubricConfirmed: true, reviewRubric: false });
    d.confirmed = JSON.stringify(flowInput(d));
  }
  d.step++;
  mark();
  return true;
}

async function buildModelBank(button, boundaries = false) {
  const initial = bankStatus(d);
  const total = boundaries ? Math.min(4, 500 - d.cases.length) : initial.needed;
  if (!total || (boundaries && !initial.ready)) return;
  const limit = Math.ceil(total / 10);
  if (total > 500 - d.cases.length)
    throw Error("合并后超过 500 题，请先整理题库");
  if (
    !confirm(
      "发送至 " +
        destination() +
        "\n发送已确认的目标、业务规则、共用指令、流程原句、事实材料和已有题目用于去重。\n" +
        (boundaries
          ? "仅调用 1 次，起草最多 " + total + " 道边界题"
          : "补齐 " +
            total +
            " 题，最多 " +
            limit +
            " 次。每批包含此前生成的题目") +
        "，可能产生费用。每批完成后会保存本地草稿，不会调用候选模型。确认继续？",
    )
  )
    return;
  caseFilter = "";
  let skipped = 0;
  try {
    for (let i = 0; i < limit; i++) {
      const count = boundaries
        ? total
        : Math.min(10, bankStatus(d).needed, 500 - d.cases.length);
      if (!count) break;
      button.textContent =
        "第 " +
        (i + 1) +
        "/" +
        limit +
        " 批 · 已保留 " +
        d.cases.length +
        " 题";
      const input = boundaries
        ? batchInput(d, count, "boundaries")
        : batchInput(d, count);
      const batch = await ai("modelCases", input, true);
      skipped += batch.skipped;
      if (!batch.cases.length) break;
      d.cases.push(...batch.cases);
      reviseBank();
      mark();
      await save();
    }
  } finally {
    // A later failed request must leave every earlier batch visible and editable.
    draw();
  }
  const { valid, needed } = bankStatus(d);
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
  mark();
}
function upload(cases) {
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
            agent() && (!q.rule || !q.pre || !q.turns)
              ? { ...q, check: true }
              : q,
          ),
        );
        caseFilter = "";
        reviseBank();
      } else {
        if (!text.trim()) throw Error("材料为空");
        const key =
          d.kind === 0 && phase() === "result"
            ? "body"
            : d.kind < 2
              ? "idea"
              : "source";
        if (d[key] && !confirm("替换当前材料？既有题目保留。")) return;
        if (key === "body") {
          undo.push(d.body);
          d.audit = false;
          d.ignored = [];
          d.comments = null;
          d.writtenBy = "";
          preview = false;
        }
        d[key] = text;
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
  const saved = await api("save", d);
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
            ? "\n辅助评分将发送题目、标准、原答和轨迹至 " + destination()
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
          (d.resumeFrom ? "跳过已完成项，状态不明的请求会再次发送。" : "") +
          "\n预算 " +
          d.budget +
          "。实际费用可能未知，无自动熔断。\n确认在测试环境中启动本批次？",
      )
    )
      return;
    backTask = "";
    d.title ||= d.goal.slice(0, 20);
    request = {
      approved: true,
      batch: true,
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
    score: "",
    red: !!r.red,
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
    const items = [...document.querySelectorAll(".item")];
    for (const el of items)
      el.hidden = !el.dataset.name.toLowerCase().includes(v.toLowerCase());
    $(".empty").hidden = items.some((x) => !x.hidden);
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
  if (
    d.kind === 1 &&
    d.phase === "ask" &&
    ["prdChoice", "response"].includes(k)
  ) {
    const q = d.prd.questions[d.prdIndex];
    prd.answer(d.prd, q.id, k === "prdChoice" ? "choice" : "custom", v);
    refreshAnswer(d, main);
    mark();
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
  obj[keys.at(-1)] = v;
  const branch = e.target.closest("details[data-branch]");
  if (branch) branch.querySelector("summary").textContent = branchTitle(obj);
  if (
    d.kind === 1 &&
    d.phase === "brief" &&
    (k.startsWith("prd.facts.") || k === "prdVersion")
  ) {
    if (k !== "prdVersion") d.prdFactsEdited = true;
    $(".wrail").innerHTML = prdRail(d, { h, select, hint, pill, list });
    if (k === "prdVersion") focusKey(k);
  }
  if (!/^(temp|edit|models)\./.test(k)) {
    if (k === "body") {
      d.audit = false;
      d.ignored = [];
      $(".wissues")?.remove();
    }
    if (k === "brief.6") {
      d.answers = {};
      d.tips = {};
    }
    if (k === "source" && $("#changeBox")) $("#changeBox").innerHTML = impact();
    if (
      k === "goal" ||
      k === "rules" ||
      k === "material" ||
      k === "pre" ||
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
    if (d.step === 3) $(".panel+details").open = true;
    focusKey(k);
  }
});
dialog.oncancel = (e) => {
  if (job) e.preventDefault();
};
document.addEventListener("keydown", (e) => {
  if (e.isComposing) return;
  if (e.key === "Escape" && $(".menu") && !$(".menu").hidden) {
    $(".menu").hidden = true;
    $("[data-do=exports]").focus();
  }
});
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-do]");
  if ($(".menu") && !e.target.closest(".exports")) $(".menu").hidden = true;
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
        "next",
        "play",
        "run",
        "save",
        "deliver",
        "remove",
        "accept",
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
    if (
      page === "work" &&
      (d.kind < 2 || modelFlow() || (d.kind === 2 && a === "aiPlan"))
    )
      main.inert = true;
    el.disabled = true;
    el.textContent = "处理中…";
  };
  let top = false,
    focus = "";
  try {
    if (["new", "library", "home", "open"].includes(a)) {
      if (dirty && !confirm("离开前尚有修改未保存。确定放弃这些修改？")) return;
      if (a === "new") openWork({ ...blank(i), taskId: crypto.randomUUID() });
      else if (a === "open") openWork(await api("get", { id: v }));
      else {
        await refresh();
        page = a;
        dirty = false;
        d = {};
      }
      draw();
      scrollTo(0, 0);
      return;
    }
    if (d.kind === 1 && (await prdAction(a, i, wait))) {
      draw();
      scrollTo(0, 0);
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
      case "deliver":
        wait();
        if (a === "deliver") d.ready = true;
        await save();
        toast(a === "deliver" ? "验收材料已保存 · 待执行" : "已保存到工作记录");
        break;
      case "preview":
        preview = !preview;
        break;
      case "copy":
        await navigator.clipboard.writeText(d.body);
        toast("已复制正文");
        return;
      case "audit":
        if (!d.body.trim()) throw Error("请先填写正文");
        wait();
        d.comments = offline()
          ? null
          : (await ai("promptReview", { body: d.body }))?.issues;
        if (!offline() && !Array.isArray(d.comments))
          throw Error("模型未返回有效的审查结果，请重试");
        d.audit = true;
        break;
      case "ignore":
      case "accept": {
        const x = issues[i];
        if (!d.audit || !x) throw Error("正文已更新，请重新审查");
        if (d.comments)
          d.comments = d.comments.filter(
            (c) => c.type !== x.type || c.text !== x.text || c.why !== x.why,
          );
        if (a === "ignore") {
          if (!d.comments) (d.ignored ??= []).push(x.type + x.text);
        } else {
          undo.push(d.body);
          d.body =
            d.body.slice(0, x.start) +
            x.change +
            d.body.slice(x.start + x.text.length);
        }
        mark();
        break;
      }
      case "undo":
        d.body = undo.pop();
        d.audit = false;
        d.comments = null;
        mark();
        break;
      case "writeStart":
        d.phase = "start";
        top = true;
        break;
      case "resumeWrite":
        if (d.sourceIdea !== d.idea)
          throw Error("原始输入已改变，请重新开始访谈");
        d.phase = d.brief ? "brief" : "ask";
        top = true;
        break;
      case "showBody":
        d.phase = "result";
        preview = d.kind === 1;
        top = true;
        break;
      case "backWrite": {
        const last = d.turns.pop();
        d.question = last.card;
        d.facts = last.facts;
        d.response = last.answer === workshop.skip ? "" : last.answer;
        mark();
        focus = "response";
        break;
      }
      case "intake":
      case "replyWrite":
      case "suggestAnswer":
      case "skipWrite":
      case "finishWrite": {
        if (!d.idea.trim()) throw Error("请先说说想做什么，或导入一份材料");
        const start = a === "intake";
        if (!start && d.sourceIdea !== d.idea)
          throw Error("原始输入已改变，请重新开始访谈");
        if (
          start &&
          (d.question || d.brief) &&
          !confirm("重新访谈将替换上一轮问答和确认稿。现有正文会保留，继续吗？")
        )
          return;
        const turns = start ? [] : [...d.turns];
        const answer =
          a === "skipWrite"
            ? workshop.skip
            : a === "suggestAnswer"
              ? d.question.suggestions[i]
              : d.response?.trim();
        if (!start) {
          if (!answer && a !== "finishWrite")
            throw Error("请先输入回答，或选择跳过");
          if (answer)
            turns.push({
              question: d.question.text,
              focus: d.question.focus,
              card: d.question,
              facts: d.facts,
              answer,
            });
        }
        wait();
        const next = await workshop.interview(
          { ...d, turns },
          a === "finishWrite",
          offline() ? null : ai,
        );
        if (start) {
          d.resolutions = [];
          d.answers = {};
          d.tips = {};
        }
        Object.assign(d, {
          turns,
          question: next.question,
          brief: next.brief,
          facts: next.facts,
          response: "",
          phase: next.question ? "ask" : "brief",
          sourceIdea: d.idea,
        });
        if (next.name) d.title = next.name;
        mark();
        top = true;
        if (d.question) focus = "response";
        break;
      }
      case "generate": {
        if (d.sourceIdea !== d.idea)
          throw Error("原始输入已改变，请重新开始访谈");
        if (!d.brief || !d.title.trim()) throw Error("请先确认草稿和名称");
        if (
          d.body &&
          !confirm("用确认稿更新正文？当前正文可撤销，历史版本保留。")
        )
          return;
        wait();
        const next = await workshop.generate(d, offline() ? null : ai);
        if (d.body) undo.push(d.body);
        d.body = next;
        d.phase = "result";
        d.writtenBy = offline() ? "本地规则 · 未调用 AI" : config.model;
        d.ignored = [];
        d.audit = false;
        preview = !!d.kind;
        mark();
        top = true;
        break;
      }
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
          preview = true;
        } else {
          undo.push(d.body);
          d.body = d.versions[i].body;
        }
        d.audit = false;
        d.comments = null;
        dialog.close();
        mark();
        break;
      case "trial":
        pop(
          "试用当前提示词",
          F("模拟用户消息", "query", 3) +
            B("发送", "send", "primary") +
            '<div id="answer" class="pre"></div>',
        );
        return;
      case "send": {
        wait();
        const answer = offline()
          ? "本地预览 · 未调用模型\n系统指令\n" + d.body + "\n用户\n" + d.query
          : await ai("trial", { body: d.body, query: d.query });
        if ($("#answer")) $("#answer").textContent = answer;
        return;
      }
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
      case "plan":
        if (changed()) throw Error("请先选择如何处理材料变更");
        extractPlan();
        mark();
        break;
      case "aiPlan": {
        if (changed() && agent()) throw Error("请先处理材料变更");
        if (!d.source.trim()) throw Error("请先输入材料");
        wait();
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
          reviseBank();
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
      case "locateStep":
      case "locate": {
        const s =
            a === "locateStep" ? d.steps[i].source : fragments(d.baseline)[i],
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
        for (const q of d.cases) if (q.rule === step.id) q.rule = "";
        mark();
        break;
      }
      case "addClause": {
        const id =
          "R" + (1 + Math.max(0, ...d.clauses.map((c) => +c.id.slice(1) || 0)));
        d.clauses.push(extract("", id));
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
      case "step":
      case "back":
        d.step = a === "back" ? d.step - 1 : i;
        if (modelFlow() && d.step < 3) d.rubricConfirmed = false;
        top = true;
        break;
      case "next":
        if (modelFlow()) {
          if (!advanceModel()) return;
          top = true;
          break;
        }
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
            return;
        }
        d.step++;
        top = true;
        mark();
        break;
      case "clause":
        ui.clause = ui.clause === i ? -1 : i;
        break;
      case "supplement": {
        const c = d.clauses[i],
          { branches, missing } = coverage(d, c);
        caseEdit(-1, agentCase(d, c, missing[0] || branches[0]));
        return;
      }
      case "edit":
        if (d.step === 3) {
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
            ),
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
        if (agent() && (!edit.rule || !edit.branch))
          throw Error("请关联条款并填写分支");
        if (
          agent() &&
          edit.input.trim().split("\n").length >
            (edit.turns || "").trim().split("\n").length
        )
          throw Error("请补全每一轮的动作与取证要求");
        if (
          agent() &&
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
        reviseBank();
        mark();
        break;
      }
      case "remove":
        d.cases.splice(i, 1);
        reviseBank();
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
        mark();
        break;
      }
      case "boundaryCases":
      case "aiBuild":
        wait();
        if (modelFlow()) {
          await buildModelBank(el, a === "boundaryCases");
          return;
        }
        await buildAI();
        break;
      case "rubric": {
        wait();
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
      case "run":
        if (modelFlow() && (d.mode !== "five" || !d.rubricConfirmed))
          throw Error("请先确认可执行的五档标准");
        wait();
        await start();
        return;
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
      case "exports":
        $(".menu").hidden = !$(".menu").hidden;
        return;
      case "dataset":
      case "evidence":
      case "export":
        if (d.kind === 1) {
          if (!d.body?.trim() || d.phase !== "result")
            throw Error("请先确认正文");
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
        if ($(".menu")) $(".menu").hidden = true;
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
        focus = "edit.score";
        break;
      }
      case "reviewOpen":
        setReview(i);
        focus = "edit.score";
        break;
      case "reviewClose":
        ui.review = -1;
        break;
      case "review":
      case "reviewNext": {
        if (!edit.score || !edit.reason.trim())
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
            ...edit,
            score: +edit.score,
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
      $("#review").scrollIntoView({ block: "nearest" });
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
    if (a === "next" && modelFlow()) {
      const field = [
        ...main.querySelectorAll("details[data-branch] [data-k]"),
      ].find((el) => {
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
