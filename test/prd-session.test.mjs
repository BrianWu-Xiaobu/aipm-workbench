import { test } from "node:test";
import assert from "node:assert/strict";
import {
  intake,
  answer,
  counts,
  current,
  generate,
  review,
  writeInput,
} from "../public/prd.js";

const simple =
  "目标：缩短交接时间。用户：店长。流程：上传班表 → 检查缺项 → 导出清单。资料：本班记录。权限：只读。异常：缺项时阻止导出。验收：指出漏项的行号。";
const d0 = { kind: 1, idea: "支持售后退款" };
const open = async (idea, ask) => {
  const d = { kind: 1, idea };
  d.prd = await intake(d, ask);
  return d;
};
const finish = (s) => {
  for (const q of s.questions) if (!s.answers[q.id]) answer(s, q.id, "skip");
};
const facts = {
  goal: "检查报销单",
  users: "财务",
  core_loop: "填写金额 → 校验预算 → 提交",
  deliverable: "检查结果",
  constraints: "预算表",
  boundaries: "仅申请人提交",
};
const card = {
  id: "over_limit",
  focus: "exceptions",
  label: "超预算处理",
  scene: "报销单超过预算",
  text: "何时拦截？",
  options: ["提交前拦截并提示差额", "提交后退回", "转人工审批"],
  recommended: 0,
  reason: "前置校验能减少退单",
  impact: "影响提交状态和提示",
  blocking: false,
};
const remote = async () => ({ title: "费用校验", facts, questions: [card] });
test("T28 材料齐全时核对不写作，短角色、元数据和已知验收可复用", async () => {
  for (const idea of [
    simple,
    "# 旧需求\n版本：V3\n" + simple,
    "## 目标\n缩短交接时间\n## 用户\n店长\n" +
      simple.slice(simple.indexOf("流程")),
  ]) {
    const d = await open(idea);
    assert.equal(counts(d.prd).total, 0);
    assert.equal(d.prd.facts.users, "店长");
    assert.equal(d.body, undefined);
    const body = await generate(d);
    assert.match(body, /指出漏项的行号/);
    assert.doesNotMatch(body, /待决事项|原始需求|AI 推荐/);
    if (idea.includes("V3")) assert.match(body, /V3/);
  }
});
test("T29 缺口只出现一次，三选一有唯一依据，短答、清空及跳过分开统计", async () => {
  const d = await open(d0.idea),
    s = d.prd;
  assert.equal(counts(s).remaining, s.questions.length);
  assert.ok(s.questions.length > 1);
  await assert.rejects(generate(d), /作答/);
  for (const q of s.questions) {
    assert.equal(s.answers[q.id], undefined);
    assert.equal(new Set(q.options).size, 3);
    assert.ok(q.options[q.recommended] && q.reason);
  }
  answer(s, "users", "choice", s.questions[0].options[1]);
  answer(s, "users", "custom", "  ");
  assert.equal(counts(s).confirmed, 0);
  answer(s, "users", "custom", "我");
  answer(s, "core_loop", "custom", "单号 → 查询 → 返回状态");
  finish(s);
  assert.equal(review(d).facts.users, "我");
  assert.equal(counts(s).confirmed, 2);
  assert.equal(counts(s).skipped, s.questions.length - 2);
  assert.equal(await intake(d), s);
  assert.match(await generate(d), /待决，暂不可执行/);
  assert.doesNotMatch(
    JSON.stringify(writeInput(d)),
    /转人工对账|有权人员线下办理|AI 推荐/,
  );
});
test("材料中表示未知的字段直接保留待决，补充材料只沿用同一决策的有效回答", async () => {
  const d = await open("帮手。用户：待定。");
  assert.ok(!d.prd.questions.some((q) => q.focus === "users"));
  assert.ok(review(d).pending.some((q) => q.focus === "users"));
  answer(d.prd, "boundaries", "custom", "只读");
  d.idea += "\n验收：能对照原文核实。";
  assert.equal(current(d), false);
  await assert.rejects(generate(d), /原始材料/);
  d.prd = await intake(d);
  assert.equal(review(d).facts.boundaries, "只读");
  d.idea = "另一项独立任务";
  d.prd = await intake(d);
  assert.equal(counts(d.prd).confirmed, 0);
});
test("模型重复选项不进入 UI，已知短答不追问，附加题缺理由则拒收", async () => {
  const d = await open("合成需求", async () => ({
    title: "原文检查",
    facts: { ...facts, boundaries: "" },
    questions: [
      { ...card, id: "users", focus: "users" },
      {
        ...card,
        id: "boundaries",
        focus: "boundaries",
        options: ["A. 只读。", "B. 仅 读", "允许写入"],
      },
    ],
  }));
  assert.deepEqual(
    d.prd.questions.map((q) => q.id),
    ["boundaries"],
  );
  assert.notDeepEqual(d.prd.questions[0].options, card.options);
  assert.match(d.prd.questions[0].text, /做到哪一步/);
  await assert.rejects(
    open("合成材料", async () => ({
      title: "检查",
      facts,
      questions: [{ ...card, reason: "" }],
    })),
    /不完整/,
  );
  await assert.rejects(
    open("合成材料", async () => ({
      title: "检查",
      facts: { ...facts, goal: "已实测提升90%" },
      questions: [],
    })),
    /不符/,
  );
});
test("T30 核对改答只发送最终值，拒绝原始实录和过期返回，允许重试", async () => {
  const d = await open("财务核验预算", remote);
  answer(d.prd, "over_limit", "choice", card.options[1]);
  answer(d.prd, "over_limit", "custom", "提交前拦截并提示超出金额");
  const input = writeInput(d);
  assert.match(JSON.stringify(input), /拦截并提示超出金额/);
  assert.doesNotMatch(
    JSON.stringify(input),
    /退回|前置校验能减少|options|推荐|审批/,
  );
  const body = await generate(d);
  assert.match(body, /提交前拦截并提示超出金额/);
  assert.doesNotMatch(body, /退回/);
  await assert.rejects(
    generate(d, async (task, payload) => {
      assert.equal(task, "prdWrite");
      assert.deepEqual(payload, input);
      return {
        version: payload.version,
        body: body + "\n## 访谈实录\n助手：要什么？",
      };
    }),
    /自检/,
  );
  await assert.rejects(
    generate(d, async () => {
      answer(d.prd, "over_limit", "custom", "只保存草稿");
      return { version: input.version, body };
    }),
    /过期/,
  );
  assert.match(await generate(d), /只保存草稿/);
});
test("版本依用途和风险，回改和手选不再触发访谈，跨版编号一致", async () => {
  const d = await open(simple + "用途：仅决定是否试点。");
  assert.equal(review(d).version, "compact");
  assert.match(review(d).reason, /试点/);
  d.prd.facts.purpose = "交给研发验收";
  assert.equal(review(d).version, "standard");
  const ids = review(d).requirementIds;
  d.prdVersion = "compact";
  assert.equal(review(d).version, "compact");
  assert.equal(review(d).recommended, "standard");
  assert.deepEqual(review(d).requirementIds, ids);
  const high = await open("让助手直接代客户退款");
  assert.match(review(high).reason, /资金写入/);
  assert.match(
    high.prd.questions.map((x) => x.text).join(""),
    /批准.*避免重复/,
  );
  high.prdVersion = "compact";
  finish(high.prd);
  assert.match(await generate(high), /暂不可执行/);
  const tiny = await open(
    simple +
      "历史记录为跨部门系统升级。".repeat(100) +
      "本次只调整一个按钮文案，将「提交」改为「保存」。",
  );
  assert.equal(review(tiny).version, "compact");
  assert.doesNotMatch(await generate(tiny), /跨部门|检查缺项/);
});
test("原规则只禁止删除时仍要核对付款，明确撤销的旧步骤不能再进入流程", async () => {
  const material =
    "目标：查询账款。用户：出纳。流程：输入凭证→查询账款→自动付款。权限：禁止删除账单。异常：超时提示并停止。用途：研发评审。";
  const d = await open(material);
  finish(d.prd);
  assert.ok(
    review(d).pending.some((p) => p.blocking && p.label.includes("付款")),
  );
  assert.match(await generate(d), /待决，暂不可执行/);
  const next = await open(
    material + "最新决定已取消自动付款，只展示待付金额。",
  );
  assert.doesNotMatch(review(next).facts.core_loop, /自动付款/);
  assert.match(review(next).facts.deliverable, /待付金额/);
  const legacy = await open(
    simple +
      "\n## 6. 待确认问题与回答\n- 允许自动付款吗？\n - AI 推荐 允许自动付款",
  );
  assert.doesNotMatch(
    await generate(legacy),
    /自动付款|AI 推荐|待确认问题与回答/,
  );
});

