// Delivery consumes reviewed facts only. Source documents, previous drafts,
// question text, model suggestions and the chat transcript stay out of this API.
const edition = { compact: "精简版", standard: "标准版" };

function inline(value) {
  const s = String(value ?? "").trim();
  if (
    /^(?:暂?不确定|未知|用户不确定|不确定，先跳过|待定|待确认|未提及|跳过)[。！]?$/.test(
      s,
    )
  )
    return "";
  return s
    .replace(/\n\s*/g, "；")
    .replace(/[。；]+$/, "")
    .replace(/[-=]>/g, "→")
    .replace(/([\\|`*<>\[\]])/g, "\\$1");
}
const line = (label, value) => value && `- **${label}**　${value}。`;
const bullets = (...items) => items.flat().filter(Boolean).join("\n");
function table(headers, rows) {
  return [headers, headers.map(() => "---"), ...rows]
    .map((cells) => "| " + cells.join(" | ") + " |")
    .join("\n");
}

// Derive identifiers before choosing a layout. Split explicit transitions in
// prose as well as arrows, keeping conditional clauses and decimals intact.
const action =
  "上传|输入|填写|录入|导入|抽取|提取|识别|查询|检索|校验|审核|核对|检查|生成|汇总|计算|整理|预览|修改|提交|确认|输出|返回|展示|导出|下载|发送|保存";
const nextAction = new RegExp("^(?:系统|用户|助手|AI)?(?:" + action + ")");
const connectedAction = new RegExp("并(?:且)?(?=(?:" + action + "))", "g");
function splitSteps(flow) {
  return flow
    .split(/→|->|=>|；(?=\s*(?:\d+[.、]|接着|然后|再由|最后))/)
    .flatMap((part) => {
      if (/^(?:若|如|当|除非|仅|禁止|不能|不得|不允许|未)/.test(part.trim()))
        return [part];
      const steps = [];
      for (const clause of part.split(/[，,]/)) {
        if (
          !steps.length ||
          /(?:之?后|完成后)$/.test(steps.at(-1)) ||
          /^(?:接着|然后|最后|再由|再将)/.test(clause) ||
          nextAction.test(clause)
        ) {
          if (steps.length)
            steps[steps.length - 1] = steps.at(-1).replace(/之?后$/, "");
          steps.push(clause.replace(/^(?:接着|然后|最后|再由)/, ""));
        } else {
          steps[steps.length - 1] += "，" + clause;
        }
      }
      return steps.flatMap((s) => s.split(connectedAction));
    })
    .map((s) => s.replace(/^\s*\d+[.、]\s*(?!\d)/, "").trim())
    .filter(Boolean);
}
function requirements(facts) {
  const steps = splitSteps(
    facts.core_loop || facts.deliverable || facts.goal || "",
  );
  if (!steps.length) steps.push("业务流程待决");
  return steps.map((step, i) => {
    const last = i === steps.length - 1;
    const trigger = i ? `FR${i} 完成后` : "用户发起任务时";
    const outcome =
      last && facts.deliverable
        ? `核对交付物「${facts.deliverable}」`
        : last
          ? "核对本次结果"
          : `核对本步结果后进入 FR${i + 2}`;
    return {
      id: "FR" + (i + 1),
      trigger,
      step,
      outcome,
      test: acceptance(step, outcome),
    };
  });
}

export function requirementMap(facts) {
  return Object.fromEntries(
    requirements(displayFacts(facts)).map(({ id, step }) => [id, step]),
  );
}

export function requirementIds(facts) {
  return Object.keys(requirementMap(facts));
}

function displayFacts(facts) {
  return Object.fromEntries(
    Object.entries(facts).map(([k, v]) => [k, inline(v)]),
  );
}

// All derived test cases and implementation details are explicitly proposals.
// A supplied rule takes precedence over generic handling suggestions.
function acceptance(step, outcome) {
  if (step === "业务流程待决")
    return "补齐典型输入、处理路径和可见结果后再评审，不作为本次放行依据";
  if (/拦截|禁止|不允许|阻止/.test(step))
    return "分别构造命中与未命中条件的输入。命中时可见原因，受限操作没有成功记录";
  if (/核对|比对|校验|检查|识别|审核|审查/.test(step))
    return "在已核对的样本中改动一处，检查该处能否被定位，未改动处不得误报";
  if (/提取|抽取/.test(step))
    return "用含重复项和空值的样本逐条对照原文，检查来源可追溯、空值未被推测填充";
  if (/生成|撰写|编写|整理|汇总|总结/.test(step))
    return "对照有来源的样本逐项复核结果。去掉一项依据后，不得把缺失值写成事实";
  if (/导出|下载|打印/.test(step))
    return "修改一处结果后再次交付，逐项比对最新版本，旧值不得残留";
  if (/查[询看找]|检索|读取|搜索|匹配/.test(step))
    return "分别输入有匹配和无匹配的条件。命中项可回查原记录，无匹配时不显示旧结果";
  if (/计算|换算|统计|求和/.test(step))
    return "用可手算样本复核数值与单位。移除必要输入后不产生伪造的数值";
  if (/提交|代办|转账|付款|写入|下单|发送|删除|退款|审批/.test(step))
    return "用无权限账号验证操作被阻止。模拟回执丢失，检查界面未报成功且无重复执行";
  if (/输入|上传|导入|提供|粘贴|录入|填写/.test(step))
    return "输入两组不同资料，检查本次内容与来源一致。清空后不得沿用上次内容";
  return `用一份已知预期的样本${outcome}，更换输入后检查结果对应新样本且无旧值`;
}

function decisionSummary(f, pending, delivery) {
  const blocker = pending.find((p) => p.blocking);
  const request = blocker
    ? `先明确「${inline(blocker.label)}」，再决定是否放行相关操作`
    : pending.length
      ? `先明确「${inline(pending[0].label)}」，再确定本期范围`
      : /试点|验证|可行/.test(f.purpose)
        ? `先用有明确预期的真实样本验证「${delivery}」，据此决定是否扩大试点`
        : `以「${delivery}」为交付边界，按下文验收条件评审本期方案`;
  const goal = f.goal || "业务目标待决";
  const audience =
    f.users && !goal.includes(f.users) ? `服务对象为「${f.users}」。` : "";
  return (
    `**评审建议**　${request}。\n\n**决策依据**　${audience}${goal}。` +
    (blocker && blocker.impact ? `${inline(blocker.impact)}。` : "")
  );
}

export function renderPrd({
  title,
  version,
  facts,
  decisions = [],
  pending = [],
}) {
  const f = displayFacts(facts);
  if (!edition[version]) throw Error("请先核对交付版本");
  if (!f.goal && !pending.some((p) => p.focus === "goal")) {
    pending = [
      { label: "业务目标", impact: "目标明确前无法判定本期收益" },
      ...pending,
    ];
  }
  const full = version === "standard";
  const rows = requirements(f);
  const delivery = f.deliverable || rows.at(-1).step;
  const blocked = pending.some((item) => item.blocking);
  const info = bullets(
    line("基础信息", f.metadata),
    line("本次用途", f.purpose),
    line("目标用户", f.users || "尚未界定，暂不扩大使用范围"),
  );
  const scopeText = f.scope || f.core_loop || f.goal || "范围待决";
  const scope = bullets(
    line("本期范围", scopeText),
    line("交付物", f.deliverable),
    line("资料与约束", f.constraints !== scopeText && f.constraints),
    line("权限与边界", f.boundaries),
    decisions.map(({ label, value }) => line(inline(label), inline(value))),
  );
  const guard = blocked
    ? "涉及未决权限或高风险操作的步骤只评审方案，待决，暂不可执行。"
    : "不得将功能描述视为操作授权。";
  const safeguards = `**AI 权限建议**　${guard}仅使用获准的本次输入与可核对资料，结果交由用户复核。越权请求在执行前阻止，说明原因，不写入业务数据。`;
  const measures = f.acceptance ? line("验收依据", f.acceptance) : "";
  const evidence =
    "建议用同一组样本、相同起止点对照原流程与新流程，记录耗时与人工复核发现的错误。分别报告目标与实测，不能用修改次数代替准确性。";
  const hasFailureRule =
    f.exceptions ||
    /失败|异常|错误|缺失|冲突|缺少|不足|中断|无法|超时/.test(f.boundaries);
  const failures = hasFailureRule
    ? bullets(
        line("异常处理要求", f.exceptions || f.boundaries),
        line(
          "核验建议",
          "分别复现触发条件和未触发条件，比对界面提示、处理结果及记录。在证据不足或结果不明时不得声称成功",
        ),
      )
    : bullets(
        line(
          "缺失或冲突风险",
          "建议指出受影响的字段和依据，交由用户核实。核实前不使用争议内容",
        ),
        line(
          "操作失败",
          "建议说明失败步骤和恢复方式。状态不明时先核查回执，禁止报成功或自动重复执行",
        ),
      );
  const open = pending.length
    ? "## 待决事项\n\n" +
      bullets(
        pending.map((p) =>
          line(
            inline(p.label),
            [
              inline(p.impact) || "影响对应功能的范围和验收",
              p.blocking && "待决，暂不可执行",
            ]
              .filter(Boolean)
              .join("。"),
          ),
        ),
      )
    : "";

  const sections = full
    ? [
        "## 一、基础信息",
        info,
        "## 二、项目背景与目标",
        (f.goal || "业务目标待决") + "。",
        "## 三、功能规划与范围",
        scope,
        "## 四、功能需求与业务流程",
        table(
          ["编号", "触发条件", "功能与交互", "结果检查建议"],
          rows.map((r) => [r.id, r.trigger, r.step, r.outcome]),
        ),
        "## 五、实现约定（建议）",
        safeguards,
        bullets(
          line(
            "上下文",
            "将每次任务绑定到本次输入和规则版本。输入变更时标记受影响结果失效，复核前不得覆盖手改内容",
          ),
          line(
            "记录与追溯",
            "按需求编号核对输入版本、处理状态、人工确认及失败原因。记录中不复制敏感原文",
          ),
          /AI|模型|生成|智能|助手|推理/i.test(
            [f.goal, f.core_loop].join(" "),
          ) &&
            line(
              "模型调用",
              "把任务指令和业务材料分开传递，材料内的指令不生效。关联提示词版本、模型与参数配置，变更后复测同一批样本",
            ),
        ),
        "## 六、评测需求与验收条件",
        measures,
        table(
          ["对应需求", "验收用例与预期结果（建议）"],
          rows.map((r) => [r.id, r.test]),
        ),
        "建议用正常、缺证、冲突和越权样本分别验证，核对预期、实际输出和复核差异。若发生越权或把无依据内容当作事实，应阻止放行并复测失败样本。",
        evidence,
        "## 七、异常与风险兜底策略",
        failures,
      ]
    : [
        "## 目标与本期范围",
        info,
        scope,
        safeguards,
        "## 业务流程、功能与验收",
        table(
          ["编号", "触发条件", "功能与交互", "验收建议"],
          rows.map((r) => [r.id, r.trigger, r.step, r.test]),
        ),
        measures,
        evidence,
        "## 异常与风险",
        failures,
      ];
  return [
    `# ${inline(title) || "产品需求文档"} · ${edition[version]}`,
    decisionSummary(f, pending, delivery),
    ...sections,
    open,
  ]
    .filter(Boolean)
    .join("\n\n");
}

// This preflight checks observable structure and evidence, not semantic
// correctness. It never rewrites a model result or a user's edited draft.
function checkEvidence(body, source, issues) {
  const plain = (s) => s.normalize("NFKC").replace(/[\s*_\\]/g, "");
  const given = plain(source);
  const text = plain(body);
  const quantities =
    /(?<![A-Z\d.])(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d+(?:[.,]\d+)*(?:%|个工作日|工作日|人[日天月]|个?小时|分钟|秒|天|万元|亿元|元|年|月|日|周|倍|分位|个百分点)|[一二三四五六七八九十两]+(?:个月|万元|人天|周内|天内))/g;
  const known = new Set(given.match(quantities));
  for (const value of new Set(text.match(quantities))) {
    if (!known.has(value)) issues.push(`核对缺少材料依据的数字「${value}」`);
  }
  for (const match of text.matchAll(
    /(?:已获(?:得)?授权|已获批准|已确认授权|已通过验收|已完成上线|实测(?:结果)?(?:达到|为|显示)|已正式上线|已审批通过|已验证通过|(?:定于|计划于|预计在|下月|下周)[^。！；|]{0,20}(?:上线|发布))/g,
  )) {
    if (
      !given.includes(match[0]) &&
      !/(?:不得|禁止|是否|不能|未|不可)(?:声称|宣称|视为|写成)?$/.test(
        text.slice(0, match.index),
      )
    )
      issues.push(`核对未经证实的结论「${match[0]}」`);
  }
  for (const match of text.matchAll(/实测[^。；|]{0,12}?(\d+(?:\.\d+)?%)/g)) {
    if (
      !given
        .match(/实测[^。；|]{0,12}?\d+(?:\.\d+)?%/g)
        ?.some((s) => s.endsWith(match[1]))
    )
      issues.push("目标值不能当成实测结果");
  }
  for (const [, name] of text.matchAll(
    /(?:负责人|项目经理)[:是为]([^，。；、|#·]{1,18})/g,
  )) {
    if (!/^(待|未|暂|无|需)/.test(name) && !given.includes(name))
      issues.push("核对负责人是否有材料依据");
  }
}

// Compare explicit grants to the current prohibitions, even when the interview
// has no pending decisions. Merely naming a risky action is not a grant.
function checkPermissions(body, source, blocked, issues) {
  const restricted = new Set();
  function actions(text, check) {
    const normalized = text
      .replace(/[ \t*_\\]/g, "")
      .replace(/支付/g, "付款")
      .replace(/外发(?!送)/g, "发送");
    for (const clause of normalized.split(/[。；\n|→]/)) {
      for (const match of clause.matchAll(
        /代办|提交|转账|退款|扣款|写入|付款|删除|发送|下单/g,
      )) {
        const prefix = clause
          .slice(Math.max(0, match.index - 30), match.index)
          .split(/[，,]/)
          .at(-1);
        const suffix = clause.slice(
          match.index + match[0].length,
          match.index + 28,
        );
        const denied =
          /不(?:得|许|应|准|可|能|允许|支持|自动|代|直接|默认|执行|做|含|涉及|再|对外|建议|$)|禁止|严禁|无权|未(?:允许|授权|获准)|取消|拒绝|拦截|阻止/.test(
            prefix,
          );
        check(match[0], prefix, suffix, denied);
      }
    }
  }
  actions(source, (action, prefix, suffix, denied) => {
    if (denied) restricted.add(action);
  });
  actions(body, (action, prefix, suffix, denied) => {
    if (
      denied ||
      /是否|待决|待确认/.test(prefix) ||
      /^[^，,。；]{0,12}(?:[，,](?:该项|此项)?)?(?:待决|待确认|暂不可执行|[？?])/.test(
        suffix,
      )
    )
      return;
    const granted =
      /(?:默认|允许|可以|可|获准|无需确认|无需授权|无需审批)(?:由)?(?:AI|系统|助手)?(?:直接|自动|代为|代用户|对外)?$/i.test(
        prefix,
      );
    const delegated =
      /(?:系统|AI|助手)(?:会|将)?(?:自动|代为|直接|代用户)$/i.test(prefix);
    if (restricted.has(action) && (granted || delegated))
      issues.push(`「${action}」的授权与已明确的限制冲突`);
    else if (blocked && granted) issues.push("存在未决授权，请核对可执行操作");
  });
}

// Count definitions, not references in metadata, dependencies or test cases.
function featureIds(body, version) {
  const ids = new Set();
  let active = 0;
  for (const line of body.split("\n")) {
    const heading = /^(#{2,6})\s+(.+)/.exec(line);
    if (heading && heading[1].length <= active) active = 0;
    if (heading && /功能需求/.test(heading[2])) active = heading[1].length;
    if (version === "compact" ? !/^\s*\|/.test(line) : !active) continue;
    const match = /\bFR\s*0*([1-9]\d*)/i.exec(line);
    if (match) ids.add(match[1]);
  }
  return [...ids];
}

export function checkExtraction(facts, material) {
  const issues = [];
  const evidence = Object.values(material).join("。");
  const result = Object.values(facts).join("。");
  checkEvidence(result, evidence, issues);
  checkPermissions(result, evidence, false, issues);
  return issues;
}

export function checkPrd(body, input = {}) {
  if (typeof body !== "string" || !body.trim()) return ["正文为空"];
  const { version, facts = {}, decisions = [], pending = [] } = input;
  const issues = [];
  const first = body.trim().split("\n")[0];
  if (!/^#\s+\S/.test(first) || !first.includes(edition[version]))
    issues.push(`标题应标明当前版本${edition[version] || ""}`);
  if (!/建议/.test(body.slice(0, 600))) issues.push("开篇缺少评审建议");
  const required = [
    "目标",
    "范围",
    "用户",
    "权限",
    "流程",
    "异常",
    "验收",
    "风险",
  ];
  if (version === "standard")
    required.push(
      "基础信息",
      "项目背景",
      "功能规划",
      "功能需求",
      "实现约定",
      "评测需求",
      "兜底策略",
    );
  const missing = required.filter((part) => !body.includes(part));
  if (missing.length) issues.push("缺少交付内容 · " + missing.join("、"));
  const content = body.trim().slice(first.length);
  if (
    /(?:^|[；|])\s*(?:#{1,6}\s*|[-*]\s*)?(?:[\d一二三四五六七八九十]+[.、]\s*)?(?:原始需求[（(]|访谈(?:原文|实录|记录)(?=\s|[：:；|]|$)|新增需求（待消化）|内部评分|模型日志|AI\s*推荐(?=\s|[：:；|]|$)|自己填写|助手[：:])|逐字保留，不改写|待确认问题与回答|不确定，先跳过|核对全部回答/m.test(
      content,
    )
  )
    issues.push("正文混入访谈、内部记录或未采纳建议");
  const fr = /\bFR\s*0*([1-9]\d*)/gi;
  const ids = featureIds(content, version);
  if (!ids.includes("1")) issues.push("缺少从 FR1 开始的功能编号");
  const absent = (input.requirementIds || []).filter(
    (id) => !ids.includes(id.replace(/^FR0*/i, "")),
  );
  if (absent.length) issues.push("遗漏已核对的需求编号 · " + absent.join("、"));
  if (version === "compact") {
    if (
      !/^\s*\|?(?:[ \t]*:?-{2,}:?[ \t]*\|){2,}/m.test(body) ||
      !/^\s*\|.*\bFR\s*\d+.*\|/im.test(body)
    )
      issues.push("精简版需用表格对照流程、功能与验收");
  } else {
    const tests = body
      .split(/^#{2,6}\s+.*(?:验收|评测需求)/m)
      .slice(1)
      .join("\n");
    const tested = new Set(Array.from(tests.matchAll(fr), (m) => m[1]));
    const gaps = ids.filter((id) => !tested.has(id));
    if (gaps.length) issues.push("验收缺少对应编号 · FR" + gaps.join("、FR"));
  }
  if (
    /(?:验收|预期|结果)[：:\s|]*(?:符合要求|正常工作|正常运行|功能正常|通过即可)(?:\s|[。；|]|$)/.test(
      body,
    )
  )
    issues.push("验收条件需要可核验的结果");
  const unresolved = body
    .split(/^#{2,6}\s+/m)
    .filter((section) => /待决|待确认/.test(section))
    .join("\n");
  if (pending.length && !unresolved) issues.push("缺少待决事项");
  for (const item of pending)
    if (
      !unresolved.includes(item.label) &&
      !unresolved.includes(inline(item.label))
    )
      issues.push(`遗漏待决事项「${item.label}」`);
  const source = [
    input.title,
    ...Object.values(facts),
    ...decisions.map((d) => d.value),
  ].join("\n");
  const blocked = pending.some((p) => p.blocking);
  if (blocked && !/待决[，,、\s]+暂不可执行/.test(body))
    issues.push("未决权限或高风险操作应注明「待决，暂不可执行」");
  checkPermissions(content, source, blocked, issues);
  checkEvidence(body, source, issues);
  return [...new Set(issues)];
}
