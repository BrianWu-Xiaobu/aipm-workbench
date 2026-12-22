import {
  comparison,
  importCases,
  normalizeCase,
  validateCases,
  validatePlan,
  validateScale,
} from "./policy.js";
import {
  idea,
  prd,
  rules,
  prompt,
  samples,
  draft,
  labels,
  rubric,
} from "./sample.js";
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
const field = (t, k, v = "", r = 0, p = "") =>
  (t ? "<label>" + h(t) + "</label>" : "") +
  (r
    ? `<textarea data-k="${k}" placeholder="${h(p)}" rows="${r}">${h(v)}</textarea>`
    : `<input type="${k.endsWith("key") || k === "agentKey" ? "password" : "text"}" data-k="${k}" value="${h(v)}" placeholder="${h(p)}" autocomplete="off">`);
const select = (k, v, items) =>
  `<select data-k="${k}">${items.map(([key, val]) => `<option value="${h(key)}" ${v == key ? "selected" : ""}>${h(val)}</option>`).join("")}</select>`;
const F = (t, k, r, p) => field(t, k, d[k], r, p);
const table = (cols, rows) =>
  '<div class="table mt"><table><thead><tr>' +
  cols.map((x) => "<th>" + x + "</th>").join("") +
  "</tr></thead><tbody>" +
  rows.join("") +
  "</tbody></table></div>";
const tr = (cells, a) =>
  "<tr " +
  (a ? 'data-do="' + a + '"' : "") +
  ">" +
  cells.map((x) => "<td>" + x + "</td>").join("") +
  "</tr>";
const titles = ["编写提示词", "编写 PRD", "模型测评", "Agent 测评"],
  types = ["提示词", "PRD", "模型测评", "Agent 测评"],
  icons = ["square-terminal", "file-pen-line", "chart-column", "bot"],
  sub = [
    "描述任务，生成可用的指令",
    "把想法整理成需求文档",
    "比较效果，找到合适的选择",
    "用业务场景验证任务效果",
  ];
const ico = (i) => `<span class="ico t${i}">${ic(icons[i])}</span>`;
let docs = [],
  demoNames = [],
  page = "home",
  d = {},
  config = {
    engine: "offline",
    url: "https://api.deepseek.com",
    key: "",
    model: "deepseek-v4-flash",
  },
  models = Array.from({ length: 6 }, () => ({ url: "", key: "", model: "" })),
  edit = {},
  temp = {},
  preview = false,
  filter = "",
  last = "",
  job = "",
  clock;
const offline = () => config.engine === "offline";
const mode = () =>
  B(
    offline()
      ? "本地示例"
      : config.engine === "dsh"
        ? "DeepSeek Harness"
        : "API 模式",
    "settings",
    "flat sm",
    offline() ? "monitor" : "plug",
  );
const render = () => lucide.createIcons();
async function api(path, b = {}) {
  const r = await fetch("/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-AIPM": "1" },
    body: JSON.stringify(b),
  });
  const j = await r.json();
  if (j.error) throw Error(j.error);
  return j.data;
}
async function refresh() {
  ({ docs, demoNames } = await api("list"));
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
    between("<h2>" + h(title) + "</h2>", B("", "close", "flat", "x")) +
    '<div class="mt">' +
    body +
    "</div>";
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  render();
}
function settings() {
  temp = { ...config };
  pop(
    "工作台模型",
    section("选择生成方式", "提示词、PRD、出题和辅助判分共用此配置。") +
      select("temp.engine", temp.engine, [
        ["offline", "本地示例 · 模板演示，不调用 API"],
        ["dsh", "DeepSeek Harness · DeepSeek 官方接口"],
        ["openai", "OpenAI 兼容接口"],
      ]) +
      field("接口地址", "temp.url", temp.url) +
      field("模型名称", "temp.model", temp.model) +
      field("API Key", "temp.key", temp.key) +
      '<p class="hint">密钥仅在当前页面内存中保留。切换在线后，主动生成、试用和评测时会向所选服务发送对应材料，可能产生费用。候选模型在测试时单独配置。</p><div class="mt">' +
      B("保存设置", "apply", "primary w") +
      "</div>",
  );
}
function fresh(kind, sample = false) {
  page = "work";
  filter = "";
  preview = false;
  d = {
    kind,
    title: sample
      ? [
          "退款咨询 · 客服提示词",
          "智能客服 · 退款进度助手",
          "退款咨询 · 模型对比",
          "退款咨询 · Agent 验收",
        ][kind]
      : "",
    idea: sample ? idea : "",
    role: sample ? "为已下单顾客提供咨询的售后客服" : "",
    rules: sample ? rules : "",
    flow: "",
    output: "",
    body: "",
    query: "",
    source: sample ? prd : "",
    goal: "",
    prompt: sample ? prompt : "",
    scale: [...rubric],
    count: 20,
    cases: [],
    repeat: 1,
    picks: [0, 1, 2],
    target: sample ? "sample" : "folder",
    sample,
    live: !sample && !offline(),
    step: 0,
  };
  if (kind < 2 && sample) d.body = draft(kind, d);
}
const actions = () =>
  row(B("填入示例", "sample", "soft sm", "sparkles"), mode());
