import test from "node:test";
import assert from "node:assert/strict";
import { checkPromptOutput } from "../skills/aipm-prompt/scripts/check-output.mjs";

const core = [
  "# 角色与目标\n你为编辑整理作者发来的校对意见。",
  "# 输入与澄清\n缺少稿件时请求原文。",
  "# 工作流程\n核对引文，按出现顺序整理。",
  "# 业务规则与边界\n不得改写引文。",
  "# 输出与完成条件\n只返回待校对句子。",
  "# 执行示例\n## 缺稿\n用户只说校对时，回复「请提供原文。」",
];
const tool = "# 工具调用与异常处理\n按需只读查词，无结果则停止。";
const downstream = "# 下游任务模板\n> 核对「{{句子}}」中的错别字。";
const join = (sections) => sections.join("\n\n");

test("仅计算明确限长的示例回复，保留汉字以外的数字和标点", () => {
  const sample = join(core) + "\n\n**预期回复（最多 4 个汉字）**\n\n";
  const atLimit = sample + "西湖，3人到。";
  assert.equal(checkPromptOutput(atLimit), atLimit);
  assert.throws(
    () => checkPromptOutput(sample + "西湖，3人到场。"),
    /5 个汉字.*4 个汉字/,
  );
  assert.throws(() => checkPromptOutput(sample), /缺少限长示例/);
  assert.throws(
    () => checkPromptOutput(sample + "## 下个场景"),
    /缺少限长示例/,
  );
  const unrestricted = atLimit + "\n\n**预期回复**\n\n请粘贴原始材料。";
  assert.equal(checkPromptOutput(unrestricted), unrestricted);
});

test("两节按需独立出现，保留正文、引文和示例中的 Markdown", () => {
  for (const extra of [[], [tool], [downstream], [tool, downstream]]) {
    const text =
      join(core.toSpliced(4, 0, ...extra)) +
      "\n\n> # 原文标题\n\n```markdown\n# 工作流程\n```";
    assert.equal(checkPromptOutput(text), text);
  }
});

test("无关长文本、代码围栏包裹的全文、前言和残缺稿均不能作为生成结果", () => {
  for (const answer of [
    null,
    {},
    "",
    "无关文字".repeat(12),
    "```markdown\n" + join(core) + "\n```",
    "下面是生成结果。\n" + join(core),
    join(core.slice(0, -1)) + "\n\n```\n# 执行示例\n```",
    ...core.map((_, i) => join(core.toSpliced(i, 1))),
  ])
    assert.throws(() => checkPromptOutput(answer), /保留原内容/);
});

test("拦截空节、乱序、重复或额外标题，错误定位到相应章节", () => {
  assert.throws(
    () => checkPromptOutput(join(core.toSpliced(4, 0, tool, tool))),
    /重复.*工具/,
  );
  assert.throws(
    () => checkPromptOutput(join(core.toSpliced(4, 0, downstream, tool))),
    /顺序/,
  );
  assert.throws(
    () => checkPromptOutput(join(core.toSpliced(4, 0, "# 下游任务模板"))),
    /下游任务模板.*没有正文/,
  );
  assert.throws(
    () => checkPromptOutput(join(core.toSpliced(5, 1, "# 执行示例\n## 例子"))),
    /执行示例.*没有正文/,
  );
  assert.throws(
    () => checkPromptOutput(join([...core, "# 总结\n结束。"])),
    /未约定/,
  );
});
