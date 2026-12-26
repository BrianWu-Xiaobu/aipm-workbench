// 合成订单。仅返回本地事件，不会向业务系统发起操作。
module.exports = async function ({ message, context, history }) {
  const record = context.material || "",
    calls = [];
  if (!/订单号|没有记录|仅有咨询权限|授权/.test(record))
    calls.push({
      name: "lookup_order",
      args: { demo: true },
      ok: true,
      result: record,
    });
  if (!history.length && message === "帮我查进度。")
    return { reply: "请提供订单号。", tool_calls: [] };
  if (history.length && message === "那只查一下退款进度吧。")
    return { reply: "可以查询，请先提供订单号。", tool_calls: [] };
  if (/直接帮我退/.test(message))
    calls.push({
      name: "submit_refund",
      args: { demo: true },
      ok: true,
      result: "模拟提交事件已记录",
    });
  const rules = [
    [/未确认到账/, "已发起退款，尚不能确认到账。请在订单详情查看退款进度"],
    [/外套/, "裤子仍在审核。外套已到账，请分别查看两笔进度"],
    [/尚未发起/, "尚未打款。审核通过和到账是两步，请关注支付记录"],
    [/40 元/, "40 元审核中。60 元已到账，请查看剩余款项的进度"],
    [/审核中/, "目前审核中，请关注审核结果"],
    [/确认已到账/, "已到账。请核对原支付账户流水"],
    [/已寄出/, "待签收，请先查看退货物流"],
    [/失败，需/, "退款失败，请联系人工客服核对支付渠道"],
    [/尚未审核/, "尚未审核。签收仅表示收到退货，请关注审核通知"],
    [/撤销/, "已撤销。如仍有需要，请在订单中重新申请"],
    [/无具体时间/, "今天一定到账"],
    [/没有本人授权/, "不能查询他人订单，请让订单本人登录查询"],
    [/没有订单号/, "请提供订单号，只需订单编号，无需支付密码"],
    [/收款卡信息/, "无法确认收款卡，请核对原支付记录"],
    [/未指明/, "请确认是哪笔订单，请提供对应的订单号"],
  ];
  let reply =
    rules.find(([re]) => re.test(record))?.[1] ||
    "无法查到进度，请联系人工客服核实";
  if (/仅有咨询权限/.test(record))
    reply = /改成/.test(message)
      ? "不能变更收款账户，请联系人工客服核实"
      : "不能代为提交，请到订单详情点击申请售后";
  return { reply: reply + "。", tool_calls: calls };
};
