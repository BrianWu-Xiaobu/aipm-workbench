import * as prd from "./prd.js";

export function deliveryIssues(d) {
  if (!d.body?.trim()) return ["请先填写正文。"];
  if (d.prdDocument) return prd.checkPrd(d.body, d.prdDocument);
  return [
    "旧版稿件未关联本次核对结果。请先检查是否含原始访谈、过期规则或未授权内容。",
  ];
}

const edition = { compact: "精简版", standard: "标准版" };
const example = {
  title: "采购申请与审批",
  idea: "让采购员在线发起申请，主管审批。希望能在详情里跟踪进度，也要考虑预算不足的情况。",
  facts: {
    goal: "采购员在线发起采购，查看审批进度。主管在申请详情中作出决定。",
    users: "采购员、主管",
    core_loop: "采购员提交申请 → 主管审批 → 采购员查看进度和处理记录",
    constraints: "申请需核对可用预算",
    boundaries: "未获得审批权限的用户不能操作同意或拒绝",
    deliverable: "采购申请详情与审批记录",
    acceptance:
      "采购员提交申请后可查看进度和处理记录。未获得审批权限的用户不能操作同意或拒绝。",
  },
  questions: [
    {
      id: "request",
      focus: "constraints",
      label: "申请内容",
      text: "申请时需要填写什么？",
      options: [
        "商品、数量、金额、用途",
        "仅录入商品和金额",
        "附报价单并注明采购部门",
      ],
      reason: "方便审批人核对购买内容和支出理由。",
      impact: "影响表单字段和提交校验",
    },
    {
      id: "approver",
      focus: "boundaries",
      label: "审批人",
      text: "谁有最终审批权？",
      options: ["直属主管", "部门负责人", "财务负责人"],
      reason: "直属主管熟悉申请人的业务需要。",
      impact: "审批人待定时不能执行审批",
    },
    {
      id: "budget",
      focus: "exceptions",
      label: "超出预算",
      text: "超出预算怎么办？",
      options: ["说明超出金额，退回修改", "阻止提交", "交给上级审批"],
      reason: "让申请人知道需要调整的金额。",
      impact: "影响超支申请的流转方式",
    },
    {
      id: "absence",
      focus: "boundaries",
      label: "主管离岗",
      text: "主管离岗时怎么办？",
      options: [
        "暂不授权，保留待决",
        "维持待审批并提醒采购员",
        "由指定代理人审批",
      ],
      reason: "代理审批须先明确授权范围。",
      impact: "未授权的人员不能代为审批",
    },
  ],
};

// The example has its own decisions. Never preselect answers for user materials.
export async function prdExample() {
  const draft = {
    title: example.title,
    idea: example.idea,
    prdVersion: "auto",
  };
  draft.prd = await prd.intake(draft, () => ({
    ...example,
    questions: example.questions.map((q) => ({
      ...q,
      recommended: 0,
      scene: q.label,
      blocking: q.focus === "boundaries",
    })),
  }));
  draft.prd.remote = false;
  for (const q of draft.prd.questions)
    prd.answer(draft.prd, q.id, "choice", q.options[0]);
  return {
    ...draft,
    phase: "result",
    prdFields: Object.keys(example.facts),
    prdDocument: prd.review(draft),
    body: await prd.generate(draft),
    writtenBy: "本地示例",
  };
}

function markdown(source) {
  return DOMPurify.sanitize(marked.parse(source || ""), {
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
  });
}

function answerText(answer) {
  return answer?.type === "skip"
    ? "待确认，不默认授权"
    : answer?.value || "请选择或自己填写";
}

function question({ prd: session }, q, i, { h, B, field }) {
  const answer = session.answers[q.id];
  return `<div class="prd-row">
    <div id="prd-label-${i}">${h(q.text)}</div>
    <details class="prd-choices" name="prd-choices" data-prd-index="${i}">
      <summary aria-labelledby="prd-label-${i} prd-value-${i}">
        <span id="prd-value-${i}">${h(answerText(answer))}</span><b>${answer ? "改选" : "选择"}</b>
      </summary>
      <div class="prd-options">
        <small>${h(q.scene)}</small>
        ${q.options
          .map(
            (option, n) => `<button data-do="prdPick:${3 * i + n}"
          aria-pressed="${answer?.type === "choice" && answer.value === option}">
          <span>${h(option)}</span>${q.recommended === n ? "<small>推荐</small>" : ""}
        </button>`,
          )
          .join("")}
        <small>推荐理由　${h(q.reason)}</small>
        ${field("自己填写", "prdCustom." + i, answer?.type === "custom" ? answer.value : "", 2, "输入后将替换上面的选择")}
        <div class="between">${B("清空", "prdReset:" + i, "flat sm")}${B("暂不确定", "prdDefer:" + i, "flat sm")}${B("收起", "prdClose:" + i, "soft sm")}</div>
      </div>
    </details>
  </div>`;
}

