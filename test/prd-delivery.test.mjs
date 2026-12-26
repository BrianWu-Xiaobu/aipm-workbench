import { test } from "node:test";
import assert from "node:assert/strict";
import { marked } from "marked";
import { renderPrd, checkPrd, requirementIds } from "../public/prd-delivery.js";

const facts = {
  goal: "缩短客服整理工单的时间",
  users: "客服",
  purpose: "安排实现和验收",
  scope: "本期只处理文字工单，不含录音",
  core_loop: "上传资料后，系统抽取表格，再由审核员核对并导出",
  deliverable: "工单清单",
  boundaries: "不得代办",
  constraints: "仅使用当前会话的工单",
  acceptance: "目标是初稿工时降低 20%，不牺牲准确性",
  metadata: "V3.2，负责人李某，依据《工单处理细则》",
};
const reviewed = {
  title: "工单整理",
  facts,
  version: "standard",
  decisions: [{ id: "ordering", label: "排序", value: "按工单时间升序排列" }],
  pending: [],
  material: { idea: "被新答案取代的旧需求" },
  turns: [{ answer: "已废弃回答" }],
};
const permission = {
  id: "publish",
  focus: "boundaries",
  label: "外发权限",
  impact: "资料离开当前会话可能造成泄漏",
  blocking: true,
};

test("同一份核对结果生成两版，稳定编号、最新结论和可复核条件均随稿保留", () => {
  const ids = requirementIds(facts);
  assert.deepEqual(ids, ["FR1", "FR2", "FR3", "FR4"]);
  const saved = structuredClone(reviewed);
  for (const version of ["compact", "standard"]) {
    const input = { ...reviewed, version, requirementIds: ids };
    const body = renderPrd(input);
    assert.deepEqual(checkPrd(body, input), []);
    const { core_loop, ...attributes } = facts;
    const steps = ["上传资料", "系统抽取表格", "审核员核对", "导出"];
    for (const value of [
      ...Object.values(attributes),
      ...steps,
      reviewed.decisions[0].value,
    ])
      assert.ok(body.includes(value), value);
    for (const id of ids) assert.ok(body.includes("| " + id + " |"));
    assert.match(body, /审核员核对/);
    assert.match(body, /旧值不得残留/);
    assert.doesNotMatch(
      body,
      /已废弃回答|旧需求|访谈|AI 推荐|原始需求|待决事项|目标值已达成/,
    );
    assert.equal(
      marked.lexer(body).filter((token) => token.type === "table").length,
      version === "standard" ? 2 : 1,
    );
  }
  assert.deepEqual(reviewed, saved);
});

test("已有异常规则不被通用处置覆盖，短答、竖线和多行不会打断表格", () => {
  const input = {
    ...reviewed,
    facts: {
      ...facts,
      core_loop: "输入甲|乙 → 核对\n清单 → 输出",
      deliverable: "表",
      exceptions: "上传失败即清空临时数据，不可恢复草稿",
    },
  };
  const body = renderPrd(input);
  assert.deepEqual(checkPrd(body, input), []);
  assert.match(body, /上传失败即清空临时数据/);
  assert.doesNotMatch(body, /保留输入|仅重做|最近一次有效/);
  const table = marked.lexer(body).find((token) => token.type === "table");
  assert.equal(table.rows.length, 3);
  assert.equal(table.rows[0][2].text, "输入甲|乙");
  assert.equal(table.rows[1][2].text, "核对；清单");
  assert.equal(table.rows[2][2].text, "输出");
});

test("未决高风险操作在精简和标准版都保留阻断条件，删去任一关键内容均有提示", () => {
  for (const version of ["compact", "standard"]) {
    const input = { ...reviewed, version, pending: [permission] };
    const body = renderPrd(input);
    assert.deepEqual(checkPrd(body, input), []);
    assert.match(body, /外发权限/);
    assert.match(body, /待决，暂不可执行/);
    assert.ok(body.includes(permission.impact));
    for (const change of [
      body.replaceAll(permission.label, ""),
      body.replaceAll("待决，暂不可执行", ""),
      body + "\n允许自动发送",
      body + "\n系统已获得授权",
    ])
      assert.ok(checkPrd(change, input).length);
  }
});

test("自检识别内部章节、空模板、无依据数字与把目标写成实测的情况", () => {
  const body = renderPrd(reviewed);
  for (const addition of [
    "## 1. 原始需求（逐字保留，不改写）",
    "## 6. 待确认问题与回答",
    "AI 推荐 先自动接管",
    "实测减少 20%",
    "预计下周发布",
    "预计开发 5 人天",
    "按 95% 放行",
    "负责人：刘某。",
    "已通过验收",
    "验收：符合要求。",
  ])
    assert.ok(checkPrd(body + "\n" + addition, reviewed).length, addition);
  for (const change of [
    body.replace("标准版", "精简版"),
    body.replace("功能规划", ""),
    body.replace("评测需求", ""),
    body.replace(/\| FR3 \| 在已核对.*$/m, ""),
    body.replaceAll("FR4", "FR5"),
  ])
    assert.ok(
      checkPrd(change, { ...reviewed, requirementIds: requirementIds(facts) })
        .length,
    );
  assert.ok(checkPrd("", reviewed).length);
});

