import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { checkAccountModel } from "../runtime/codex.mjs";
test("账号候选拒绝占位名和命令行选项", () => {
  for (const name of ["票务 A", "--debug", "gpt-a x", "gpt-b\nexample"])
    assert.throws(() => checkAccountModel(name));
  assert.equal(checkAccountModel("gpt-test"), "gpt-test");
});
test("隔离的模拟登录覆盖访谈、候选和裁判，拒绝未授权请求和 API 凭据串用", async (t) => {
  const root = await fs.mkdtemp(join(tmpdir(), "aipm-login-test-"));
  const bin = join(root, ".local/bin");
  await fs.mkdir(bin, { recursive: true });
  for (const name of [
    "public",
    "runtime",
    "skills",
    "agents",
    "zhiheng",
    "node_modules",
    "eval.mjs",
    "server.mjs",
  ])
    await fs.symlink(resolve(name), join(root, name));
  const script = `#!${process.execPath}
const fs=require('fs'),arg=process.argv.slice(2);
if(arg[0]==="login"){
console.error(fs.existsSync(process.env.HOME+"/keymode")?"Logged in using an API key":"Logged in using ChatGPT");process.exit(0)}
if(process.env.OPENAI_API_KEY||process.env.CODEX_API_KEY||arg.some(x=>x.includes("合成材料"))||!arg.includes("--ephemeral")||!arg.includes("read-only"))process.exit(3);
const raw=fs.readFileSync(0,'utf8'); const job=JSON.parse(raw.slice(raw.indexOf('{')));
const model=arg.includes('--model')?arg[arg.indexOf('--model')+1]:'default';
fs.appendFileSync(process.env.HOME+'/calls',model+'\\n');
if(model!=='default')console.log("库存有8件");
else if(job.instructions.includes("匿名评审"))console.log(JSON.stringify({score:5,reason:"一致",red:false}));
else console.log("模拟文本");
`;
  await fs.writeFile(join(bin, "codex"), script, { mode: 0o700 });
  const portServer = createServer();
  portServer.listen(0, "127.0.0.1");
  await once(portServer, "listening");
  const port = portServer.address().port;
  portServer.close();
  const proc = spawn(process.execPath, ["server.mjs"], {
    cwd: root,
    env: {
      HOME: root,
      PORT: String(port),
      PATH: bin,
      OPENAI_API_KEY: "do-not-forward",
      CODEX_API_KEY: "do-not-forward",
    },
  });
  t.after(async () => {
    proc.kill();
    await fs.rm(root, { recursive: true, force: true });
  });
  proc.stderr.pipe(process.stderr);
  await once(proc.stdout, "data");
  const origin = "http://127.0.0.1:" + port;
  const post = async (path, body = {}) =>
    (
      await fetch(origin + "/" + path, {
        method: "POST",
        headers: { origin, "X-AIPM": "1" },
        body: JSON.stringify(body),
      })
    ).json();
  const c = { engine: "codex" };
  const req = { task: "trial", c, d: { body: "合成材料", query: "试用" } };
  assert.equal((await post("account")).data.ready, true);
  assert.match((await post("ai", req)).error, /确认/);
  await assert.rejects(fs.access(join(root, "calls")));
  assert.equal((await post("ai", { ...req, approved: true })).data, "模拟文本");
  const d = {
    kind: 2,
    live: true,
    aiJudge: true,
    models: ["gpt-test1", "gpt-test2"].map((model) => ({
      ...c,
      model,
      price: 20,
      key: "hidden-mock-key",
    })),
    repeat: 1,
    cases: [{ type: "正常", input: "查库存", context: "8件", key: "8件" }],
    prompt: "测试",
  };
  const start = await post("start", {
    d,
    c,
    batch: true,
    budget: "4 次合成调用",
    approved: true,
  });
  assert.ok(start.data?.id, start.error);
  let job;
  for (let i = 0; i < 150; i++) {
    job = (await post("job", { id: start.data.id })).data;
    if (job.error || job.record) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(job.record, job.error);
  const saved = (await post("get", { id: job.record })).data;
  assert.doesNotMatch(JSON.stringify(saved), /hidden-mock-key/);
  assert.equal(saved.report.rows.length, 2);
  for (const row of saved.report.rows) {
    assert.equal(row.judge?.score, 5);
    assert.equal(row.cost, undefined);
  }
  const invoked = await fs.readFile(join(root, "calls"), "utf8");
  assert.deepEqual(invoked.trim().split("\n").sort(), [
    "default",
    "default",
    "default",
    "gpt-test1",
    "gpt-test2",
  ]);
  await fs.writeFile(join(root, "keymode"), "1");
  assert.equal((await post("account")).data.ready, false);
  assert.match((await post("ai", { ...req, approved: true })).error, /ChatGPT/);
  assert.equal(await fs.readFile(join(root, "calls"), "utf8"), invoked);
});
