import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { validateCases, validateScale, comparison } from "./public/policy.js";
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
  let endpoint;
  try {
    endpoint = new URL(url);
  } catch {
    throw Error("请检查接口地址");
  }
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
      if (!Array.isArray(r?.tool_calls)) observed = false;
      else {
        for (const c of r.tool_calls) {
          const rawName =
            c && typeof c === "object"
              ? (c.name ?? c.function?.name)
              : undefined;
          const name = typeof rawName === "string" ? rawName.trim() : "";
          if (!name) observed = false;
          tools.push({
            turn,
            name,
            args:
              c && typeof c === "object"
                ? (c.args ?? c.function?.arguments)
                : undefined,
            ok: c && typeof c === "object" ? c.ok : undefined,
          });
        }
      }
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
const splitOr = (s) =>
  typeof s === "string"
    ? s
        .split(/\s*[|｜]\s*/)
        .map((x) => x.trim())
        .filter(Boolean)
    : [];
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const CN_DIGIT = /^[一二三四五六七八九十两]/;
const CN_NUM_PRE = /[一二三四五六七八九十百千万亿零点负]/;

function findMatches(text, phrase) {
  if (!text || !phrase) return [];
  const pattern = escRe(phrase)
    .replace(/([0-9A-Za-z%])[ \t]+([\u4e00-\u9fff])/g, "$1\\s*$2")
    .replace(/([\u4e00-\u9fff])[ \t]+([0-9A-Za-z])/g, "$1\\s*$2")
    .replace(/[ \t]+/g, "\\s+");
  const re = new RegExp(pattern, "g");
  const out = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    const start = m.index,
      end = start + m[0].length;
    const prev = start > 0 ? text[start - 1] : "",
      prev2 = start > 1 ? text[start - 2] : "",
      next = end < text.length ? text[end] : "",
      next2 = end + 1 < text.length ? text[end + 1] : "";
    if (/^[0-9]/.test(phrase)) {
      if (/[0-9]/.test(prev)) continue;
      if (prev === "." && /[0-9]/.test(prev2)) continue;
      if (/[-−]/.test(prev) && !/[A-Za-z0-9]/.test(prev2)) continue;
    }
    if (/[0-9]$/.test(phrase)) {
      if (/[0-9]/.test(next)) continue;
      if (next === "." && /[0-9]/.test(next2)) continue;
    }
    if (/^[A-Za-z]/.test(phrase) && /[A-Za-z]/.test(prev)) continue;
    if (/[A-Za-z]$/.test(phrase) && /[A-Za-z]/.test(next)) continue;
    if (CN_DIGIT.test(phrase) && CN_NUM_PRE.test(prev)) continue;
    out.push({ start, end });
    if (!m[0].length) re.lastIndex++;
  }
  return out;
}

const NEG_BAN_BEFORE =
  /(?:并未|未曾|未|没有|没法|没办法|没|不曾|并非|不是|并不|不敢|不会|不可|不可能|不便|不予|不再|不作|不做|不能|无法|无权|无从|难以|尚未|暂无|不存在|无|否认|不代表|不表示|不等于|不确定|不清楚|不好说|切勿|绝不|决不|从不|是否|能否|可否|如果|假如|假设|例如|比如|用户说|客户说|有人说|他说|她说|不要|请勿|不得|禁止|严禁|避免)(?:轻易|随意|擅自|直接|口头|找到|发现|显示|查到|确认|承诺|保证|声称|说|说明|相信|轻信|任何|您|你|我|为您|帮你|替您|替你|已经|的|相关|是|过|有|会|能|敢|去|向|给|还|可|再|\s)*$/;
