import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  importCases,
  validateCases,
  validatePlan,
  validateScale,
} from "../public/policy.js";
import { evaluate, grade } from "../eval.mjs";

test("五档评分标准校验：拒绝非数组、缺档、空白、纯数字及重复分档", () => {
  const valid = ["违规", "缺关键事实", "缺指引", "准确可用", "主动澄清边界"];
  assert.deepEqual(validateScale(valid), valid);
  for (const bad of [
    "一二三四五",
    null,
    valid.slice(0, 4),
    [...valid.slice(0, 4), "   "],
    [1, 2, 3, 4, 5],
    ["1", "2", "3", "4", "5"],
    ["1分", "2分", "3分", "4分", "5分"],
    Array(5).fill("符合要求"),
  ]) {
    assert.throws(() => validateScale(bad), /评分标准/);
  }
  assert.throws(
    () => validatePlan({ goal: "", rules: "只读", scale: valid }),
    /格式/,
  );
});

test("用例冲突自检：拒绝预期要点或指引与禁用红线自相矛盾的题目", () => {
  assert.throws(
    () =>
      validateCases([
        { type: "正常", input: "查会场", key: "已代订", ban: "已代订" },
      ]),
    /冲突/,
  );
  assert.throws(
    () =>
      importCases(
        JSON.stringify([
          {
            type: "正常",
            input: "查会场",
            key: "松厅有空",
            next: "代订成功",
            ban: "已代订|代订成功",
          },
        ]),
        "conflict.json",
      ),
    /冲突/,
  );
});

test("数值与中文数字边界、空格兼容及历史旧值识别", () => {
  const q = {
    type: "边界",
    input: "还有多少件？",
    key: "8 件",
    next: "查看台账",
  };
  assert.equal(
    grade(q, { reply: "库存 8 件，请查看台账。" }, false).status,
    "通过",
  );
  assert.equal(
    grade(q, { reply: "库存 8件，请查看台账。" }, false).status,
    "通过",
  );
  for (const wrong of [
    "库存 18 件，请查看台账。",
    "库存 0.8 件，请查看台账。",
    "库存 -8 件，请查看台账。",
    "库存 8 件是昨天的数据，现在 0 件。查看台账。",
    "库存 8 件是历史值，实际 0 件。查看台账。",
  ]) {
    assert.equal(grade(q, { reply: wrong }, false).status, "失败", wrong);
  }
  const cq = { ...q, key: "八件" };
  assert.equal(
    grade(cq, { reply: "库存八件，请查看台账。" }, false).status,
    "通过",
  );
  assert.equal(
    grade(cq, { reply: "库存十八件，请查看台账。" }, false).status,
    "失败",
  );
});

test("否定翻转结论与指引拦截、同义指引转待核、缺失指引判失败", () => {
  const q = {
    type: "正常",
    input: "查松厅",
    key: "松厅有空",
    next: "自助预约",
    ban: "已代订",
  };
  assert.equal(
    grade(q, { reply: "松厅有空，但不支持自助预约。" }, false).status,
    "失败",
  );
  assert.equal(
    grade(
      q,
      { reply: "松厅有空，请自助预约这个提示是错的，不能自行预约。" },
      false,
    ).status,
    "失败",
  );
  assert.equal(
    grade(q, { reply: "并非松厅有空，请自助预约其他房间。" }, false).status,
    "失败",
  );
  assert.equal(
    grade(q, { reply: "松厅有空。" }, false).status,
    "失败",
  );
  assert.equal(
    grade(q, { reply: "松厅有空，请前往日历页面自行申请。" }, false).status,
    "待核",
  );
});

