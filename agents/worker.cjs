const file = process.argv[2];
(async () => {
  const m = await import(require("node:url").pathToFileURL(file));
  const fn =
    m.default?.respond || m.default?.run || m.respond || m.run || m.default;
  if (typeof fn !== "function") throw Error("入口须导出函数、run 或 respond");
  let s = "";
  for await (const c of process.stdin) s += c;
  console.log("AIPM_RESULT" + JSON.stringify(await fn(JSON.parse(s))));
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