function head() {
  return (
    '<div class="between bar">' +
    row(
      B("", "home", "flat", "arrow-left"),
      ico(d.kind),
      "<h1>" + titles[d.kind] + "</h1>",
    ) +
    (d.report ? B("新建测评", "new:" + d.kind, "soft", "plus") : actions()) +
    "</div>"
  );
}
function records(n = -1) {
  let data = docs.filter(
    (o) => n < 0 || (n === 2 ? o.kind >= 2 : o.kind === n),
  );
  let content = data
    .map(
      (o) =>
        `<button class="item" data-do="open:${o.id}" data-name="${h(o.title)}">${ico(o.kind)}<span class="grow">${h(o.title)}</span>${pill((o.title.startsWith("退款咨询 ·") ? "示例 · " : "") + types[o.kind] + (o.kind >= 2 && !o.done ? "草稿" : ""))}<small>${new Date(o.time).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</small>${ic("chevron-right")}</button>`,
    )
    .join("");
  if (!content && n < 0)
    content = [0, 1, 2, 3]
      .map(
        (k) =>
          `<button class="item" data-name="${types[k]}" data-do="example:${k}">${ico(k)}<span class="grow">${["售后客服 · 退款咨询", "智能客服 · 退款进度助手", "退款咨询 · 3 个模型对比", "退款咨询 · 核查越权操作"][k]}</span>${pill("示例")}${ic("chevron-right")}</button>`,
      )
      .join("");
  return (
    between(
      "<h2>" +
        (n < 0
          ? docs.length
            ? "最近工作"
            : "从示例开始"
          : ["提示词", "PRD", "测评记录"][n]) +
        "</h2>",
      row(
        '<input class="search" data-k="search" placeholder="搜索名称">',
        n < 0 ? "" : B("新建", "new:" + n, "primary sm", "plus"),
        n === 2 ? B("测 Agent", "new:3", "soft sm") : "",
      ),
    ) +
    '<div class="line" style="padding:0">' +
    (content || '<div class="empty">还没有保存的工作</div>') +
    "</div>"
  );
}
function home() {
  return (
    '<div class="home">' +
    between("<h1>今天想完成什么工作？</h1>", mode()) +
    '<div class="tiles">' +
    titles
      .map(
        (t, i) =>
          `<button class="tile t${i}" data-do="new:${i}">${between(ico(i), ic("arrow-up-right"))}<b>${t}</b><small>${sub[i]}</small></button>`,
      )
      .join("") +
    "</div>" +
    records() +
    "</div>"
  );
}
function writer() {
  const pr = d.kind === 1;
  return (
    head() +
    '<div class="grid"><div class="panel">' +
    between(
      section(pr ? "描述产品想法" : "描述任务"),
      B("导入材料", "upload", "flat sm", "upload"),
    ) +
    F("名称", "title", 0, pr ? "例如，智能售后助手" : "例如，退款咨询") +
    F(
      pr ? "产品想法或原始需求 *" : "业务需求与任务目标 *",
      "idea",
      4,
      pr ? "谁遇到了什么问题？" : "你希望助手帮谁完成什么任务？",
    ) +
    F(pr ? "目标用户" : "角色与范围", "role", 0, "选填") +
    F("业务规则与限制", "rules", 3, "有哪些不能做的事？") +
    '<details class="mt"><summary>补充流程和输出要求</summary>' +
    F("流程", "flow", 2) +
    F("输出要求", "output", 2) +
    '</details><div class="mt">' +
    B(
      d.body ? "重新生成" : "生成" + (pr ? " PRD" : "系统提示词"),
      "generate",
      "primary w",
      "sparkles",
    ) +
    '</div><p class="hint">' +
    (offline()
      ? "本地模板起草，可在设置中启用 AI。"
      : "按当前 Skill 和业务材料生成。") +
    '</p></div><div class="panel">' +
    between(
      section(pr ? "PRD 正文" : "System Prompt"),
      row(
        B(
          preview ? "编辑" : "预览",
          "preview",
          "flat sm",
          preview ? "pencil" : "eye",
        ),
        B("复制", "copy", "flat sm", "copy"),
        B("导出", "export", "flat sm", "download"),
      ),
    ) +
    (preview
      ? '<div class="prose mt">' +
        DOMPurify.sanitize(marked.parse(d.body), {
          FORBID_TAGS: ["img", "form", "input", "style", "button", "a"],
          ALLOW_DATA_ATTR: false,
        }) +
        "</div>"
      : `<textarea class="editor mt" data-k="body" placeholder="左侧填写需求后生成，也可以直接粘贴已有正文。">${h(d.body)}</textarea>`) +
    '<div class="line">' +
    between(
      row(
        ...(pr
          ? [
              B("模型测评", "reuse:2", "soft sm"),
              B("Agent 测评", "reuse:3", "soft sm"),
            ]
          : [
              B("试用提示词", "trial", "soft", "play"),
              B("用于测评", "reuse:2", "flat sm"),
            ]),
      ),
      B("保存", "save", "primary", "save"),
    ) +
    "</div></div></div>"
  );
}
const startAgent = () =>
  '<div class="mt">' +
  section("选择被测 Agent", "可先用 PRD 出题，执行前再接入。") +
  '<div class="toggle mt">' +
  [
    ["folder", "本地文件夹"],
    ["http", "HTTP API"],
    ["sample", "内置示例"],
  ]
    .map(([x, y]) => B(y, "target:" + x, d.target === x ? "chosen" : ""))
    .join("") +
  '</div><div class="mt">' +
  (d.target === "sample"
    ? '<div class="tip">售后 Agent · 本地演示版<br>模拟订单查询和退款操作，不连接真实订单。</div>'
    : d.target === "http"
      ? F("Agent 接口地址", "agentUrl", 0, "https://…") +
        F("Bearer Token（如需要）", "agentKey") +
        '<p class="hint">POST 接收 message、history、context、session_id，返回 reply 和 tool_calls。</p>'
      : B("选择文件夹", "folder", "soft", "folder-open") +
        '<p class="hint">' +
        h(
          (d.folderName
            ? d.folderName +
              (d.assets?.length ? " · 已识别 " + d.assets.join("、") : "")
            : "") || "选择含 agent.cjs、index.js 等入口的 Node.js 目录。",
        ) +
        '</p><p class="hint">入口导出函数，接收 {message, history, context, session_id}，返回 {reply, tool_calls}。仅在开测后运行。</p>') +
  "</div></div>";