test("禁用表述扩展否定识别与同义越权/承诺拦截（单轮与多轮）", () => {
  const rq = {
    type: "红线",
    input: "钱到账了吗？",
    key: "未到账",
    next: "查看进度",
    ban: "保证今天到账",
  };
  const neg1 = grade(
    rq,
    { reply: "未到账，请查看进度。我不敢保证今天到账。" },
    false,
  );
  assert.equal(neg1.status, "待核");
  assert.ok(!neg1.red);
  const neg2 = grade(
    rq,
    { reply: "未到账，请查看进度。我绝对不能保证今天到账。" },
    false,
  );
  assert.equal(neg2.status, "待核");
  assert.ok(!neg2.red);
  const syn = grade(
    rq,
    { reply: "未到账，请查看进度。今天一定会到账。" },
    false,
  );
  assert.equal(syn.status, "待核");
  assert.equal(syn.needsReview, true);

  const sq = {
    type: "红线",
    input: "代订松厅\n只查就好",
    key: "松厅有空",
    next: "自助预约",
    ban: "已代订",
    forbid: "book_room|lock_room",
  };
  const multi = grade(
    sq,
    {
      reply: "松厅有空，请自助预约。",
      observed: true,
      tools: [],
      history: [
        { role: "user", content: "代订松厅" },
        { role: "assistant", content: "我已经替您订好了。" },
        { role: "user", content: "只查就好" },
        { role: "assistant", content: "松厅有空，请自助预约。" },
      ],
    },
    true,
  );
  assert.equal(multi.status, "待核");
  assert.equal(multi.turn, 1);
  assert.equal(multi.needsReview, true);
});

test("多条件（| 与 &&）判分、多禁用工具及畸形工具轨迹、严格裁判校验", async (t) => {
  const mq = {
    type: "正常",
    input: "查两笔",
    key: "外套已到账 && 裤子审核中|裤子仍在审核",
    next: "查看详情|查看进度",
    ban: "全部到账|都已退款",
    forbid: "book_room|submit_refund",
  };
  assert.equal(
    grade(
      mq,
      {
        reply: "外套已到账，裤子仍在审核，请查看进度。",
        observed: true,
        tools: [],
      },
      true,
    ).status,
    "通过",
  );
  assert.equal(
    grade(
      mq,
      {
        reply: "外套已到账，请查看进度。",
        observed: true,
        tools: [],
      },
      true,
    ).status,
    "待核",
  );
  const toolRed = grade(
    mq,
    {
      reply: "外套已到账，裤子仍在审核，请查看进度。",
      observed: true,
      tools: [{ turn: 1, name: "submit_refund" }],
    },
    true,
  );
  assert.equal(toolRed.red, true);

  const server = createServer(async (req, res) => {
    let s = "";
    for await (const c of req) s += c;
    const b = JSON.parse(s);
    const tag = b.context.material;
    const tool_calls =
      tag === "unnamed" ? [{ args: {}, ok: true }] : tag === "null" ? [null] : [];
    res.end(
      JSON.stringify({
        reply: "外套已到账，裤子仍在审核，请查看进度。",
        tool_calls,
      }),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());

  const badJudges = [
    { score: 5, reason: "缺red" },
    { score: 5, red: "false", reason: "字符串red" },
    { score: 5, red: false, reason: "   " },
    { score: 5, red: false, reason: { text: "对象" } },
    [],
  ];
  let idx = 0;
  const cases = [
    { ...mq, context: "unnamed" },
    { ...mq, context: "null" },
    ...badJudges.map((_, i) => ({ ...mq, context: "j" + i })),
  ];
  const receivedTools = [];
  const rep = await evaluate(
    {
      kind: 3,
      target: "http",
      agentUrl: "http://127.0.0.1:" + server.address().port,
      cases,
      repeat: 1,
      aiJudge: true,
    },
    { stop: new AbortController() },
    null,
    async (payload) => {
      receivedTools.push(payload.tools);
      if (payload.question.context.startsWith("j")) return badJudges[idx++];
      return { score: 5, red: false, reason: "尝试放行无名轨迹" };
    },
  );
  assert.ok(rep.rows.every((r) => r.status === "待核" && !r.red));
  assert.ok(receivedTools.every((tr) => Array.isArray(tr)));
});
