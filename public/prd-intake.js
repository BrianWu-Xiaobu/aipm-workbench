// Agent Workshop intake_agent.py / chat.py, MIT attribution in skills/aipm-prd/workshop.
// Material is evidence. Only the gap planner may introduce proposed options.
export const labels = {
  goal: "目标",
  users: "用户",
  core_loop: "核心闭环",
  deliverable: "交付物",
  boundaries: "权限与边界",
  constraints: "资料与约束",
  purpose: "评审用途",
  scope: "本期范围",
  exceptions: "异常处理",
  acceptance: "验收口径",
  metadata: "基础信息",
};
export const unsure = (s) =>
  /^(?:用户)?(?:暂时?|还|尚|先)?(?:不确定|不知道|没想好|没想清楚|没想|跳过|待定|说不清|待确认|未知|不清楚|未确定|未明确|未定)(?:[，, ]先跳过)?[。！!？?]?$/.test(
    s.trim(),
  );
const join = (...values) => [...new Set(values.filter(Boolean))].join("；");
const tags = {
  goal: /^(?:产品|业务|项目|本期)?(?:需求|目标|背景与目标|背景|痛点)$/,
  users: /^(?:目标|使用|核心|首批)?(?:用户|角色|人员|人群|对象|使用者)$/,
  core_loop: /^(?:核心|主|业务|使用|操作)?(?:流程|闭环|路径|步骤)$/,
  deliverable: /^(?:输出|产物|结果|交付物|交付内容|输出格式)$/,
  boundaries: /^(?:禁止|权限|权限与边界|边界|红线|限制|不能做的事|安全要求)$/,
  constraints: /^(?:来源|资料|材料|输入|数据源|数据来源|约束|资料与约束|依赖)$/,
  purpose: /^(?:用途|文档用途|评审目标|评审用途)$/,
  scope: /^(?:范围|本期范围|本期|排除项|非目标|不做)$/,
  exceptions: /^(?:异常|异常处理|例外|兜底|失败处理)$/,
  acceptance: /^(?:验收|验收条件|验收标准|成功标准|指标|验收口径|成功指标)$/,
  metadata: /^(?:负责人|版本|产品名称|关联材料|关联文档|基础信息|需求编号)$/,
};
function parts(idea) {
  // Keep the content under a recognized Markdown heading with that heading.
  let section = "",
    privateLevel = 0;
  const rows = [];
  for (const raw of idea.split(/\r?\n/)) {
    const heading = /^#{1,6}\s*(.+)/.exec(raw);
    const level = raw.match(/^#+/)?.[0].length || 0;
    if (level && level <= privateLevel) privateLevel = 0;
    if (
      /^(?:#+\s*)?(?:\d+[.、]\s*)?(?:待确认问题与回答|访谈(?:实录|原文|记录)|模型日志|内部评分|新增需求（待消化）)\s*$/.test(
        raw.trim(),
      )
    )
      privateLevel = level || 6;
    if (
      privateLevel ||
      /^\s*(?:[-*>]\s*)?(?:AI\s*推荐|助手[：:]|推荐理由|原始需求（逐字保留)/.test(
        raw,
      )
    )
      continue;
    if (heading) section = "";
    const line = raw
      .replace(/^#{1,6}\s*|^[-*]\s+|^\s*\d+[.、]\s*/g, "")
      .replaceAll("**", "")
      .trim();
    if (heading && Object.values(tags).some((r) => r.test(line))) {
      section = line;
      continue;
    }
    if (heading && level === 1) {
      rows.push({ tag: "metadata", value: line });
      continue;
    }
    if (heading || /^\|[-: |]+\|?$/.test(line)) continue;
    for (const item of line.split(
      /[。；;]|[，,](?=[^，,：:]{1,8}[：:]|禁止|不得|不允许|仅限|只读|不能|不支持|缺少|失败时|无权限|异常时|本期|目标是|提高|减少|降低)/,
    )) {
      const s = item.trim().replace(/^\|\s*|\s*\|$/g, "");
      if (!s) continue;
      const [, key, val] = /^([^:：|]{1,12})[：:|]\s*(.+)$/.exec(s) || [];
      const name = key?.trim() || section;
      const tag = Object.keys(tags).find((k) => tags[k].test(name));
      const keepLabel =
        /禁止|不做|非目标|排除项/.test(name) || tag === "metadata";
      rows.push({
        tag,
        value:
          tag && keepLabel ? name + " · " + (val || s) : tag && val ? val : s,
      });
    }
  }
  return rows;
}

export function extract(material) {
  const { idea, role, flow, output, rules, permission, failure } = material;
  // A local change request narrows the scope even when it follows a long PRD.
  const local = idea
    .match(
      /(?:本次|本期|这次|现在)(?:只|仅)(?:需|要|需要)?(?:修改|调整|改|替换)[^。；\n]{0,56}(?:按钮|文案|标签|提示语|文字|措辞)[^。；\n]*/g,
    )
    ?.at(-1);
  const rows = parts(idea);
  // Apply explicit withdrawals before inferring outputs. Keep the original
  // material for review but never turn a withdrawn step into an active FR.
  for (const [index, row] of rows.entries()) {
    const change = row.value.match(
      /(?:已取消|不再支持|本期不做|明确取消)([^，,；。]+)(?:[，,](?:改为)?(.+))?/,
    );
    if (!change) continue;
    const [, removed, replacement] = change;
    for (const old of rows.slice(0, index)) {
      if (old.tag === "boundaries" || /禁止|不得|不允许/.test(old.value))
        continue;
      old.value = old.value
        .replaceAll(removed, () => replacement || "")
        .replace(/(?:→|->)\s*$/, "");
    }
    row.tag = "scope";
  }
  const tagged = (k) =>
    join(...rows.filter((x) => x.tag === k).map((x) => x.value));
  if (local && !/同时|一并|并且|还要/.test(local)) {
    return {
      goal: local,
      users: role || tagged("users"),
      core_loop: local,
      deliverable: "更新后的界面文案",
      boundaries: "只调整文案，不改变原操作和权限",
      constraints: "沿用现有页面和交互",
      scope: local,
      exceptions: "",
      acceptance: tagged("acceptance").includes("文案")
        ? tagged("acceptance")
        : "",
      purpose: "局部文案调整",
      metadata: tagged("metadata"),
    };
  }
  const plain = rows.filter((x) => !x.tag).map((x) => x.value);
  const matches = (re) => join(...plain.filter((s) => re.test(s)));
  const path =
    flow ||
    tagged("core_loop") ||
    matches(
      /→|->|然后|再由|(?:输入|提交|打开|选择|上传|导入|粘贴|点击|提供|录入|勾选|选择).+(?:得到|看到|显示|提示|导出|生成|输出|返回|整理|查看|下载|校验|保存|检查|查询|拦截|完成)/,
    ).replace(
      /^(?:帮助?|给|供|面向)[^，,；。]{1,22}[，,](?=(?:输入|点击|上传|选择|系统|打开|文件|用户))/,
      "",
    );
  const end = path.split(/→|->/).at(-1)?.trim() || "";
  const action =
    /(?:输出|导出|返回|生成|显示|得到|交付|下载|拿到|产出)\s*([^，,。；！]+)/;
  const outcome =
    output ||
    tagged("deliverable") ||
    end.match(action)?.[1] ||
    (path !== end && end) ||
    plain.map((x) => x.match(action)?.[1]).find(Boolean) ||
    "";
  const user =
    plain
      .join("。")
      .match(
        /(?:供|帮助?|给|面向|服务于|用于|让)([^，,。；]{1,16}?)(?:自助|自动|定位|使用|用来|可以|快速|做|处理|解决|核对|查|生成|整理|写|检查|分析|提交|上传|导出|完成|通过|用|[，,。；]|$)/,
      )?.[1] ||
    plain
      .join("。")
      .match(
        /(?:^|[。 ，])([\u4e00-\u9fa5]{1,8}?(?:员|经理|主管|客服|编辑|店长|老师|学生|教师|用户|顾客|运营|财务|护士|设计师|同事))(?=输入|上传|导入|点击|选择|打开|可以|需要|希望|查看|提交|使用|通过|想|提供)/,
      )?.[1];
  const aim = matches(/目标是|希望|提升|减少|降低|避免|提高|缩短|解决/);
  const goal =
    tagged("goal") ||
    (aim && plain[0] && !aim.includes(plain[0]) ? join(plain[0], aim) : aim) ||
    plain[0] ||
    path ||
    outcome ||
    tagged("metadata");
  const facts = {
    goal,
    users:
      role ||
      tagged("users") ||
      (/^(助手|系统|机器人|AI)/i.test(user) ? "" : user) ||
      "",
    core_loop: path,
    deliverable: outcome,
    boundaries: join(
      rules,
      permission,
      tagged("boundaries"),
      matches(
        /禁止|不[得能可许]|不允许|严禁|不代|不外发|不保存|只读|只[允许能做]|仅限|仅供|仅可|仅允许|经.+确认|需.+授权|无权/,
      ),
    ),
    constraints:
      tagged("constraints") ||
      matches(
        /接入|调用|依[据赖]|根据|来自|数据源|对接|知识库|手册|仅参考|仅使用|只用|只读|上传.{0,18}(?:文件|资料|材料|附件|文档|照片|图片|表格)|无需外部/,
      ),
    acceptance:
      tagged("acceptance") ||
      matches(
        /算做成|验收|成功标准|通过条件|[0-9一二两三四五六七八九十百]+(?:秒|分钟|小时|[%％]|次以内|天内)/,
      ),
    purpose:
      tagged("purpose") ||
      matches(
        /是否试点|只[做需].{0,6}试点|决定.{0,8}试点|方向评审|研发评审|开发验收|交给研发|安排开发|供研发/,
      ),
    exceptions: join(
      failure,
      tagged("exceptions"),
      matches(
        /异常|失败|缺少|缺失|超时|不足时|冲突时|缺项|缺证|无结果|查不到|为空|找不到|无权限/,
      ),
    ),
    scope:
      tagged("scope") ||
      matches(/本期|首期|暂不|范围|不做|不含|不支持|取消了|已取消|只做/),
    metadata: tagged("metadata") || matches(/版本号|负责人|https?:\/\//),
  };
  const rest = plain.filter(
    (s) => !Object.values(facts).some((v) => v?.includes(s)),
  );
  if (rest.length) facts.scope = join(facts.scope, ...rest);
  return facts;
}

// The alternatives are mutually exclusive decisions, never default answers.
const prompts = {
  goal: [
    "这次最想解决哪类问题？",
    ["减少重复操作", "减少遗漏和错误", "统一不同人员的处理标准"],
    "优先比较现有步骤和用时，便于验证改动价值",
    "决定优先优化的环节和验证方式",
  ],
  users: [
    "第一批由谁直接使用？",
    ["一线经办人", "负责复核的人员", "管理和配置规则的人员"],
    "经办人最接近实际输入和交付过程，便于发现断点",
    "影响入口、可见资料和权限分配",
  ],
  core_loop: [
    "任务从发起到交付，采用哪条路径？",
    [
      "逐条输入 → 即时处理 → 用户核对结果",
      "批量导入 → 后台处理 → 下载结果",
      "系统触发 → 人工复核 → 通知结果",
    ],
    "逐条核对便于尽早发现错误，也无需先接入其他系统",
    "影响触发方式、处理状态和交付入口",
  ],
  deliverable: [
    "用什么结果作为任务完成的标志？",
    [
      "页面展示可核对的结果",
      "交付可编辑的文件",
      "返回可供系统读取的结构化记录",
    ],
    "先让使用者在当前页面核对，可减少跨工具切换",
    "影响结果形态和验收位置",
  ],
  boundaries: [
    "系统最多可以替用户做到哪一步？",
    [
      "仅提供建议，由用户自行处理，不代办",
      "仅准备可修改的草稿，不对外提交",
      "有权限者逐次确认后才可执行，并核对回执",
    ],
    "仅提供建议可先验证价值，避免未经授权改变业务状态",
    "操作权限未明确，不能代用户执行或对外提交",
  ],
  constraints: [
    "可用的依据限定在哪里？",
    [
      "仅使用本次提供的材料",
      "另可读取已获授权的内部资料",
      "仅查指定的公开来源",
    ],
    "限定在本次材料，便于逐条核对来源并控制访问范围",
    "影响取数范围、访问授权与证据追溯",
  ],
  exceptions: [
    "缺少依据或内容冲突时，下一步怎么处理？",
    [
      "标出受影响项，保留其余结果供核对",
      "暂停整项任务，补齐后继续",
      "转交指定人员复核后再处理",
    ],
    "保留已有工作，同时让有疑问的内容清楚可见",
    "影响阻断条件和恢复入口",
  ],
  acceptance: [
    "以哪种方法判断这次改动值得继续？",
    [
      "对照同一组任务，记录完成用时和错误",
      "逐项对照人工核验的样本，检查遗漏与误报",
      "让目标用户走完主路径，记录中断和返工",
    ],
    "用相同任务同时检查效率与错误，避免只看速度",
    "影响样本选择、检查方式和放行判断",
  ],
  purpose: [
    "这份文档这次要支持什么决定？",
    ["判断是否先做小范围试点", "协调多方确定范围和责任", "交给研发实现和验收"],
    "先界定试点，便于用有限投入验证收益",
    "影响本次决策范围与实现细节深度",
  ],
  scope: [
    "本期交付到哪个环节？",
    ["仅覆盖主路径", "同时处理主要例外", "同时覆盖跨角色交接"],
    "先验证主路径能否闭环，减少一次性改动",
    "影响本期交付边界",
  ],
};
export const risky = (s) =>
  /付款|支付|删除|转账|代(?:为|办|提交)|直接提交|自动提交|写入|下单|退款|扣款|对外发送/.test(
    s
      .replace(
        /(?:查询|查看|核对|显示|读取)?(?:退款|支付|转账|付款)(?:状态|进度|记录|明细|凭证)/g,
        "",
      )
      .replace(
        /(?:不允许|不支持|不代为|不做|不含|不可|不|禁止|不得|不涉及|无需|不执行|不对外|不自动|不直接|不再|未授权|取消)(?:自动|直接|代为|对外)?(?:付款|支付|删除|转账|代办|提交|写入|下单|退款|扣款|发送)/g,
        "",
      ),
  );

export function gaps(facts, preference) {
  const missing = ["goal", "users", "core_loop", "boundaries"].filter(
    (k) => !facts[k],
  );
  const subject = [facts.goal, facts.core_loop, facts.deliverable].join("。");
  const produces =
    /自动|生成|汇总|抽取|核对|整理|校验|计算|批量|对比|预测|识别|编写|检查|审核|审批/.test(
      subject,
    );
  if (
    !facts.deliverable &&
    facts.core_loop &&
    produces &&
    !/查看|展示|提示|保存|拦截|复制|校验|切换|筛选|排序/.test(facts.core_loop)
  )
    missing.push("deliverable");
  if (
    !facts.constraints &&
    produces &&
    /资料|依据|来源|检索|知识|数据|文件|系统|材料|文档|上传/.test(subject)
  )
    missing.push("constraints");
  if (
    !facts.exceptions &&
    (produces || risky(subject)) &&
    !/异常|缺|失败|超时|冲突|无权/.test(facts.boundaries)
  )
    missing.push("exceptions");
  if (
    !facts.acceptance &&
    /效率|准确|错误|减少|提升|提高|降低|缩短|节省|返工|漏|耗时/.test(facts.goal)
  )
    missing.push("acceptance");
  if (
    !facts.purpose &&
    preference === "auto" &&
    missing.length &&
    produces &&
    !risky(subject) &&
    !/研发|试点|多角色|跨部门/.test(subject)
  )
    missing.push("purpose");
  return missing;
}

export function fallback(focus, facts) {
  const funds = /退款|扣款|支付|转账|付款/.test(facts.goal + facts.core_loop);
  const financial = {
    boundaries: [
      "资金操作需要谁批准，系统可以执行到哪一步？",
      [
        "仅提供建议，由有权人员线下办理",
        "只准备申请，由经办人自行提交",
        "审批人核对对象、金额并批准后，系统才可执行并查验回执",
      ],
      "先保留人工办理，避免未获批准就改变资金状态。",
      "审批和资金写入权限未明确，禁止代用户执行",
    ],
    exceptions: [
      "请求重复或没有收到资金操作回执时，怎样避免重复执行？",
      [
        "按业务单号查原结果，未查明前禁止重发",
        "冻结申请并转人工对账",
        "停在草稿，只允许人工线下核验",
      ],
      "先查原结果，避免把超时误判为失败并重复扣付。",
      "未核清原结果前不能重复执行",
    ],
  };
  const [text, options, reason, impact] =
    (funds && financial[focus]) || prompts[focus];
  return {
    id: focus,
    focus,
    label: labels[focus],
    scene: (facts.goal || facts.core_loop || "当前需求").slice(0, 72),
    text,
    options: [...options],
    recommended: 0,
    reason,
    impact,
    blocking:
      ["boundaries", "constraints"].includes(focus) ||
      (funds && focus === "exceptions"),
  };
}

// A generic restriction on one action says nothing about a different one.
// Identify concrete actions separately from informational queries about them.
export function permissionGaps(facts) {
  const subject = [
    facts.goal,
    facts.core_loop,
    facts.deliverable,
    facts.scope,
  ].join("。");
  const active = subject
    .split(/[。；，,]|→|->/)
    .filter(
      (s) =>
        !/不支持|不做|不含|禁止|不得|不可|不能|不允许|已取消|无需|不再|不代|只读|查(?:询|看)|进度|状态|记录|凭证/.test(
          s,
        ),
    )
    .join("。");
  const actions = [
    "付款",
    "转账",
    "支付",
    "删除",
    "下单",
    "扣款",
    "写入",
    "代提交",
    "自动提交",
    "自动退款",
    "对外发送",
  ];
  const missing = actions.filter((action) => {
    if (!active.includes(action)) return false;
    return !facts.boundaries
      .split(/[；。]/)
      .some(
        (rule) =>
          rule.includes(action) &&
          /禁止|不得|不允许|确认|批准|授权|仅限|本人|只允许|仅允许/.test(
            rule,
          ) &&
          !/待定|未确认|待确认|未知/.test(rule),
      );
  });
  return missing.map((action) => ({
    id: "permission_" + actions.indexOf(action),
    focus: "boundaries",
    label: action + "的执行权限",
    scene: "当前流程涉及「" + action + "」，必须明确谁能操作以及如何确认。",
    text: "谁可以执行「" + action + "」？",
    options: [
      "仅展示信息，不执行" + action,
      "只生成待办，由有权限的人员自行" + action,
      "有权限者逐次确认后系统才可" + action + "，并核对回执",
    ],
    recommended: 0,
    reason: "先保留人工操作路径，可避免越权和重复执行。",
    impact: "未明确审批人和成功回执前，禁止执行" + action,
    blocking: true,
  }));
}

// Optional decisions are tied to a concrete signal in the material. A short
// description of a simple operation must not trigger a generic questionnaire.
export function scenarioCards(facts) {
  const scope = [
    facts.goal,
    facts.core_loop,
    facts.deliverable,
    facts.scope,
  ].join("。");
  const all = Object.values(facts).join("。");
  const cards = [];
  if (
    /数据错误|事实准确|数字准确|数据准确|核对数字|事实错误|数据一致/.test(
      scope,
    ) &&
    !/溯源|引用|出处|逐项核验|人工核对|原文对照|来源位置/.test(all)
  ) {
    cards.push({
      id: "evidence",
      focus: "acceptance",
      label: "关键数据核验",
      scene: "结果交付前，使用者需要判断关键数据是否有依据。",
      text: "发现可疑数据时，使用者在哪里核对原值？",
      options: [
        "在结果旁查看对应原文和出处",
        "导出独立核对表，由复核人逐项比对",
        "仅显示风险标记，使用者自行查找原材料",
      ],
      recommended: 0,
      reason: "就地核对可以减少查找时间，但需要保留结果和原文之间的关联。",
      impact: "影响结果页面、取证位置和错误判定方法",
      blocking: false,
    });
  }
  if (
    /长任务|批量生成|后台处理|异步任务/.test(scope) &&
    !/断点|恢复|重试|重新进入|继续处理|中断/.test(all)
  ) {
    cards.push({
      id: "resume",
      focus: "exceptions",
      label: "任务恢复",
      scene: "任务尚未结束，用户离开页面后再次返回。",
      text: "如何处理未完成的工作？",
      options: [
        "保留进度，核对状态后从中断处继续",
        "只展示已完成项，未完成项由用户另行发起",
        "停止整批，仅保留原始输入供用户重新确认",
      ],
      recommended: 0,
      reason: "保留进度可减少返工，需要记录已经完成的步骤。",
      impact: "影响进度留存、失败恢复和防重处理",
      blocking: false,
    });
  }
  return cards;
}