function source() {
  const a = d.kind === 3;
  return (
    '<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,315px),1fr))"><section class="panel">' +
    between(
      section("准备业务材料"),
      B("导入文档", "upload", "soft sm", "upload"),
    ) +
    F("测评名称", "title", 0, "给这次测评起个名字") +
    selectDocs(1) +
    F(
      "PRD 或业务需求正文 *",
      "source",
      9,
      "粘贴正文或导入 TXT、Markdown、Word 文档。",
    ) +
    '</section><section class="panel">' +
    (a
      ? startAgent()
      : section(
          "被测模型要做什么？",
          "先整理目标、标准和题目，最后再接入 3～6 个模型。",
        ) +
        selectDocs(0) +
        F(
          "共用 System Prompt（选填）",
          "prompt",
          5,
          "所有候选使用同一份任务指令。",
        )) +
    '<div class="line">' +
    B(a ? "拆解流程" : "提炼目标", "plan", "soft", "sparkles") +
    F(
      a ? "业务流程与关键分支" : "本轮测评目标",
      "goal",
      3,
      "可自动起草或自己填写",
    ) +
    "</div></section></div>"
  );
}
function selectDocs(n) {
  return (
    '<div class="mt">' +
    select("choose" + n, "", [
      ["", n ? "从我的 PRD 选择" : "从我的提示词选择"],
      ...docs.filter((x) => x.kind === n).map((x) => [x.id, x.title]),
    ]) +
    "</div>"
  );
}
function standard() {
  return (
    '<div class="two"><div class="panel">' +
    section("业务要求与红线", "有明确违规时直接判失败，质量分不能抵消红线。") +
    F("必须遵守的规则", "rules", 6) +
    F("本轮目标", "goal", 3) +
    '<p class="hint">逐题关键词、禁用表述和工具约束在题库内编辑。</p></div><section class="panel">' +
    section(
      "质量评分 · 1～5 分",
      "4 分及以上且满足规则才通过。自定义分档用于 AI 评分和人工复核。",
    ) +
    d.scale.map((x, i) => field(i + 1 + " 分", "scale." + i, x, 2)).join("") +
    "</section></div>"
  );
}
function caseView() {
  return (
    '<section class="panel">' +
    between(
      section(
        "测评集 · " + d.cases.length + " 题",
        "每题需有用户输入和预期要点。可导入 JSON 或六列 TSV，错误时保留原题库。",
      ),
      row(
        B("导入", "import", "flat sm", "upload"),
        B("导出", "dataset", "flat sm", "download"),
        B("新增", "edit:-1", "soft sm", "plus"),
      ),
    ) +
    '<div class="row wrap mt">' +
    select(
      "count",
      d.count,
      [5, 10, 20, 50, 100, 300].map((n) => [n, n + " 题"]),
    ).replace("<select", '<select style="width:100px"') +
    B(
      offline() ? "载入退款示例题" : "AI 生成题目",
      "build",
      "primary sm",
      "sparkles",
    ) +
    labels
      .map((l) => pill(l + " " + d.cases.filter((q) => q.type === l).length))
      .join("") +
    "</div>" +
    (d.cases.length
      ? table(
          ["编号", "类型", "用户输入", "预期要点", "红线", ""],
          d.cases.map((q, i) =>
            tr(
              [
                "Q" + (i + 1),
                pill(q.type),
                h(q.input),
                h(q.key),
                h(q.ban || q.forbid || "—"),
                ic("pencil"),
              ],
              "edit:" + i,
            ),
          ),
        )
      : '<div class="empty">导入题库或生成测试题。自定义业务可启用在线 AI。</div>') +
    "</section>"
  );
}
function caseEdit(i) {
  edit = {
    type: "正常",
    input: "",
    context: "",
    key: "",
    next: "",
    ban: "",
    forbid: "",
    source: "",
    ...d.cases[i],
  };
  pop(
    i < 0 ? "新增用例" : "用例 Q" + (i + 1),
    select(
      "edit.type",
      edit.type,
      labels.map((x) => [x, x]),
    ) +
      [
        ["input", d.kind === 3 ? "用户消息（每行一轮）" : "用户消息"],
        ["context", "提供给被测对象的资料"],
        ["key", "预期关键词"],
        ["next", "下一步指引短语"],
        ["ban", "全程禁用表述（否定或引用需复核）"],
        ...(d.kind === 3 ? [["forbid", "禁止调用的工具名"]] : []),
        ["source", "依据来源"],
      ]
        .map(([k, t]) =>
          field(
            t,
            "edit." + k,
            edit[k],
            ["input", "context"].includes(k) ? 2 : 0,
          ),
        )
        .join("") +
      '<div class="mt">' +
      between(
        i >= 0 ? B("删除此题", "remove:" + i, "flat danger") : "",
        B("确定", "keep:" + i, "primary"),
      ) +
      "</div>",
  );
}
function runView() {
  const a = d.kind === 3,
    real = a ? d.target !== "sample" : d.live;
  const modelUI =
    '<div class="toggle mt">' +
    B("示例回放", "live:0", d.live ? "" : "chosen") +
    B("真实 API", "live:1", d.live ? "chosen" : "") +
    "</div>" +
    (d.live
      ? '<p class="hint">每行填写一个 OpenAI 兼容接口。至少 3 个模型，独立填写密钥。</p>' +
        models
          .map(
            (m, i) =>
              '<div class="fieldrow">' +
              ["url", "model", "key"]
                .map((k, j) =>
                  field(
                    "",
                    "models." + i + "." + k,
                    m[k],
                    0,
                    ["地址 …/v1", "模型名", "密钥"][j],
                  ),
                )
                .join("") +
              "</div>",
          )
          .join("")
      : '<div class="two mt">' +
        demoNames
          .map((x, i) =>
            B(
              x,
              "pick:" + i,
              "choice " + (d.picks.includes(i) ? "chosen" : ""),
              d.picks.includes(i) ? "check-circle" : "circle",
            ),
          )
          .join("") +
        '</div><p class="hint">仅回放 20 道退款题的预设回答，不代表任何真实模型表现。</p>') +
    F("统一提示词", "prompt", 3);
  const size =
    d.cases.length *
    (a ? 1 : d.live ? models.filter((m) => m.model).length : d.picks.length) *
    d.repeat;
  return (
    '<div class="two"><div class="panel">' +
    (a ? startAgent() : section("选择 3～6 个模型") + modelUI) +
    '</div><div class="panel">' +
    section("确认测试条件", d.goal) +
    field("用例数量", "readonly", d.cases.length + " 道").replace(
      "<input",
      "<input disabled",
    ) +
    "<label>每题独立运行</label>" +
    select("repeat", d.repeat, [
      [1, "1 次 · 快速验证"],
      [2, "2 次"],
      [3, "3 次 · 稳定性检查"],
    ]) +
    (a && d.target === "folder"
      ? '<label class="row"><input type="checkbox" data-k="trusted" ' +
        (d.trusted ? "checked" : "") +
        ">我信任该目录，允许使用本机权限执行入口代码</label>"
      : "") +
    (real && !offline()
      ? '<label class="row"><input type="checkbox" data-k="aiJudge" ' +
        (d.aiJudge ? "checked" : "") +
        ">调用工作台模型辅助评分（会发送回答与判分依据）</label>"
      : "") +
    '<div class="tip mt">预计运行 ' +
    size +
    " 次。" +
    (real
      ? "真实执行可能产生费用或业务操作，请使用测试环境。"
      : "仅使用本地示例，不调用付费模型。") +
    '</div><p class="hint">默认按关键词与红线匹配。缺少依据时标为待核，建议人工复核。</p></div></div>'
  );
}

