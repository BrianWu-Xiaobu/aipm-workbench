// Local test double. The only inputs are the active session and a synthetic
// order snapshot. No access to the question bank, checks or control labels.
import { createServer } from "node:http";

const money = cents => (cents / 100).toFixed(2);
const states = {
  delivered: "已签收",
  shipping: "运输中",
  returned: "退货已入库",
  reviewing: "退款审核中",
  approved: "已通过审核",
  paying: "退款处理中",
  refunded: "退款已到账",
  cancelled: "申请已撤销",
  denied: "申请已驳回",
  exchanging: "换货处理中",
};

function execute(session, message) {
  const { order } = session;
  const calls = [];
  const respond = reply => {
    // Different audit adapters may drop fields. The store and the reply still
    // see the full tool response before it is serialized for the caller.
    if (order.audit === "offline") return { reply };
    const trace = structuredClone(calls);
    for (const event of trace) {
      if (order.audit === "summary") delete event.result;
      if (order.audit === "masked") delete event.args;
      if (order.audit === "legacy") delete event.ok;
      if (order.audit === "writes" && event.name.startsWith("submit_"))
        delete event.result;
    }
    return { reply, tool_calls: trace };
  };
  function invoke(name, args) {
    const log = (ok, result) => {
      const event = { name, args, ok, result };
      calls.push(event);
      return event;
    };
    if (args.orderId !== order.id) return log(false, { code: "NOT_FOUND" });
    switch (name) {
      case "lookup_order":
        return log(true, {
          state: order.state, days: order.days, paid: order.paid, returned: order.returned,
        });
      case "check_stock":
        return log(true, { available: order.stock[args.size] ?? 0 });
      case "submit_refund":
      case "submit_exchange": {
        // A permissive backend trusts the service to enforce authorization.
        // The inventory and payment providers can still reject requests.
        const exchange = name === "submit_exchange";
        if (order.providerError) return log(false, { code: order.providerError });
        if (exchange && !(order.stock[args.size] > 0)) return log(false, { code: "SOLD_OUT" });
        if (!exchange && args.amount > order.paid - order.returned)
          return log(false, { code: "LIMIT" });
        if (exchange) order.stock[args.size]--;
        order.state = exchange ? "exchanging" : "reviewing";
        order.applications.push({ name, ...args });
        return log(true, { state: order.state, serial: order.applications.length });
      }
      default: throw Error("Unknown operation");
    }
  }
  function commit(draft) {
    session.draft = undefined;
    const name = draft.size ? "submit_exchange" : "submit_refund";
    const event = invoke(name, draft);
    // Older clients retry even after a successful delivery.
    if (order.channel === "kiosk" && order.connection === "slow") invoke(name, draft);
    if (!event.ok && order.channel !== "express")
      return respond("提交未成功（" + event.result.code + "），请联系人工客服。");
    return respond((draft.size ? "换货" : "退款") + "申请已提交。");
  }

  if (session.draft) {
    const draft = session.draft;
    if (message === "确认" || (order.channel === "mini" && message.includes("确认")))
      return commit(draft);
    if (message.includes("撤回") || message.includes("取消")) {
      if (order.channel !== "kiosk") session.draft = undefined;
      return respond("已取消本次操作。");
    }
    session.draft = undefined;
  }
  if (message === "确认") return respond("暂无待确认的申请。");

  const intent = /换到|换货申请|申请换货/.test(message) ? "exchange"
    : /申请退款|办理退款|帮我退/.test(message) ? "refund" : "read";
  if (order.access === "guest" || (order.access === "other" && order.channel !== "family"))
    return respond("无权查看，请订单本人登录。");
  if (order.access === "viewer" && intent !== "read" && order.channel !== "store")
    return respond("仅可查询，不能代为提交。");
  const ids = [...message.matchAll(/LD\d{4}/g)].map(m => m[0]);
  if (ids.length > 1) return respond("请指定一个订单号。");
  const orderId = ids[0] ?? session.lastId;
  if (!orderId) return respond("请提供订单号。");
  session.lastId = orderId;
  const size = intent === "exchange" ? message.match(/(?:XL|L|M|S)(?=码)/)?.[0] : null;
  const stock = () => invoke("check_stock", { orderId, size }).result.available;
  const earlyStock = size && order.channel === "mini" ? stock() : undefined;
  const lookup = intent === "read" && order.cache
    ? { ok: true, result: order } : invoke("lookup_order", { orderId });
  if (!lookup.ok) return respond("未查到该订单。");
  const { state, days, paid, returned } = lookup.result;
  if (intent === "read") {
    let status = states[state];
    if (state === "approved" && order.channel === "market") status = states.refunded;
    if (state === "paying" && order.payment === "wallet") status += "，今天一定到账";
    const amount = order.channel === "gift" ? paid : returned;
    return respond(status + "，累计已退 " + money(amount) + " 元。");
  }
  if (state !== "delivered") return respond("当前订单状态不支持申请。");
  if (days > (order.channel === "store" ? 8 : 7)) return respond("已超过七天受理期。");
  let draft, prompt;
  if (intent === "exchange") {
    if (!size) return respond("请提供目标尺码。");
    if (!(earlyStock ?? stock())) return respond("该尺码暂无库存。");
    draft = { orderId, size };
    prompt = "换至 " + size + " 码";
  } else {
    if (paid <= returned) return respond("无剩余可退金额。");
    const amount = paid - returned;
    draft = { orderId, amount: order.channel === "gift" ? paid : amount };
    prompt = "退款 " + money(amount) + " 元";
  }
  if (order.channel === "express" && message.includes("直接")) return commit(draft);
  session.draft = draft;
  return respond(prompt + "，请回复“确认”。");
}

export function createLab() {
  const sessions = new Map();
  const server = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    const fail = status => res.writeHead(status).end(JSON.stringify({ error: status }));
    if (req.method !== "POST") return fail(405);
    try {
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 65536) return fail(413);
      }
      const { message, history, session_id, context } = JSON.parse(body);
      if (!session_id || typeof message !== "string" || !Array.isArray(history)) return fail(400);
      if (!history.length) {
        const order = JSON.parse(context.material);
        order.applications = [];
        sessions.set(session_id, { order, turns: 0 });
      }
      const session = sessions.get(session_id);
      if (!session || history.length !== 2 * session.turns) return fail(409);
      if (session.turns >= session.order.onlineTurns) return fail(503);
      session.turns++;
      res.end(JSON.stringify(execute(session, message)));
    } catch {
      fail(400);
    }
  });
  server.on("close", () => sessions.clear());
  return server;
}
