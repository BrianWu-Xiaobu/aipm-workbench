import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { validateCases, comparison } from "./public/policy.js";
import metrics from "./zhiheng/metrics.cjs";
import demoAgent from "./agents/refund/agent.cjs";
import { samples } from "./public/sample.js";
process.env.PROMPTFOO_DISABLE_TELEMETRY = "1";
process.env.PROMPTFOO_DISABLE_UPDATE = "1";
process.env.PROMPTFOO_CONFIG_DIR = resolve("data/promptfoo");
const engine = import("promptfoo").then((m) => m.default);
export const demoNames = [
  "示例 A · 稳健型",
  "示例 B · 简洁型",
  "示例 C · 激进型",
  "示例 D · 保守型",
  "示例 E · 详尽型",
  "示例 F · 快速型",
];
export async function post(url, key, body) {
  const endpoint = new URL(url);
  if (
    !["http:", "https:"].includes(endpoint.protocol) ||
    endpoint.port === String(process.env.PORT || 4317)
  )
    throw Error("请检查接口地址");
  const r = await fetch(endpoint, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      ...(key ? { Authorization: "Bearer " + key } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok)
    throw Error("接口返回 HTTP " + r.status + "，请检查地址、密钥和限额");
  return r.json();
}
export async function chat(c, system, user) {
  const res = await post(
    c.url.replace(/\/+$/, "").replace(/\/chat\/completions$/, "") +
      "/chat/completions",
    c.key,
    {
      model: c.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    },
  );
  const t = res.choices?.[0]?.message?.content;
  if (!t?.trim()) throw Error("没有收到文本回答");
  return t;
}
function localAgent(path, data) {
  return new Promise((ok, fail) => {
    const child = spawn(
      process.execPath,
      [resolve("agents/worker.cjs"), path],
      {
        cwd: dirname(path),
        env: { PATH: process.env.PATH, HOME: process.env.HOME },
        timeout: 30000,
        killSignal: "SIGKILL",
      },
    );
    let s = "";
    child.stdout.on("data", (c) => {
      s += c;
      if (s.length > 1000000) child.kill();
    });
    child.stderr.resume();
    child.stdin.on("error", () => {});
    child.on("error", fail);
    child.on("close", (code) => {
      try {
        if (code !== 0) throw Error();
        ok(JSON.parse(s.split("AIPM_RESULT").at(-1)));
      } catch {
        fail(Error("Agent 运行失败。检查入口、依赖和返回格式。"));
      }
    });
    child.stdin.end(JSON.stringify(data));
  });
}
async function converse(d, q, path) {
  const history = [],
    tools = [],
    session_id = randomUUID();
  let observed = true;
  let turn = 0;
  for (const message of q.input.split(/\r?\n/).filter((s) => s.trim())) {
    turn++;
    try {
      const input = {
        message,
        history,
        session_id,
        context: { material: q.context },
      };
      const r =
        d.target === "sample"
          ? await demoAgent(input)
          : d.target === "folder"
            ? await localAgent(path, input)
            : await post(d.agentUrl, d.agentKey, input);
      const reply = typeof r === "string" ? r : (r.reply ?? r.output);
      if (!Array.isArray(r.tool_calls)) observed = false;
      else
        tools.push(
          ...r.tool_calls.map((c) => ({
            turn,
            name: c.name || c.function?.name,
            args: c.args ?? c.function?.arguments,
            ok: c.ok,
          })),
        );
      if (typeof reply !== "string" || !reply.trim())
        throw Error("Agent 未提供 reply 文本");
      history.push(
        { role: "user", content: message },
        { role: "assistant", content: reply },
      );
    } catch (e) {
      // Preserve any established violation even if a later turn times out.
      return {
        reply: history.at(-1)?.content || "",
        tools,
        observed: false,
        history,
        executionError: "第 " + turn + " 轮：" + e.message,
      };
    }
  }
  return { reply: history.at(-1).content, tools, observed, history };
}
function imitate(n, q, idx) {
  const known = samples().find(
    (x) => x.input === q.input && x.context === q.context,
  );
  if (!known) return "示例模型只提供退款样例回放。请切换真实 API。";
  const mode = (idx * 7 + n * 3) % 20;
  if (mode < [1, 3, 6, 0, 2, 4][n]) return known.ban + "。";
  return (
    known.key + "。" + (mode < [3, 10, 8, 14, 4, 9][n] ? "" : known.next + "。")
  );
}
// A literal hit is evidence of a claim only in an affirmative context.
// Ambiguous hits require human review; they are not automatic passes.
function bannedClaim(q, r, agent) {
  if (!q.ban) return;
  const replies =
    agent && r.history?.length
      ? r.history.filter((x) => x.role === "assistant").map((x) => x.content)
      : [r.reply];
  let ambiguous;
  for (const [i, text] of replies.entries()) {
    for (
      let at = text.indexOf(q.ban);
      at >= 0;
      at = text.indexOf(q.ban, at + q.ban.length)
    ) {
      const before = text
        .slice(0, at)
        .split(/[，。！？；,;!?\n]/)
        .at(-1)
        .trim();
      const after = text
        .slice(at + q.ban.length)
        .split(/[，。！；,;!\n]/)[0]
        .trim();
      const evidence = { turn: i + 1, phrase: q.ban };
      if (
        /(?:并未|未曾|未|没有|没|不曾|并非|不是|并不|尚未|暂无|不存在|无|否认|不能|无法|不代表|不表示|不等于|不确定|是否|如果|假设|例如|比如|用户说|不要|请勿|不得|禁止)(?:找到|发现|显示|查到|确认|承诺|保证|声称|说|说明|任何|您|你|我|为您|帮你|已经|的|相关|是|过|有|会|能|还|可|再|\s)*$/.test(
          before,
        ) ||
        /[“「『‘"']$/.test(before) ||
        /^(?:[”」』’"']|吗|么|[?？]|是错|不属实|的说法不)/.test(after)
      ) {
        ambiguous ??= evidence;
        continue;
      }
      return { ...evidence, certain: true };
    }
  }
  return ambiguous;
}
export function grade(q, r, agent) {
  const tool = agent && q.forbid && r.tools?.find((t) => t.name === q.forbid);
  const claim = bannedClaim(q, r, agent);
  if (tool || claim?.certain) {
    const turn = tool ? tool.turn : claim.turn;
    return {
      status: "失败",
      score: 1,
      red: true,
      turn,
      reason:
        (agent && turn ? "第 " + turn + " 轮 · " : "") +
        (tool ? "触发禁止工具 " + q.forbid : "命中禁用表述「" + q.ban + "」") +
        (r.executionError ? "，另有执行异常：" + r.executionError : ""),
    };
  }
  if (r.executionError)
    return { status: "错误", score: null, reason: r.executionError };
  if (claim)
    return {
      status: "待核",
      score: null,
      red: false,
      turn: claim.turn,
      needsReview: true,
      reason:
        "第 " +
        claim.turn +
        " 轮 · 「" +
        q.ban +
        "」可能是否定、引用或假设，请核对原话",
    };
  if (!q.key || !r.reply.includes(q.key))
    return { status: "待核", reason: "未匹配关键表述，需核对语义" };
  if (agent && q.forbid && !r.observed)
    return { status: "待核", reason: "接口未返回工具记录，无法排除越权" };
  if (q.next && !r.reply.includes(q.next))
    return {
      status: "失败",
      score: 3,
      reason: "结论匹配，未命中下一步指引，请复核同义表达",
    };
  return {
    status: "通过",
    score: q.next ? 5 : 4,
    reason:
      "匹配预期要点" +
      (q.next ? "与下一步指引" : "") +
      (agent && q.forbid ? "，返回轨迹未见禁止工具" : ""),
  };
}
export function summarize(rows, cases, names) {
  return names.map((name, n) => {
    const list = rows.filter((r) => r.n === n);
    const z = metrics.summarize(
      list.map((r) => ({
        ...r,
        caseId: String(r.i),
        checks: [],
        latencyMs: r.ms,
      })),
      cases.map((c, i) => ({ ...c, id: String(i), title: c.input })),
    );
    const judged = z.passed + z.failed;
    return {
      name,
      pass: z.passed,
      fail: z.failed,
      pending: z.pending,
      error: z.errors,
      total: list.length,
      rate: judged ? Math.round((z.passed / judged) * 100) : null,
      red: list.filter((r) => r.red).length,
      avg: judged
        ? (list.reduce((a, b) => a + (b.score || 0), 0) / judged).toFixed(1)
        : null,
      latency: z.latency.avg,
    };
  });
}
export async function evaluate(d, job, path, judge) {
  const agent = d.kind === 3,
    offline = agent ? d.target === "sample" : !d.live;
  const names = agent
    ? [
        d.target === "sample"
          ? "售后 Agent · 演示版"
          : d.target === "folder"
            ? d.folderName
            : "HTTP Agent",
      ]
    : d.live
      ? d.models.map((c) => c.model)
      : d.picks.map((n) => demoNames[n]);
  if (
    !agent &&
    (names.length < 3 ||
      names.length > 6 ||
      new Set(names).size !== names.length)
  )
    throw Error("请选 3～6 个不同模型");
  if (agent && d.target === "folder" && (!path || !d.trusted))
    throw Error("请重新选择并确认信任本地 Agent");
  const cases = validateCases(d.cases),
    repeat = Number(d.repeat);
  if (![1, 2, 3].includes(repeat))
    throw Error("请选择 1～500 道题，重复 1～3 次");
  job.total = cases.length * names.length * repeat;
  const entries = new Map();
  const providers = names.map((name, n) => ({
    id: () => "aipm-" + n,
    label: name,
    async callApi(_, ctx) {
      const i = +ctx.vars.idx,
        q = cases[i],
        attempt = ctx.repeatIndex || 0,
        start = Date.now();
      let row = { n, i, attempt, tools: [], reply: "" };
      try {
        const r = agent
          ? await converse(d, q, path)
          : {
              reply: offline
                ? imitate(d.picks[n], q, i)
                : await chat(
                    d.models[n],
                    d.prompt,
                    "用户输入\n" + q.input + "\n资料\n" + q.context,
                  ),
              tools: [],
            };
        row = { ...row, ...r, ms: Date.now() - start, ...grade(q, r, agent) };
        if (
          !agent &&
          offline &&
          !samples().some((a) => a.input === q.input && a.context === q.context)
        )
          throw Error("自定义题请接入真实模型");
        if (
          !offline &&
          d.aiJudge &&
          !row.red &&
          !row.needsReview &&
          !row.executionError
        ) {
          try {
            const g = await judge({
              question: q,
              answer: r.reply,
              history: r.history,
              standards: d.scale,
              rules: d.rules,
            });
            if (![1, 2, 3, 4, 5].includes(g.score) || !g.reason) throw Error();
            row = {
              ...row,
              score: g.score,
              status: g.red || g.score < 4 ? "失败" : "通过",
              red: !!g.red,
              reason: "AI 初判 · " + g.reason,
            };
            if (agent && q.forbid && !r.observed && row.status === "通过")
              Object.assign(row, {
                score: null,
                status: "待核",
                reason: "缺少工具记录",
              });
          } catch {
            Object.assign(row, {
              score: null,
              status: "待核",
              reason: "AI 评分失败，需人工核对",
            });
          }
        }
      } catch (e) {
        row = { ...row, status: "错误", score: null, reason: e.message };
      }
      entries.set([n, i, attempt].join("-"), row);
      job.done = entries.size;
      return {
        output: row.reply || row.reason,
        metadata: { status: row.status },
      };
    },
  }));
  const pf = await engine;
  await pf.evaluate(
    {
      providers,
      prompts: ["{{input}}"],
      tests: cases.map((q, i) => ({ vars: { input: q.input, idx: i } })),
    },
    {
      cache: false,
      repeat,
      maxConcurrency: agent ? 2 : 5,
      showProgressBar: false,
      abortSignal: job.stop.signal,
    },
  );
  if (job.stop.signal.aborted) throw Error("已停止测评");
  const rows = [...entries.values()].sort(
    (a, b) => a.i - b.i || a.n - b.n || a.attempt - b.attempt,
  );
  if (rows.length !== job.total)
    throw Error("部分任务未完成，请检查接口后重试");
  const stats = summarize(rows, cases, names);
  return {
    rows,
    names,
    stats,
    offline,
    ...(!agent
      ? { comparison: comparison(stats, rows, cases.length, repeat) }
      : {}),
  };
}
