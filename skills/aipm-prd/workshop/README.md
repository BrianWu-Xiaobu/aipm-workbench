来自 [hubooooooo/agent-workshop](https://github.com/hubooooooo/agent-workshop/tree/020c09bf0b8978f19477bb6647eb4cf44b99f8e8/blueprint)，MIT，版权见 LICENSE。三个 chat_*.md 取自 blueprint/knowledge/prompts，原文保留。public/workshop.js 移植 intake_agent.py 的覆盖判断、chat.py 的离线三轮和 workspace.py 的 PRD 章节。server.mjs 用 AIPM 的原有模型通道返回结构化结果，前端执行覆盖检查和文档组装。每轮一次确认、一次请求，不运行 Python 代码生成或部署流水线。

## PRD 第二版

上段记录初版移植。原始提示词与 MIT 许可保留，用作来源和旧流程兼容。当前 PRD 专用入口是 public/prd.js、prd-intake.js、prd-view.js 和 prd-delivery.js。沿用 intake_agent.py 的六维事实与关键缺口判断，使用 chat.py 的跳过、选项解析和按有效回答重建状态，按 workspace.py 和 prd_fill.py 的原则隔离历史、保护手改、保留失败前版本。AIPM 用一轮清单替代固定轮次，短答按内容判定。访谈实录和旧稿留在本地。选择模型并同意本次发送后，访谈只发原始材料和版本偏好，写作发送原始材料及最新核对结果，不拼接旧工作区章节。System Prompt 继续用原有入口。

任务输入输出见上一级 SKILL.md。现有 /ai 调用保留服务选择与本次材料确认。接入 Codex App Server 时，Node 仅把对应任务、明确提供的 Skill 及本次批准的 JSON 传给独立任务，不发送历史草稿、其他项目、密钥或目录授权。按本次请求关联完成事件，仅在完整结果匹配当前材料、回答、版本且校验通过后应用。取消及过期返回不应用，不自动改服务或重试。