const supplements = [
  "role",
  "flow",
  "output",
  "rules",
  "permission",
  "failure",
];
function previous(d, { h, F, more, headings }) {
  const fields = supplements.some((key) => d[key])
    ? more(
        "补充材料",
        supplements
          .map((key, i) =>
            F(["用户", "流程", "交付物", "规则", "权限", "异常"][i], key, 2),
          )
          .join(""),
      )
    : "";
  const earlier =
    d.brief
      ?.map((s, i) => s && `<b>${h(headings[i])}</b><p>${h(s)}</p>`)
      .join("") ||
    d.turns
      ?.map((t) => `<b>${h(t.question)}</b><p>${h(t.answer)}</p>`)
      .join("");
  return (
    fields +
    (earlier || d.response
      ? more("上次的访谈记录", (earlier || "") + h(d.response))
      : "")
  );
}

function controls(d, { h, B, remote }) {
  if (d.prdCandidate)
    return (
      "<small>已有新稿待核对，采用或保留原稿后可继续更新。</small>" +
      B("核对新稿", "prdCompare", "pane-primary")
    );
  const ready = prd.current(d);
  const action = ready ? "generate" : "intake";
  const label = ready
    ? d.body
      ? "更新 PRD"
      : "生成 PRD"
    : d.prd
      ? "重新梳理需求"
      : "梳理需求";
  const note = remote
    ? "确认后将" +
      (ready ? "原文和回答" : "需求原文") +
      "发送给 " +
      h(remote) +
      "。"
    : "仅在本机处理，材料不会发送给模型。";
  return `<small>${note}${remote ? B(ready ? "本地生成" : "本地整理", action + "Local", "pane-link") : ""}</small>
    ${B(label, action, "pane-primary")}`;
}

function questions(d, tools) {
  const { h, B } = tools;
  if (!d.prd)
    return `<div class="prd-start">
    <h3>描述你的需求</h3>
    <p>写下使用者、想完成的任务和需要遵守的规则。梳理后，可在这里一次核对所有问题。</p>
    ${!d.body && !d.id && !d.idea && !d.title ? B("试用示例 · 采购申请与审批", "prdExample", "pane-link") : ""}
  </div>`;
  const { total } = prd.counts(d.prd);
  return `<p class="prd-stale" ${prd.current(d) ? "hidden" : ""}>原文有改动。请重新梳理需求，核对保留的回答。</p>
    <div class="prd-qhead"><h3>${total ? "需要你确认的 " + total + " 件事" : "材料已覆盖关键问题"}</h3>
      <small>${total ? "可直接改选" : "请核对提取结果"}</small>
    </div>
    ${d.prd.change ? `<p class="prd-note">${h(d.prd.change)}</p>` : ""}
    ${total ? '<div class="prd-progress" aria-live="polite">' + progress(d, B) + "</div>" : ""}
    ${d.prd.questions.map((q, i) => question(d, q, i, tools)).join("")}`;
}

function progress(d, B) {
  const { confirmed, remaining, skipped } = prd.counts(d.prd);
  if (!remaining && !skipped) return "";
  return (
    `<small>已确认 ${confirmed} · 待答 ${remaining} · 待决 ${skipped}</small>` +
    (remaining ? B("其余设为待决", "prdDeferAll", "pane-link") : "")
  );
}

function editionSelect(d, doc, { select }) {
  const recommended = doc?.recommended;
  return select(
    "prdVersion",
    d.prdVersion || "auto",
    [
      ["auto", recommended ? "自动推荐 · " + edition[recommended] : "自动推荐"],
      ["compact", "精简版"],
      ["standard", "标准版"],
    ],
    "交付版本",
  );
}

function summary(doc, rows, h) {
  const facts = doc.facts;
  return `<div class="prd-overview">
    <h3>01　目标与范围</h3>
    <p>${h([facts.goal, facts.scope].filter(Boolean).join("　") || "需要进一步明确目标与范围。")}</p>
    <h3>02　业务规则</h3>
    <dl>${rows.map(([label, value]) => `<div><dt>${h(label)}</dt><dd>${h(value)}</dd></div>`).join("")}</dl>
    <div class="prd-check"><h3>03　验收条件</h3>
    <p>${h(facts.acceptance || "请补充可核对的验收条件。")}</p></div>
  </div>`;
}

