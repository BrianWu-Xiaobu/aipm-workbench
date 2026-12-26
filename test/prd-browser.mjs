// PRD-only acceptance. No real account, model or user data, including on retry.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import Zip from "jszip";
import { chromium } from "playwright-core";
import { renderPrd } from "../public/prd-delivery.js";

const root = await fs.mkdtemp(join(tmpdir(), "aipm-prd-ui-"));
for (const file of [
  "public",
  "skills",
  "agents",
  "zhiheng",
  "runtime",
  "node_modules",
  "eval.mjs",
  "server.mjs",
])
  await fs.symlink(resolve(file), join(root, file));
const listener = createServer().listen(0, "127.0.0.1");
await once(listener, "listening");
const port = listener.address().port;
await new Promise((r) => listener.close(r));
const host = "http://127.0.0.1:" + port;
const server = spawn(process.execPath, ["server.mjs"], {
  cwd: root,
  env: { ...process.env, PORT: String(port) },
});
let browser;
try {
  server.stderr.pipe(process.stderr);
  await once(server.stdout, "data");
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(5500);
  const errors = [],
    sent = [];
  let consent = true,
    reply = "ok",
    release;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => (consent ? d.accept() : d.dismiss()));
  await page.route("**/*", async (route) => {
    const req = route.request();
    if (!req.url().startsWith(host + "/")) {
      errors.push(req.url());
      return route.abort();
    }
    if (req.url() === host + "/account")
      return route.fulfill({ json: { data: { ready: true } } });
    if (req.url() !== host + "/ai") return route.continue();
    const { task, d, approved } = req.postDataJSON();
    assert.equal(approved, true);
    assert.equal(task, "prdWrite");
    sent.push(d);
    if (reply === "delay") await new Promise((r) => (release = r));
    if (reply === "bad")
      return route.fulfill({
        json: { data: { version: d.version, body: "# 短稿" } },
      });
    return route.fulfill({
      json: { data: { version: d.version, body: renderPrd(d) } },
    });
  });
  const btn = (k) => page.locator('[data-do="' + k + '"]').first();
  const click = (k) => btn(k).click();
  const field = (k) => page.locator('[data-k="' + k + '"]').first();
  const shown = (selector) =>
    page.locator(selector).first().waitFor({ state: "visible" });
  const width = async (w) => {
    await page.setViewportSize({ width: w, height: 850 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      w,
    );
  };
  const check = async (s) =>
    assert.match(await page.locator("main").innerText(), s);
  await page.goto(host);
  await click("new:1");
  const complete =
    "目标：缩短交接时间；用户：店长；流程：上传班表 → 检查缺项 → 导出清单；权限：只读；资料：本次班表；异常：缺项时阻止导出；验收：漏项可定位到原行";
  const zip = new Zip();
  zip.file(
    "[Content_Types].xml",
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  zip.file(
    "word/document.xml",
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>' +
      complete +
      "</w:t></w:r></w:p></w:body></w:document>",
  );
  for (const name of ["旧需求.md", "普通文本.txt", "旧需求.docx"]) {
    const popup = page.waitForEvent("filechooser");
    await click("upload");
    await (
      await popup
    ).setFiles({
      name,
      mimeType: "application/octet-stream",
      buffer: name.endsWith("docx")
        ? await zip.generateAsync({ type: "nodebuffer" })
        : Buffer.from(complete),
    });
    await page.waitForFunction(() =>
      document.querySelector("[data-k=idea]")?.value.includes("定位到原行"),
    );
    await click("intakeLocal");
    await btn("generateLocal").waitFor();
    await check(/材料已覆盖/);
    assert.equal(await btn("export").count(), 0);
    assert.equal(sent.length, 0);
    await click("new:1");
  }
  console.log(
    "T28 旧需求 Markdown、TXT、DOCX 导入，无缺口直达核对，未触发写作",
  );
  await field("idea").fill("支持售后退款");
  await click("intakeLocal");
  await shown(".prd-count");
  await check(/已确认 0/);
  await width(390);
  await width(1280);
  const radios = page.locator("[data-k=prdChoice]");
  const cards = await page.locator(".prd-item").count();
  assert.ok(cards >= 3);
  assert.equal(await radios.count(), 3);
  assert.equal(await page.locator(".prd-option .badge").count(), 1);
  assert.equal(await page.locator("input:checked").count(), 0);
  await radios.nth(0).check();
  await radios.nth(1).check();
  await check(/已确认 1/);
  await field("response").fill("客服");
  assert.equal(await page.locator("input:checked").count(), 0);
  await click("prdClear");
  await check(/已确认 0/);
  await field("response").fill("客服");
  await click("replyWrite");
  await field("response").fill("提供单号 → 查询进度 → 导出明细");
  await click("replyWrite");
  for (let n = 2; n < cards; n++) await click("skipWrite");
  await btn("generate").waitFor();
  await check(/暂不确定 · 待确认/);
  await click("prdQuestion:1");
  await field("response").fill("输入单号 → 查询状态 → 仅显示状态");
  await click("replyWrite");
  await field("prdVersion").selectOption("compact");
  await check(/将生成精简版/);
  assert.equal(sent.length, 0);
  console.log("T29 清单、三选一、改选、自填、清空、跳过、核对改答与手选版本");
  consent = false;
  await click("generate");
  await page.waitForFunction(() =>
    document.querySelector("#toast")?.textContent.includes("取消"),
  );
  consent = true;
  assert.equal(sent.length, 0);
  reply = "bad";
  await click("generate");
  await page.waitForFunction(() =>
    document.querySelector("#toast")?.textContent.includes("自检"),
  );
  await check(/仅显示状态/);
  reply = "delay";
  await click("generate");
  await btn("prdCancel").waitFor();
  for (let i = 0; i < 200 && !release; i++)
    await new Promise((r) => setTimeout(r, 10));
  assert.ok(release, "mock request missing");
  await click("prdCancel");
  release();
  await page.waitForFunction(() =>
    document.querySelector("#toast")?.textContent.includes("取消"),
  );
  await check(/仅显示状态/);
  assert.equal(await btn("export").count(), 0);
  reply = "ok";
  await click("generate");
  await btn("export").waitFor();
  assert.equal(sent.length, 3);
  assert.doesNotMatch(
    JSON.stringify(sent),
    /导出明细|options|transcript|AI 推荐/,
  );
  await check(/待决，暂不可执行/);
  await width(390);
  await width(1280);
  await click("preview");
  const edited = (await field("body").inputValue()) + "\n\n手工补充的约束。";
  await field("body").fill(edited);
  const dl = page.waitForEvent("download");
  await click("export");
  assert.equal(await fs.readFile(await (await dl).path(), "utf8"), edited);
  await click("prdSwitch");
  await click("generateLocal");
  await btn("prdKeep").waitFor();
  await check(/手工补充的约束/);
  await click("prdKeep");
  await check(/手工补充的约束/);
  await click("prdSwitch");
  await click("generateLocal");
  await click("prdAccept");
  await check(/标准版/);
  await click("save");
  await page.waitForFunction(() =>
    document.querySelector("#saveState")?.textContent.includes("已保存"),
  );
  await click("history");
  assert.match(await page.locator("dialog").textContent(), /手工补充的约束/);
  assert.equal(sent.length, 3);
  assert.deepEqual(errors, []);
  console.log(
    "T30 拒绝外发、模型响应模拟异常与取消、重试、最新答案、下载一致、切版对照与历史保留",
  );
} finally {
  await browser?.close();
  server.kill();
  await fs.rm(root, { recursive: true, force: true });
}