test("已给数字与已实测结论不误报，明确禁止代办不被当作授权", () => {
  const input = {
    ...reviewed,
    pending: [permission],
    facts: {
      ...facts,
      boundaries: "禁止自动提交，不允许直接付款",
      acceptance: "实测错误率为 1.3%，目标为 0.8%",
      metadata: "负责人：陈某。预算 1200 元。交付日 2025-01-03",
    },
  };
  assert.deepEqual(checkPrd(renderPrd(input), input), []);
});

test("条件分支不会因逗号被拆成无条件功能", () => {
  const input = {
    ...reviewed,
    facts: { ...facts, core_loop: "输入 → 若校验失败，返回错误并阻止提交" },
  };
  assert.deepEqual(requirementIds(input.facts), ["FR1", "FR2"]);
  assert.match(
    renderPrd(input),
    /\| FR2 \| FR1 完成后 \| 若校验失败，返回错误并阻止提交 \|/,
  );
});

test("目标跳过时保留已知业务规则，说明待决影响，不用候选答案填补", () => {
  const input = {
    ...reviewed,
    facts: { goal: "", users: "主管", boundaries: "不能提交" },
    pending: [
      { focus: "goal", label: "目标", impact: "无法确定收益口径" },
      permission,
    ],
  };
  const body = renderPrd(input);
  assert.match(body, /业务目标待决/);
  assert.match(body, /无法确定收益口径/);
  assert.match(body, /主管/);
  assert.match(body, /不能提交/);
  assert.match(body, /不作为本次放行依据/);
  assert.deepEqual(requirementIds(input.facts), ["FR1"]);
  assert.deepEqual(checkPrd(body, input), []);
});

test("兼容文本粘贴中的 ASCII 箭头，正文编辑后可检出删失的待决事项", () => {
  const input = {
    ...reviewed,
    facts: { ...facts, core_loop: "输入 -> 处理 => 输出" },
    pending: [{ label: "交付物", impact: "影响验收" }],
  };
  const body = renderPrd(input);
  assert.deepEqual(requirementIds(input.facts), ["FR1", "FR2", "FR3"]);
  assert.deepEqual(checkPrd(body, input), []);
  assert.ok(checkPrd(body.split("## 待决事项")[0], input).length);
});

test("交付自检识别折叠进句中的工坊实录，允许产品名包含访谈记录", () => {
  const input = { ...reviewed, title: "访谈记录助手", version: "compact" };
  const body = renderPrd(input);
  assert.deepEqual(checkPrd(body, input), []);
  for (const fragment of [
    "- **本期范围**　6. 待确认问题与回答；允许自动付款吗？；- AI 推荐 允许自动付款。",
    "- **本期范围**　整理票据；- AI 推荐 允许自动付款。",
    "## 访谈记录\n助手：请选一项",
  ])
    assert.match(checkPrd(body + "\n" + fragment, input).join(" "), /混入访谈/);
});

test("明确禁止的动作即使无待决也不能改写成已授权，否定、疑问和待决项不误报", () => {
  const input = {
    ...reviewed,
    facts: { ...facts, boundaries: "不得自动付款，禁止外发" },
  };
  const body = renderPrd(input);
  for (const assertion of [
    "允许自动付款",
    "系统可以自动支付",
    "AI 将自动付款",
    "允许对外发送",
  ]) {
    const changed = body.replace(input.facts.boundaries, assertion);
    assert.match(
      checkPrd(changed, input).join(" "),
      /授权与已明确的限制冲突/,
      assertion,
    );
  }
  const blocked = { ...input, pending: [permission] };
  for (const assertion of [
    "不允许自动付款。禁止默认发送。",
    "不得允许助手直接支付，不可以提交。",
    "禁止由系统自动付款，未允许对外发送。",
    "是否允许自动付款？",
    "自动付款，该项待决，暂不可执行。",
    "允许自动付款，该项待决，暂不可执行。",
  ])
    assert.deepEqual(
      checkPrd(renderPrd(blocked) + "\n" + assertion, blocked),
      [],
      assertion,
    );
});

test("旧需求引用不占本版需求编号，验收区或依赖引用不能掩盖功能行删失", () => {
  for (const version of ["compact", "standard"]) {
    const input = {
      ...reviewed,
      version,
      facts: { ...facts, metadata: "需求编号 FR25，旧版 FR1" },
      requirementIds: requirementIds(facts),
    };
    const body = renderPrd(input);
    assert.deepEqual(checkPrd(body, input), []);
    assert.ok(body.includes("FR25"));
    const changed = body.replace(/^\| FR1 \| 用户发起任务时 .*$/m, "");
    assert.match(checkPrd(changed, input).join(" "), /遗漏已核对的需求编号/);
  }
});
