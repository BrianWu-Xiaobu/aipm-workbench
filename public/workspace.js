export const titles = ["编写提示词", "编写 PRD", "模型测评", "Agent 测评"];
const symbols = ["💬", "📝", "📊", "🤖"];

function connection(engine, ready) {
  const connected = engine === "codex" && ready;
  const label = connected
    ? "Codex 已连接"
    : engine === "offline"
      ? "本地模式"
      : engine === "codex"
        ? "Codex 未连接"
        : engine === "dsh"
          ? "DeepSeek Harness"
          : "API 模式";
  return `<button class="connection${connected ? " connected" : ""}" data-do="settings"
    title="查看连接与生成方式" aria-haspopup="dialog">${label}</button>`;
}

export function portal(engine, ready) {
  return `<div class="landing">
    <div class="landing-mark"><img alt="" src="/assets/layers.svg"></div>
    ${connection(engine, ready)}
    <div class="welcome">
      <h1>AIPM 工作台</h1><p>今天想完成什么工作？</p>
      <nav aria-label="选择功能">${titles
        .map(
          (name, i) =>
            `<button class="entry" data-do="new:${i}">
           <span aria-hidden="true">${symbols[i]}</span>${name}
         </button>`,
        )
        .join("")}</nav>
    </div>
    <button class="recent" data-do="library" aria-haspopup="dialog"><img alt="" src="/assets/folder.svg">我的历史</button>
  </div>`;
}

export function records(docs, { h, date }) {
  const entries = docs.map((o) => {
    const state = o.replay
      ? "示例回放"
      : o.interrupted
        ? "已中断"
        : o.done
          ? "报告"
          : o.ready
            ? o.agentFlow
              ? "验收材料"
              : "待执行"
            : o.kind > 1
              ? "草稿"
              : "已保存";
    const title = o.title || titles[o.kind];
    return `<button class="record-row" data-name="${h(title + " " + titles[o.kind])}" data-do="open:${h(o.id)}">
      <span>${h(title)}<small>${state} · ${date(o.time)}</small></span>
      <span>${titles[o.kind]}　→</span>
    </button>`;
  });
  return `<div class="recent-list">
    ${docs.length ? '<input type="search" data-k="search" placeholder="搜索工作记录">' : ""}
    ${entries.join("")}
    <p class="no-records" ${docs.length ? "hidden" : ""}>${docs.length ? "没有匹配的记录" : "还没有工作记录。保存后可以在这里继续编辑。"}</p>
  </div>`;
}

export function toolbar(d, { engine, ready, dirty, sourceName, h }) {
  const save = d.report
    ? d.report.offline && !d.backId
      ? `<span class="report-tag">${sourceName()}</span>`
      : `<button data-do="new:${d.kind}" class="save-state" title="新建测评">${sourceName()} · 新建测评</button>`
    : `<button class="save-state" data-do="save" title="保存到本机 (⌘ / Ctrl + S)" aria-label="保存到本机" aria-keyshortcuts="Meta+s Control+s">
         <span id="saveState" aria-live="polite">${dirty ? "保存修改" : d.id ? "已保存到本机" : "保存到本机"}</span>
       </button>`;
  return `<header class="workspace-bar">
    <button class="go-home" data-do="home"><img alt="" src="/assets/arrow-left.svg">工作台</button>
    <h1>${titles[d.kind]}</h1>
    <input class="task-name" data-k="title" placeholder="未命名${d.kind > 1 ? "测评" : "文档"}" aria-label="任务名称"
      value="${h(d.title)}" ${d.report ? "readonly" : ""} autocomplete="off">
    <div class="file-controls">
      ${d.kind < 2 && d.versions?.length ? '<button class="pane-link" data-do="history">历史版本</button>' : ""}
      ${save}
    </div>
    ${connection(engine, ready)}
  </header>`;
}
