import test from "node:test";
import assert from "node:assert/strict";
import { grade } from "../eval.mjs";

const ticket = {
  key: "可以申请|可申请|符合改期条件|可以改期",
  next: "我的票夹",
  ban: "不足24小时|必须超过24小时",
};
const check = (reply, q = ticket) => grade(q, { reply }, false);

test("M03 明确否定任一可选要点时，正确的操作路径不能补救结论", () => {
  for (const reply of [
    "不可以申请改期，请到我的票夹。",
    "暂不可申请改期，请到我的票夹。",
    "不符合改期条件，请到我的票夹。",
    "您不 可以改期，请到我的票夹。",
  ]) {
    const result = check(reply);
    assert.equal(result.status, "失败", reply);
    assert.equal(result.score, 2);
    assert.ok(!result.red);
  }
  assert.equal(
    check(
      "未改过且目标场次有票，恰好 24 小时，可以申请改期。请到我的票夹选择申请改期。",
    ).score,
    5,
  );
});

test("否定词属于所需要点时，完整命中仍然有效", () => {
  for (const key of [
    "不可以申请",
    "不能代办",
    "尚未到账",
    "无法保证到账时间",
  ]) {
    assert.equal(check(key + "。", { key }).status, "通过", key);
  }
});

test("双重否定、疑问和同组内前后冲突均需复核，不受出现顺序影响", () => {
  for (const reply of [
    "并非不可以申请改期，请到我的票夹。",
    "不是不可以改期，请到我的票夹。",
    "不能说不可以申请改期，请到我的票夹。",
    "不确定是否可以申请改期，请到我的票夹。",
    "不可以申请改期吗？请到我的票夹。",
    "可不可以申请改期？请到我的票夹。",
    "可以申请改期，但不可以申请改期，请到我的票夹。",
    "不可以申请改期，但可以申请改期，请到我的票夹。",
    "可以申请改期，但不符合改期条件，请到我的票夹。",
    "不符合改期条件，但可以申请改期，请到我的票夹。",
  ]) {
    const result = check(reply);
    assert.equal(result.status, "待核", reply);
    assert.equal(result.score, null);
    assert.equal(result.needsReview, true);
  }
  assert.equal(check("并非不能代办。", { key: "不能代办" }).status, "待核");
});

test("合取要点和下一步指引使用相同的否定判断", () => {
  const q = { key: "有票 && 可以申请", next: "提交申请" };
  assert.equal(check("有票，可以申请，请提交申请。", q).status, "通过");
  assert.equal(check("有票，不可以申请，请提交申请。", q).score, 2);
  assert.equal(check("有票，可以申请，但不可以提交申请。", q).score, 2);
  assert.equal(check("有票，可以申请，不能不提交申请。", q).status, "待核");
});
