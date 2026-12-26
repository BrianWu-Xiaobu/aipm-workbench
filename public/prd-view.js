// Rendering only. The PRD session, including the latest choice per question,
// belongs to prd.js. Keep the Prompt writer independent of these controls.
import { counts, current, labels, review, checkPrd } from "./prd.js";

const editions = { auto: "自动推荐", compact: "精简版", standard: "标准版" };
const answerStatus = (a) =>
  !a ? "待答" : a.type === "skip" ? "暂不确定" : "已确认";
const summary = (session) => {
  const { total, confirmed, remaining, skipped } = counts(session);
  return `共 ${total} 题 · 已确认 ${confirmed} · 待答 ${remaining} · 暂不确定 ${skipped}`;
};

export function deliveryIssues(d) {
  if (!d.body?.trim()) return ["请先填写正文。"];
  if (d.prdDocument) return checkPrd(d.body, d.prdDocument);
  return [
    "旧版稿件未关联本次核对结果。请先检查是否含原始访谈、过期规则或未授权内容。",
  ];
}

// Update only the changing parts while the user types, preserving IME/focus.
export function refreshAnswer(d, root) {
  const { prd: session, prdIndex: i } = d;
  const a = session.answers[session.questions[i].id];
  for (const option of root.querySelectorAll('[data-k="prdChoice"]'))
    option.checked = a?.type === "choice" && a.value === option.value;
  if (a?.type === "choice")
    root.querySelector('[data-k="response"]').value = "";
  root.querySelector(".prd-count").textContent = summary(session);
  root.querySelector('[aria-current="step"] .prd-status').textContent =
    answerStatus(a);
}

export function prdRail(d, { h, select, hint, pill, list }) {
  const result = review(d);
  return (
    "<h3>建议使用" +
    editions[result.recommended] +
    "</h3>" +
    hint(result.reason) +
    edition(d, select) +
    hint("将生成" + editions[result.version] + "。切换版本会沿用当前回答。") +
    (result.pending.length
      ? "<h3>随稿待决</h3>" +
        list(
          result.pending,
          (p) =>
            '<p class="hint"><b>' +
            h(p.label) +
            "</b>　" +
            h(p.impact) +
            (p.blocking ? " " + pill("暂不可执行", "warn") : "") +
            "</p>",
        )
      : "")
  );
}

const edition = (d, select) =>
  '<label class="prd-edition">交付版本 ' +
  select(
    "prdVersion",
    d.prdVersion || "auto",
    Object.entries(editions),
    "交付版本",
  ) +
  "</label>";

