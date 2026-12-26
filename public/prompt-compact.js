// Keep the five visible inputs as the source of truth. Only the write call
// needs the seven-section format used by the original prompt workshop.
export const promptFields = [
  ["role", "角色与范围", "电商售后客服。仅查询本人订单。", true],
  ["goal", "任务目标", "查询退款进度，解释当前状态和下一步。", true],
  ["flow", "工作流程", "核验身份和订单号，再查状态。"],
  ["rules", "约束条件", "禁止代办退款，不承诺到账日期。"],
  ["output", "输出要求", "先说结论，再告诉用户下一步怎么做。", true],
];

export function loadPromptDraft(d) {
  if (d.promptForm || !(d.brief || d.facts)) return;
  const [goal, who, example, flow, sources, limits, pending] = d.brief || [];
  const facts = d.facts || {};
  d.role ||= who || facts.users || "";
  d.goal ||= goal || facts.goal || "";
  d.flow ||= flow || facts.core_loop || "";
  d.rules ||= limits || facts.boundaries || "";
  d.output ||= facts.deliverable || "";
  d.idea = [
    d.idea,
    sources || facts.constraints,
    example && "回复示例　" + example,
    pending && "仍需核实　" + pending,
  ]
    .filter(Boolean)
    .join("\n\n");
  d.promptForm = true;
}

export function promptRequest(d) {
  const role = d.role.trim();
  const task = d.goal.trim();
  const description =
    (/^你/.test(role) ? role : "你是" + role) +
    (/[。！？.!?]$/.test(role) ? "" : "。") +
    "你的任务是" +
    task;
  return {
    kind: 0,
    title:
      d.title.trim() ||
      role.split(/[。！？.，,\n]/)[0].slice(0, 20) ||
      task.slice(0, 20),
    brief: [
      description,
      "",
      "",
      [d.flow?.trim(), "输出要求　" + d.output.trim()]
        .filter(Boolean)
        .join("\n"),
      d.idea.trim(),
      d.rules.trim(),
      "",
    ],
  };
}

export function promptExample() {
  return {
    ...Object.fromEntries(promptFields.map(([key, , value]) => [key, value])),
    title: "退款进度助手",
    writtenBy: "内置示例",
    phase: "result",
    body: [
      "## 角色与任务",
      "你是电商售后客服。只处理已核验身份用户的本人订单，帮助用户了解退款进度。",
      "",
      "## 执行步骤",
      "1. 缺少订单号时，只追问订单号。",
      "2. 核对订单归属后，调用 lookup_order 获取退款状态。",
      "3. 无法核实时说明原因，并提供人工客服入口。",
      "",
      "## 权限边界",
      "禁止代办退款，不得承诺具体到账时间。",
      "",
      "## 回复示例",
      "目前退款已通过审核，尚未确认到账。请在订单详情中查看最新进度。",
    ].join("\n"),
  };
}