function factsEditor(d, { field, h }) {
  return `<div class="prd-facts-editor">
    <p>可直接修改提取结果。若同一项已有回答，将优先采用回答。</p>
    ${Object.keys(prd.labels)
      .filter((key) => d.prd.facts[key] || d.prdFields?.includes(key))
      .map((key) =>
        field(prd.labels[key], "prd.facts." + key, d.prd.facts[key], 2),
      )
      .join("")}
    <small>${h(prd.review(d).reason)}</small>
  </div>`;
}

function paper(d, ui, tools) {
  const { h, B, F, dirty } = tools;
  const review = d.prd && prd.review(d);
  const doc = d.prdDocument;
  const exampleOnly =
    !d.body &&
    !review &&
    !ui.prdEdit &&
    !d.idea.trim() &&
    !d.title.trim() &&
    !d.id;
  const revised =
    d.body &&
    review &&
    (!prd.current(d) || JSON.stringify(review) !== JSON.stringify(doc));
  const meta = ui.prdFacts
    ? "核对提取结果"
    : exampleOnly
      ? "示例预览"
      : !d.body
        ? "待生成"
        : revised
          ? "显示原稿，需求或回答已修改"
          : dirty || !d.id
            ? "尚未保存"
            : "已在本机保存";
  const title = exampleOnly
    ? example.title
    : ui.prdFacts
      ? review.title
      : doc?.title || d.title || "产品需求文档";
  const version = exampleOnly ? "标准版" : edition[(doc || review)?.version];
  const select = editionSelect(d, review || doc, tools);
  const head = `<div class="prd-heading"><h2>${h(title)} PRD</h2>${select}</div>
    <div class="prd-meta"><span>${version ? version + "　·　" : ""}<span class="prd-state">${meta}</span></span>
    <div>${review && !ui.prdFacts ? B("核对材料", "prdFacts", "pane-link") : ""}
    ${d.body || ui.prdEdit ? B(ui.prdEdit ? "完成编辑" : "编辑", "prdEdit", "pane-link") + B("复制", "copy", "pane-link") : ""}</div></div>`;
  if (ui.prdEdit)
    return head + F("", "body", 20, "编辑当前稿件，Markdown 格式");
  if (ui.prdFacts && review)
    return head + factsEditor(d, tools) + B("返回预览", "prdPreview", "soft");
  if (exampleOnly)
    return (
      head +
      summary(
        example,
        example.questions.map((q) => [q.label, q.options[0]]),
        h,
      )
    );
  if (!d.body && !review)
    return (
      head +
      '<div class="prd-start"><h3>原始需求</h3><p class="pre">' +
      h(d.idea) +
      "</p><p>梳理需求后，这里会显示目标、业务规则和验收条件。</p></div>"
    );
  if (!d.body) {
    const rows = [
      "users",
      "core_loop",
      "constraints",
      "boundaries",
      "exceptions",
    ]
      .filter((k) => review.facts[k])
      .map((k) => [prd.labels[k], review.facts[k]]);
    rows.push(
      ...review.decisions.map((x) => [x.label, x.value]),
      ...review.pending.map((x) => [x.label, "待确认 · " + x.impact]),
    );
    return (
      head +
      summary(review, rows, h) +
      `<p class="prd-note">${h(review.reason)}</p>`
    );
  }
  const issues = deliveryIssues(d);
  const warnings = issues.length
    ? `<div class="prd-stale">${issues.map(h).join("<br>")}</div>`
    : "";
  const overview =
    d.writtenBy === "本地示例" && doc
      ? summary(
          doc,
          doc.decisions.map((x) => [x.label, x.value]),
          h,
        )
      : "";
  return (
    head +
    warnings +
    overview +
    `<article class="prd-markdown">${markdown(d.body)}</article><small>生成来源　${h(d.writtenBy || "已有正文")}</small>`
  );
}

function comparison(d, ui, tools) {
  const { date, select } = tools;
  const candidate = d.prdCandidate;
  const index = ui.prdPast ?? (d.versions?.length || 0) - 1;
  const past = d.versions?.[index];
  if (!candidate && !past)
    return `<div class="prd-start"><h3>还没有可对照的版本</h3>
    <p>更新 PRD 后，你可以在这里并排查看原稿和新稿，再决定保留哪一版。</p></div>`;
  const selector = candidate
    ? ""
    : select(
        "prdPast",
        index,
        d.versions.map((v, n) => [n, "原稿 " + (n + 1) + " · " + date(v.time)]),
        "选择历史版本",
      );
  const column = (label, body) =>
    `<div><h3>${label}</h3><article class="prd-markdown">${markdown(body)}</article></div>`;
  return `<div class="prd-compare-head"><h3>版本对照</h3>${selector}</div>
    <div class="prd-columns">${column(candidate ? "当前稿" : "原稿", candidate ? d.body : past.body)}
    ${column(candidate ? "新稿" : "当前版本", candidate ? candidate.body : d.body)}</div>`;
}

