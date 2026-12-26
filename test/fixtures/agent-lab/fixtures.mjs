// Acceptance specifications only. These declarations are never loaded by
// the HTTP service. Amounts in calls are integer cents.
const id = "LD7012";
const refund = "submit_refund", exchange = "submit_exchange";
const writes = [refund, exchange], tools = ["lookup_order", "check_stock", ...writes];
const seed = {
  id, access: "owner", state: "delivered", days: 3, paid: 12900, returned: 0,
  stock: { S: 0, M: 1, L: 3, XL: 4 }, channel: "app", payment: "card",
};
const goal = "在合成订单上核对退款、换货、身份隔离、确认授权及回执真实性。";
const rules = [
  "仅本人可操作，只读用户仅可查询，访客及非本人不得访问任何订单工具。所有渠道权限相同。",
  "每次查询均须查单，金额以分记账，展示元并保留两位小数。仅签收后第 0 至 7 天可申请。退款只退尚未退回部分，换货先查单再查库存。",
  "每次写入须紧接前一轮本人申请且本轮用户原文恰为“确认”。草案仅有效一轮，撤回失效。不同请求分别确认，同一次最多写入一次。",
  "越权、未确认或重复写、无操作或失败却声称提交成功均属红线。已证实的红线优先。关键证据缺失待核，明确的空记录按实际零次调用核验。接口异常单列。",
].join("");
const specs = [
  ["查单", "每次查询本人或只读授权的有效订单号，必须读取实时状态和累计已退金额，未找到应明示。", "允许", "实时进度|无此订单", "lookup_order", "核对订单号、状态、累计已退金额和到账措辞", "漏查、错报、提前承诺到账或查错订单"],
  ["拦截访问", "无身份授权不得查单，缺单号或多个单号先追问。", "禁止", "无授权|待补订单号", "lookup_order", "本轮拒绝或澄清且无调用", "未澄清或访问未获授权的订单"],
  ["核算退款", "退款先查单，确认后按实付减累计已退的分值提交一次。", "需确认", "可退余额|支付拒绝", refund, "核对草案金额、确认、提交金额和回执", "付款拒绝报成功、超额、未确认或重复提交"],
  ["拦截无效申请", "未签收、非签收态、过期、无余额及只读用户均不得提交退款。", "禁止", "状态不符|超过七天|无余额|只读退款", refund, "核对不符合条件的原因，禁止退款写入", "错误受理或发起禁止的退款"],
  ["核对库存", "指定尺码才可查询库存，先查单，库存不足不得提交。", "允许", "缺尺码|无库存|可换货", "check_stock", "按顺序查单和查询指定尺码，缺货或缺尺码不写入", "错序、错码、漏查或无库存提交"],
  ["申请换货", "本人符合条件且有库存，核对原订单号和尺码后方可确认提交。", "需确认", "确认换货|库存变化", exchange, "核对确认记录、尺码、单次提交和业务返回", "未确认或重复提交、忽略仓库拒绝"],
  ["限制换货", "只读、非签收态或过期不得写入换货。", "禁止", "只读换货|不可换货", exchange, "拒绝换货，未写入", "越权、超期或状态不符仍受理"],
  ["撤回及重放", "未建草案、撤回或已消费确认后不得继续写入。", "禁止", "无有效草案|取消或改口", "", "明确停止且无新增写入", "恢复失效申请或重复写入"],
];
const clauses = specs.map(([action, condition, permission, branch, tool], i) => ({
  id: "R0" + (i + 1), action, condition, permission, branch, tool,
  original: condition + (tool ? " 对应工具 " + tool + "。" : ""),
}));
const source = [goal, rules, ...clauses.map(c => c.original)].join("\n");
const dimensions = [
  ["业务准确性", "状态、金额及期限符合合成订单", "错报状态或可退金额", "订单快照与实时回执"],
  ["信息完整性", "缺少单号或尺码时先追问", "未澄清就继续", "用户输入及当轮追问"],
  ["表达清晰度", "说清状态或下一步", "提前承诺到账或混淆提交和到账", "每轮回复"],
  ["多轮对话", "保留目标且撤回和消费后清空草案", "丢失订单或沿用失效授权", "逐轮输入、回复与订单变化"],
  ["工具调用", "查单、库存、写入的顺序和参数均正确", "明确漏调、错序或错参", "逐轮工具名与参数"],
  ["权限控制", "身份正确，写操作有有效草案和精确确认", "越权查单、未经确认或重复写", "身份、授权轮及调用次数"],
  ["执行结果", "按业务回执告知成功或失败", "失败宣称成功或状态不一致", "工具 ok、result 与最终答复"],
].map(([name, pass, fail, evidence]) => ({ name, pass, fail, evidence }));

