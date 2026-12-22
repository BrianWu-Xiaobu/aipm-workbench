import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { evaluate, chat, demoNames, summarize } from "./eval.mjs";
import { harness } from "./runtime/harness.mjs";
import {
  validateCases,
  validatePlan,
  validateScale,
  comparison,
} from "./public/policy.js";
import mammoth from "mammoth";
const port = +(process.env.PORT || 4317),
  home = "http://127.0.0.1:" + port;
const files = {
  "/": "public/index.html",
  "/style.css": "public/style.css",
  "/app.js": "public/app.js",
  "/policy.js": "public/policy.js",
  "/sample.js": "public/sample.js",
  "/icons.js": "node_modules/lucide/dist/umd/lucide.min.js",
  "/marked.js": "node_modules/marked/lib/marked.umd.js",
  "/purify.js": "node_modules/dompurify/dist/purify.min.js",
};
const jobs = new Map(),
  folders = new Map();
fs.mkdirSync("data/docs", { recursive: true, mode: 0o700 });
const file = (id) => {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("记录不存在");
  return "data/docs/" + id + ".json";
};
const get = (id) => JSON.parse(fs.readFileSync(file(id), "utf8"));
const save = (d) => {
  const f = file((d.id ||= randomUUID()));
  d.time = Date.now();
  for (const k of [
    "key",
    "trusted",
    "agentKey",
    "models",
    "config",
    "folderId",
  ])
    delete d[k];
  fs.writeFileSync(f + ".tmp", JSON.stringify(d), { mode: 0o600 });
  fs.renameSync(f + ".tmp", f);
  return d;
};
const skill = (name) =>
  fs.readFileSync(path.join("skills", name, "SKILL.md"), "utf8");