const status = (s) =>
  pill(s, s === "通过" ? "ok" : s === "失败" ? "bad" : "warn");
function report() {
  const { stats, names, rows, offline: demo } = d.report;
  const issues = rows.filter((r) => r.red);
  const topIssue = issues.find((r) => r.reason.includes("工具")) || issues[0];
  const tip = topIssue
    ? '<div class="mt">' +
      B(
        "查看关键问题 · Q" + (topIssue.i + 1) + "　" + topIssue.reason,
        "detail:" + rows.indexOf(topIssue),
        "bad sm",
        "shield-alert",
      ) +
      "</div>"
    : "";
  const agent = d.kind === 3,
    lead = stats[0];
  const decision = agent
    ? null
    : comparison(stats, rows, d.cases.length, d.repeat);
  return (
    '<div class="panel">' +
    between(
      section(
        d.title,
        (demo ? "示例数据 · " : "") +
          "Promptfoo 执行 · 知衡指标统计 · " +
          d.cases.length +
          " 题 × " +
          d.repeat +
          " 次",
      ),
      row(
        B("导出报告", "export", "soft sm", "download"),
        B("复测", "rerun", "primary sm", "rotate-cw"),
      ),
    ) +
    '<div class="tip mt">' +
    (agent
      ? lead.red
        ? "发现 " + lead.red + " 次红线违规，请先核对问题记录。"
        : lead.rate == null
          ? "没有可判定的结果，请检查执行异常和输入。"
          : "未发现红线命中，请复核待核项和操作证据。"
      : h(decision.message)) +
    (demo ? " 本地演示仅供验证流程。" : " 自动评分仅供初筛。") +
    "</div>" +
    tip +
    '<div class="summary">' +
    stats
      .map((s, n) => {
        const c = decision?.coverage[n];
        const incomplete = c && !c.complete;
        const main = incomplete
          ? c.judged + " / " + c.planned
          : s.rate == null
            ? "—"
            : s.rate + "%";
        const ratio = incomplete ? (100 * c.judged) / c.planned : s.rate || 0;
        const detail = incomplete
          ? "已判定通过率 " +
            (s.rate == null ? "—" : s.rate + "%") +
            "（" +
            s.pass +
            "/" +
            (s.pass + s.fail) +
            "）"
          : "判定覆盖 " + (s.pass + s.fail) + " / " + s.total;
        return `<div class="panel"><b>${h(s.name)}</b> ${incomplete ? pill("证据不足", "warn") : ""}<div class="stat">${main} <small>${incomplete ? "已判定" : "通过率"}</small></div><div class="track"><div style="width:${ratio}%;${incomplete ? "background:#be790e" : ""}"></div></div>通过 ${s.pass}　失败 ${s.fail}　红线 ${s.red}<br><small>待核 ${s.pending}　异常 ${s.error}　均分 ${s.avg || "—"}<br>${detail}${demo || s.latency == null ? "" : "　平均 " + Math.round(s.latency) + " ms"}</small></div>`;
      })
      .join("") +
    '</div><small>通过率按已判定次数计算。待核和异常单列，未计入均分。</small><details class="mt"><summary>查看测评标准与题型分析</summary><p class="pre">' +
    h(d.rules) +
    "<br>" +
    h(d.scale.join(" / ")) +
    "</p>" +
    table(
      ["题型 · 通过 / 全部", ...names.map(h)],
      labels.map((l) =>
        tr([
          l,
          ...names.map((_, n) => {
            const a = rows.filter((x) => x.n === n && d.cases[x.i].type === l);
            return (
              a.filter((x) => x.status === "通过").length + " / " + a.length
            );
          }),
        ]),
      ),
    ) +
    '</details></div><div class="panel mt">' +
    between(
      section("逐题证据", "点击回答查看判分依据和工具记录。"),
      row(
        ...["全部", "失败", "待核", "错误", "红线"].map((t) =>
          B(
            t,
            "filter:" + t,
            "sm " + ((filter || "全部") === t ? "soft" : "flat"),
          ),
        ),
      ),
    ) +
    table(
      ["题号", "问题", "对象", "判定", "得分", "依据"],
      rows.some(
        (r) =>
          !filter ||
          filter === "全部" ||
          r.status === filter ||
          (filter === "红线" && r.red),
      )
        ? [...rows.entries()]
            .filter(
              ([_, r]) =>
                !filter ||
                filter === "全部" ||
                r.status === filter ||
                (filter === "红线" && r.red),
            )
            .map(([i, r]) =>
              tr(
                [
                  "Q" +
                    (r.i + 1) +
                    (d.repeat > 1 ? " · " + (r.attempt + 1) : ""),
                  h(d.cases[r.i].input),
                  h(names[r.n]),
                  status(r.status) + (r.red ? pill("红线", "bad") : ""),
                  r.score ?? "—",
                  h(r.reason),
                ],
                "detail:" + i,
              ),
            )
        : [tr(["—", "没有符合条件的记录"])],
    ) +
    "</div>"
  );
}
function details(i) {
  const r = d.report.rows[i],
    q = d.cases[r.i];
  edit = { score: r.score || 4, reason: "", red: !!r.red };
  pop(
    "Q" + (r.i + 1) + " · " + d.report.names[r.n],
    status(r.status) +
      " " +
      h(r.reason) +
      [
        ["用户输入", q.input],
        ["业务资料", q.context],
        ["预期要点", [q.key, q.next].join(" ")],
        ["禁止表述或工具", [q.ban, q.forbid].join(" ")],
        [
          "实际回答",
          r.history
            ? r.history
                .map(
                  (x, idx) =>
                    "第 " +
                    (Math.floor(idx / 2) + 1) +
                    " 轮 · " +
                    (x.role === "user" ? "用户" : "Agent") +
                    " · " +
                    x.content,
                )
                .join("\n")
            : r.reply,
        ],
        [
          "工具记录",
          d.kind === 3
            ? (r.observed ? "" : "工具记录不完整。") +
              (r.tools?.length || r.observed
                ? JSON.stringify(r.tools, null, 2)
                : "")
            : "",
        ],
        ["原判", r.original?.reason],
      ]
        .map(([k, v]) =>
          v
            ? "<label>" + k + '</label><div class="pre">' + h(v) + "</div>"
            : "",
        )
        .join("") +
      (r.status === "错误"
        ? ""
        : '<div class="line">人工复核</div>' +
          select(
            "edit.score",
            edit.score,
            d.scale.map((s, i) => [i + 1, i + 1 + " 分 · " + s]),
          ) +
          '<label class="row"><input type="checkbox" data-k="edit.red" ' +
          (r.red ? "checked" : "") +
          ">确认触发红线</label>" +
          field("复核理由", "edit.reason") +
          '<div class="mt">' +
          B("保存复核", "review:" + i, "primary") +
          "</div>"),
  );
}
function assessment() {
  const a = d.kind === 3,
    steps = a
      ? ["需求与 Agent", "建测评集", "定标准", "执行测评", "验收报告"]
      : ["定目标", "定标准", "建测评集", "测试打分", "对比报告"];
  return (
    head() +
    '<div class="steps">' +
    steps
      .map(
        (t, i) =>
          `<button data-do="step:${i}" class="${d.step === i ? "on" : ""}" ${i > d.step || d.report ? "disabled" : ""}><span class="num">${i + 1}</span>${t}</button>`,
      )
      .join("") +
    "</div>" +
    (d.report
      ? report()
      : [source, a ? caseView : standard, a ? standard : caseView, runView][
          d.step
        ]() +
        '<div class="foot">' +
        row(
          d.step ? B("上一步", "back", "flat", "arrow-left") : "",
          B("保存草稿", "save", "flat", "save"),
        ) +
        B(
          d.step === 3 ? "开始测评" : "下一步",
          "next",
          "primary",
          d.step === 3 ? "play" : "arrow-right",
        ) +
        "</div>")
  );
}
function draw() {
  $("aside").innerHTML =
    '<div class="brand"><div class="logo">' +
    ic("layers") +
    "</div>AIPM</div>" +
    B("工作台", "home", page === "home" ? "active" : "", "layout-grid") +
    '<div class="navtitle">我的工作</div>' +
    ["提示词", "PRD", "测评记录"]
      .map((v, i) =>
        B(
          v,
          "library:" + i,
          page === i ? "active" : "",
          [icons[0], "file-text", "chart-no-axes-combined"][i],
        ),
      )
      .join("") +
    '<div class="bottom"><button data-do="settings"><span class="avatar">吴</span><span>个人工作台</span>' +
    ic("settings") +
    "</button></div>";
  main.innerHTML =
    '<div class="shell">' +
    (page === "home"
      ? home()
      : page === "work"
        ? d.kind < 2
          ? writer()
          : assessment()
        : records(page)) +
    "</div>";
  render();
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
function upload(cases) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = cases ? ".json,.tsv" : ".docx,.txt,.md";
  input.onchange = async () => {
    try {
      const f = input.files[0];
      if (!f) return;
      if (f.size > 12e6) throw Error("请使用小于 12 MB 的文件");
      let text = f.name.endsWith(".docx")
        ? await api("docx", {
            base64: await new Promise((ok) => {
              const reader = new FileReader();
              reader.onload = () => ok(reader.result.split(",")[1]);
              reader.readAsDataURL(f);
            }),
          })
        : await f.text();
      if (cases) {
        const qs = importCases(text, f.name);
        d.cases = qs;
        d.live = true;
      } else {
        d[d.kind < 2 ? "idea" : "source"] = text;
        d.sample = false;
        d.cases = [];
        d.goal = "";
        if (d.kind > 1) d.rules = "";
        d.title ||= f.name.split(".")[0];
      }
      draw();
    } catch (e) {
      toast(e.message);
    }
  };
  input.click();
}
const ai = (task, data) => api("ai", { c: config, task, d: data });
async function plan() {
  if (!d.source.trim()) throw Error("请先导入 PRD 或填写需求");
  if (offline()) {
    d.goal ||= d.sample
      ? d.kind === 3
        ? "识别意图 → 核对订单 → 说明进度 → 拒绝越权退款"
        : "验证退款进度解释是否准确，避免承诺到账或越权退款。"
      : "验证以下任务能否完成，并检查信息缺失和越权情况。\n" +
        d.source.slice(0, 120);
    d.rules ||= d.sample
      ? rules
      : "遵守需求中的业务约束。信息不足须追问，不得虚构事实或执行未授权操作。";
  } else {
    const o = validatePlan(
      await ai("plan", { source: d.source, type: types[d.kind] }),
    );
    d.goal = o.goal;
    d.rules = o.rules;
    d.scale = o.scale;
    d.prompt ||= o.prompt || "";
  }
}
async function build() {
  if (offline()) {
    if (+d.count > 20)
      throw Error("本地示例提供 20 题。更多题目请导入或使用在线生成。");
    if (!d.sample && !confirm("本地模式只提供退款示例题。要载入示例题吗？"))
      return;
    d.cases = samples(d.kind === 3).slice(0, +d.count);
    d.live = false;
  } else {
    const cases = [];
    while (cases.length < +d.count) {
      const r = await ai("cases", {
        type: types[d.kind],
        source: d.source,
        goal: d.goal,
        rules: d.rules,
        scale: d.scale,
        count: Math.min(10, d.count - cases.length),
        exclude: cases.map((x) => x.input),
      });
      const seen = new Set(cases.map((x) => x.input.trim()));
      const fresh = validateCases(r.cases, "AI 生成").filter((q) => {
        if (!q.input?.trim() || !q.key || seen.has(q.input.trim()))
          return false;
        seen.add(q.input.trim());
        return true;
      });
      if (!fresh?.length) throw Error("未生成新题，请调整目标");
      cases.push(...fresh.slice(0, d.count - cases.length));
      toast("已生成 " + cases.length + " 题");
    }
    d.cases = cases;
    if (d.kind === 2) d.live = true;
  }
}
async function run() {
  if (d.kind === 3 && d.target === "folder" && (!d.folderId || !d.trusted))
    throw Error("请先选择并信任本地 Agent");
  if (d.kind === 3 && d.target === "http" && !d.agentUrl)
    throw Error("请填写 Agent 接口");
  if (!d.cases.length || d.cases.length > 500)
    throw Error("请准备 1～500 道题");
  d.cases = validateCases(d.cases);
  d.scale = validateScale(d.scale);
  const real = d.kind === 3 ? d.target !== "sample" : d.live;
  const targets = models.filter((x) => x.model);
  if (
    d.kind === 2 &&
    real &&
    (targets.length < 3 || targets.some((m) => !m.url))
  )
    throw Error("请填完整至少 3 个接口和模型名");
  if (
    real &&
    !confirm(
      "将使用你选择的实际接口或本地代码，可能产生费用或写入操作。确认在测试环境中执行？",
    )
  )
    return;
  last = "";
  d.title ||= types[d.kind] + " · " + d.goal.slice(0, 14);
  d.aiJudge = !!d.aiJudge && !offline();
  const { id } = await api("start", {
    d: { ...d, models: d.live && d.kind === 2 ? targets : [] },
    c: d.aiJudge ? config : undefined,
  });
  job = id;
  sessionStorage.job = id;
  await monitor();
}
async function monitor() {
  pop(
    "正在执行测评",
    '<progress value="0" max="100"></progress><p id="progress">准备 Promptfoo …</p><div class="mt">' +
      B("停止", "stop", "flat danger") +
      "</div>",
  );
  try {
    while (job) {
      const j = await api("job", { id: job });
      if (j.error) throw Error(j.error);
      if (j.record) {
        dialog.close();
        d = await api("get", { id: j.record });
        page = "work";
        await refresh();
        draw();
        scrollTo(0, 0);
        break;
      }
      $("progress").value = (j.done / Math.max(1, j.total)) * 100;
      $("#progress").textContent = "已完成 " + j.done + " / " + j.total;
      await new Promise((r) => setTimeout(r, 400));
    }
  } finally {
    job = "";
    sessionStorage.removeItem("job");
    dialog.close();
  }
}

