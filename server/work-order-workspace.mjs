export class WorkOrderWorkspaceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

import { recalculateStudentCapabilities } from "./capability-score-service.mjs";
import { recalculateLearningRunClosure } from "./learning-run-closure-service.mjs";
import { gradeWork, isValidEventDecision, isValidEventReason } from "../domain/work-order-policy.mjs";

function parse(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function workOrderSeed() {
  return {
    objectives: {
      knowledge: ["掌握索赔成立条件与常见起因", "掌握工期、费用索赔的分析计算方法", "理解索赔申请书基本内容、程序与争议处理"],
      ability: ["分析国际复杂项目的工期与费用索赔", "协助项目负责人撰写并按程序提交索赔申请"],
      quality: ["有操守、有情怀、有创新", "以细心、恒心、精心和责任心保全证据", "践行精益求精、吃苦耐劳、诚实守信的大国建造精神"],
    },
    stages: [
      { id: "accept", phase: "课前", title: "任务接单", detail: "阅读工单并完成索赔资格投票与学习需求调查", minutes: 5 },
      { id: "prepare", phase: "课前", title: "任务准备", detail: "阅读案例、查看知识图谱并完成项目小组角色分工", minutes: 5 },
      { id: "pretest", phase: "课前", title: "先学先测", detail: "学习工期、费用与共同延误材料并完成课前诊断", minutes: 15 },
      { id: "ideology_read", phase: "课前", title: "思政先读", detail: "思考索赔职业规范、诚信申报与证据保全", minutes: 5 },
      { id: "analyze", phase: "课中", title: "任务分析", detail: "解读目标、成果与量规，讨论大国建造的专业担当", minutes: 3 },
      { id: "knowledge", phase: "课中", title: "知识准备", detail: "围绕 7 项事件完成可索赔性、共同延误及计算口径研判", minutes: 20 },
      { id: "implement", phase: "课中", title: "任务实施", detail: "完善事件表并编制工期、费用和索赔申请书", minutes: 20 },
      { id: "evaluate", phase: "课中", title: "任务评价", detail: "以业主、监理、承包人、仲裁者视角完成互评与修订", minutes: 26 },
      { id: "review", phase: "课中", title: "任务回顾", detail: "记录差错、改进意见与下一轮修订计划", minutes: 2 },
      { id: "summary", phase: "课中", title: "知识总结", detail: "归纳索赔事件分析、申请与谈判知识结构", minutes: 2 },
      { id: "ideology", phase: "课中", title: "思政心语", detail: "用一句话表达大国建造的职业规范与责任", minutes: 2 },
      { id: "extend", phase: "课后", title: "拓展·后测·实践", detail: "对照量规优化成果、完成 10 题后测并参与最佳申请表互评", minutes: 40 },
    ],
    implementation: [
      { id: "case-review", order: 1, title: "案例回顾", stage: "成果唤醒", task: "提交课前“建工先读”案例分析成果，由小组代表说明索赔判断与现场管理疏漏。", deliverable: "案例分析结论与小组汇报记录", entry: "evidence", minutes: 3 },
      { id: "ai-support", order: 2, title: "AI 支招", stage: "证据补强", task: "针对签证不完整问题，提出现场勘验、阻工记录、村民证言、地质现状等补证方案，并说明诚信申报边界。", deliverable: "AI 质询后的证据补强清单", entry: "evidence", minutes: 3 },
      { id: "followup-time", order: 3, title: "案例跟进 1", stage: "工期索赔", task: "复核事件 1—4 的可索赔性、程序与工期影响，形成逐项判断。", deliverable: "事件 1—4 工期索赔计算表", entry: "events", eventIds: ["event-1", "event-2", "event-3", "event-4"], minutes: 5 },
      { id: "followup-cost", order: 4, title: "案例跟进 2", stage: "费用索赔", task: "复核事件 5—7 的责任、人工机械投入与综合费率，形成逐项费用计算。", deliverable: "事件 5—7 费用索赔计算表", entry: "events", eventIds: ["event-5", "event-6", "event-7"], minutes: 4 },
      { id: "followup-guarantee", order: 5, title: "案例跟进 3", stage: "保函手续费", task: "依据预付款保函金额 1000 万元、手续费率 0.7‰、延期 1 年，计算可主张的保函手续费。", deliverable: "保函手续费计算式与金额（万元）", entry: "evidence", minutes: 2 },
      { id: "claim-peer-review", order: 6, title: "索赔申报表填写与互评", stage: "成果成稿", task: "小组协作完成索赔申报表，并选择业主、监理工程师、承包人或争议仲裁者角色提出复核意见。", deliverable: "索赔申报表与角色互评意见", entry: "claim", roles: ["owner", "supervisor", "contractor", "arbitrator"], minutes: 3 },
    ],
    warmup: [
      { id: "basis", stem: "业主要求增建 700 米进村支路，承包人能否提出索赔？", options: [{ value: "yes", label: "可以，属于业主提出的合同变更" }, { value: "no", label: "不可以，固定总价项目一律不得索赔" }, { value: "unclear", label: "只有完工后才可以判断" }], answer: "yes", explanation: "业主新增合同工作范围，属于合同变更，是可识别的索赔起因。" },
      { id: "right", stem: "上述变更可能支持承包人主张哪些权利？", options: [{ value: "time_and_cost", label: "工期与费用" }, { value: "cost_only", label: "只能费用" }, { value: "time_only", label: "只能工期" }], answer: "time_and_cost", explanation: "当变更同时影响关键工作持续时间与施工成本时，可分别论证工期和费用。" },
      { id: "notice", stem: "承包人通常应在索赔事件发生后多少天内提交索赔意向通知？", options: [{ value: "7", label: "7 天" }, { value: "14", label: "14 天" }, { value: "28", label: "28 天" }, { value: "60", label: "60 天" }], answer: "28", explanation: "工单采用 28 天通知节点；逾期可能丧失索赔权利。" },
      { id: "ratio", stem: "原合同价 2000 万元、工期 18 个月，新增工作 100 万元，按比例法可索赔多少个月？", options: [{ value: "0.5", label: "0.5 个月" }, { value: "0.9", label: "0.9 个月" }, { value: "1.8", label: "1.8 个月" }, { value: "9", label: "9 个月" }], answer: "0.9", explanation: "100 ÷ 2000 × 18 = 0.9 个月。复杂项目还应结合网络计划复核关键线路影响。" },
    ],
    events: [
      { id: "event-1", title: "挖掘机大修延误 2 天", fact: "承包人自有设备故障，另有 10 个工日窝工。", expectedClaimable: false, expectedDays: 0, expectedCost: 0, explanation: "设备维护属于承包人施工组织责任，通常不能向业主索赔。" },
      { id: "event-2", title: "发现不可预见软弱夹层", fact: "5 月 15 日监理下令停工并组织地质复核，5 月 20 日恢复。", expectedClaimable: true, expectedDays: 5, expectedCost: 0, explanation: "不可预见的不利物质条件可支持工期索赔，影响期为 5 月 15 日至 19 日，共 5 天。" },
      { id: "event-3", title: "罕见暴雨停工", fact: "5 月 20 日至 22 日发生超出正常气候范围的暴雨。", expectedClaimable: true, expectedDays: 3, expectedCost: 0, explanation: "异常气候可支持 3 天工期索赔；本工单口径下通常不支持对应停工费用。" },
      { id: "event-4", title: "抢修永久道路", fact: "5 月 23 日按指令修复非承包人原因损坏的永久道路。", expectedClaimable: true, expectedDays: 1, expectedCost: 0, explanation: "非承包人责任且按指令实施，支持 1 天工期索赔。" },
      { id: "event-5", title: "异常天气造成 30 个工日窝工", fact: "停工 2 天，现场累计 30 个工日闲置。", expectedClaimable: false, expectedDays: 0, expectedCost: 0, explanation: "按本工单计价口径，异常天气只支持工期，不支持该项费用。" },
      { id: "event-6", title: "道路抢修投入 20 个工日", fact: "人工单价 100 元/工日，综合费率 35%。", expectedClaimable: true, expectedDays: 0, expectedCost: 2700, explanation: "20 × 100 ×（1 + 35%）= 2700 元。原工单公式文字中的“1000”与结果矛盾，系统按给定人工单价 100 元校正。" },
      { id: "event-7", title: "场外停电 2 天", fact: "租赁机械 200 元/天，另有 10 个工日按 50 元/工日计窝工补贴。", expectedClaimable: true, expectedDays: 0, expectedCost: 900, explanation: "2 × 200 + 10 × 50 = 900 元。" },
    ],
    procedure: [
      { day: "事件发生后 28 天内", title: "提交索赔意向通知", detail: "说明事件、初步影响和保留索赔权利。" },
      { day: "意向通知后 28 天内", title: "提交详细索赔报告", detail: "列明工期、费用、计算口径和证据附件。" },
      { day: "持续影响期间", title: "滚动报送中间报告", detail: "持续记录数量、人员、机械和关键线路影响。" },
      { day: "影响结束后 28 天内", title: "提交最终索赔报告", detail: "锁定最终天数、金额和完整证据目录。" },
    ],
    rubric: [
      { key: "knowledge", label: "知识掌握", max: 30, detail: "课前测试 10 + 课堂测试 10 + 课后测试 10" },
      { key: "ability", label: "岗位能力", max: 50, detail: "学习成果 28 + 成果汇报 12 + 优化改进 10" },
      { key: "quality", label: "职业素养", max: 20, detail: "操守、情怀、创新及细心、恒心、精心、责任心等过程证据" },
    ],
    extension: {
      title: "复杂项目工期延长计算",
      prompt: "土建原工期 21 个月/310 单位，安装原工期 12 个月/70 单位；10%以内数量增加由承包人承担，实际分别完成 430、117 单位。",
      answer: "土建可索赔 5.5 个月，安装可索赔 6.2 个月，合计 11.7 个月。",
    },
  };
}

export async function ensureWorkOrderForCase(pool, caseRow) {
  const [[existing]] = await pool.execute("SELECT id FROM teaching_work_orders WHERE case_id=? LIMIT 1", [caseRow.id]);
  if (existing) return;
  const eventsJson = typeof caseRow.events_json === "string" ? JSON.parse(caseRow.events_json || "[]") : (caseRow.events_json || []);
  const caseEvents = Array.isArray(eventsJson) ? eventsJson : [];
  const warmup = [
    { id: "basis", stem: "本案例中承包人能否提出索赔？", options: [{ value: "yes", label: "可以，存在合同变更或非承包人原因的索赔事件" }, { value: "no", label: "不可以，固定总价/单价合同一律不得索赔" }, { value: "unclear", label: "只有完工后才可以判断" }], answer: "yes", explanation: "当存在合同变更、不可预见条件或非承包人原因的事件时，承包人有权提出索赔。" },
    { id: "right", stem: "本案例可能支持承包人主张哪些权利？", options: [{ value: "time_and_cost", label: "工期与费用" }, { value: "cost_only", label: "只能费用" }, { value: "time_only", label: "只能工期" }], answer: "time_and_cost", explanation: "当事件同时影响关键工作持续时间与施工成本时，可分别论证工期和费用。" },
    { id: "notice", stem: "承包人通常应在索赔事件发生后多少天内提交索赔意向通知？", options: [{ value: "7", label: "7 天" }, { value: "14", label: "14 天" }, { value: "28", label: "28 天" }, { value: "60", label: "60 天" }], answer: "28", explanation: "通常采用 28 天通知节点；逾期可能丧失索赔权利。" },
    { id: "ratio", stem: "原合同价 2000 万元、工期 18 个月，新增工作 100 万元，按比例法可索赔多少个月？", options: [{ value: "0.5", label: "0.5 个月" }, { value: "0.9", label: "0.9 个月" }, { value: "1.8", label: "1.8 个月" }, { value: "9", label: "9 个月" }], answer: "0.9", explanation: "100 ÷ 2000 × 18 = 0.9 个月。复杂项目还应结合网络计划复核关键线路影响。" },
  ];
  const seed = workOrderSeed();
  const eventTasks = caseEvents.length > 0
    ? caseEvents.map((event, index) => ({
        id: `event-${index + 1}`,
        title: event.title || `事件 ${index + 1}`,
        fact: event.detail || event.description || "",
        expectedClaimable: true,
        expectedDays: 0,
        expectedCost: 0,
        explanation: "请根据案例事实和合同条款判断该事件的可索赔性及工期费用影响。",
      }))
    : seed.events;
  await pool.execute(
    `INSERT INTO teaching_work_orders
      (work_order_code,case_id,title,overview,duration_minutes,objectives_json,stages_json,implementation_json,warmup_json,event_tasks_json,claim_procedure_json,rubric_json,extension_json)
     VALUES (?,?,'索赔工期与费用计算任务工单',?,90,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE case_id=VALUES(case_id)`,
    [
      `WO-CASE-${caseRow.id}`, caseRow.id,
      caseRow.project_name ? `基于案例《${caseRow.project_name}》的索赔分析与计算任务。` : "索赔分析与计算任务。",
      JSON.stringify(seed.objectives), JSON.stringify(seed.stages), JSON.stringify(seed.implementation),
      JSON.stringify(warmup), JSON.stringify(eventTasks), JSON.stringify(seed.procedure),
      JSON.stringify(seed.rubric), JSON.stringify(seed.extension),
    ],
  );
}

export async function seedWorkOrder(pool) {
  const [[teacher]] = await pool.execute("SELECT id,class_name FROM users WHERE username='T001' AND role='teacher' LIMIT 1");
  if (!teacher) return;
  const background = "某国际工程土石方施工临近村庄，原计划采用爆破开挖。村民因房屋安全距离不足持续阻工，承包人为恢复生产紧急改用大型机械破碎锤。现场完成了口头沟通和临时指令，但没有同步办妥签字齐全的变更工程量、计价和工期确认。承包人后续提出索赔，业主以程序与证据不完整为由拒绝。学生将以国际工程索赔助理身份，还原事件链，判断索赔资格，计算工期与费用，并提交可审核的项目索赔申请书。";
  await pool.execute(
    `INSERT INTO business_cases
      (case_code,unit_code,project_name,dispute_title,contract_name,contract_amount,claim_amount,role_title,deliverable_name,deliverable_format,deadline,status,lifecycle_status,origin,hot_topic,background,learning_objectives_json,parties_json,events_json,tasks_json,source_notes_json,created_by,reviewed_by,review_comment,reviewed_at,published_at)
     VALUES ('CASE-WO-522','UNIT-05-02','“一带一路”海外交通工程','村民阻工与施工方法变更索赔','国际工程土石方施工合同',481.85,0.36,'国际工程索赔助理','项目索赔申请书','申请书 + 工期费用计算表 + 小组汇报','2026-08-07 17:00:00','工单 5.2.2 进行中','published','manual','海外复杂项目的现场变更、程序时效与证据保全',?,?,?,?,?,?,?,?,'依据教师工单 5.2.2 审核通过',NOW(),NOW())
     ON DUPLICATE KEY UPDATE project_name=VALUES(project_name),dispute_title=VALUES(dispute_title),contract_name=VALUES(contract_name),contract_amount=VALUES(contract_amount),claim_amount=VALUES(claim_amount),role_title=VALUES(role_title),deliverable_name=VALUES(deliverable_name),deliverable_format=VALUES(deliverable_format),deadline=VALUES(deadline),status=VALUES(status),lifecycle_status='published',hot_topic=VALUES(hot_topic),background=VALUES(background),learning_objectives_json=VALUES(learning_objectives_json),parties_json=VALUES(parties_json),events_json=VALUES(events_json),tasks_json=VALUES(tasks_json),source_notes_json=VALUES(source_notes_json),created_by=VALUES(created_by),reviewed_by=VALUES(reviewed_by),review_comment=VALUES(review_comment),reviewed_at=COALESCE(reviewed_at,NOW()),published_at=NOW()`,
    [
      background,
      JSON.stringify(["判断索赔成立条件", "计算工期与费用损失", "完成索赔申请并按程序提交", "用职业操守保全现场证据"]),
      JSON.stringify([
        { role: "承包人", name: "中海外交通工程项目部", stance: "主张阻工与施工方法变更并非自身原因，应补偿工期和费用。" },
        { role: "业主", name: "项目业主代表处", stance: "认为变更未形成完整书面签证，拒绝认可事后索赔。" },
        { role: "监理工程师", name: "国际工程咨询联合体", stance: "要求还原指令、数量、关键线路和实际损失证据。" },
        { role: "属地村民", name: "项目沿线社区", stance: "担忧爆破影响房屋安全，要求调整施工方式。" },
      ]),
      JSON.stringify([
        { date: "05.15", title: "发现软弱夹层并停工", detail: "监理组织地质复核，关键工作受影响。" },
        { date: "05.20", title: "罕见暴雨", detail: "连续三天无法正常组织土石方施工。" },
        { date: "05.23", title: "抢修永久道路", detail: "按现场指令投入人工恢复交通。" },
        { date: "06.02", title: "村民阻止爆破", detail: "房屋安全距离争议导致爆破方案无法执行。" },
        { date: "06.03", title: "改用机械破碎", detail: "为抢工改用破碎锤，但变更签证、数量和计价记录不完整。" },
      ]),
      JSON.stringify(["逐项判断索赔事件是否成立", "计算 9 天工期与 3600 元费用", "补齐索赔程序和证据目录", "提交项目索赔申请书并接受多角色评价"]),
      JSON.stringify(["国际工程施工合同与工程量清单", "监理停工与施工方法变更指令", "村民阻工记录与现场影像", "地质复核、气象与道路抢修记录", "人员机械台班和成本凭证"]),
      teacher.id,
      teacher.id,
    ],
  );
  const [[businessCase]] = await pool.execute("SELECT id FROM business_cases WHERE case_code='CASE-WO-522'");
  const evidence = [
    ["E01", "合同与工程量清单", "合同文件", "确认原施工范围、索赔条款与通知时限", "verified"],
    ["E02", "村民阻工与现场调查记录", "现场日志/影像", "证明阻工事实、发生时间与非承包人原因", "verified"],
    ["E03", "监理停工及变更指令", "监理文件", "连接施工方法变化与业主/监理管理行为", "review"],
    ["E04", "地质、气象与道路抢修记录", "技术及过程资料", "支持软弱夹层、异常天气与道路抢修影响", "verified"],
    ["E05", "变更工程量与计价签证", "现场签证", "确认破碎锤数量、单价和双方书面认可", "missing"],
  ];
  for (const row of evidence) await pool.execute(
    `INSERT INTO case_evidence (case_id,evidence_code,name,source,purpose,status) VALUES (?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE name=VALUES(name),source=VALUES(source),purpose=VALUES(purpose),status=VALUES(status)`,
    [businessCase.id, ...row],
  );
  await pool.execute(
    `INSERT IGNORE INTO case_assignments (case_id,student_id,teacher_id)
     SELECT ?,id,? FROM users WHERE role='student' AND class_name=?`,
    [businessCase.id, teacher.id, teacher.class_name],
  );

  const seed = workOrderSeed();
  await pool.execute(
    `INSERT INTO teaching_work_orders
      (work_order_code,case_id,title,overview,duration_minutes,objectives_json,stages_json,implementation_json,warmup_json,event_tasks_json,claim_procedure_json,rubric_json,extension_json)
     VALUES ('WO-5.2.2',?,'国外复杂项目合同索赔工期、费用计算',?,90,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE case_id=VALUES(case_id),title=VALUES(title),overview=VALUES(overview),duration_minutes=VALUES(duration_minutes),objectives_json=VALUES(objectives_json),stages_json=VALUES(stages_json),implementation_json=VALUES(implementation_json),warmup_json=VALUES(warmup_json),event_tasks_json=VALUES(event_tasks_json),claim_procedure_json=VALUES(claim_procedure_json),rubric_json=VALUES(rubric_json),extension_json=VALUES(extension_json)`,
    [businessCase.id, "项目 5 ‘一带一路项目索赔’任务三。小组复核索赔事件，分析并计算工期、费用，最终提交项目索赔申请书。", JSON.stringify(seed.objectives), JSON.stringify(seed.stages), JSON.stringify(seed.implementation), JSON.stringify(seed.warmup), JSON.stringify(seed.events), JSON.stringify(seed.procedure), JSON.stringify(seed.rubric), JSON.stringify(seed.extension)],
  );
  const [[workOrder]] = await pool.execute("SELECT id FROM teaching_work_orders WHERE work_order_code='WO-5.2.2'");
  const correctWarmup = { basis: "yes", right: "time_and_cost", notice: "28", ratio: "0.9" };
  const correctEvents = seed.events.map(event => ({ id: event.id, claimable: event.expectedClaimable, days: event.expectedDays, cost: event.expectedCost, reason: event.explanation.split("，")[0] }));
  const claimForm = {
    caseReview: "课前案例表明，施工方法变更具有索赔事实基础，但现场仅有口头沟通，缺少签字齐全的工程量、计价和工期确认。",
    aiEvidencePlan: "补充现场勘验记录、村民阻工证言、地质现状照片和机械台班记录，形成相互印证的证据链，并坚持如实申报。",
    guaranteeCalculation: "0.7",
    peerReviewRole: "supervisor",
    peerReviewComment: "从监理工程师角度，应复核通知时效、关键线路影响、费用原始凭证和缺失签证的补强材料。",
    eventOverview: "施工期间先后发生不可预见软弱夹层、罕见暴雨、永久道路抢修及场外停电；村民阻工后施工方法由爆破改为机械破碎。",
    claimBasis: "依据合同变更、不可预见不利物质条件、监理指令及非承包人原因造成的影响提出索赔，并遵守 28 天通知程序。",
    timeCalculation: "软弱夹层 5 天 + 罕见暴雨 3 天 + 永久道路抢修 1 天 = 工期索赔 9 天。",
    costCalculation: "道路抢修 20×100×（1+35%）=2700 元；场外停电 2×200+10×50=900 元；合计 3600 元。",
    evidenceList: "E01 合同清单、E02 阻工记录、E03 监理指令、E04 地质气象与抢修记录；E05 签证缺失，拟用现场日志、影像和证人材料补强。",
    claimRequest: "请求批准顺延工期 9 天、补偿费用 3600 元，并确认后续持续影响按程序滚动报送。",
  };
  const sampleSubmissions = [
    { username: "20264002", status: "draft", events: correctEvents.slice(0, 4), form: {}, reflection: "", completion: 55 },
    { username: "20264003", status: "submitted", events: correctEvents, form: claimForm, reflection: "现场最主要的疏漏是紧急变更后没有及时补办签证。今后我会坚持当天记录、分类留证并如实申报。", completion: 100 },
    { username: "20264004", status: "reviewed", events: correctEvents, form: { ...claimForm, evidenceList: `${claimForm.evidenceList} 同时补充村民证言与破碎锤台班记录形成交叉印证。` }, reflection: "索赔工作不仅要会计算，还要守程序、讲诚信。每个数据都应能回到原始凭证，每个判断都应经得起相对方复核。", completion: 100 },
  ];
  for (const item of sampleSubmissions) {
    const [[student]] = await pool.execute("SELECT id FROM users WHERE username=? AND role='student'", [item.username]);
    if (!student) continue;
    await pool.execute(
      `INSERT IGNORE INTO student_work_order_submissions
        (work_order_id,student_id,warmup_answers_json,event_analysis_json,claim_form_json,reflection,warmup_score,time_claim_days,cost_claim_amount,completion_percent,status,submitted_at,reviewed_at)
       VALUES (?,?,?,?,?,?,100,9,3600,?,?,CASE WHEN ?='draft' THEN NULL ELSE CURRENT_TIMESTAMP - INTERVAL '25 minute' END,CASE WHEN ?='reviewed' THEN CURRENT_TIMESTAMP - INTERVAL '10 minute' ELSE NULL END)`,
      [workOrder.id, student.id, JSON.stringify(correctWarmup), JSON.stringify(item.events), JSON.stringify(item.form), item.reflection, item.completion, item.status, item.status, item.status],
    );
    if (item.status !== "draft") {
      const [[storedSample]] = await pool.execute(
        "SELECT id,claim_form_json FROM student_work_order_submissions WHERE work_order_id=? AND student_id=?",
        [workOrder.id, student.id],
      );
      const storedForm = parse(storedSample?.claim_form_json, {});
      const requiredImplementationFields = ["caseReview", "aiEvidencePlan", "guaranteeCalculation", "peerReviewRole", "peerReviewComment"];
      if (storedSample && requiredImplementationFields.some(key => !String(storedForm[key] || "").trim())) {
        await pool.execute("UPDATE student_work_order_submissions SET claim_form_json=? WHERE id=?", [JSON.stringify({ ...item.form, ...storedForm }), storedSample.id]);
      }
    }
  }
  const [[reviewedSample]] = await pool.execute(
    `SELECT s.id FROM student_work_order_submissions s JOIN users u ON u.id=s.student_id
     WHERE s.work_order_id=? AND u.username='20264004' AND s.status='reviewed'`,
    [workOrder.id],
  );
  if (reviewedSample) await pool.execute(
    `INSERT IGNORE INTO work_order_reviews (submission_id,reviewer_id,reviewer_perspective,knowledge_score,ability_score,quality_score,total_score,comment)
     VALUES (?,?,'teacher',27,44,18,89,'计算过程完整，能够用间接证据补强签证缺口。下一步建议在工期申请中补充关键线路影响说明。')`,
    [reviewedSample.id, teacher.id],
  );

  const questions = [
    ["WO522-DQ-01", "下列哪一项不属于常见合同索赔起因？", ["业主违约", "合同变更", "承包人自有设备维护不当", "不可预见的不利物质条件"], 2, "承包人自身设备维护责任通常不构成向业主索赔的理由。", "foundation", ["索赔起因"]],
    ["WO522-DQ-02", "索赔事件发生后，工单要求提交索赔意向通知的期限是？", ["7天", "14天", "28天", "60天"], 2, "工单采用 28 天通知期限。", "foundation", ["索赔程序"]],
    ["WO522-DQ-03", "软弱夹层停工 5 天、异常暴雨 3 天、道路抢修 1 天，工期索赔合计为？", ["5天", "8天", "9天", "11天"], 2, "5 + 3 + 1 = 9 天。", "growth", ["工期计算"]],
    ["WO522-DQ-04", "道路抢修 20 工日，人工 100 元/工日，综合费率 35%，费用为？", ["2000元", "2700元", "3500元", "4700元"], 1, "20 × 100 ×（1 + 35%）= 2700 元。", "growth", ["费用计算"]],
    ["WO522-DQ-05", "村民阻工后紧急改用破碎锤但缺少签证，最恰当的补证策略是？", ["只补写一份结论", "删除现场原始记录", "用阻工、证人、地质和指令等间接证据还原事实链", "等待业主主动认可"], 2, "应围绕事件真实性、因果关系、指令和实际损失形成相互印证的证据链。", "advanced", ["证据保全"]],
  ];
  for (const q of questions) await pool.execute(
    `INSERT INTO diagnostic_questions (question_code,case_id,source,stem,options_json,correct_index,explanation,tags_json,difficulty,status,created_by)
     VALUES (?,?,'manual',?,?,?,?,?,?,'approved',?)
     ON DUPLICATE KEY UPDATE case_id=VALUES(case_id),stem=VALUES(stem),options_json=VALUES(options_json),correct_index=VALUES(correct_index),explanation=VALUES(explanation),tags_json=VALUES(tags_json),difficulty=VALUES(difficulty),status='approved'`,
    [q[0], businessCase.id, q[1], JSON.stringify(q[2]), q[3], q[4], JSON.stringify(q[6]), q[5], teacher.id],
  );
  const calculationQuestions = [
    ["WO522-DQ-06", "软弱夹层停工 5 天、异常暴雨停工 3 天、道路抢修 1 天，且影响不重叠，可索赔工期合计是多少？", 9, "天", 0, "5 + 3 + 1 = 9 天。", "growth", ["工期计算", "计算题"]],
    ["WO522-DQ-07", "道路抢修 20 工日，人工单价 100 元/工日，综合费率 35%，可索赔费用是多少？", 2700, "元", 0.01, "20 × 100 ×（1 + 35%）= 2700 元。", "growth", ["费用计算", "计算题"]],
  ];
  for (const q of calculationQuestions) await pool.execute(
    `INSERT INTO diagnostic_questions (question_code,case_id,source,question_kind,knowledge_point,answer_type,numeric_answer,answer_unit,answer_tolerance,stem,options_json,correct_index,explanation,tags_json,difficulty,status,created_by)
     VALUES (?,?,'manual','transfer',?,'calculation',?,?,?,?, '[]',0,?,?,?,'approved',?)
     ON DUPLICATE KEY UPDATE case_id=VALUES(case_id),answer_type='calculation',numeric_answer=VALUES(numeric_answer),answer_unit=VALUES(answer_unit),answer_tolerance=VALUES(answer_tolerance),stem=VALUES(stem),options_json='[]',correct_index=0,explanation=VALUES(explanation),tags_json=VALUES(tags_json),difficulty=VALUES(difficulty),status='approved'`,
    [q[0], businessCase.id, q[7][0], q[2], q[3], q[4], q[1], q[5], JSON.stringify(q[7]), q[6], teacher.id],
  );
  await pool.execute(
    `INSERT INTO diagnostic_papers (paper_code,case_id,title,teacher_id,published_at)
     VALUES ('WO522-PAPER',?,'工单 5.2.2 · 国际工程索赔课前诊断',?,NOW())
     ON DUPLICATE KEY UPDATE case_id=VALUES(case_id),title=VALUES(title)`,
    [businessCase.id, teacher.id],
  );
  const [[paper]] = await pool.execute("SELECT id FROM diagnostic_papers WHERE paper_code='WO522-PAPER'");
  const [questionRows] = await pool.query("SELECT id FROM diagnostic_questions WHERE question_code LIKE 'WO522-DQ-%' ORDER BY question_code");
  for (let index = 0; index < questionRows.length; index += 1) await pool.execute(
    "INSERT IGNORE INTO diagnostic_paper_questions (paper_id,question_id,position) VALUES (?,?,?)",
    [paper.id, questionRows[index].id, index + 1],
  );
  await pool.execute(
    `INSERT IGNORE INTO diagnostic_assignments (paper_id,student_id)
     SELECT ?,id FROM users WHERE role='student' AND class_name=?`,
    [paper.id, teacher.class_name],
  );
}

export function buildWorkOrderBriefing({ code, project, disputeTitle, role, deliverable, briefing = {} }) {
  const safeCode = String(code || "work-order").trim().replace(/[^a-zA-Z0-9._-]+/g, "-") || "work-order";
  const configuredScript = typeof briefing?.script === "string" ? briefing.script.trim() : "";
  const configuredAudioUrl = typeof briefing?.audioUrl === "string" ? briefing.audioUrl.trim() : "";
  const configuredDuration = Number(briefing?.durationSeconds);
  return {
    script: configuredScript || `项目经理呼叫。${project || "当前项目"}出现“${disputeTitle || "现场条件变化"}”争议。请你以${role || "项目岗位人员"}的身份，识别任务入口并完成${deliverable || "本轮岗位成果"}。准备好了吗？开始任务。`,
    audioUrl: configuredAudioUrl || `/audio/work-orders/${safeCode}.wav`,
    durationSeconds: Number.isFinite(configuredDuration) && configuredDuration > 0 ? configuredDuration : null,
  };
}

function publicWorkOrder(row, briefingOverride = null) {
  const extension = parse(row.extension_json, {});
  return {
    id: Number(row.id), code: row.work_order_code, title: row.title, overview: row.overview,
    durationMinutes: Number(row.duration_minutes), objectives: parse(row.objectives_json, {}),
    stages: parse(row.stages_json, []),
    implementation: parse(row.implementation_json, []),
    warmup: parse(row.warmup_json, []).map(({ answer, ...question }) => question),
    eventTasks: parse(row.event_tasks_json, []).map(({ expectedClaimable, expectedDays, expectedCost, ...event }) => event),
    procedure: parse(row.claim_procedure_json, []), rubric: parse(row.rubric_json, []), extension,
    briefing: briefingOverride || buildWorkOrderBriefing({ code: row.work_order_code, project: row.project_name, disputeTitle: row.dispute_title, role: row.role_title, deliverable: row.deliverable_name, briefing: extension.briefing }),
    case: { code: row.case_code, project: row.project_name, disputeTitle: row.dispute_title, background: row.background, role: row.role_title, deliverable: row.deliverable_name },
  };
}

function submissionData(row) {
  if (!row?.submission_id) return { id: null, lockVersion: 0, reviewVersion: 0, submissionVersion: 0, revision: null, warmupAnswers: {}, eventAnalysis: [], claimForm: {}, reflection: "", warmupScore: null, timeClaimDays: null, costClaimAmount: null, completionPercent: 0, status: "draft", submittedAt: null, review: null };
  const revision = parse(row.revision_json, null);
  return {
    id: Number(row.submission_id), lockVersion: Number(row.lock_version || 0), reviewVersion: Number(row.review_version || 0), submissionVersion: Number(row.submission_version || 0),
    revision: revision ? { id: Number(revision.id), requestNo: Number(revision.requestNo), requestedSections: revision.requestedSections || [], requiredSections: revision.requiredSections || [], completedSections: revision.completedSections || [], reason: revision.reason, baseSubmissionVersion: Number(revision.baseSubmissionVersion), createdAt: revision.createdAt } : null,
    warmupAnswers: parse(row.warmup_answers_json, {}), eventAnalysis: parse(row.event_analysis_json, []),
    claimForm: parse(row.claim_form_json, {}), reflection: row.reflection || "", warmupScore: row.warmup_score === null ? null : Number(row.warmup_score),
    timeClaimDays: row.time_claim_days === null ? null : Number(row.time_claim_days), costClaimAmount: row.cost_claim_amount === null ? null : Number(row.cost_claim_amount),
    completionPercent: Number(row.completion_percent || 0), status: row.submission_status || row.status || "draft", submittedAt: row.submitted_at,
    review: row.review_id && (row.submission_status || row.status) === "reviewed" ? { knowledgeScore: Number(row.knowledge_score), abilityScore: Number(row.ability_score), qualityScore: Number(row.quality_score), totalScore: Number(row.total_score), comment: row.review_comment } : null,
  };
}

function maskAnswers(grading, answerPhase) {
  if (answerPhase === "reviewed_unlocked") return grading;
  if (answerPhase === "submitted_pending_review") {
    return {
      ...grading,
      warmupResults: grading.warmupResults.map(r => ({ id: r.id, correct: r.correct, explanation: r.correct ? r.explanation : "提交后可查看解析" })),
      eventResults: grading.eventResults.map(r => ({ id: r.id, complete: r.complete, correct: r.correct, explanation: r.correct ? r.explanation : "提交后可查看解析" })),
      timeClaimDays: 0,
      costClaimAmount: 0,
    };
  }
  return {
    ...grading,
    warmupResults: grading.warmupResults.map(r => ({ id: r.id, correct: r.correct })),
    eventResults: grading.eventResults.map(r => ({ id: r.id, complete: r.complete, correct: r.correct })),
    warmupScore: null,
    timeClaimDays: 0,
    costClaimAmount: 0,
  };
}

const REVISION_SECTIONS = ["responsibility", "calculation", "deliverable", "final_check"];
const REVISION_SECTION_LABELS = { responsibility: "责任与程序", calculation: "工期与费用", deliverable: "成果申请书", final_check: "最终一致性核对" };
const REVISION_DEPENDENCIES = {
  responsibility: REVISION_SECTIONS,
  calculation: ["calculation", "deliverable", "final_check"],
  deliverable: ["deliverable", "final_check"],
  final_check: ["final_check"],
};

export function expandRevisionSections(sections) {
  const requested = [...new Set((Array.isArray(sections) ? sections : []).map(String))];
  if (!requested.length || requested.some(section => !REVISION_SECTIONS.includes(section))) {
    throw new WorkOrderWorkspaceError(400, "请选择需要学生修改的具体部分");
  }
  const required = REVISION_SECTIONS.filter(section => requested.some(item => REVISION_DEPENDENCIES[item].includes(section)));
  return { requested, required };
}

async function activeWorkOrder(pool, studentId = null) {
  if (studentId) {
    const [[sel]] = await pool.execute("SELECT active_case_id FROM users WHERE id=?", [studentId]);
    if (sel?.active_case_id) {
      const [[row]] = await pool.execute(
        `SELECT w.*,c.case_code,c.project_name,c.dispute_title,c.background,c.role_title,c.deliverable_name
         FROM teaching_work_orders w JOIN business_cases c ON c.id=w.case_id
         WHERE w.case_id=? AND c.lifecycle_status='published' LIMIT 1`,
        [sel.active_case_id],
      );
      if (row) return row;
      throw new WorkOrderWorkspaceError(404, "CASE_WORK_ORDER_NOT_FOUND");
    }
  }
  const params = [];
  const assignment = studentId ? "JOIN case_assignments ca ON ca.case_id=w.case_id AND ca.student_id=?" : "";
  if (studentId) params.push(studentId);
  const [[row]] = await pool.execute(
    `SELECT w.*,c.case_code,c.project_name,c.dispute_title,c.background,c.role_title,c.deliverable_name
     FROM teaching_work_orders w JOIN business_cases c ON c.id=w.case_id ${assignment}
     WHERE c.lifecycle_status='published' ORDER BY c.published_at DESC,w.id DESC LIMIT 1`,
    params,
  );
  if (!row) throw new WorkOrderWorkspaceError(404, "教师尚未发布任务工单");
  return row;
}

function workOrderFromTeachingRun(run) {
  if (!run) return null;
  const snapshot = parse(run.content_snapshot, {});
  const workOrder = snapshot.workOrder;
  if (!workOrder?.id) return null;
  const caseData = parse(run.case_snapshot, {});
  return {
    id: Number(workOrder.id),
    work_order_code: workOrder.code,
    title: workOrder.title,
    overview: workOrder.overview,
    duration_minutes: Number(workOrder.durationMinutes || 0),
    objectives_json: workOrder.objectives,
    stages_json: workOrder.stages,
    implementation_json: workOrder.implementation,
    warmup_json: workOrder.warmup,
    event_tasks_json: workOrder.eventTasks,
    claim_procedure_json: workOrder.procedure,
    rubric_json: workOrder.rubric,
    extension_json: workOrder.extension,
    case_code: caseData.caseCode || run.case_code,
    unit_code: caseData.unitCode || run.unit_code,
    project_name: caseData.projectName || run.project_name,
    dispute_title: caseData.disputeTitle || run.dispute_title,
    background: caseData.background || run.background,
    role_title: caseData.roleTitle || run.role_title,
    deliverable_name: caseData.deliverableName || run.deliverable_name,
  };
}

export function createWorkOrderWorkspace(pool, teachingRunWorkspace = null, briefingWorkspace = null, aiGradingService = null) {
  async function currentStudentWorkOrder(student) {
    if (teachingRunWorkspace) {
      const learningRun = await teachingRunWorkspace.requireCurrentStudentRun(student);
      const row = workOrderFromTeachingRun(learningRun);
      if (!row) throw new WorkOrderWorkspaceError(409, "当前教学实例尚未配置任务工单");
      return { row, learningRun };
    }
    return { row: await activeWorkOrder(pool, student.id), learningRun: null };
  }

  async function loadSubmission(workOrderId, studentId, learningRunId, includeReview = false, db = pool) {
    const reviewSelect = includeReview
      ? ",r.id review_id,r.knowledge_score,r.ability_score,r.quality_score,r.total_score,r.comment review_comment"
      : ",NULL review_id";
    const reviewJoin = includeReview ? "LEFT JOIN work_order_reviews r ON r.submission_id=s.id AND s.status='reviewed'" : "";
    const scope = learningRunId ? "s.student_learning_run_id=?" : "s.student_learning_run_id IS NULL";
    const params = learningRunId ? [workOrderId, studentId, learningRunId] : [workOrderId, studentId];
    const [[stored]] = await db.execute(
      `SELECT s.id submission_id,s.*,
              COALESCE((SELECT MAX(sv.version_no) FROM work_order_submission_versions sv WHERE sv.submission_id=s.id),0) submission_version,
              (SELECT json_build_object('id',rr.id,'requestNo',rr.request_no,'requestedSections',rr.requested_sections,
                 'requiredSections',rr.required_sections,'completedSections',rr.completed_sections,'reason',rr.reason,'baseSubmissionVersion',rr.base_submission_version_no,'createdAt',rr.created_at)
               FROM work_order_revision_requests rr WHERE rr.submission_id=s.id AND rr.status='open' ORDER BY rr.request_no DESC LIMIT 1) revision_json${reviewSelect}
       FROM student_work_order_submissions s ${reviewJoin}
       WHERE s.work_order_id=? AND s.student_id=? AND ${scope}
       LIMIT 1`,
      params,
    );
    return stored || null;
  }

  async function getStudentWorkOrder(student) {
    const { row, learningRun } = await currentStudentWorkOrder(student);
    const submissionRow = await loadSubmission(row.id, student.id, learningRun?.id, true);
    const submission = submissionData(submissionRow);
    const rawGrading = gradeWork(row, submission);
    const answerPhase = submission.status === "reviewed" ? "reviewed_unlocked"
      : submission.status === "submitted" ? "submitted_pending_review"
      : "drafting";
    const grading = maskAnswers(rawGrading, answerPhase);
    const approvedBriefing = learningRun && briefingWorkspace
      ? await briefingWorkspace.getApprovedBriefing(Number(learningRun.teaching_run_id))
      : null;
    const fallbackBriefing = buildWorkOrderBriefing({
      code: row.work_order_code, project: row.project_name, disputeTitle: row.dispute_title,
      role: row.role_title, deliverable: row.deliverable_name, briefing: { script: approvedBriefing?.script, audioUrl: "" },
    });
    const briefing = approvedBriefing
      ? { script: approvedBriefing.script, audioUrl: approvedBriefing.audioUrl, durationSeconds: approvedBriefing.durationSeconds }
      : { ...fallbackBriefing, audioUrl: "" };
    return { workOrder: publicWorkOrder(row, briefing), submission, grading, answerPhase };
  }

  async function acceptChallenge(student, body) {
    const { learningRun } = await currentStudentWorkOrder(student);
    const viewedSceneIds = Array.isArray(body?.sceneIds) ? [...new Set(body.sceneIds.map(String))].slice(0, 4) : [];
    if (learningRun) await pool.execute(
      `UPDATE student_learning_runs SET status=CASE WHEN status='assigned' THEN 'accepted' ELSE status END,
       current_stage_code=CASE WHEN current_stage_code IS NULL OR current_stage_code='task_accept' THEN 'preclass_diagnosis' ELSE current_stage_code END,
       started_at=COALESCE(started_at,NOW()),updated_at=NOW() WHERE id=?`,
      [learningRun.id],
    );
    return {
      completed: true,
      status: learningRun?.status === "assigned" ? "accepted" : learningRun?.status || "accepted",
      viewedSceneCount: viewedSceneIds.length,
      briefingPlayed: Boolean(body?.briefingPlayed),
      message: "任务已接受，接下来通过快速诊断确定本轮学习起点。",
    };
  }

  async function lockStudentWrite(connection, student, learningRun) {
    await connection.execute("SELECT id FROM users WHERE id=? FOR UPDATE", [student.id]);
    if (!learningRun) return;
    const [[run]] = await connection.execute(`SELECT tr.status FROM student_learning_runs sr
      JOIN learning_teaching_runs tr ON tr.id=sr.teaching_run_id WHERE sr.id=? AND sr.student_id=? FOR SHARE OF tr`, [learningRun.id, student.id]);
    if (!run || !["published","preclass_active","inclass_active","reviewing","postclass_active"].includes(run.status)) throw new WorkOrderWorkspaceError(409, "当前轮次未开放写入，请等待教师恢复或安排补交");
  }

  async function saveStudentWork(student, body) {
    const { row, learningRun } = await currentStudentWorkOrder(student);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await lockStudentWrite(connection, student, learningRun);
    if (learningRun) {
      await connection.execute(
        "INSERT IGNORE INTO student_work_order_submissions (work_order_id,student_id,student_learning_run_id) VALUES (?,?,?)",
        [row.id, student.id, learningRun.id],
      );
    } else {
      await connection.execute("INSERT IGNORE INTO student_work_order_submissions (work_order_id,student_id) VALUES (?,?)", [row.id, student.id]);
    }
    const existing = await loadSubmission(row.id, student.id, learningRun?.id, false, connection);
    if (["submitted", "reviewed"].includes(existing?.status)) throw new WorkOrderWorkspaceError(409, "工单已提交，不能继续修改");
    if (!Number.isSafeInteger(body.lockVersion) || body.lockVersion !== Number(existing.lock_version || 0)) throw new WorkOrderWorkspaceError(409, "工单已在其他页面更新，请保留当前输入并刷新最新版本后重试");
    const revision = parse(existing.revision_json, null);
    const section = String(body.section || "").replace("-", "_");
    if (revision && !(revision.requiredSections || []).includes(section)) throw new WorkOrderWorkspaceError(403, "该部分不在教师指定的修改范围内");
    if (revision) {
      const sectionIndex = REVISION_SECTIONS.indexOf(section);
      const missingPrerequisites = (revision.requiredSections || []).filter(item => REVISION_SECTIONS.indexOf(item) < sectionIndex && !(revision.completedSections || []).includes(item));
      if (missingPrerequisites.length) throw new WorkOrderWorkspaceError(409, `请先保存${missingPrerequisites.map(item => REVISION_SECTION_LABELS[item]).join("、")}`);
    }
    const updates = [];
    const values = [];
    if (!revision && body.warmupAnswers && typeof body.warmupAnswers === "object" && !Array.isArray(body.warmupAnswers)) { updates.push("warmup_answers_json=?"); values.push(JSON.stringify(body.warmupAnswers)); }
    if (Array.isArray(body.eventAnalysis) && (!revision || section === "responsibility")) { updates.push("event_analysis_json=?"); values.push(JSON.stringify(body.eventAnalysis)); }
    if (revision && section === "calculation" && Array.isArray(body.eventAnalysis)) {
      const current = new Map(parse(existing.event_analysis_json, []).map(item => [String(item.id), item]));
      const incoming = new Map(body.eventAnalysis.map(item => [String(item.id), item]));
      const calculationFields = ["criticalImpact", "overlapDays", "days", "cost"];
      const merged = [...current.entries()].map(([id, item]) => {
        const patch = incoming.get(id) || {};
        return { ...item, ...Object.fromEntries(calculationFields.filter(key => key in patch).map(key => [key, patch[key]])) };
      });
      updates.push("event_analysis_json=?"); values.push(JSON.stringify(merged));
    }
    if (body.claimForm && typeof body.claimForm === "object" && !Array.isArray(body.claimForm)) {
      let claimForm = body.claimForm;
      if (revision && section === "deliverable") { claimForm = { ...claimForm }; delete claimForm.finalCheck; }
      if (revision && section === "final_check") claimForm = { ...parse(existing.claim_form_json, {}), finalCheck: body.claimForm.finalCheck };
      if (!revision || ["deliverable", "final_check"].includes(section)) { updates.push("claim_form_json=?"); values.push(JSON.stringify(claimForm)); }
    }
    if (revision && section !== "final_check" && !(body.claimForm && ["deliverable"].includes(section))) updates.push("claim_form_json=COALESCE(claim_form_json,'{}'::jsonb)-'finalCheck'");
    if (!revision && typeof body.reflection === "string") { updates.push("reflection=?"); values.push(body.reflection.slice(0, 5000)); }
    if (!updates.length) throw new WorkOrderWorkspaceError(400, "没有可保存的工单内容");
    values.push(existing.submission_id);
    await connection.execute(`UPDATE student_work_order_submissions SET ${updates.join(",")},lock_version=lock_version+1 WHERE id=?`, values);
    if (revision) {
      const sectionIndex = REVISION_SECTIONS.indexOf(section);
      const completedSections = [...new Set([...(revision.completedSections || []).filter(item => REVISION_SECTIONS.indexOf(item) < sectionIndex), section])];
      await connection.execute("UPDATE work_order_revision_requests SET completed_sections=? WHERE id=? AND status='open'", [JSON.stringify(completedSections), revision.id]);
    }
    const stored = await loadSubmission(row.id, student.id, learningRun?.id, false, connection);
    const submission = submissionData(stored);
    const grading = gradeWork(row, submission);
    await connection.execute(
      "UPDATE student_work_order_submissions SET warmup_score=?,time_claim_days=?,cost_claim_amount=?,completion_percent=? WHERE id=?",
      [grading.warmupScore, grading.timeClaimDays, grading.costClaimAmount, grading.completionPercent, submission.id],
    );
    let stage = 0;
    if (grading.responsibilityComplete) stage = 1;
    if (grading.eventsComplete) stage = 2;
    if (grading.claimComplete && grading.eventsComplete) stage = 3;
    if (grading.finalCheckComplete && grading.claimComplete && grading.eventsComplete) stage = 4;
    if (stage) {
      const targets = { 1: 25, 2: 50, 3: 75, 4: 90 };
      if (learningRun) {
        await connection.execute(
          `UPDATE student_learning_runs SET
             status=CASE WHEN status IN ('assigned','accepted','preclass_in_progress','preclass_ready','preclass_incomplete') THEN 'inclass_in_progress' ELSE status END,
             current_stage_code=?,completion_percent=GREATEST(completion_percent,?),started_at=COALESCE(started_at,NOW())
           WHERE id=?`,
          [stage >= 3 ? "final_check" : stage >= 2 ? "deliverable_draft" : "time_cost", targets[stage], learningRun.id],
        );
      }
      await connection.execute(
        "UPDATE learning_progress SET progress_percent=GREATEST(progress_percent,?),completed_stages=GREATEST(completed_stages,?) WHERE user_id=? AND unit_code=?",
        [targets[stage], stage, student.id, row.unit_code || "UNIT-04"],
      );
    }
    await recalculateStudentCapabilities(connection, student.id, { studentLearningRunId: learningRun?.id || null });
    const answerPhase = submission.status === "reviewed" ? "reviewed_unlocked"
      : submission.status === "submitted" ? "submitted_pending_review"
      : "drafting";
    if (learningRun) await recalculateLearningRunClosure(connection, learningRun.id);
    await connection.commit();
    return { message: `工单已保存，完成度 ${grading.completionPercent}%`, submission: { ...submission, warmupScore: grading.warmupScore, timeClaimDays: grading.timeClaimDays, costClaimAmount: grading.costClaimAmount, completionPercent: grading.completionPercent }, grading: maskAnswers(grading, answerPhase), answerPhase, validation: grading.validation };
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }

  async function submitStudentWork(student, body = {}) {
    const { row, learningRun } = await currentStudentWorkOrder(student);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await lockStudentWrite(connection, student, learningRun);
    const stored = await loadSubmission(row.id, student.id, learningRun?.id, false, connection);
    if (!stored?.submission_id) throw new WorkOrderWorkspaceError(409, "请先完成并保存工单");
    const submission = submissionData(stored);
    if (["submitted", "reviewed"].includes(submission.status)) {
      await connection.commit();
      return { message: "岗位成果已提交，等待教师审核", status: submission.status, completionPercent: submission.completionPercent, idempotent: true };
    }
    if (!Number.isSafeInteger(body.lockVersion) || body.lockVersion !== Number(stored.lock_version || 0)) throw new WorkOrderWorkspaceError(409, "保存版本已变化，请重新核对后提交");
    const grading = gradeWork(row, submission);
    if (submission.revision) {
      const pendingSections = submission.revision.requiredSections.filter(section => !submission.revision.completedSections.includes(section));
      if (pendingSections.length) throw new WorkOrderWorkspaceError(409, `请先完成教师指定的修改：${pendingSections.map(section => REVISION_SECTION_LABELS[section]).join("、")}`);
    }
    if (!grading.responsibilityComplete) throw new WorkOrderWorkspaceError(409, "请先补齐责任主体、索赔条件、通知程序和证据编号");
    if (!grading.eventsComplete) throw new WorkOrderWorkspaceError(409, "请先完成关键线路、重叠区间、净工期和费用计算");
    if (!grading.claimComplete) throw new WorkOrderWorkspaceError(409, "请先形成完整的申请书草稿与证据目录");
    if (!grading.finalCheckComplete) throw new WorkOrderWorkspaceError(409, "请先完成提交前一致性核对");
    await connection.execute("UPDATE student_work_order_submissions SET status='submitted',submitted_at=NOW(),completion_percent=? WHERE id=?", [grading.completionPercent, submission.id]);
    const nextSubmissionVersion = Number(stored.submission_version || 0) + 1;
    await connection.execute(`INSERT INTO work_order_submission_versions (submission_id,version_no,snapshot)
      SELECT s.id,?,to_jsonb(s) FROM student_work_order_submissions s WHERE s.id=?`, [nextSubmissionVersion, submission.id]);
    await connection.execute("UPDATE work_order_revision_requests SET status='resolved',resolved_at=NOW() WHERE submission_id=? AND status='open'", [submission.id]);
    if (learningRun) {
      await connection.execute(
        "UPDATE student_learning_runs SET status='submitted',current_stage_code='teacher_review',completion_percent=GREATEST(completion_percent,90),submitted_at=COALESCE(submitted_at,NOW()) WHERE id=?",
        [learningRun.id],
      );
    }
    await connection.execute(
      "UPDATE learning_progress SET progress_percent=GREATEST(progress_percent,90),completed_stages=GREATEST(completed_stages,7) WHERE user_id=? AND unit_code=?",
      [student.id, row.unit_code || "UNIT-04"],
    );
    await recalculateStudentCapabilities(connection, student.id, { studentLearningRunId: learningRun?.id || null });
    if (learningRun) await recalculateLearningRunClosure(connection, learningRun.id);
    await connection.commit();
    return { message: `岗位成果第 ${nextSubmissionVersion} 版已提交，等待教师审核`, status: "submitted", completionPercent: grading.completionPercent, submissionVersion: nextSubmissionVersion };
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }

  async function getTeacherWorkOrder(teacher) {
    const teachingRun = teachingRunWorkspace ? await teachingRunWorkspace.getCurrentTeacherRun(teacher, { className: teacher.class_name }) : null;
    if (teachingRunWorkspace && !teachingRun) throw new WorkOrderWorkspaceError(404, "当前班级尚无可用教学实例");
    const runWorkOrder = workOrderFromTeachingRun(teachingRun);
    if (teachingRunWorkspace && !runWorkOrder) throw new WorkOrderWorkspaceError(409, "当前教学实例缺少任务工单快照");
    const row = runWorkOrder || await activeWorkOrder(pool);
    const [rows] = teachingRun ? await pool.execute(
      `SELECT u.id student_id,u.real_name,u.student_no,s.id submission_id,s.status,s.completion_percent,s.warmup_score,s.time_claim_days,s.cost_claim_amount,s.submitted_at,
              s.lock_version,s.review_version,COALESCE((SELECT MAX(sv.version_no) FROM work_order_submission_versions sv WHERE sv.submission_id=s.id),0) submission_version,
              (SELECT json_build_object('id',rr.id,'requestNo',rr.request_no,'requestedSections',rr.requested_sections,'requiredSections',rr.required_sections,'completedSections',rr.completed_sections,'reason',rr.reason,'baseSubmissionVersion',rr.base_submission_version_no,'createdAt',rr.created_at) FROM work_order_revision_requests rr WHERE rr.submission_id=s.id AND rr.status='open' LIMIT 1) revision_json,
              r.knowledge_score,r.ability_score,r.quality_score,r.total_score,r.comment review_comment
       FROM student_learning_runs slr JOIN users u ON u.id=slr.student_id
       LEFT JOIN student_work_order_submissions s ON s.student_learning_run_id=slr.id AND s.work_order_id=?
       LEFT JOIN work_order_reviews r ON r.submission_id=s.id
       WHERE slr.teaching_run_id=?
       ORDER BY CASE s.status WHEN 'submitted' THEN 1 WHEN 'reviewed' THEN 2 WHEN 'draft' THEN 3 ELSE 4 END,u.student_no`,
      [row.id, teachingRun.id],
    ) : await pool.execute(
      `SELECT u.id student_id,u.real_name,u.student_no,s.id submission_id,s.status,s.completion_percent,s.warmup_score,s.time_claim_days,s.cost_claim_amount,s.submitted_at,
              s.lock_version,s.review_version,COALESCE((SELECT MAX(sv.version_no) FROM work_order_submission_versions sv WHERE sv.submission_id=s.id),0) submission_version,
              (SELECT json_build_object('id',rr.id,'requestNo',rr.request_no,'requestedSections',rr.requested_sections,'requiredSections',rr.required_sections,'completedSections',rr.completed_sections,'reason',rr.reason,'baseSubmissionVersion',rr.base_submission_version_no,'createdAt',rr.created_at) FROM work_order_revision_requests rr WHERE rr.submission_id=s.id AND rr.status='open' LIMIT 1) revision_json,
              r.knowledge_score,r.ability_score,r.quality_score,r.total_score,r.comment review_comment
       FROM users u LEFT JOIN student_work_order_submissions s ON s.student_id=u.id AND s.work_order_id=?
       LEFT JOIN work_order_reviews r ON r.submission_id=s.id
       WHERE u.role='student' AND u.class_name=? ORDER BY CASE s.status WHEN 'submitted' THEN 1 WHEN 'reviewed' THEN 2 WHEN 'draft' THEN 3 ELSE 4 END,u.student_no`,
      [row.id, teacher.class_name],
    );
    const [detailRows] = teachingRun ? await pool.execute(
      `SELECT s.id,s.warmup_answers_json,s.event_analysis_json,s.claim_form_json,s.reflection
       FROM student_work_order_submissions s
       JOIN student_learning_runs slr ON slr.id=s.student_learning_run_id
       WHERE s.work_order_id=? AND slr.teaching_run_id=?`,
      [row.id, teachingRun.id],
    ) : await pool.execute(
      `SELECT s.id,s.warmup_answers_json,s.event_analysis_json,s.claim_form_json,s.reflection
       FROM student_work_order_submissions s JOIN users u ON u.id=s.student_id WHERE s.work_order_id=? AND u.class_name=?`,
      [row.id, teacher.class_name],
    );
    const details = new Map(detailRows.map(item => [Number(item.id), item]));
    const submissions = rows.map(item => {
      const detail = details.get(Number(item.submission_id));
      return {
        id: item.submission_id ? Number(item.submission_id) : null, studentId: Number(item.student_id), studentName: item.real_name, studentNo: item.student_no,
        status: item.status || "not_started", completionPercent: Number(item.completion_percent || 0), warmupScore: item.warmup_score === null ? null : Number(item.warmup_score),
        timeClaimDays: item.time_claim_days === null ? null : Number(item.time_claim_days), costClaimAmount: item.cost_claim_amount === null ? null : Number(item.cost_claim_amount), submittedAt: item.submitted_at,
        lockVersion: Number(item.lock_version || 0), reviewVersion: Number(item.review_version || 0), submissionVersion: Number(item.submission_version || 0),
        revision: (() => { const revision = parse(item.revision_json, null); return revision ? { ...revision, id: Number(revision.id), requestNo: Number(revision.requestNo), baseSubmissionVersion: Number(revision.baseSubmissionVersion) } : null; })(),
        claimForm: parse(detail?.claim_form_json, {}), reflection: detail?.reflection || "",
        review: item.total_score === null ? null : { knowledgeScore: Number(item.knowledge_score), abilityScore: Number(item.ability_score), qualityScore: Number(item.quality_score), totalScore: Number(item.total_score), comment: item.review_comment },
      };
    });
    return {
      workOrder: publicWorkOrder(row),
      stats: { total: submissions.length, started: submissions.filter(item => item.id).length, submitted: submissions.filter(item => item.status === "submitted").length, reviewed: submissions.filter(item => item.status === "reviewed").length },
      submissions,
    };
  }

  async function returnSubmissionForRevision(teacher, submissionId, body = {}) {
    const { requested, required } = expandRevisionSections(body.sections);
    const reason = String(body.reason || "").trim().slice(0, 1000);
    if (reason.length < 5) throw new WorkOrderWorkspaceError(400, "请填写至少 5 个字的具体退回原因");
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[submission]] = await connection.execute(
        `SELECT s.*,u.real_name,tr.status teaching_run_status,tr.teacher_id
         FROM student_work_order_submissions s JOIN users u ON u.id=s.student_id
         LEFT JOIN student_learning_runs sr ON sr.id=s.student_learning_run_id
         LEFT JOIN learning_teaching_runs tr ON tr.id=sr.teaching_run_id
         WHERE s.id=? AND ((s.student_learning_run_id IS NOT NULL AND tr.teacher_id=?) OR
           (s.student_learning_run_id IS NULL AND u.class_name=?)) FOR UPDATE OF s`,
        [submissionId, teacher.id, teacher.class_name],
      );
      if (!submission) throw new WorkOrderWorkspaceError(404, "学生成果不存在或不在当前教师权限范围内");
      if (!["submitted", "reviewed"].includes(submission.status)) throw new WorkOrderWorkspaceError(409, "只有已提交或已评价的成果可以退回修改");
      if (submission.student_learning_run_id && !["inclass_active", "reviewing", "postclass_active"].includes(submission.teaching_run_status)) {
        throw new WorkOrderWorkspaceError(409, "当前教学轮次未开放修改，请先恢复到教学或评价阶段");
      }
      if (!Number.isSafeInteger(body.lockVersion) || body.lockVersion !== Number(submission.lock_version || 0)) {
        throw new WorkOrderWorkspaceError(409, "成果版本已变化，请刷新后重新退回");
      }
      const [[openRequest]] = await connection.execute("SELECT id FROM work_order_revision_requests WHERE submission_id=? AND status='open'", [submissionId]);
      if (openRequest) throw new WorkOrderWorkspaceError(409, "该成果已有待完成的退回修改要求");
      let [[version]] = await connection.execute("SELECT COALESCE(MAX(version_no),0) version_no FROM work_order_submission_versions WHERE submission_id=?", [submissionId]);
      let baseVersion = Number(version?.version_no || 0);
      if (!baseVersion) {
        baseVersion = 1;
        await connection.execute(`INSERT INTO work_order_submission_versions (submission_id,version_no,snapshot)
          SELECT id,?,to_jsonb(s) FROM student_work_order_submissions s WHERE id=?`, [baseVersion, submissionId]);
      }
      const [[requestVersion]] = await connection.execute("SELECT COALESCE(MAX(request_no),0)+1 request_no FROM work_order_revision_requests WHERE submission_id=?", [submissionId]);
      const requestNo = Number(requestVersion.request_no);
      const [created] = await connection.execute(`INSERT INTO work_order_revision_requests
        (submission_id,request_no,requested_by,requested_sections,required_sections,reason,base_submission_version_no)
        VALUES (?,?,?,?,?,?,?) RETURNING id`,
      [submissionId, requestNo, teacher.id, JSON.stringify(requested), JSON.stringify(required), reason, baseVersion]);
      await connection.execute(`UPDATE student_work_order_submissions SET status='draft',submitted_at=NULL,reviewed_at=NULL,
        claim_form_json=COALESCE(claim_form_json,'{}'::jsonb)-'finalCheck',lock_version=lock_version+1 WHERE id=?`, [submissionId]);
      await connection.execute("DELETE FROM work_order_reviews WHERE submission_id=?", [submissionId]);
      if (submission.student_learning_run_id) {
        const stage = required[0] === "responsibility" ? "time_cost" : required[0] === "calculation" ? "time_cost" : "deliverable_draft";
        await connection.execute(`UPDATE student_learning_runs SET status='inclass_in_progress',current_stage_code=?,reviewed_at=NULL,
          completed_at=NULL,updated_at=NOW() WHERE id=?`, [stage, submission.student_learning_run_id]);
        await connection.execute(`INSERT INTO student_learning_run_notices
          (student_learning_run_id,notice_type,title,message,metadata_json)
          VALUES (?,'work_order_revision','教师退回成果修改',?,?)`, [
          submission.student_learning_run_id,
          `成果第 ${baseVersion} 版需要修改：${reason}`,
          JSON.stringify({ submissionId, requestNo, requestedSections: requested, requiredSections: required, baseSubmissionVersion: baseVersion }),
        ]);
        await recalculateStudentCapabilities(connection, submission.student_id, { studentLearningRunId: submission.student_learning_run_id });
        await recalculateLearningRunClosure(connection, submission.student_learning_run_id);
      }
      await connection.execute(
        "INSERT INTO teacher_audit_logs (teacher_id,student_id,action_type,description,metadata_json) VALUES (?,?,'work_order_returned',?,?)",
        [teacher.id, submission.student_id, `退回${submission.real_name}的成果第 ${baseVersion} 版`, JSON.stringify({ submissionId, requestNo, requestedSections: requested, requiredSections: required, reason, baseSubmissionVersion: baseVersion })],
      );
      await connection.commit();
      return { message: `已退回${submission.real_name}的成果第 ${baseVersion} 版`, revision: { id: Number(created.insertId), requestNo, requestedSections: requested, requiredSections: required, completedSections: [], reason, baseSubmissionVersion: baseVersion }, lockVersion: Number(submission.lock_version || 0) + 1 };
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }

  async function reviewSubmission(teacher, submissionId, body) {
    const knowledge = Number(body.knowledgeScore);
    const ability = Number(body.abilityScore);
    const quality = Number(body.qualityScore);
    if (![knowledge, ability, quality].every(Number.isFinite) || knowledge < 0 || knowledge > 30 || ability < 0 || ability > 50 || quality < 0 || quality > 20) throw new WorkOrderWorkspaceError(400, "评分须分别位于知识 0–30、能力 0–50、素质 0–20 范围内");
    const isDraft = Boolean(body.draft);
    if (!isDraft && String(body.comment || "").trim().length < 5) throw new WorkOrderWorkspaceError(400, "请填写具体审核意见");
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[submission]] = await connection.execute(
        `SELECT s.id,s.status,s.student_id,s.student_learning_run_id,u.real_name,s.review_version,r.total_score,r.knowledge_score,r.ability_score,r.quality_score,r.comment review_comment
         FROM student_work_order_submissions s
         JOIN users u ON u.id=s.student_id
         LEFT JOIN student_learning_runs slr ON slr.id=s.student_learning_run_id
         LEFT JOIN learning_teaching_runs tr ON tr.id=slr.teaching_run_id
         LEFT JOIN work_order_reviews r ON r.submission_id=s.id
         WHERE s.id=? AND (
           (s.student_learning_run_id IS NOT NULL AND tr.teacher_id=?) OR
           (s.student_learning_run_id IS NULL AND u.class_name=?)
         ) FOR UPDATE OF s`,
        [submissionId, teacher.id, teacher.class_name],
      );
      if (!submission) throw new WorkOrderWorkspaceError(404, "学生工单不存在");
      if (!["submitted", "reviewed"].includes(submission.status)) throw new WorkOrderWorkspaceError(409, "学生提交后才能审核评分");
      const reviewVersion = Number(submission.review_version || 0);
      const comment = String(body.comment || "").trim().slice(0, 1000);
      const correctionReason = String(body.correctionReason || "").trim().slice(0, 1000);
      if (submission.status === "reviewed") {
        if (isDraft) throw new WorkOrderWorkspaceError(409, "已发布评价不能另存草稿，请填写更正原因后发布新版本");
        const same = knowledge === Number(submission.knowledge_score) && ability === Number(submission.ability_score)
          && quality === Number(submission.quality_score) && comment === submission.review_comment;
        if (same && Number.isSafeInteger(body.reviewVersion) && [reviewVersion, reviewVersion - 1].includes(body.reviewVersion)) {
          await connection.commit();
          return { message: "该评价已发布", totalScore: Number(submission.total_score), reviewVersion, idempotent: true };
        }
        if (correctionReason.length < 5) throw new WorkOrderWorkspaceError(400, "更正已发布评价须填写至少 5 个字的具体原因");
      }
      if (!Number.isSafeInteger(body.reviewVersion) || body.reviewVersion !== reviewVersion) {
        throw new WorkOrderWorkspaceError(409, "评价版本已变化，请重新加载后核对，避免覆盖其他教师的修改");
      }
      const nextReviewVersion = reviewVersion + 1;
      const total = Number((knowledge + ability + quality).toFixed(1));
      await connection.execute(
        `INSERT INTO work_order_reviews (submission_id,reviewer_id,reviewer_perspective,knowledge_score,ability_score,quality_score,total_score,comment)
         VALUES (?,?,'teacher',?,?,?,?,?) ON DUPLICATE KEY UPDATE reviewer_id=VALUES(reviewer_id),knowledge_score=VALUES(knowledge_score),ability_score=VALUES(ability_score),quality_score=VALUES(quality_score),total_score=VALUES(total_score),comment=VALUES(comment)`,
        [submissionId, teacher.id, knowledge, ability, quality, total, comment],
      );
      await connection.execute("UPDATE student_work_order_submissions SET review_version=? WHERE id=?", [nextReviewVersion, submissionId]);
      if (isDraft) {
        await connection.commit();
        return { message: `已保存${submission.real_name}的审核草稿：${total} 分`, totalScore: total, reviewVersion: nextReviewVersion, draft: true };
      }
      await connection.execute(`INSERT INTO work_order_review_versions
        (submission_id,version_no,submission_version_no,reviewer_id,snapshot,correction_reason)
        SELECT r.submission_id,?,COALESCE((SELECT MAX(v.version_no) FROM work_order_submission_versions v WHERE v.submission_id=r.submission_id),0),r.reviewer_id,to_jsonb(r),?
        FROM work_order_reviews r WHERE r.submission_id=?`, [nextReviewVersion, correctionReason || null, submissionId]);
      await connection.execute("UPDATE student_work_order_submissions SET status='reviewed',reviewed_at=NOW() WHERE id=?", [submissionId]);
      if (submission.student_learning_run_id) await connection.execute(
        "UPDATE student_learning_runs SET status='reviewed',current_stage_code='postclass_path',completion_percent=GREATEST(completion_percent,90),reviewed_at=COALESCE(reviewed_at,NOW()) WHERE id=?",
        [submission.student_learning_run_id],
      );
      await recalculateStudentCapabilities(connection, submission.student_id, { studentLearningRunId: submission.student_learning_run_id || null });
      const closure = submission.student_learning_run_id
        ? await recalculateLearningRunClosure(connection, submission.student_learning_run_id)
        : null;
      await connection.execute(
        "INSERT INTO teacher_audit_logs (teacher_id,student_id,action_type,description,metadata_json) VALUES (?,?,'work_order_reviewed',?,?)",
        [teacher.id, submission.student_id, `审核${submission.real_name}的工单 5.2.2：${total} 分`, JSON.stringify({ submissionId, knowledge, ability, quality, total, reviewVersion: nextReviewVersion, correctionReason: correctionReason || null, closureStatus: closure?.closureStatus || null })],
      );
      await connection.commit();
      return { message: `已完成${submission.real_name}的工单审核：${total} 分`, totalScore: total, reviewVersion: nextReviewVersion, closure };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async function suggestReview(teacher, submissionId) {
    if (!aiGradingService) throw new WorkOrderWorkspaceError(503, "AI 辅助批改服务尚未启用");
    const [[row]] = await pool.execute(
      `SELECT s.id,s.status,s.student_id,s.student_learning_run_id,s.warmup_score,s.time_claim_days,s.cost_claim_amount,
              s.claim_form_json,s.event_analysis_json,s.reflection,u.real_name,u.student_no,
              w.title,w.overview,w.rubric_json,c.project_name,c.dispute_title,c.background,c.role_title,c.deliverable_name
       FROM student_work_order_submissions s
       JOIN users u ON u.id=s.student_id
       JOIN teaching_work_orders w ON w.id=s.work_order_id
       JOIN business_cases c ON c.id=w.case_id
       LEFT JOIN student_learning_runs slr ON slr.id=s.student_learning_run_id
       LEFT JOIN learning_teaching_runs tr ON tr.id=slr.teaching_run_id
       WHERE s.id=? AND (
         (s.student_learning_run_id IS NOT NULL AND tr.teacher_id=?) OR
         (s.student_learning_run_id IS NULL AND u.class_name=?)
       ) LIMIT 1`,
      [submissionId, teacher.id, teacher.class_name],
    );
    if (!row) throw new WorkOrderWorkspaceError(404, "学生工单不存在");
    if (!['submitted', 'reviewed'].includes(row.status)) throw new WorkOrderWorkspaceError(409, "学生提交后才能使用 AI 辅助批改");
    const suggestion = await aiGradingService.suggest({
      submission: {
        id: Number(row.id), studentName: row.real_name, studentNo: row.student_no,
        warmupScore: row.warmup_score === null ? null : Number(row.warmup_score),
        timeClaimDays: row.time_claim_days === null ? null : Number(row.time_claim_days),
        costClaimAmount: row.cost_claim_amount === null ? null : Number(row.cost_claim_amount),
        claimForm: parse(row.claim_form_json, {}), eventAnalysis: parse(row.event_analysis_json, []), reflection: row.reflection || "",
      },
      caseContext: {
        project: row.project_name, disputeTitle: row.dispute_title, background: row.background,
        role: row.role_title, deliverable: row.deliverable_name, workOrder: row.title,
        overview: row.overview, rubric: parse(row.rubric_json, {}),
      },
    });
    return { suggestion, message: "AI 已生成量规建议，请教师逐项核对后再确认评价" };
  }

  return { getStudentWorkOrder, acceptChallenge, saveStudentWork, submitStudentWork, getTeacherWorkOrder, returnSubmissionForRevision, reviewSubmission, suggestReview };
}