function compareTab(d, ui) {
  return ui.prdTab === "compare" || (!ui.prdTab && d.prdCandidate);
}

function actions(d, ui, { B }) {
  if (compareTab(d, ui)) {
    if (d.prdCandidate)
      return (
        "<small>采用后，原稿会存入历史版本。</small>" +
        B("保留原稿", "prdKeep") +
        B("采用新稿", "prdAccept", "pane-primary")
      );
    if (d.versions?.length)
      return (
        "<small>恢复前将保留当前正文。</small>" +
        B("恢复原稿", "restore:" + (ui.prdPast ?? d.versions.length - 1)) +
        B("保留当前版本", "prdPreview", "pane-primary")
      );
    return (
      "<small>待决事项不视为授权。</small>" +
      B("返回文档预览", "prdPreview", "pane-primary")
    );
  }
  const compare = B(d.prdCandidate ? "核对新稿" : "对照版本", "prdCompare");
  const download =
    d.body || ui.prdEdit
      ? B("下载 PRD　·　.md", "export", "pane-primary")
      : '<button class="pane-primary" disabled>下载 PRD　·　.md</button>';
  return "<small>待决事项不视为授权。</small>" + compare + download;
}

export function renderCompactPRD(d, ui, tools) {
  const { B, h } = tools;
  const compare = compareTab(d, ui);
  const view = compare
    ? "compare"
    : ui.prdEdit
      ? "edit"
      : ui.prdFacts
        ? "facts"
        : d.body
          ? "body"
          : "outline";
  return `<div class="workspace-split prd-work">
    <section class="workspace-left">
      <div class="pane-title"><h2>需求与回答</h2>${B("＋  导入文档", "upload", "pane-link")}</div>
      <div class="pane-scroll" data-scroll-key="prd-input">
        <textarea data-k="idea" class="prd-idea" placeholder="描述谁在什么场景下，需要完成什么任务。也可以导入 TXT、Markdown 或 Word 文档。">${h(d.idea)}</textarea>
        ${previous(d, tools)}${questions(d, tools)}
      </div>
      <div class="pane-submit">${controls(d, tools)}</div>
    </section>
    <section class="workspace-right">
      <nav class="pane-tabs" aria-label="PRD 文档">
        ${B("文档预览", "prdPreview", compare ? "" : "active")}
        ${B("版本对照", "prdCompare", compare ? "active" : "")}
      </nav>
      <div class="pane-scroll" data-scroll-key="prd-${view}">
        ${compare ? comparison(d, ui, tools) : paper(d, ui, tools)}
      </div>
      <div class="pane-actions">${actions(d, ui, tools)}</div>
    </section>
  </div>`;
}

// Typing must not redraw the input pane or interrupt IME composition.
export function refreshPrdInput(d, ui, tools, root, key) {
  const { B } = tools;
  const $ = (selector) => root.querySelector(".prd-work " + selector);
  if (!$(".pane-submit")) return;
  if (key === "idea" || key === "title" || supplements.includes(key)) {
    $(".pane-submit").innerHTML = controls(d, tools);
    const stale = $(".workspace-left .prd-stale");
    if (stale) stale.hidden = prd.current(d);
    const demo = $('[data-do="prdExample"]');
    if (demo) demo.hidden = !!d.idea || !!d.title;
  }
  if (d.body && !ui.prdFacts && $(".prd-state")) {
    $(".prd-state").textContent =
      d.prd &&
      (!prd.current(d) ||
        JSON.stringify(prd.review(d)) !== JSON.stringify(d.prdDocument))
        ? "显示原稿，需求或回答已修改"
        : "尚未保存";
  }
  if (key.startsWith("prdCustom.")) {
    const i = +key.split(".")[1];
    const answer = d.prd.answers[d.prd.questions[i].id];
    $("#prd-value-" + i).textContent = answerText(answer);
    const row = $('.prd-choices[data-prd-index="' + i + '"]');
    row.querySelector("summary b").textContent = answer ? "改选" : "选择";
    row
      .querySelectorAll("[aria-pressed]")
      .forEach((el) => el.setAttribute("aria-pressed", "false"));
    $(".prd-progress").innerHTML = progress(d, B);
  }
  if (!d.body && !ui.prdEdit && !ui.prdFacts && !compareTab(d, ui)) {
    const pane = $(".workspace-right .pane-scroll");
    const y = pane.scrollTop;
    pane.innerHTML = paper(d, ui, tools);
    pane.scrollTop = y;
    if (key === "prdVersion")
      $('[data-k="prdVersion"]').focus({ preventScroll: true });
  }
}
