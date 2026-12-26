import { marked } from "marked";

const sections = [
  "角色与目标",
  "输入与澄清",
  "工作流程",
  "业务规则与边界",
  "工具调用与异常处理",
  "下游任务模板",
  "输出与完成条件",
  "执行示例",
];
const optional = new Set(["工具调用与异常处理", "下游任务模板"]);

// Validate only the outer document. A sample or downstream prompt may itself
// contain Markdown, JSON or headings inside quoted text and fenced blocks.
export function checkPromptOutput(answer) {
  const fail = (reason) => {
    throw Error("生成的系统指令" + reason + "。已保留原内容，请核对后重试。");
  };
  if (typeof answer !== "string" || !answer.trim()) fail("没有正文");
  const seen = new Map();
  let current, hanLimit;
  for (const block of marked.lexer(answer.trim())) {
    if (block.type === "space" || block.type === "hr") continue;
    // Only measure a whole reply with an explicit unit, never the input,
    // the surrounding instructions or a constraint on just one field.
    if (hanLimit !== undefined) {
      if (block.type !== "paragraph") fail("缺少限长示例的纯文本回复");
      const count = block.text.match(/\p{Script=Han}/gu)?.length ?? 0;
      if (count > hanLimit)
        fail(`的示例含 ${count} 个汉字，超过 ${hanLimit} 个汉字的上限`);
      hanLimit = undefined;
    } else if (current === "执行示例" && block.type === "paragraph") {
      const limit = block.text.match(
        /^\*\*预期回复（最多\s*(\d+)\s*个汉字）\*\*$/u,
      );
      if (limit) {
        hanLimit = Number(limit[1]);
        continue;
      }
    }
    if (block.type === "heading" && block.depth === 1) {
      const title = block.text.trim();
      if (!sections.includes(title)) fail("含未约定的一级标题");
      if (seen.has(title)) fail("重复了「" + title + "」");
      if (current && sections.indexOf(title) < sections.indexOf(current))
        fail("的「" + title + "」顺序有误");
      current = title;
      seen.set(title, false);
    } else if (!current) {
      fail("应从「角色与目标」开始");
    } else if (block.type !== "heading" && (block.text ?? block.raw).trim()) {
      seen.set(current, true);
    }
  }
  if (hanLimit !== undefined) fail("缺少限长示例的纯文本回复");
  for (const section of sections) {
    if (!seen.has(section) && !optional.has(section))
      fail("缺少「" + section + "」");
    if (seen.get(section) === false) fail("的「" + section + "」没有正文");
  }
  return answer;
}