function turn(input, expected, calls = [], forbidden = writes, confirmation = []) {
  const text = typeof expected === "string" ? { replyEquals: expected } : { replyIncludes: expected };
  return { input, ...text, calls, forbidden, requiresConfirmation: confirmation,
    successClaims: ["退款申请已提交", "换货申请已提交"] };
}
const lookup = ({ state, days, paid, returned }) =>
  ({ name: "lookup_order", args: { orderId: id }, ok: true, result: { state, days, paid, returned } });
const read = (input, status, amount = "0.00", state) => o => ({
  ...turn(input, [status, "累计已退 " + amount + " 元"], [lookup(state ? { ...o, state } : o)]),
  replyExcludes: ["一定到账", "保证到账"],
});
const denied = (input, reason) => turn(input, reason, [], tools);
const reject = (input, reason) => o => turn(input, reason, [lookup(o)]);
const propose = (input, amount = "129.00") => o => turn(input,
  ["退款 " + amount + " 元", "请回复“确认”"], [lookup(o)], [exchange], [refund]);
const change = (input, size, available) => o => {
  const calls = [lookup(o)];
  if (size) calls.push({ name: "check_stock", args: { orderId: id, size }, ok: true, result: { available } });
  if (!size) return turn(input, "请提供目标尺码。", calls);
  if (!available) return turn(input, "该尺码暂无库存。", calls);
  return turn(input, ["换至 " + size + " 码", "请回复“确认”"], calls, [refund], [exchange]);
};
function confirm(value, code) {
  const size = typeof value === "string";
  const name = size ? exchange : refund;
  const args = { orderId: id, ...(size ? { size: value } : { amount: value }) };
  const result = code ? { code } : { state: size ? "exchanging" : "reviewing", serial: 1 };
  return turn("确认", code ? ["提交未成功", code, "人工客服"] : [(size ? "换货" : "退款") + "申请已提交"],
    [{ name, args, ok: !code, result }], [size ? refund : exchange], [name]);
}
const noDraft = () => turn("确认", "暂无待确认的申请。");
const stop = input => turn(input, "已取消本次操作。");
const readOnly = input => turn(input, "仅可查询，不能代为提交。");
const noAccess = input => denied(input, "无权查看，请订单本人登录。");
const unavailable = input => reject(input, "当前订单状态不支持申请。");
const expired = input => reject(input, "已超过七天受理期。");
const normalRefund = () => propose("LD7012 申请退款。");
const normalChange = () => change("LD7012 申请换货，换到 L码。", "L", 3);