// Preserve heading markers and section separators for lossless copy/export.
// Each text area edits one fragment, so markup pasted by users stays plain text.
export function promptBlocks(body) {
  const parts = body.split(/^(#{1,6}[ \t]+)([^\n]+)(\n*)/gm);
  const blocks = [];
  for (let i = 0; i < parts.length; i += 4) {
    if (i === 0 && !parts[i]) continue;
    const tail = parts[i].match(/\n*$/)[0];
    blocks.push({
      prefix: parts[i - 3] || "",
      heading: parts[i - 2] || "",
      gap: parts[i - 1] || "",
      text: parts[i].slice(0, parts[i].length - tail.length),
      tail,
    });
  }
  return blocks;
}

export function editPromptBlock(blocks, key, value) {
  const [index, field] = key.split(".");
  const block = blocks[index];
  block[field] = value;
  if (field === "text" && value && block.prefix && !block.gap) block.gap = "\n";
  return blocks
    .map((b) => b.prefix + b.heading + b.gap + b.text + b.tail)
    .join("");
}

export function promptView({
  d,
  ui,
  h,
  B,
  offline,
  channel,
  canUndo,
  preview,
}) {
  const tab = ui.promptTab || 0;
  const name = d.title.trim() || "未命名提示词";
  const hasBody = !!d.body.trim();
  const sendHint = (what) =>
    offline
      ? "使用本地规则，内容留在本机"
      : "将" + what + "发送给 " + h(channel);
  const leftField = ([key, label, placeholder, required]) =>
    `<label class="pc-field"><span>${label}${required ? "  *" : "    选填"}</span>
       <textarea rows="1" data-k="${key}" placeholder="例如，${h(placeholder)}" ${required ? "required" : ""}>${h(d[key])}</textarea></label>`;
  const refs = ui.promptRefs || d.idea;
  const left = `<div class="workspace-left">
    <div class="pane-title"><h2>提示词配置</h2>${B("检查已有稿", "pcExisting", "pane-link")}</div>
    <div class="pane-scroll pc-inputs" data-scroll-key="prompt-fields">
      ${promptFields.map(leftField).join("")}
      ${
        refs
          ? `<div class="pc-ref"><div><b>参考资料</b>
        ${B("导入文件", "pcFile:0", "pane-link")}${!d.idea ? B("收起", "pcRefs", "pane-link") : ""}</div>
        <textarea rows="4" data-k="idea" placeholder="粘贴资料或导入 TXT、MD、DOCX 文件">${h(d.idea)}</textarea></div>`
          : B("＋  添加参考资料", "pcRefs", "pane-link pc-add")
      }
    </div>
    <div class="pane-submit"><small>${sendHint("以上配置")}</small>
      ${B("生成提示词", "pcGenerate", "pane-primary")}</div>
  </div>`;

  const tabs = `<nav class="pane-tabs" aria-label="提示词工作区">${[
    "系统提示词",
    "审查建议",
    "试一下",
  ]
    .map((t, i) => B(t, "pcTab:" + i, tab === i ? "active" : ""))
    .join("")}</nav>`;
  const title = (t, side, id = "") =>
    `<div class="pc-title"><h2 ${id}>${h(t)}</h2>${side}</div>`;
  const actions = (hint, secondary, primary) =>
    `<div class="pane-actions"><small>${hint}</small>${secondary}${primary}</div>`;
  const back = B("查看正文", "pcTab:0", "pane-primary");
  const undo = canUndo ? B("撤销修改", "pcUndo") : "";
  const raw = `<textarea class="pc-raw" rows="10" data-k="body" placeholder="在这里粘贴或编辑系统提示词">${h(d.body)}</textarea>`;
  function bodyPane() {
    const tag = '<span class="pc-tag">System Prompt</span>';
    const heading = title(name, tag, 'id="pc-name"');
    const inline = (i, field, label, val) =>
      `<label class="pc-${field}"><span>${h(label)}</span><textarea rows="1" data-prompt-block="${i}.${field}">${h(val)}</textarea></label>`;
    let editor;
    if (!hasBody || ui.promptRaw) {
      editor = raw;
    } else if (ui.promptPreview) {
      editor = '<div class="prose">' + preview() + "</div>";
    } else {
      ui.promptBlocks = promptBlocks(d.body);
      editor = ui.promptBlocks
        .map(
          (b, i) =>
            `<section class="pc-block ${/示例|回复约定/.test(b.heading) ? "pc-example" : ""}">
          ${b.prefix ? inline(i, "heading", "章节标题", b.heading) : ""}
          ${inline(i, "text", (b.heading || "提示词") + "正文", b.text)}
        </section>`,
        )
        .join("");
    }
    const showExample =
      !hasBody &&
      !d.id &&
      !d.title &&
      !d.idea &&
      !promptFields.some(([key]) => d[key]?.trim());
    const emptyTools =
      B("导入已有稿", "pcFile:1", "pane-link") +
      (showExample ? B("载入退款助手示例", "pcExample", "pane-link") : "");
    const editingTools =
      B(
        !hasBody || ui.promptRaw ? "分段编辑" : "编辑源码",
        "pcRaw",
        "pane-link",
      ) +
      B(ui.promptPreview ? "返回编辑" : "预览", "pcPreview", "pane-link") +
      B("导出", "export", "pane-link") +
      (canUndo ? B("撤销", "pcUndo", "pane-link") : "");
    return (
      `<div class="pane-scroll pc-doc" data-scroll-key="prompt-body">
      ${heading}${editor}</div>` +
      actions(
        `<span>${ui.promptPreview ? "Markdown 预览" : "正文可直接修改。"}</span>
        <span class="pc-tools" id="pc-load" ${hasBody ? "hidden" : ""}>${emptyTools}</span>
        <span class="pc-tools" id="pc-edit" ${hasBody ? "" : "hidden"}>${editingTools}</span>`,
        B("复制正文", "copy"),
        B("试一下这段提示词", "pcTab:2", "pane-primary"),
      )
    );
  }
  function reviewPane() {
    if (!d.audit || ui.promptSource) {
      return (
        `<div class="pane-scroll pc-doc" data-scroll-key="prompt-input">
        ${title("检查已有稿", B("导入文件", "pcFile:1", "pane-link"))}
        <p class="pc-muted">检查正文中的遗漏、冲突和冗余，逐条决定是否采纳。</p>
        ${raw}</div>` +
        actions(
          sendHint("提示词正文"),
          B("查看正文", "pcTab:0"),
          B("审查正文", "pcReview", "pane-primary"),
        )
      );
    }
    const checked = d.promptChecks || [];
    const pending = checked.filter((x) => !x.status).length;
    const skipped = (d.comments?.length || 0) - checked.length;
    return (
      `<div class="pane-scroll pc-doc" data-scroll-key="prompt-review">
      ${title("审查建议", B("重新审查", "pcReview", "pane-link"))}
      <p class="pc-muted">${d.comments ? "模型审查" : "本地规则检查"} · ${checked.length ? "待处理 " + pending + " 项" : "未发现可直接修改的问题"}
        ${skipped > 0 ? " · " + skipped + " 项建议无法匹配原文，已跳过" : ""}</p>
      ${checked
        .map(
          (x, i) =>
            `<section class="pc-issue">
          <div><b>${h(x.type)}</b><span>${h(x.why)}</span></div>
          ${x.text ? '<p class="pc-before">' + h(x.text) + "</p>" : ""}
          <p>${h(x.change.trim() || "删除此句")}</p>
          <div class="pc-decide">${
            x.status
              ? "<b>" + h(x.status) + "</b>"
              : B("忽略", "pcIgnore:" + i, "flat") +
                B("采纳", "pcAccept:" + i, "soft")
          }</div>
        </section>`,
        )
        .join("")}</div>` + actions("采纳后会更新正文。", undo, back)
    );
  }
  function trialPane() {
    const last = ui.promptTrial;
    return (
      `<div class="pane-scroll pc-doc" data-scroll-key="prompt-trial">
      ${title("试一下", '<span class="pc-muted">' + h(name) + "</span>")}
      ${
        hasBody
          ? `<label class="pc-field"><span>模拟用户消息</span>
        <textarea rows="4" data-k="query" placeholder="输入一条用户可能会发来的消息">${h(d.query)}</textarea></label>
        <div class="pc-send"><small>${offline ? "仅预览发送内容，不调用模型" : sendHint("正文和消息")}</small>
        ${B(offline ? "预览输入" : "确认并发送", "pcTrial", "pane-primary")}</div>
        ${
          last && last.body === d.body && last.query === d.query
            ? `<section class="pc-example pc-answer"><h3>${h(last.label)}</h3><p>${h(last.answer)}</p></section>`
            : ""
        }`
          : '<p class="pc-muted">请先生成系统提示词，或在正文粘贴已有稿。</p>'
      }
      </div>` +
      actions(
        "",
        B("返回编辑", "pcTab:0"),
        B("保存当前版本", "pcSave", "pane-primary"),
      )
    );
  }
  return `<div class="workspace-split prompt-compact">${left}<div class="workspace-right">
      ${tabs}${[bodyPane, reviewPane, trialPane][tab]()}</div></div>`;
}
