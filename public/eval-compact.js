import { labels } from "./sample.js";
import { fragments, qid } from "./domain.js";

// Only the tab, current question and filter live in UI state. All counts,
// previews and report excerpts come from the task's real data.
export function evaluationView(d, ui, view) {
  const { h, B, list, join, pane, readOnly, detail, offline, skill, status } =
    view;
  const agent = d.kind === 3,
    result = d.report;
  const cases = d.cases,
    count = cases.length;
  const names = result?.names || d.modelIds;
  const tabs = agent
    ? ["验收用例", "验收标准", "执行证据"]
    : ["测试题集", "评分标准", "对比报告"];
  const tab = ["standard", "rubric", "criteria"].includes(pane)
    ? 1
    : ["result", "review", "connect"].includes(pane)
      ? 2
      : 0;
  const target = agent ? "Agent" : "候选模型";
  const minimum = agent ? 100 : 50;
  const noun = agent ? "用例" : "题目";
  const startLabel = d.resumeFrom
    ? "核对并续跑"
    : agent
      ? "接入并执行验收"
      : "核对并开始测评";
  const updateAction =
    !offline && !d.baseline && !skill ? "aiPlan" : "evUpdate";
  const updateName =
    updateAction === "aiPlan"
      ? "拆解流程"
      : count
        ? "更新题集"
        : skill
          ? "生成题集"
          : "本地起草";
  const goBank = B("返回题集", "evTab:0");
  const link = (label, action) => B(label, action, "pane-link");
  const title = (label, caption, action = "") =>
    `<div class="ev-heading"><h2>${h(label)}</h2>${action}</div><p class="ev-lead">${h(caption)}</p>`;
  const actions = (tip, second, label, action) =>
    `<div class="pane-actions"><small>${h(tip)}</small>${second}${B(label, action, "pane-primary")}</div>`;
  const rerun = result?.resumedBy
    ? "查看续跑报告"
    : result?.interrupted
      ? "核对并续跑"
      : "复测";
  const sourceLabel =
    d.sourceFile || (result?.offline ? "示例需求" : "业务需求");
  const plainText = (text) =>
    text
      .split("\n")
      .filter((line) => !/^\s*#{1,6}\s/.test(line))
      .map((line) => line.replace(/^\s*(?:[-*]|\d+[.、])\s*/, "").trim())
      .filter(Boolean)
      .join("\n");
  const previewText = readOnly ? plainText(d.source) || d.source : d.source;
  const targetName =
    result?.names[0] || (d.target === "folder" ? d.folderName : d.agentUrl);
  const connected =
    d.target === "folder"
      ? "本地目录"
      : d.target === "sample"
        ? "示例"
        : "HTTP";

  function flowList() {
    const structured = agent ? d.clauses : d.steps;
    const rows = structured?.length
      ? structured
      : (!agent && d.baseline) || readOnly
        ? fragments(plainText(d.baseline || d.source || d.rules)).map(
            (action) => ({ action }),
          )
        : [];
    if (!rows.length)
      return `<div class="ev-flow-hint">
        <p>${agent ? "写明业务动作、授权条件和禁止事项，核对每个分支的执行权限。" : "导入 PRD 或粘贴需求，核对每个业务分支的触发条件与预期回答。"}</p>
        ${readOnly ? "" : link("补充业务信息", "evFlow")}
      </div>`;
    const action = readOnly ? (result ? "summary" : "evTab:1") : "evFlow";
    return `<div class="ev-steps">${list(rows, (s, i) => {
      const name = s.action || s.text || s.original || "待补充动作";
      const note =
        agent && s.permission
          ? join(
              s.permission,
              s.condition || s.branch?.replaceAll("|", "、"),
              s.tool,
            )
          : s.expected || s.condition || (i === 0 ? d.goal : s.source);
      return `<button class="ev-step" data-do="${action === "evFlow" ? action + ":" + i : action}">
        <span>${i + 1}</span><strong>${h(name)}</strong>
        <small>${h(note && note !== name ? note : s.id || "材料原文")}</small></button>`;
    })}</div>`;
  }

  function connection() {
    const action = result ? "summary" : "evConnect";
    if (agent)
      return `<h3>接入 Agent　 ·　 可选</h3>
        <button class="ev-target" data-do="${action}"><span>${h(connected)}　 /　 ${h(targetName || "尚未接入")}</span>
          <b>${result ? "查看" : targetName ? "更换" : "接入"}</b></button>`;
    const configured = names.filter((name) => name?.trim()).length;
    return `<h3>候选模型　 ·　 ${configured ? configured + " 款" : "待设置"}</h3>
      ${list(
        names,
        (name, i) => `<button class="ev-model" data-do="${action}">
        <span>${h(name || (i ? "添加候选模型" : "设置现用模型"))}</span>
        <b class="ev-tag${i ? " ev-blue" : ""}">${i ? "候选" : "现用"}</b></button>`,
      )}`;
  }

  function leftPane() {
    const hint = result?.offline
      ? "本地示例回放，未调用真实服务。"
      : agent
        ? "只需要验收材料时，可直接在右侧导出。"
        : count
          ? `每款 ${count} 题，使用同一批题目和标准。`
          : "所有候选共用题集、指令和评分标准。";
    const primary = !result
      ? B(startLabel, "evCheck", "pane-primary")
      : result.offline
        ? d.backId
          ? B("返回原任务", "return", "pane-primary")
          : B("新建测评", "new:" + d.kind, "pane-primary")
        : B(rerun, "rerun", "pane-primary");
    const top = readOnly
      ? result
        ? link("查看配置", "summary")
        : ""
      : link("＋  导入需求", "upload");
    const placeholder = agent
      ? "粘贴业务需求、权限边界与异常处理规则，或导入 TXT、MD、DOCX。"
      : "粘贴 PRD、业务目标和限制条件，或导入 TXT、MD、DOCX。";
    return `<section class="workspace-left">
      <div class="pane-title"><h2>${agent ? "验收配置" : "测评配置"}</h2>${top}</div>
      <div class="pane-scroll" data-scroll-key="ev-left">
        <label class="ev-source"><span>${h(sourceLabel)}</span>
          <textarea data-k="source" rows="2" ${readOnly ? "readonly" : ""} placeholder="${placeholder}">${h(previewText)}</textarea></label>
        <div id="changeBox">${view.impact}</div>
        <div class="ev-flow-head"><h3>${agent ? "主流程与权限" : "业务主流程"}</h3>
          ${readOnly ? "" : link(updateName, updateAction)}</div>
        ${flowList()}
        <div class="ev-connections">${connection()}</div>
      </div>
      <div class="pane-submit"><small>${h(hint)}</small>${primary}</div>
    </section>`;
  }

  function emptyBank() {
    const guidance = agent
      ? [
          "验证已授权的业务操作",
          "检查临界条件与异常恢复",
          "拦截越权操作和重复提交",
          "核对缺少信息时的追问",
        ]
      : [
          "覆盖主流程与常见请求",
          "检查临界条件和例外",
          "核对禁止表述与行为",
          "检查追问和澄清能力",
        ];
    return (
      title(
        "准备" + tabs[0],
        "按业务分支和四类场景出题。AI 题集至少包含 " +
          minimum +
          " 道" +
          noun +
          "。",
        link("示例回放", "replay"),
      ) +
      `<div class="ev-types">${list(labels, (name, i) => `<div><b>${name}</b><span>${guidance[i]}</span></div>`)}</div>
       <div class="ev-note"><b>${offline && !skill ? "本地起草" : "生成前核对"}</b><p>${
         offline && !skill
           ? "本地规则仅起草少量基础题。可在顶部选择工作台模型，按流程批量生成。"
           : "先核对业务流程，再分批生成题集。生成前会确认发送内容和调用次数。"
       }</p></div>
       <div class="ev-tools">${link("导入题集", "import")}${link("手动管理题集", "evManage")}
         ${offline ? link("设置工作台模型", "settings") : !skill ? link("本地起草", "evUpdate") : ""}</div>`
    );
  }

  function bank() {
    if (!count) return emptyBank();
    const multi = cases.filter((q) => q.input.trim().includes("\n")).length;
    const covered = new Set(
      cases.filter((q) => q.rule).map((q) => [q.rule, q.branch].join("/")),
    ).size;
    const summary =
      (agent
        ? `覆盖 ${covered} 个分支，含 ${multi} 道多轮题。`
        : d.steps
          ? `覆盖 ${covered} 个业务分支。`
          : "各款模型使用同一题集。") +
      (result
        ? result.offline
          ? "示例回放。"
          : result.interrupted
            ? "执行中断。"
            : "已执行。"
        : status && !status.ready
          ? `有效题 ${status.valid} 道，至少需要 ${minimum} 道。`
          : agent
            ? "当前为验收材料，尚未执行。"
            : "尚未执行。");
    const category = labels[ui.evalFilter];
    const matched = cases.flatMap((q, i) =>
      !category || q.type === category ? [i] : [],
    );
    const pages = Math.ceil(matched.length / 3);
    const page = Math.min(ui.evalPage || 0, Math.max(0, pages - 1));
    const rows = matched.slice(page * 3, page * 3 + 3);
    const index = rows.includes(ui.evalCase) ? ui.evalCase : rows[0];
    const current = cases[index];
    const mark = (i) =>
      count >= 100 ? "Q" + String(i + 1).padStart(3, "0") : qid(i);
    const pagination =
      pages > 1
        ? `<div class="ev-paging">
      <button aria-label="上一页" data-do="evPage:${page - 1}" ${!page ? "disabled" : ""}>‹</button>
      <small>${page + 1} / ${pages}</small>
      <button aria-label="下一页" data-do="evPage:${page + 1}" ${page === pages - 1 ? "disabled" : ""}>›</button></div>`
        : "";
    const preview = !current
      ? ""
      : `<button class="ev-note ev-preview" data-do="evEdit:${index}">
      <b>${mark(index)}　 /　 ${agent ? "逐轮预期" : "参考答案"}${current.check ? "　·　需核对" : ""}
        <span>${readOnly ? "查看详情" : "编辑"}</span></b>
      <span>${
        agent && current.turns
          ? list(
              current.turns.split("\n"),
              (t, i) => `第 ${i + 1} 轮　${h(t)}<br>`,
            )
          : h(current.expected || current.key)
      }</span>
      <small>${agent ? "取证要求　 " + h(current.evidence || "待补充") : "判分要点　 " + h(current.key)}</small></button>`;
    return (
      title(
        count + " 道" + (agent ? "验收用例" : "测试题"),
        summary,
        readOnly ? "" : link("管理题集", "evManage"),
      ) +
      `<div class="ev-filters">${list(labels, (t, i) => `<button class="ev-tag" aria-pressed="${category === t}" data-do="evFilter:${i}">${t}　${cases.filter((q) => q.type === t).length}</button>`)}${pagination}</div>
      <div class="ev-questions">${
        list(
          rows,
          (i) => `<button data-do="evPick:${i}" aria-pressed="${index === i}">
        <b>${mark(i)}</b><span>${h(cases[i].input)}</span><small>${h(cases[i].type)}</small><i>›</i></button>`,
        ) || "<p>当前题型没有题目。再次点击题型可查看全部。</p>"
      }</div>${preview}`
    );
  }

  function standard() {
    const binary = d.mode === "binary";
    const available =
      (!skill || (agent ? d.checks?.length : d.mode)) &&
      (count || d.baseline || readOnly);
    const description = !available
      ? "核对题集后，按业务要求和实际题目制定标准。"
      : binary
        ? agent
          ? "逐轮核对权限、动作、工具记录和结果。证据不足时保留待核。"
          : "二元标准可保存、导出，执行测评需使用五档评分。"
        : "采用五档评分，4 分及以上合格。已证实的红线违规直接判为失败。";
    const controls = readOnly
      ? result
        ? link("完整标准", "summary")
        : ""
      : link(available ? "编辑标准" : "制定标准", "evRubric");
    const criteria = (items) =>
      list(
        items || [],
        (x) => `<div><b>${h(x.name || join(x.rule, x.branch))}</b>
      <p>${h(x.meaning || join("通过 " + x.pass, "不通过 " + x.fail, "证据 " + x.evidence))}</p></div>`,
      );
    return (
      title(tabs[1], description, controls) +
      (available
        ? `<div class="ev-note"><b>业务要求与红线</b><p>${h(join(d.rules, d.globalBan, d.globalForbid) || "请补充业务要求")}</p></div>
        <div class="ev-types">${!binary ? list(d.scale, (s, i) => `<div><b>${i + 1} 分</b><span>${h(s)}</span></div>`) : ""}
        ${criteria(d.dimensions)}${criteria(d.checks)}</div>`
        : `<div class="ev-note"><b>${count} 道${noun}</b><p>${agent ? "每个业务分支都要有通过条件、不通过条件和取证要求。" : "可按题集生成五档评分或二元标准。执行测评时使用五档评分。"}</p></div>`)
    );
  }
  function overview() {
    if (!result)
      return (
        title(
          "尚未执行",
          agent
            ? "验收材料可独立交付。接入 Agent 并完成验收后，可在这里查看逐轮证据。"
            : "确认题集、评分标准和候选模型后，可在这里查看同题对比与原始回答。",
          link("示例回放", "replay"),
        ) +
        `<div class="ev-note"><b>执行范围</b><p>${count} 题 × ${d.repeat} 次 × ${agent ? 1 : names.length} 个对象</p></div>
        <div class="ev-tools">${link("配置" + target, "evConnect")}${count ? link(agent ? "导出验收材料" : "导出比较方案", "evExport") : ""}</div>`
      );
    const { stats, rows, interrupted } = result;
    const planned = count * d.repeat;
    const complete = stats.every((s) => s.pass + s.fail === planned);
    const gap =
      stats.length === 2 ? Math.abs(stats[0].pass - stats[1].pass) : 0;
    const label = interrupted
      ? "批次中断"
      : result.offline
        ? "示例回放"
        : "历史实测";
    const headline = interrupted
      ? "已保留 " + rows.length + " 次结果"
      : agent
        ? stats[0].pass + stats[0].fail
          ? stats[0].pass + " 次通过验收"
          : "暂无已判定结果"
        : complete && stats.length === 2
          ? gap
            ? "两款模型相差 " + gap + (d.repeat > 1 ? " 次" : " 题")
            : "两款模型通过数相同"
          : stats.length + " 款模型对比";
    const current = rows.filter(
      (r) => r.i === ui.i && r.attempt === ui.attempt,
    );
    // Unjudged, missing and interrupted responses are not failures.
    const score = (s) => {
      const judged = s.pass + s.fail;
      const coverage =
        judged === planned
          ? ""
          : `<small>已判定 ${judged} / ${planned}</small>`;
      return `<span><strong>${judged ? s.pass + " / " + judged : "—"}</strong>通过</span>${coverage}`;
    };
    const inspect = link("逐题复核", "evReview");
    return (
      title(headline, view.judgment, `<span class="ev-tag">${label}</span>`) +
      `<div class="ev-stats">${list(
        stats,
        (s) => `<button data-do="evReview"><b>${h(s.name)}</b>
        ${score(s)}
        <small>${result.offline ? "示例回放，未测时延" : s.latency == null ? "暂无时延数据" : "平均 " + (s.latency / 1000).toFixed(2) + " 秒"}
          ${s.pending || s.error ? "　待核 " + s.pending + "　错误 " + s.error : ""}</small></button>`,
      )}</div>
      <div class="ev-question-title"><h3>${current.length ? qid(ui.i) + "　" + h(cases[ui.i].input.split("\n")[0]) : "执行记录"}</h3>${inspect}</div>
      ${list(
        current,
        (
          r,
        ) => `<button class="ev-note ev-reply ${r.red || r.status === "失败" ? "ev-fail" : r.status === "通过" ? "ev-pass" : ""}" data-do="evReview:${rows.indexOf(r)}">
        <b>${h(join(names[r.n], Number.isFinite(r.score) ? r.score + " 分" : "", r.red ? "红线" : view.verdict(r.status), r.reason))}</b>
        <span>${h(r.reply || r.error || "查看执行记录")}</span></button>`,
      )}`
    );
  }

  function footer() {
    if (pane === "flow")
      return actions(
        "核对后按当前流程出题。",
        !offline ? B("AI 拆解流程", "aiPlan") : goBank,
        skill ? "确认流程并生成题集" : "本地起草题集",
        "evUpdate",
      );
    if (pane === "manage")
      return actions(
        "导入题目会保留现有修改。",
        goBank,
        "查看" + tabs[1],
        "evTab:1",
      );
    if (pane === "connect")
      return actions(
        "执行前会再次确认调用范围。",
        goBank,
        d.resumeFrom ? "确认续跑条件" : "确认执行条件",
        "evStart",
      );
    if (pane === "review")
      return actions(
        "复核后更新统计。",
        B("返回" + tabs[2], "evTab:2"),
        "导出报告与证据",
        "evExport",
      );
    if (tab === 2) {
      if (!result) return actions("尚未执行。", goBank, startLabel, "evCheck");
      const costs = result.stats.every(
        (s) => s.cost != null && !result.offline,
      );
      return actions(
        costs
          ? result.stats.map(view.cost).join(" / ")
          : "未提供可比的费用数据。",
        goBank,
        "导出报告与证据",
        "evExport",
      );
    }
    if (tab === 1) {
      if (result)
        return actions(
          "本次执行采用的标准。",
          goBank,
          "查看" + tabs[2],
          "evTab:2",
        );
      if (pane === "rubric" && skill && (agent ? !d.checks.length : !d.mode))
        return actions(
          "生成的标准可在采纳前核对。",
          goBank,
          offline ? "设置工作台模型" : agent ? "生成二元标准" : "生成五档标准",
          offline ? "settings" : agent ? "rubric:binary" : "rubric:five",
        );
      if (skill && (agent ? !d.checks.length : !d.mode))
        return actions(
          "先核对题目，再制定标准。",
          goBank,
          "制定" + tabs[1],
          "evRubric",
        );
      return actions(
        agent ? "材料可在接入前交付。" : "候选共用评分标准。",
        goBank,
        agent
          ? "保存验收标准"
          : d.mode === "binary"
            ? "导出比较方案"
            : "核对并执行",
        agent ? "evDeliver" : d.mode === "binary" ? "evExport" : "evCheck",
      );
    }
    if (!count)
      return actions(
        "支持 JSON 或 TSV 题集。",
        B("查看" + tabs[1], "evTab:1"),
        updateName,
        updateAction,
      );
    if (agent)
      return actions(
        result ? "已记录本次验收结果。" : "材料可在接入前交付。",
        B("查看验收标准", "evTab:1"),
        "导出验收材料",
        "evExport",
      );
    return actions(
      status && !status.ready ? "请先补齐有效题。" : "各款使用同一题集。",
      B("导出题集", "dataset"),
      "查看评分标准",
      "evTab:1",
    );
  }

  const content = detail ?? [bank, standard, overview][tab]();
  return `<div class="workspace-split eval-workspace">${leftPane()}
    <section class="workspace-right">
      <nav class="pane-tabs" aria-label="测评内容">${list(
        tabs,
        (label, i) =>
          `<button data-do="evTab:${i}" ${tab === i ? 'class="active" aria-current="page"' : ""}>${label}</button>`,
      )}</nav>
      <div class="pane-scroll${detail ? " ev-detail" : ""}" data-scroll-key="ev-${pane}">
        ${content}
      </div>${footer()}
    </section></div>`;
}