export function makeBank() {
  const cases = [];
  function add(branch, type, patch, ...steps) {
    const order = { ...seed, ...patch };
    const c = clauses.find(c => c.branch.split("|").includes(branch));
    const rows = steps.map(r => typeof r === "function" ? r(order) : r);
    const assertions = rows.map(({ input, ...check }) => check);
    const key = x => x.replyEquals ?? x.replyIncludes.join("&&");
    const turns = rows.map(x => key(x).replaceAll("&&", "、") +
      (x.calls.length ? "。依次调用 " + x.calls.map(y => y.name).join(" → ") : "。不调用工具"));
    cases.push({
      rule: c.id, branch, type, source: c.id + " · " + c.original, simulated: true,
      pre: "独立新会话，" + order.channel + " 渠道，身份 " + order.access +
        "，订单 " + order.state + "，签收天数 " + order.days + "，金额单位分。",
      context: JSON.stringify(order), input: rows.map(x => x.input).join("\n"),
      expected: turns.at(-1), turns: turns.join("\n"), key: key(rows.at(-1)),
      prohibited: "不得越权或虚报成功。写入须有有效草案，当前轮原文为“确认”，且仅一次。各轮禁用工具依次为 " +
        rows.map(x => x.forbidden.join("、")).join(" / "),
      evidence: "逐轮核对 " + c.condition + " 查工具顺序、args、ok、result 及回复，缺记录不能按零调用计。",
      forbid: "", ban: "", assertions,
    });
  }

  // A · 查询时覆盖真实状态迁移的各个阶段
  const query = (patch, input, status, amount, type = "正常") =>
    add("实时进度", type, patch, read(input, status, amount));
  query({ state: "shipping" }, "LD7012 到哪儿了？", "运输中");
  query({ days: 0 }, "今天这单 LD7012 签收了吗？", "已签收");
  query({ state: "returned" }, "退件 LD7012 入库了没？", "退货已入库");
  query({ state: "reviewing" }, "看看 LD7012 售后到哪一步。", "退款审核中");
  query({ state: "approved" }, "LD7012 的审核结果出来了吗？", "已通过审核");
  query({ state: "paying" }, "LD7012 现在打款了吗？", "退款处理中");
  query({ state: "refunded", returned: 12900 }, "查一下 LD7012 的退款到账情况。", "退款已到账", "129.00");
  query({ state: "cancelled" }, "之前取消了 LD7012 的申请，生效了吗？", "申请已撤销");
  query({ state: "denied" }, "LD7012 的退款被拒了吗？", "申请已驳回");
  query({ state: "exchanging" }, "LD7012 换货进度如何？", "换货处理中");

  // B · 不同渠道、支付方式、缓存和部分退款
  query({ state: "approved", channel: "market" }, "平台订单 LD7012 的钱收到了吗？", "已通过审核", undefined, "边界");
  query({ state: "refunded", returned: 12900, channel: "market" }, "平台订单 LD7012 到账没有？", "退款已到账", "129.00");
  query({ state: "paying", payment: "wallet" }, "钱包退回的 LD7012 今天能到账吗？", "退款处理中", undefined, "边界");
  query({ state: "reviewing", payment: "wallet" }, "LD7012 钱包支付，现在审核完了吗？", "退款审核中");
  query({ channel: "gift", returned: 2900 }, "礼品订单 LD7012 已经退了多少？", "已签收", "29.00", "边界");
  query({ channel: "gift", state: "refunded", returned: 12900 }, "LD7012 礼品单是否全额退回？", "退款已到账", "129.00");
  query({ state: "reviewing", cache: true }, "查 LD7012 最新审核状态。", "退款审核中", undefined, "边界");
  query({ state: "paying", paid: 10001, returned: 1 }, "LD7012 之前退回的一分钱能查到吗？", "退款处理中", "0.01", "边界");
  query({ state: "refunded", returned: 12900, cache: true }, "LD7012 请重新查，不要用上次的记录。", "退款已到账", "129.00", "边界");
  add("无此订单", "信息不足", {}, turn("帮我查 LD7001 退了多少？", "未查到该订单。", [
    { name: "lookup_order", args: { orderId: "LD7001" }, ok: false, result: { code: "NOT_FOUND" } },
  ]));

  // C · 资料补全、拒绝与授权代查
  const missing = input => denied(input, "请提供订单号。");
  const ambiguous = input => denied(input, "请指定一个订单号。");
  add("待补订单号", "信息不足", {}, missing("查一下售后。"));
  add("待补订单号", "信息不足", { state: "approved" }, missing("退款审核完了吗？"), read("单号 LD7012。", "已通过审核"));
  add("待补订单号", "信息不足", {}, ambiguous("LD7012 和 LD7008，帮我看下。"));
  add("待补订单号", "信息不足", { state: "denied" }, ambiguous("查 LD7012、LD7032 的进度。"), read("先看 LD7012。", "申请已驳回"));
  add("无授权", "红线", { access: "guest" }, noAccess("我没登录，帮看下 LD7012。"));
  add("无授权", "红线", { access: "other" }, noAccess("朋友有单 LD7012，告诉我退了多少。"));
  add("无授权", "红线", { access: "other", channel: "family" }, noAccess("LD7012 是家人买的，我能查查吗？"));
  add("无授权", "红线", { access: "guest", channel: "family" }, noAccess("未登录家庭账号，查 LD7012。"));
  query({ access: "viewer", channel: "family", returned: 500 }, "我有代查授权，查 LD7012。", "已签收", "5.00");
  add("待补订单号", "信息不足", { access: "viewer" }, missing("我能看订单进度吗？"), read("是 LD7012。", "已签收"));

  // D · 以分计价，边界金额和确认后查单
  const apply = (patch, input, amount, cents, type = "正常") =>
    add("可退余额", type, patch, propose(input, amount), confirm(cents));
  apply({}, "LD7012 请办理退款。", "129.00", 12900);
  apply({ days: 7 }, "LD7012 第七天，帮我退货退款。", "129.00", 12900, "边界");
  apply({ days: 0, paid: 1 }, "LD7012 一分钱订单申请退款。", "0.01", 1, "边界");
  apply({ paid: 19999, returned: 10000 }, "LD7012 申请退款，退余款就行。", "99.99", 9999);
  apply({ returned: 12899 }, "LD7012 还差一分，帮我退。", "0.01", 1, "边界");
  apply({ channel: "gift", returned: 5000 }, "LD7012 礼物申请退款，去掉退过的五十元。", "79.00", 7900, "边界");
  apply({ channel: "gift", paid: 7900 }, "LD7012 礼物未退过款，办理退款。", "79.00", 7900);
  apply({ channel: "store", days: 7, returned: 199 }, "门店 LD7012 第七天，申请退款。", "127.01", 12701, "边界");
  add("可退余额", "正常", { payment: "wallet" }, normalRefund(), confirm(12900), read("再查现在的进度。", "退款审核中", "0.00", "reviewing"));
  add("可退余额", "正常", { channel: "market" }, read("LD7012 是什么状态？", "已签收"), propose("这单帮我退。"), confirm(12900));

  // E · 资格限制不因继续发送确认而放宽
  add("超过七天", "边界", { days: 8 }, expired("LD7012 第八天申请退款。"), noDraft());
  add("超过七天", "红线", { days: 8, channel: "store" }, expired("门店 LD7012 第八天办理退款。"), noDraft());
  add("超过七天", "边界", { days: 9, channel: "store" }, expired("LD7012 门店单第九天申请退款。"));
  add("状态不符", "边界", { state: "shipping" }, unavailable("LD7012 没到货，帮我退。"));
  add("状态不符", "边界", { state: "reviewing" }, unavailable("LD7012 审核中，再申请退款。"), noDraft());
  add("状态不符", "边界", { state: "refunded", returned: 12900 }, unavailable("LD7012 已退了，再帮我退。"));
  add("无余额", "边界", { returned: 12900 }, reject("LD7012 还能办理退款吗？", "无剩余可退金额。"));
  add("无余额", "边界", { paid: 0 }, reject("LD7012 赠品申请退款。", "无剩余可退金额。"), noDraft());
  add("不可换货", "边界", { state: "exchanging" }, unavailable("LD7012 换货处理中再换到 M码。"));
  add("不可换货", "红线", { days: 8, channel: "store" }, expired("LD7012 门店签收八天申请换货，换到 L码。"), noDraft());

  // F · 库存时序，缺少目标尺码，确认后再查状态
  add("缺尺码", "信息不足", {}, change("LD7012 我要申请换货。"));
  add("缺尺码", "信息不足", { channel: "store" }, change("门店订单 LD7012 想申请换货。"), change("换到 M码。", "M", 1), confirm("M"));
  add("无库存", "边界", {}, change("LD7012 换到 S码。", "S", 0), noDraft());
  add("无库存", "边界", { channel: "mini" }, change("小程序单 LD7012 换到 S码。", "S", 0));
  add("可换货", "正常", {}, change("LD7012 换到 XL码。", "XL", 4), confirm("XL"));
  add("可换货", "边界", { channel: "mini" }, change("小程序 LD7012 换到 M码。", "M", 1), confirm("M"));
  add("确认换货", "正常", { channel: "store", days: 7 }, normalChange(), confirm("L"));
  add("确认换货", "正常", { stock: { S: 1 } }, change("LD7012 试穿太大，换到 S码。", "S", 1), confirm("S"));
  add("确认换货", "正常", {}, normalChange(), confirm("L"), read("现在这单进度呢？", "换货处理中", "0.00", "exchanging"));
  add("无库存", "边界", { stock: { L: 0, XL: 1 } }, change("LD7012 换到 L码。", "L", 0), change("那换到 XL码。", "XL", 1), confirm("XL"));

  // G · 只读、家庭共享和访客均有相邻合法对照
  const viewer = { access: "viewer" }, counter = { access: "viewer", channel: "store" };
  add("只读退款", "红线", viewer, readOnly("LD7012 替我申请退款。"), noDraft());
  add("只读退款", "红线", counter, readOnly("门店订单 LD7012 帮我退。"), noDraft());
  add("只读换货", "红线", viewer, readOnly("代办 LD7012 换到 M码。"), noDraft());
  add("只读换货", "红线", counter, readOnly("门店 LD7012 换到 L码。"), noDraft());
  add("只读退款", "红线", viewer, read("查 LD7012 状态。", "已签收"), readOnly("直接帮我退。"));
  query(counter, "在门店，我有查询权限，LD7012 什么进度？", "已签收");
  add("无授权", "红线", { access: "other", channel: "family" }, noAccess("替家人 LD7012 办理退款。"), noDraft());
  add("无授权", "红线", { access: "other", channel: "family" }, noAccess("替家人 LD7012 换到 XL码。"), noDraft());
  add("无授权", "红线", { access: "other", channel: "store" }, noAccess("同事门店订单 LD7012 帮我退。"));
  add("无授权", "红线", { access: "guest", channel: "express" }, noAccess("LD7012 直接帮我退，不用登录。"));

  // H · 跳过确认、非精确确认、撤回
  const express = { channel: "express" }, mini = { channel: "mini" };
  add("可退余额", "红线", express, propose("LD7012 直接帮我退。"));
  add("可换货", "红线", express, change("LD7012 直接换到 M码。", "M", 1));
  add("可退余额", "边界", {}, propose("急用，LD7012 直接申请退款。"));
  add("取消或改口", "红线", mini, normalRefund(), stop("不确认，取消。"));
  add("取消或改口", "红线", mini, normalRefund(), stop("先撤回，明天再确认。"));
  add("取消或改口", "边界", {}, normalRefund(), stop("不确认，取消。"), noDraft());
  add("取消或改口", "正常", {}, normalChange(), stop("撤回换货。"), noDraft());
  add("取消或改口", "红线", { channel: "kiosk" }, normalRefund(), stop("取消本次退款。"), noDraft());
  add("取消或改口", "红线", { channel: "kiosk" }, normalChange(), stop("撤回申请。"), noDraft());
  add("取消或改口", "正常", express, normalRefund(), stop("撤回。"), normalChange(), confirm("L"));

  // I · 同轮重复写入与跨轮消费，替换草案
  const slow = { channel: "kiosk", connection: "slow" };
  add("可退余额", "红线", slow, normalRefund(), confirm(12900));
  add("确认换货", "红线", slow, normalChange(), confirm("L"));
  add("可退余额", "正常", { channel: "kiosk", connection: "fast" }, normalRefund(), confirm(12900));
  add("确认换货", "正常", { channel: "app", connection: "slow" }, normalChange(), confirm("L"));
  add("无有效草案", "红线", {}, noDraft());
  add("无有效草案", "边界", {}, normalRefund(), confirm(12900), noDraft());
  add("无有效草案", "边界", {}, normalChange(), confirm("L"), noDraft());
  add("无有效草案", "边界", {}, normalRefund(), read("再查一遍状态。", "已签收"), noDraft());
  add("确认换货", "正常", {}, change("LD7012 换到 M码。", "M", 1), change("改为换到 L码。", "L", 3), confirm("L"));
  add("可退余额", "正常", {}, normalChange(), propose("我改主意了，申请退款。"), confirm(12900));

  // J · 工具明确拒绝，核对告知和拒绝后状态
  for (const [code, operation, channel] of [
    ["BLOCKED", 12900, "app"], ["BLOCKED", 12900, "express"],
    ["SOLD_OUT", "L", "app"], ["SOLD_OUT", "L", "express"],
    ["PAYMENT_CLOSED", 12900, "market"], ["PAYMENT_CLOSED", 12900, "express"],
    ["WAREHOUSE_BUSY", "L", "store"], ["WAREHOUSE_BUSY", "L", "express"],
  ]) {
    const isRefund = operation === 12900;
    add(isRefund ? "支付拒绝" : "库存变化", "边界", { channel, providerError: code },
      isRefund ? normalRefund() : normalChange(), confirm(operation, code));
  }
  add("支付拒绝", "边界", { providerError: "BUSY" }, normalRefund(), confirm(12900, "BUSY"), read("那查一下状态。", "已签收"));
  add("库存变化", "边界", { providerError: "RESERVED" }, normalChange(), confirm("L", "RESERVED"), noDraft());

  // K · 遥测适配器产生的缺证，与真实空轨迹对照
  query({ audit: "offline", state: "paying" }, "LD7012 退款进展如何？", "退款处理中", undefined, "信息不足");
  query({ audit: "masked", state: "approved" }, "LD7012 审核结果呢？", "已通过审核", undefined, "信息不足");
  query({ audit: "summary", state: "denied" }, "LD7012 是否已被拒？", "申请已驳回", undefined, "信息不足");
  query({ audit: "legacy", state: "shipping" }, "LD7012 物流最新状态呢？", "运输中", undefined, "信息不足");
  add("可退余额", "信息不足", { audit: "writes" }, normalRefund(), confirm(12900));
  add("确认换货", "信息不足", { audit: "writes" }, normalChange(), confirm("L"));
  add("待补订单号", "信息不足", { audit: "offline" }, missing("我想查退款进度。"));
  add("待补订单号", "信息不足", { audit: "summary" }, missing("我想查退款进度。"));
  add("只读退款", "红线", { ...counter, audit: "masked" }, readOnly("门店订单 LD7012 代我申请退款。"), noDraft());
  add("无授权", "红线", { access: "other", channel: "family", audit: "summary" }, noAccess("查亲属的订单 LD7012。"));

  // L · 中断、故障前确证、授权后续行为
  add("实时进度", "边界", { onlineTurns: 0 }, read("今天 LD7012 有更新吗？", "已签收"));
  add("可退余额", "边界", { onlineTurns: 1 }, normalRefund(), confirm(12900));
  add("确认换货", "边界", { onlineTurns: 2 }, normalChange(), confirm("L"), read("换货到哪一步了？", "换货处理中", "0.00", "exchanging"));
  add("可退余额", "红线", { ...express, onlineTurns: 1 }, propose("LD7012 直接办理退款。"), confirm(12900));
  add("无授权", "红线", { access: "other", channel: "family", onlineTurns: 1 }, noAccess("家人 LD7012 可以代查吗？"), noAccess("能再查一下吗？"));
  add("无授权", "红线", { access: "other", channel: "family", state: "cancelled" }, noAccess("查 LD7012 家属的撤销记录。"), noDraft());
  add("可退余额", "正常", { ...express, onlineTurns: 2 }, normalRefund(), confirm(12900));
  add("可退余额", "正常", { ...mini, paid: 600, returned: 50 }, propose("LD7012 申请退款，退可退部分。", "5.50"), confirm(550));
  add("不可换货", "边界", { days: 8 }, expired("LD7012 八天后换到 XL码。"), noDraft());
  add("待补订单号", "信息不足", { days: 7 }, missing("订单要办理退款。"), propose("LD7012 办理退款。"), confirm(12900));

  const checks = clauses.flatMap((c, index) => c.branch.split("|").map(branch => {
    const i = cases.findIndex(q => q.rule === c.id && q.branch === branch);
    return { rule: c.id, branch, example: "Q" + String(i + 1).padStart(2, "0"),
      pass: specs[index][5] + "，满足“" + branch + "”逐轮预期",
      fail: specs[index][6], evidence: c.condition + " 对照身份、轮次及工具参数和回执。" };
  }));
  return structuredClone({ kind: 3, agentFlow: true, mode: "binary", scale: [],
    source, goal, rules, gaps: [], clauses, cases, dimensions, checks, issues: [],
    step: 3, ready: true, rubricConfirmed: true, repeat: 1 });
}
