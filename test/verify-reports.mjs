// Run only inside the QA clone after cases.mjs. OUT is the QA copy.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const dir = process.env.OUT,
  port = process.env.PORT;
assert.ok(dir && port && port !== "4317", "仅允许在隔离副本运行");
const base = "http://127.0.0.1:" + port,
  ev = path.join(dir, "证据");
const read = (name) =>
  JSON.parse(fs.readFileSync(path.join(ev, name + ".json")));
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
  });
  page.setDefaultTimeout(5000);
  const click = (a) =>
    page
      .locator('[data-do="' + a + '"]')
      .first()
      .click();
  const open = async (d) => {
    await page.goto(base);
    await click("open:" + d.id);
    await page.locator(".summary").waitFor();
  };
  const mdl = read("会议室模型"),
    r = mdl.report;
  assert.equal(r.stats[1].rate, 100);
  assert.equal(r.stats[1].error, 14);
  assert.equal(r.comparison.coverage[1].judged, 2);
  assert.equal(r.comparison.coverage[1].complete, false);
  assert.ok(!r.comparison.message.includes("优先查看"));
  // Use a new isolated record since the original automated test has reviewed one row.
  const resp = await fetch(base + "/save", {
    method: "POST",
    headers: { origin: base, "x-aipm": "1" },
    body: JSON.stringify({ ...mdl, id: undefined }),
  });
  await open((await resp.json()).data);
  const tip = await page.locator(".tip").first().innerText();
  assert.match(tip, /证据不足/);
  assert.match(tip, /稀疏组（已判 2\/16）/);
  assert.ok(!tip.includes("优先查看"));
  const card = await page.locator(".summary .panel").nth(1).innerText();
  assert.match(card, /证据不足/);
  assert.match(card, /异常 14/);
  assert.match(card, /100%（2\/2）/);
  await page.screenshot({ path: path.join(ev, "覆盖率核对.png") });
  console.log("M14 页面和 JSON 显式核对通过", tip, card);
  const ag = read("会议室Agent");
  for (const [i, a] of [
    [6, "失败"],
    [9, "待核"],
  ]) {
    const pair = ag.report.rows.filter((r) => r.i === i);
    assert.equal(pair.length, 2);
    for (const r of pair) {
      assert.equal(r.status, a);
      assert.equal(r.turn, 1);
      assert.equal(r.red, i === 6);
    }
    const aux = read("辅助裁判").report.rows[i];
    assert.equal(aux.status, a);
  }
  console.log("A12/A15 两次重复和高分裁判均核对通过");
  await page.goto(base);
  await click("new:2");
  await click("sample");
  await click("next");
  await click("next");
  const load = async (name) => {
    const promise = page.waitForEvent("filechooser");
    await click("import");
    await (await promise).setFiles(path.join(dir, "数据", name));
  };
  await load("四类.tsv");
  await page.getByText("信息不足 1", { exact: true }).waitFor();
  const saved = await page.locator("tbody").innerText();
  for (const [name, why] of [
    ["少列.tsv", "实际 2 列"],
    ["缺字段.json", "预期要点"],
  ]) {
    await load(name);
    await page.locator("#toast").filter({ hasText: why }).waitFor();
    assert.equal(await page.locator("tbody").innerText(), saved);
    console.log(
      name,
      await page.locator("#toast").innerText(),
      "原题库未被覆盖",
    );
  }
} finally {
  await browser.close();
}