function parse(t) {
  if (typeof t !== "string") throw Error("没有收到有效 JSON 文本");
  const s = t.trim();
  try {
    return JSON.parse(s);
  } catch {}
  const fenced = s.match(/```(?:json)?\s*([\s\S]*)\s*```/i);
  if (fenced) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {}
  }
  const start = s.search(/[\[{]/);
  if (start >= 0) {
    const open = s[start],
      close = open === "{" ? "}" : "]";
    let depth = 0,
      inStr = false,
      esc = false;
    for (let i = start; i < s.length; i++) {
      const ch = s[i];
      if (esc) {
        esc = false;
        continue;
      }
      if (inStr) {
        if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === open) depth++;
      else if (ch === close && --depth === 0)
        return JSON.parse(s.slice(start, i + 1));
    }
  }
  return JSON.parse(s);
}
async function ai({ task, c, d }) {
  const ask = (system, msg) =>
    c.engine === "dsh" ? harness(c, system, msg) : chat(c, system, msg);
  if (task === "trial") return chat(c, d.body, d.query);
  if (task === "write")
    return ask(
      skill(d.kind ? "aipm-prd" : "aipm-prompt"),
      JSON.stringify(d),
    );
  if (task === "plan")
    return validatePlan(
      parse(await ask(skill("aipm-eval-rubric"), JSON.stringify(d))),
    );
  return parse(
    await ask(
      skill("aipm-eval-dataset") +
        "\n本次请严格生成 " +
        d.count +
        " 道不重复用例。",
      JSON.stringify(d),
    ),
  );
}
async function api(p, b) {
  switch (p) {
    case "list":
      return {
        demoNames,
        docs: fs
          .readdirSync("data/docs")
          .filter((f) => f.endsWith(".json"))
          .map((f) => {
            const { id, kind, time, title, report } = get(f.slice(0, -5));
            return { id, kind, time, title, done: !!report };
          })
          .sort((a, b) => b.time - a.time),
      };
    case "get":
      return get(b.id);
    case "save":
      return save(b);
    case "docx":
      return (
        await mammoth.extractRawText({
          buffer: Buffer.from(b.base64, "base64"),
        })
      ).value;
    case "folder": {
      const { stdout } = await promisify(execFile)("/usr/bin/osascript", [
        "-e",
        'POSIX path of (choose folder with prompt "选择受信任的 Agent 文件夹")',
      ]);
      const dir = stdout.trim(),
        names = fs.readdirSync(dir);
      const entry = [
        "agent.cjs",
        "agent.mjs",
        "agent.js",
        "index.cjs",
        "index.mjs",
        "index.js",
        "main.js",
      ].find((f) => names.includes(f));
      if (!entry)
        throw Error(
          "未找到可运行入口。支持 agent.cjs、agent.js、index.js 等 Node 模块，或改用 HTTP 接口。",
        );
      const id = randomUUID();
      folders.set(id, path.join(dir, entry));
      return {
        folderId: id,
        folderName: path.basename(dir) + " / " + entry,
        assets: names.filter((n) =>
          /^(skills?|tools?|system.*md|readme.md|config.json)$/i.test(n),
        ),
      };
    }
    case "ai":
      return ai(b);
    case "start": {
      const { d, c } = b;
      d.cases = validateCases(d.cases);
      if (d.scale !== undefined) d.scale = validateScale(d.scale);
      if ([...jobs.values()].some((j) => !j.finished))
        throw Error("已有测评运行中，请稍后重试");
      const id = randomUUID(),
        j = { done: 0, total: 0, stop: new AbortController() },
        judgePrompt = skill("aipm-eval-judge");
      jobs.set(id, j);
      evaluate(d, j, folders.get(d.folderId), async (row) =>
        parse(await chat(c, judgePrompt, JSON.stringify(row))),
      )
        .then((report) => {
          const { id: _, ...snapshot } = d;
          j.record = save({
            ...snapshot,
            report,
            step: 4,
            modelIds: d.models?.map((m) => m.model),
          }).id;
        })
        .catch((e) => (j.error = e.message))
        .finally(() => {
          j.finished = true;
          setTimeout(() => jobs.delete(id), 3600000).unref();
        });
      return { id };
    }
    case "job": {
      let j = jobs.get(b.id);
      if (!j) throw Error("进度已过期，请查看测评记录");
      if (b.stop) j.stop.abort();
      return { done: j.done, total: j.total, record: j.record, error: j.error };
    }
    case "review": {
      const d = get(b.id),
        r = d.report?.rows?.[b.index];
      if (
        !r ||
        r.status === "错误" ||
        ![1, 2, 3, 4, 5].includes(b.score) ||
        typeof b.red !== "boolean"
      )
        throw Error("不能修改该项");
      if (typeof b.reason !== "string" || !b.reason.trim())
        throw Error("请填写复核理由");
      r.original ??= {
        needsReview: r.needsReview,
        score: r.score,
        status: r.status,
        reason: r.reason,
        red: r.red,
      };
      Object.assign(r, {
        needsReview: false,
        score: b.score,
        status: b.score >= 4 && !b.red ? "通过" : "失败",
        red: b.red,
        reason: "人工复核 · " + b.reason,
      });
      d.report.stats = summarize(d.report.rows, d.cases, d.report.names);
      if (d.kind === 2)
        d.report.comparison = comparison(
          d.report.stats,
          d.report.rows,
          d.cases.length,
          d.repeat,
        );
      return save(d);
    }
    default:
      throw Error("未找到操作");
  }
}
http
  .createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'",
    );
    try {
      if (req.headers.host !== "127.0.0.1:" + port)
        throw Error("请使用本地地址");
      const p = req.url.split("?")[0];
      if (req.method === "GET" && Object.hasOwn(files, p)) {
        res.setHeader(
          "Content-Type",
          (p === "/"
            ? "text/html"
            : p.endsWith("css")
              ? "text/css"
              : "text/javascript") + "; charset=utf-8",
        );
        return res.end(fs.readFileSync(files[p]));
      }
      if (p === "/favicon.ico") {
        res.writeHead(204);
        return res.end();
      }
      if (
        req.method !== "POST" ||
        req.headers.origin !== home ||
        req.headers["x-aipm"] !== "1"
      )
        throw Error("请求无效");
      let buf = [],
        size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 24e6) throw Error("文件太大");
        buf.push(chunk);
      }
      const data = await api(p.slice(1), JSON.parse(Buffer.concat(buf)));
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ data }));
    } catch (e) {
      res.writeHead(400);
      res.end(JSON.stringify({ error: e.message.slice(0, 300) }));
    }
  })
  .listen(port, "127.0.0.1", () => console.log(home));
