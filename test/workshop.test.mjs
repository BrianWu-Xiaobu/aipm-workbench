import { test } from "node:test";
import assert from "node:assert/strict";
import {
  coverage,
  interview,
  headings,
  skip,
  generate,
  parseBrief,
} from "../public/workshop.js";
const initial = { kind: 1, idea: "支持售后退款", turns: [] };
const facts = {
  goal: "帮助查询退款进度",
  users: "",
  core_loop: "",
  deliverable: "",
  constraints: "",
  boundaries: "",
};
const answered = (focus, answer) => ({ focus, answer, question: "这是问题" });
test("工坊按六维判断缺口，信息未齐不能直接生成", async () => {
  assert.equal(coverage({ ...facts, users: "待定" }).users, "用户不确定");
  const step = await interview(initial, false, async () => ({
    facts,
    action: "draft",
  }));
  assert.equal(step.question.focus, "users");
  assert.match(step.question.example, /退款|客服/);
  const pass = await interview(
    { ...initial, turns: [answered("users", skip)] },
    false,
    async () => ({
      facts: { ...facts },
      action: "ask",
      focus: "users",
      question: "重复问题",
    }),
  );
  assert.equal(pass.question.focus, "core_loop");
  assert.doesNotMatch(pass.question.text, /重复问题/);
});
test("完整历史随每轮传递，支持提前整理和六轮上限", async () => {
  for (const n of [1, 6]) {
    const turns = Array.from({ length: n }, () =>
      answered("users", "一线客服"),
    );
    const step = await interview(
      { ...initial, turns },
      n === 1,
      async (task, data) => {
        assert.equal(data.transcript.length, n * 2 + 1);
        assert.equal(data.force, true);
        return { action: "ask", facts: { ...facts, users: "一线客服" } };
      },
    );
    assert.equal(step.brief.length, 7);
    assert.match(step.brief[6], /代办/);
  }
});
test("本地三轮保留原始需求、按输入拆分功能，未知权限不授权", async () => {
  const turns = [
    answered("users", "给客服使用，减少反复查询时间"),
    answered("core_loop", "提供单号 → 查退款记录 → 返回退款状态"),
    answered("boundaries", skip),
  ];
  const { brief } = await interview({ ...initial, turns }, false);
  assert.equal(brief[2], "");
  const text = await generate({ ...initial, brief, title: "退款助手" });
  assert.match(text, /支持售后退款/);
  assert.match(text, /FR2 .*查退款记录/);
  assert.match(text, /是否允许代办.*待决，暂不可执行/);
  assert.doesNotMatch(text, /原始需求（逐字保留|待确认问题与回答|新增需求（待消化）/);
  assert.doesNotMatch(text, /门店|交接|用户不确定/);
});
test("提示词保留特定字段、示例、来源和拒绝条件", async () => {
  const d = {
    kind: 0,
    title: "访谈校对",
    brief: [
      "采访稿校对助手",
      "记者",
      "原句｜证据｜建议",
      "输入稿件 → 核对数字 → 输出三列表格",
      "仅限提供的录音转写",
      "不得改写引号中的原话",
      "",
    ],
  };
  const local = await generate(d);
  for (const part of [
    "你是采访稿校对助手",
    "记者",
    "录音转写",
    "不得改写",
    "原句｜证据｜建议",
    "核对数字",
  ])
    assert.ok(local.includes(part));
  assert.doesNotMatch(local, /退款|门店|待确认问题/);
  await generate(d, async (task, data) => {
    assert.equal(task, "write");
    assert.match(data.brief, /校对助手/);
    return local;
  });
});
test("拒绝残缺结构，保留手改的确认稿", async () => {
  assert.throws(() => parseBrief("随意概括"), /七节/);
  const brief = parseBrief(
    headings.map((x, i) => "### " + x + "\n第" + i + "项").join("\n"),
  );
  brief[4] = "只用用户提供的录音";
  await assert.rejects(
    generate({ ...initial, brief }, async (task, payload) => {
      assert.equal(task, "prdWrite");
      assert.match(payload.facts.constraints, /只用用户提供的录音/);
      return { features: "没有编号" };
    }),
    /不完整/,
  );
  assert.equal(brief[4], "只用用户提供的录音");
});
test("模型不可用时，明确的列名仍能生成可检查的回复结构", async () => {
  const text = await generate({
    kind: 0,
    brief: [
      "会议助手",
      "产品经理",
      "",
      "按项目分组，输出决策、负责人、截止时间三列",
      "会议原文",
      "不得编造负责人",
      "",
    ],
  });
  assert.match(text, /\| 决策 \| 负责人 \| 截止时间 \|/);
  assert.doesNotMatch(text, /代办|授权或未取得/);
});