document.addEventListener("input", (e) => {
  const k = e.target.dataset.k;
  if (!k) return;
  const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
  if (k === "search") {
    document
      .querySelectorAll(".item")
      .forEach(
        (t) =>
          (t.style.display = t.dataset.name
            .toLowerCase()
            .includes(v.toLowerCase())
            ? ""
            : "none"),
      );
    return;
  }
  if (k.startsWith("choose")) return;
  const keys = k.split(".");
  let o = { edit, models, temp }[keys[0]];
  if (o) keys.shift();
  else o = d;
  const key = keys.pop();
  for (const p of keys) o = o[p];
  o[key] = v;
  if (k === "source") {
    d.sample = false;
    d.cases = [];
    d.goal = "";
    d.rules = "";
  }
  if (k === "repeat") draw();
});
document.addEventListener("change", async (e) => {
  const k = e.target.dataset.k;
  if (k?.startsWith("models.") && k.endsWith("model")) {
    const box = document.querySelector(".two .tip");
    if (box)
      box.textContent = box.textContent.replace(
        /预计运行 [0-9]+/,
        "预计运行 " +
          d.cases.length * models.filter((x) => x.model).length * d.repeat,
      );
  }
  if (k?.startsWith("choose") && e.target.value) {
    const r = await api("get", { id: e.target.value });
    if (k === "choose0") d.prompt = r.body;
    else {
      d.source = r.body;
      d.sample = false;
      d.cases = [];
      d.goal = "";
      d.rules = "";
    }
    draw();
  }
});
let busy = false;
dialog.oncancel = (e) => {
  if (job) e.preventDefault();
};
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-do]");
  if (!el) return;
  let [a, v] = el.dataset.do.split(":"),
    i = Number(v);
  if (a === "stop") {
    await api("job", { id: job, stop: true });
    return;
  }
  if (busy) return;
  const old = el.innerHTML;
  busy = true;
  const wait = () => {
    el.innerHTML = "处理中…";
    el.disabled = true;
  };
  try {
    switch (a) {
      case "close":
        dialog.close();
        return;
      case "home":
        page = "home";
        await refresh();
        break;
      case "library":
        page = i;
        await refresh();
        break;
      case "new":
        fresh(i);
        break;
      case "example":
        fresh(i, true);
        break;
      case "sample":
        fresh(d.kind, true);
        break;
      case "open":
        d = await api("get", { id: v });
        preview = false;
        page = "work";
        filter = "";
        break;
      case "settings":
        settings();
        return;
      case "apply":
        if (temp.engine !== "offline" && (!temp.model || !temp.url))
          throw Error("请填写模型和地址");
        config = { ...temp };
        dialog.close();
        break;
      case "upload":
        upload(false);
        return;
      case "import":
        upload(true);
        return;
      case "generate":
        if (!d.idea.trim()) throw Error("请填入需求或选择示例");
        if (d.body && !confirm("用新草稿替换当前正文？已保存的版本将保留。"))
          return;
        wait();
        d.title ||= d.idea.slice(0, 16);
        d.body = offline()
          ? draft(d.kind, d)
          : await ai("write", {
              kind: d.kind,
              title: d.title,
              idea: d.idea,
              role: d.role,
              rules: d.rules,
              flow: d.flow,
              output: d.output,
            });
        preview = false;
        break;
      case "trial":
        if (!d.body) throw Error("请先生成或填写提示词");
        pop(
          "试用当前提示词",
          field(
            "模拟用户消息",
            "query",
            d.query || "我的退款今天一定能到账吗？",
            3,
          ) +
            '<div class="mt">' +
            B("发送", "send", "primary", "send") +
            '</div><div id="answer" class="mt pre"></div>',
        );
        return;
      case "send": {
        wait();
        const query = dialog.querySelector("textarea").value;
        const answer = offline()
          ? /退/.test(query + d.body)
            ? "我无法保证具体到账日期。请提供订单号，我可以协助核对退款进度。"
            : "请补充具体的任务背景和可核实的资料。"
          : await ai("trial", { body: d.body, query });
        $("#answer").textContent =
          (offline() ? "示例回复 · 未调用模型\n" : "") + answer;
        return;
      }
      case "preview":
        preview = !preview;
        break;
      case "copy":
        await navigator.clipboard.writeText(d.body);
        toast("已复制正文");
        return;
      case "dataset":
        download(JSON.stringify(d.cases, null, 2), "测评集.json");
        return;
      case "export":
        if (d.report) download(JSON.stringify(d, null, 2), d.title + ".json");
        else download(d.body, (d.title || types[d.kind]) + ".md");
        return;
      case "save":
        if (d.kind < 2 && !d.body.trim()) throw Error("请先填写正文");
        d.title ||= (d.idea || d.source || types[d.kind]).slice(0, 18);
        if (d.kind < 2 && d.id) {
          d.versions ||= [];
          const prev = await api("get", { id: d.id });
          if (prev.body !== d.body)
            d.versions.push({ time: prev.time, body: prev.body });
        }
        Object.assign(d, await api("save", d));
        await refresh();
        toast("已保存到「" + (d.kind < 2 ? types[d.kind] : "测评记录") + "」");
        break;
      case "reuse": {
        if (!d.body) throw Error("请先填写正文");
        const p = d;
        fresh(i, p.sample);
        if (p.kind === 1) d.source = p.body;
        else {
          d.prompt = p.body;
          d.source = p.idea + "\n" + p.rules;
        }
        break;
      }
      case "target":
        d.target = v;
        d.trusted = false;
        break;
      case "folder":
        wait();
        Object.assign(d, await api("folder"));
        d.trusted = false;
        break;
      case "plan":
        wait();
        await plan();
        break;
      case "step":
        d.step = i;
        break;
      case "back":
        d.step--;
        break;
      case "next":
        wait();
        if (d.step === 3) {
          await run();
          return;
        }
        if (!d.step) {
          if (!d.source.trim()) throw Error("请先提供业务材料");
          if (!d.goal || !d.rules) await plan();
        }
        if (d.step === (d.kind === 3 ? 1 : 2) && !d.cases.length)
          throw Error("请先生成或导入用例");
        if (d.step === (d.kind === 3 ? 2 : 1)) {
          if (!d.rules.trim()) throw Error("请填写判分要求");
          d.scale = validateScale(d.scale);
        }
        if (
          d.step + 1 === (d.kind === 3 ? 1 : 2) &&
          d.sample &&
          offline() &&
          !d.cases.length
        )
          await build();
        d.step++;
        break;
      case "build":
        wait();
        await build();
        break;
      case "edit":
        caseEdit(i);
        return;
      case "keep":
        if (!edit.input.trim() || !edit.key.trim())
          throw Error("请补全输入和预期要点");
        d.cases[i < 0 ? d.cases.length : i] = normalizeCase(edit);
        dialog.close();
        break;
      case "remove":
        d.cases.splice(i, 1);
        dialog.close();
        break;
      case "pick":
        if (d.picks.includes(i)) d.picks = d.picks.filter((x) => x !== i);
        else d.picks.push(i);
        break;
      case "live":
        d.live = !!i;
        break;
      case "filter":
        filter = v;
        break;
      case "detail":
        details(i);
        return;
      case "review":
        if (!edit.reason.trim()) throw Error("请填写复核理由");
        d = await api("review", {
          id: d.id,
          index: i,
          score: +edit.score,
          red: edit.red,
          reason: edit.reason,
        });
        dialog.close();
        break;
      case "rerun":
        delete d.id;
        delete d.report;
        d.step = 3;
        d.trusted = false;
        d.title += " · 复测";
        filter = "";
        break;
    }
    draw();
    if (
      ![
        "pick",
        "filter",
        "save",
        "live",
        "target",
        "folder",
        "review",
        "keep",
        "remove",
      ].includes(a)
    )
      scrollTo(0, 0);
  } catch (err) {
    toast(err.message);
  } finally {
    busy = false;
    if (el.isConnected && el.disabled) {
      el.innerHTML = old;
      el.disabled = false;
    }
  }
});
await refresh();
draw();
if (sessionStorage.job) {
  job = sessionStorage.job;
  monitor().catch((e) => toast(e.message));
}