test("部分确认保留待决，不把本地查看当成外发许可", async () => {
  const d = await open("做一个排班助手");
  answer(d.prd, "boundaries", "custom", "本地只读，外发权限待定");
  finish(d.prd);
  const r = review(d);
  assert.match(r.facts.boundaries, /本地只读/);
  assert.ok(r.pending.some((p) => p.label === "外发权限" && p.blocking));
  assert.match(await generate(d), /外发权限.*暂不可执行/);
});

test("同材料从本地切换至模型须再次确认，拒绝不会损失已答数据", async () => {
  const d = await open(d0.idea);
  answer(d.prd, "users", "custom", "客服");
  await assert.rejects(
    intake(d, async (task, data) => {
      assert.equal(task, "prdIntake");
      assert.deepEqual(Object.keys(data), ["schema", "material", "preference"]);
      throw Error("已取消");
    }),
    /取消/,
  );
  assert.equal(review(d).facts.users, "客服");
});

test("离线追问随实际风险变化，纯只读查询不按资金写入处理", async () => {
  const simpleQuery = await open(
    "给客服用，输入单号 → 查询退款进度 → 返回状态。只读，不代办。异常：查不到时提示。",
  );
  assert.equal(review(simpleQuery).recommended, "compact");
  assert.equal(counts(simpleQuery.prd).total, 0);
  const bulk = await open(
    "帮教务员批量生成核对清单，减少数据错误。用户上传原始材料后整理并输出清单。",
  );
  const ids = bulk.prd.questions.map((q) => q.id);
  assert.ok(ids.includes("resume") && ids.includes("evidence"));
  answer(bulk.prd, "evidence", "custom", "结果旁标出处");
  finish(bulk.prd);
  assert.match(await generate(bulk), /结果旁标出处/);
});