export function prdView(
  d,
  {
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
    prose,
    destination,
    back,
    headings,
  },
) {
  const session = d.prd;
  const model = (writing) =>
    between(
      hint(
        destination
          ? "发送至 " +
              destination +
              (writing
                ? "。本次发送原始需求、补充材料、名称、核对结果和成稿版本，发送前可取消。"
                : "。本次发送原始需求、补充材料和版本偏好，发送前可取消。")
          : "本地规则整理，不调用模型或外发材料。",
      ),
      B(destination ? "更换模型" : "连接 AI", "settings", "flat sm", "plug"),
    );
  const start = () => {
    const resume =
      session && current(d)
        ? B("继续上次访谈", "resumeWrite", "soft sm", "list-checks")
        : "";
    const legacy =
      d.brief || d.turns?.length || d.response
        ? more(
            "上次的访谈记录",
            hint(
              "旧稿和回答仍保存在本机。核对后可将有效内容补充到上方材料，重新开始访谈。",
            ) +
              (d.brief
                ? list(d.brief, (s, i) =>
                    s
                      ? "<b>" +
                        h(headings[i]) +
                        "</b><p class='pre'>" +
                        h(s) +
                        "</p>"
                      : "",
                  )
                : list(
                    d.turns || [],
                    (t) =>
                      "<b>" +
                      h(t.question) +
                      "</b><p class='pre'>" +
                      h(t.answer) +
                      "</p>",
                  )) +
              (d.response ? hint(d.response) : ""),
          )
        : "";
    const extra = ["role", "flow", "output", "rules", "permission", "failure"];
    return block(
      "你想解决什么问题？",
      "写下一句话，或导入已有材料。只补充影响方案和验收的关键信息，核对后再写作。",
      edition(d, select) +
        '<div class="wcompose">' +
        F("", "idea", 6, "告诉我谁在什么情况下，需要完成什么任务。") +
        between(
          B("导入材料", "upload", "flat", "paperclip"),
          row(
            destination ? B("仅在本机整理", "intakeLocal", "flat sm") : "",
            B(
              destination ? "开始 AI 访谈" : "开始本地访谈",
              "intake",
              "primary",
              "arrow-right",
            ),
          ),
        ) +
        "</div>" +
        model(false) +
        row(resume, back) +
        (extra.some((k) => d[k])
          ? more(
              "已有补充材料",
              list(extra, (k, i) =>
                F(["用户", "流程", "交付物", "规则", "权限", "异常"][i], k, 2),
              ),
            )
          : "") +
        legacy,
    );
  };
  const interview = () => {
    const i = d.prdIndex;
    const q = session.questions[i];
    const a = session.answers[q.id];
    const final = session.questions.every(
      (item, n) => n === i || session.answers[item.id],
    );
    const choices = list(
      q.options,
      (option, n) =>
        '<label class="prd-option"><input type="radio" name="prdChoice" data-k="prdChoice" value="' +
        h(option) +
        '"' +
        (a?.type === "choice" && a.value === option ? " checked" : "") +
        "><span>" +
        h(option) +
        (q.recommended === n
          ? " " + pill("AI 推荐", "soft") + "<small>" + h(q.reason) + "</small>"
          : "") +
        "</span></label>",
    );
    const catalog = list(
      session.questions,
      (item, n) =>
        '<button class="prd-item" data-do="prdQuestion:' +
        n +
        '"' +
        (n === i ? ' aria-current="step"' : "") +
        "><span>" +
        (n + 1) +
        ". " +
        h(item.text) +
        '</span><small class="prd-status">' +
        answerStatus(session.answers[item.id]) +
        "</small></button>",
    );
    return block(
      q.text,
      q.scene,
      '<div class="prd-count" aria-live="polite">' +
        summary(session) +
        "</div>" +
        hint(session.change) +
        '<div role="radiogroup" aria-label="可选回答">' +
        choices +
        "</div>" +
        field(
          "自己填写",
          "response",
          a?.type === "custom" ? a.value : "",
          3,
          "写下你的决定，输入后会取消上面的选择。",
        ) +
        between(
          row(
            B("清空", "prdClear", "flat sm"),
            B("暂不确定", "skipWrite", "flat sm"),
          ),
          row(
            i
              ? B("上一题", "prdQuestion:" + (i - 1), "flat sm", "arrow-left")
              : "",
            B(
              final ? "核对全部回答" : "下一题",
              "replyWrite",
              "primary",
              "arrow-right",
            ),
          ),
        ) +
        hint("暂不确定的事项会随稿保留，任何建议都不会自动生效。"),
      "<h3>问题清单 · 第 " +
        (i + 1) +
        " / " +
        session.questions.length +
        " 题</h3>" +
        catalog +
        row(B("修改原始输入", "writeStart", "flat sm", "pencil"), back),
    );
  };
  const verify = () => {
    const facts = list(
      Object.keys(labels).filter(
        (key) => session.facts[key] || d.prdFields?.includes(key),
      ),
      (key) =>
        field(
          labels[key],
          "prd.facts." + key,
          session.facts[key],
          Math.min(7, Math.max(2, Math.ceil(session.facts[key].length / 36))),
        ),
    );
    const answers = list(session.questions, (q, i) => {
      const a = session.answers[q.id];
      const skip = a?.type === "skip";
      return (
        '<div class="prd-answer">' +
        between(
          "<strong>" + h(q.text) + "</strong>",
          B("修改", "prdQuestion:" + i, "flat sm", "pencil"),
        ) +
        (skip
          ? pill("暂不确定 · 待确认", "warn") + hint(q.impact)
          : '<p class="pre">' + h(a?.value || "待答") + "</p>") +
        "</div>"
      );
    });
    return block(
      "核对需求与回答",
      session.questions.length
        ? summary(session)
        : "材料已覆盖关键问题。请核对提取结果，再决定是否生成。",
      hint(session.change) +
        F("产品名称", "title") +
        "<h3>从材料提取</h3>" +
        hint(
          "可直接修订提取结果。已有回答优先，修改回答请用对应题目的「修改」。",
        ) +
        '<div class="prd-facts">' +
        facts +
        "</div>" +
        more("查看原始材料", '<div class="pre wlog">' + h(d.idea) + "</div>") +
        between(B("修改原始输入", "writeStart", "flat sm", "pencil"), back) +
        (answers ? "<h3>本次回答</h3>" + answers : "") +
        '<div class="wconfirm">' +
        model(true) +
        row(
          destination ? B("只在本机生成", "generateLocal", "soft") : "",
          B(
            destination ? "让 AI 分析并生成 PRD" : "本地分析并生成 PRD",
            "generate",
            "primary",
            destination ? "sparkles" : "file-pen-line",
          ),
        ) +
        "</div>",
      prdRail(d, { h, select, hint, pill, list }),
    );
  };
  const result = () => {
    const checks = deliveryIssues(d);
    const doc = d.prdDocument;
    const canResume = session && current(d);
    return block(
      doc ? editions[doc.version] + " PRD" : "PRD 评审稿",
      d.writtenBy ? "生成来源 · " + d.writtenBy : "",
      between(
        row(
          B(
            preview ? "编辑" : "预览",
            "preview",
            "soft sm",
            preview ? "pencil" : "eye",
          ),
          B("复制", "copy", "flat sm", "copy"),
          d.versions?.length
            ? B("历史版本", "history", "flat sm", "history")
            : "",
        ),
        B("下载 PRD", "export", "primary", "download"),
      ) +
        (preview
          ? prose(d.body)
          : F("", "body", 20, "编辑当前稿件，Markdown 格式")),
      "<h3>交付前自检</h3>" +
        (checks.length ? list(checks, hint) : pill("结构检查通过", "ok")) +
        hint(
          preview
            ? "请人工核对来源、数值、授权和实测依据。"
            : "预览或下载时会重新检查编辑后的正文。",
        ) +
        (canResume
          ? row(
              B("核对需求与回答", "resumeWrite", "soft sm", "pencil"),
              doc
                ? B(
                    "切换为" +
                      editions[
                        doc.version === "compact" ? "standard" : "compact"
                      ],
                    "prdSwitch",
                    "flat sm",
                    "repeat",
                  )
                : "",
            ) + hint("重新生成后可并排对照，采用新稿前保留当前正文。")
          : B("从材料开始", "writeStart", "soft sm", "pencil")) +
        F("工作记录名称", "title"),
    );
  };
  if (d.phase === "compare" && d.prdCandidate) {
    const draft = d.prdCandidate;
    return (
      '<section class="wpage prd-compare">' +
      between(
        "<h2>核对新稿</h2>",
        row(
          B("保留原稿", "prdKeep"),
          B("采用新稿", "prdAccept", "primary", "check"),
        ),
      ) +
      hint("当前正文仍保留全部修改。采用后，原稿将存入历史版本。") +
      '<div class="two"><div><h3>当前稿</h3>' +
      prose(d.body) +
      "</div><div><h3>新稿 · " +
      editions[draft.prdDocument.version] +
      "</h3>" +
      prose(draft.body) +
      "</div></div></section>"
    );
  }
  if (d.phase === "result" || (!d.phase && d.body)) return result();
  if (session && d.phase === "ask") return interview();
  if (session && d.phase === "brief") return verify();
  return start();
}