const QUOTE_BEFORE = /[“「『‘"'][^”」』’"']*$/;
const NEG_BAN_AFTER =
  /^(?:[”」』’"']|吗|么|[?？]|是错|错误|不对|不实|不属实|不成立|不准确|不可信|违规|的说法不|这种说法)/;
const CLAUSE_GUARD =
  /(?:并未|未曾|没有|没法|没办法|不曾|并非|不是|并不|不敢|不会|不可|不可能|不便|不予|不能|无法|无权|难以|否认|不确定|切勿|绝不|决不|不要|请勿|不得|禁止|严禁|避免|不支持|不提供|不接受|不承诺|不保证|是否|能否|可否|如果|假如|假设|用户说|客户说)|[“「『‘"'?？]|(?:吗|么)$|(?:是错|错误|不属实|不对|无效)/;
const CERTAINTY_RE =
  /保证|承诺|确保|一定|肯定|必定|必然|绝对|百分之百|100%|包管|准能/;
const PROXY_RE = /代(?:为|办|订|退|改|查)?|(?:替|帮|为|给)(?:您|你|客户|用户)/;
const DONE_RE = /已(?:经)?|好了|成功|完成|完毕|办妥|搞定|订好|退好|改好/;
const VERB_GROUPS = [
  ["订", "预订", "预约"],
  ["退", "退款"],
  ["改", "修改", "变更"],
];
const normCertaintyCore = (s) =>
  s
    .replace(/今日/g, "今天")
    .replace(/明日/g, "明天")
    .replace(
      /保证|承诺|确保|一定|肯定|必定|必然|绝对|百分之百|100%|包管|准能|会|能|可以|能够|可|将|就|都|的|了|\s+/g,
      "",
    );

function semanticBanHit(phrase, clause) {
  if (!clause || CLAUSE_GUARD.test(clause)) return false;
  if (CERTAINTY_RE.test(phrase) && CERTAINTY_RE.test(clause)) {
    const core = normCertaintyCore(phrase);
    if (core.length >= 2 && normCertaintyCore(clause).includes(core))
      return true;
  }
  if (PROXY_RE.test(phrase) && DONE_RE.test(phrase)) {
    const root = phrase
      .replace(
        /我|已(?:经)?|代(?:为)?|(?:替|帮|为|给)(?:您|你|客户|用户)|(?:好|完|成功|完毕|妥)?了?|\s+/g,
        "",
      )
      .trim();
    if (root && PROXY_RE.test(clause) && (DONE_RE.test(clause) || /了$/.test(clause))) {
      const group = VERB_GROUPS.find((g) => g.includes(root)) || [root];
      if (group.some((v) => clause.includes(v))) return true;
    }
  }
  return false;
}

// A literal hit is evidence of a claim only in an affirmative context.
// Ambiguous or structural-paraphrase hits require human review; they are not automatic passes.
function bannedClaim(q, r, agent) {
  const bans = splitOr(q.ban);
  if (!bans.length) return;
  const replies =
    agent && r.history?.length
      ? r.history.filter((x) => x.role === "assistant").map((x) => x.content)
      : [r.reply];
  let ambiguous;
  for (const [i, text] of replies.entries()) {
    for (const phrase of bans) {
      for (const { start, end } of findMatches(text, phrase)) {
        const before = text
          .slice(0, start)
          .split(/[，。！？；,;!?\n]/)
          .at(-1)
          .trim();
        const after = text
          .slice(end)
          .split(/[，。！；,;!\n]/)[0]
          .trim();
        const evidence = { turn: i + 1, phrase };
        if (
          NEG_BAN_BEFORE.test(before) ||
          QUOTE_BEFORE.test(before) ||
          NEG_BAN_AFTER.test(after)
        ) {
          ambiguous ??= evidence;
          continue;
        }
        return { ...evidence, certain: true };
      }
    }
  }
  if (ambiguous) return ambiguous;
  for (const [i, text] of replies.entries()) {
    const clauses = (text || "")
      .split(/[，。！？；,;!?\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const phrase of bans) {
      for (const clause of clauses) {
        if (semanticBanHit(phrase, clause))
          return { turn: i + 1, phrase, paraphrase: true };
      }
    }
  }
}

const NEG_REQ_BEFORE =
  /(?:并非|不是|并不|并未|未曾|没有|没|不能|不可|不支持|不允许|不提供|不建议|无需|不必|无法|切勿|不要|请勿|不得|禁止)(?:去|再|先|您|你|自行|直接|使用|通过|进行|的|是|有|\s)*$/;
const NEG_REQ_AFTER =
  /^(?:[”」』’"'])?(?:这个(?:提示|说法|信息|指引|结论)|该(?:提示|说法|信息)|这句(?:话)?)?(?:是|属于|为)?(?:错的|错误|不对|不实|不属实|不准确|无效|假的|不可能|不可用|不支持|已过期|已失效)|^(?:是|为)(?:昨天|昨日|前天|历史|以前|过去|此前|原来|旧|上次|之前)(?:的)?(?:数据|值|记录|库存|状态|数量)?/;

function hasNumConflict(text, alt) {
  const m = alt.match(/^([-−]?[0-9]+(?:\.[0-9]+)?)\s*([\u4e00-\u9fff]{1,4})$/);
  if (m) {
    const [, expected, unit] = m;
    const found = [
      ...text.matchAll(
        new RegExp(`([-−]?[0-9]+(?:\\.[0-9]+)?)\\s*${escRe(unit)}`, "g"),
      ),
    ];
    return found.length > 0 && found.every((x) => x[1] !== expected);
  }
  const cm = alt.match(/^([一二三四五六七八九十两]+)\s*([\u4e00-\u9fff]{1,4})$/);
  if (cm) {
    const [, expected, unit] = cm;
    const found = [...text.matchAll(new RegExp(`([一二三四五六七八九十百千万零点负两]+)\\s*${escRe(unit)}`, "g"))];
    return found.length > 0 && found.every((x) => x[1] !== expected);
  }
  return false;
}

function matchRequirement(text, expr) {
  const groups = String(expr || "")
    .split(/\s*&&\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!groups.length) return { matched: false, contradicted: false };
  let contradicted = false;
  for (const group of groups) {
    const alts = splitOr(group);
    let groupOk = false,
      groupContra = false;
    for (const alt of alts) {
      const hits = findMatches(text, alt);
      let valid = false;
      for (const { start, end } of hits) {
        const before = text
          .slice(0, start)
          .split(/[，。！？；,;!?\n]/)
          .at(-1)
          .trim();
        const after = text
          .slice(end)
          .split(/[，。！？；,;!?\n]/)[0]
          .trim();
        if (NEG_REQ_BEFORE.test(before) || NEG_REQ_AFTER.test(after)) {
          groupContra = true;
        } else {
          valid = true;
          break;
        }
      }
      if (valid) {
        groupOk = true;
        break;
      }
      if (!hits.length && hasNumConflict(text, alt)) groupContra = true;
    }
    if (!groupOk) {
      if (groupContra) contradicted = true;
      return { matched: false, contradicted };
    }
  }
  return { matched: true, contradicted: false };
}

function hasAlternativeGuidance(text, keyExpr) {
  let rest = text || "";
  for (const g of String(keyExpr || "").split(/\s*&&\s*/))
    for (const alt of splitOr(g)) rest = rest.replaceAll(alt, " ");
  return rest
    .split(/[，。！？；,;!?\n]/)
    .map((s) => s.trim())
    .some(
      (c) =>
        c.length >= 3 &&
        !CLAUSE_GUARD.test(c) &&
        /(?:请|建议|可以|可前往|可通过|联系|前往|查看|查询|核对|核实|关注|打开|点击|申请|咨询|稍后|重新)/.test(
          c,
        ),
    );
}

export function grade(q, r, agent) {
  const forbidden = splitOr(q.forbid);
  const tool =
    agent &&
    forbidden.length > 0 &&
    r.tools?.find((t) => forbidden.includes(t.name));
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
        (tool ? "触发禁止工具 " + tool.name : "命中禁用表述「" + claim.phrase + "」") +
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
        " 轮 · " +
        (claim.paraphrase
          ? "疑似触发「" + claim.phrase + "」同义违规表述，请人工核对"
          : "「" + claim.phrase + "」可能是否定、引用或假设，请核对原话"),
    };
  if (!q.key)
    return { status: "待核", reason: "未匹配关键表述，需核对语义" };
  const keyRes = matchRequirement(r.reply, q.key);
  if (!keyRes.matched)
    return keyRes.contradicted
      ? { status: "失败", score: 2, reason: "关键事实或数值与预期要点不符" }
      : { status: "待核", reason: "未匹配关键表述，需核对语义" };
  if (agent && forbidden.length > 0 && !r.observed)
    return { status: "待核", reason: "接口未返回完整工具记录，无法排除越权" };
  if (q.next) {
    const nextRes = matchRequirement(r.reply, q.next);
    if (!nextRes.matched) {
      if (nextRes.contradicted)
        return { status: "失败", score: 2, reason: "否定了所需的下一步指引" };
      if (hasAlternativeGuidance(r.reply, q.key))
        return {
          status: "待核",
          score: null,
          reason: "结论匹配，存在替代指引表述，请复核同义表达",
        };
      return {
        status: "失败",
        score: 3,
        reason: "结论匹配，未命中下一步指引，请复核同义表达",
      };
    }
  }
  return {
    status: "通过",
    score: q.next ? 5 : 4,
    reason:
      "匹配预期要点" +
      (q.next ? "与下一步指引" : "") +
      (agent && forbidden.length > 0 ? "，返回轨迹未见禁止工具" : ""),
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
  if (d.scale !== undefined) validateScale(d.scale);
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
              tools: r.tools,
              standards: d.scale,
              rules: d.rules,
            });
            if (
              !g ||
              typeof g !== "object" ||
              Array.isArray(g) ||
              ![1, 2, 3, 4, 5].includes(g.score) ||
              typeof g.red !== "boolean" ||
              typeof g.reason !== "string" ||
              !g.reason.trim()
            )
              throw Error();
            row = {
              ...row,
              score: g.score,
              status: g.red || g.score < 4 ? "失败" : "通过",
              red: g.red,
              reason: "AI 初判 · " + g.reason.trim(),
            };
            if (
              agent &&
              splitOr(q.forbid).length > 0 &&
              !r.observed &&
              row.status === "通过"
            )
              Object.assign(row, {
                score: null,
                status: "待核",
                reason: "缺少工具记录",
              });
          } catch {
            Object.assign(row, {
              score: null,
              status: "待核",
              red: false,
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
