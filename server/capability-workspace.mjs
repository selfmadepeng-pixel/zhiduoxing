import { ensureStudentCapabilityScores, recalculateStudentCapabilities, scoreEventAnalysis } from "./capability-score-service.mjs";
import { recalculateLearningRunClosure } from "./learning-run-closure-service.mjs";

export class CapabilityWorkspaceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const capabilitySeed = [
  {
    code: "CLM-RULES",
    name: "索赔成立条件与程序",
    category: "knowledge",
    stage: "索赔事件分析",
    description: "掌握索赔事由成立条件、责任边界、28天通知程序及常见纠纷处理规则。",
    target: 80,
    evidenceRule: "课前诊断 60% + 工单资格判断 40%",
  },
  {
    code: "CLM-METHODS",
    name: "工期与费用计算方法",
    category: "knowledge",
    stage: "索赔事件申请",
    description: "掌握网络分析法、比例计算法、共同延误处理及可索赔费用计算口径。",
    target: 80,
    evidenceRule: "课前诊断 20% + 工期事件复核 40% + 费用事件复核 40%",
  },
  {
    code: "CLM-ANALYZE",
    name: "索赔事件分析",
    category: "ability",
    stage: "索赔事件分析",
    description: "识别索赔种类、起因、责任边界、程序时效与国际工程情境。",
    target: 80,
    evidenceRule: "课前诊断 30% + 资格判断 25% + 事件复核 45%",
  },
  {
    code: "CLM-TIME",
    name: "工期索赔测算",
    category: "ability",
    stage: "索赔事件申请",
    description: "运用网络分析、比例法与共同延误规则形成可复核的工期计算链。",
    target: 80,
    evidenceRule: "事件天数复核 70% + 申请书计算链 20% + 教师评价 10%",
  },
  {
    code: "CLM-COST",
    name: "费用索赔测算",
    category: "ability",
    stage: "索赔事件申请",
    description: "识别可索赔费用并运用实际费用法等口径完成有凭证的费用计算。",
    target: 80,
    evidenceRule: "事件费用复核 70% + 申请书计算链 20% + 教师评价 10%",
  },
  {
    code: "CLM-REPORT",
    name: "索赔报告撰写",
    category: "ability",
    stage: "索赔事件申请",
    description: "按事实、依据、影响、证据、请求与程序节点完成索赔申请书。",
    target: 80,
    evidenceRule: "六项成果字段 60% + 正式提交 20% + 教师评价 20%",
  },
  {
    code: "CLM-NEGOTIATE",
    name: "索赔谈判与纠纷处理",
    category: "ability",
    stage: "索赔事件谈判",
    description: "从业主、监理、承包人和仲裁者视角质询证据并形成协商方案。",
    target: 80,
    evidenceRule: "教师对成果协商与表达能力的评价 100%；AI 使用不计分",
  },
  {
    code: "CLM-ETHICS",
    name: "职业规范与大国建造",
    category: "quality",
    stage: "全过程",
    description: "以诚实、细心、责任、精益求精和国际工程担当保全证据、如实申报。",
    target: 80,
    evidenceRule: "教师对证据诚信与专业责任的评价 100%",
  },
];

export async function seedCapabilities(pool) {
  for (let index = 0; index < capabilitySeed.length; index += 1) {
    const item = capabilitySeed[index];
    await pool.execute(
      `INSERT INTO capability_nodes
        (capability_code,capability_name,category,workflow_stage,description,target_score,evidence_rule,sort_order)
       VALUES (?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE capability_name=VALUES(capability_name),category=VALUES(category),workflow_stage=VALUES(workflow_stage),description=VALUES(description),target_score=VALUES(target_score),evidence_rule=VALUES(evidence_rule),sort_order=VALUES(sort_order)`,
      [item.code, item.name, item.category, item.stage, item.description, item.target, item.evidenceRule, index + 1],
    );
  }
}

function parse(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function formatStatus(score, target) {
  if (score >= target) return { status: "achieved", statusLabel: "已达成" };
  if (score >= 60) return { status: "developing", statusLabel: "发展中" };
  if (score > 0) return { status: "starting", statusLabel: "待补强" };
  return { status: "not_started", statusLabel: "未取证" };
}

async function loadRawProfile(pool, student, learningRun = null) {
  const runId = learningRun?.id || student.student_learning_run_id || null;
  const unitCode = learningRun?.unit_code || student.unit_code || "UNIT-04";
  const [[progress = {}]] = await pool.execute(
    "SELECT diagnostic_level,progress_percent,completed_stages,wrong_count,updated_at FROM learning_progress WHERE user_id=? AND unit_code=? LIMIT 1",
    [student.id, unitCode],
  );
  const [[diagnosis = {}]] = await pool.execute(
    `SELECT a.score,a.status,a.completed_at,p.title
     FROM diagnostic_assignments a JOIN diagnostic_papers p ON p.id=a.paper_id
     WHERE a.student_id=? ${runId ? "AND a.student_learning_run_id=?" : "AND a.student_learning_run_id IS NULL"}
       AND p.paper_usage='diagnosis'
     ORDER BY (a.completed_at IS NULL),a.completed_at DESC,a.paper_id DESC LIMIT 1`,
    runId ? [student.id, runId] : [student.id],
  );
  const [[postclassExercise = {}]] = await pool.execute(
    `SELECT a.status,a.score,a.completed_at,p.title
     FROM diagnostic_assignments a JOIN diagnostic_papers p ON p.id=a.paper_id
     WHERE a.student_id=? ${runId ? "AND a.student_learning_run_id=?" : "AND a.student_learning_run_id IS NULL"}
       AND p.paper_usage='postclass' AND p.status='published'
     ORDER BY p.published_at DESC,p.id DESC LIMIT 1`,
    runId ? [student.id, runId] : [student.id],
  );
  const [[submission = {}]] = await pool.execute(
    `SELECT s.*,r.knowledge_score,r.ability_score,r.quality_score,r.total_score,r.comment review_comment,
            w.work_order_code,w.title work_order_title
     FROM student_work_order_submissions s
     JOIN teaching_work_orders w ON w.id=s.work_order_id
     LEFT JOIN work_order_reviews r ON r.submission_id=s.id AND s.status='reviewed'
     WHERE s.student_id=? ${runId ? "AND s.student_learning_run_id=?" : "AND s.student_learning_run_id IS NULL"} ORDER BY s.updated_at DESC,s.id DESC LIMIT 1`,
    runId ? [student.id, runId] : [student.id],
  );
  const [[tutor = {}]] = await pool.execute(
    `SELECT COUNT(CASE WHEN m.role='user' THEN 1 END) turn_count,MAX(m.created_at) last_message_at
     FROM tutor_conversations c LEFT JOIN tutor_conversation_messages m ON m.conversation_id=c.id
     WHERE c.student_id=? ${runId ? "AND c.student_learning_run_id=?" : "AND c.student_learning_run_id IS NULL"}`,
    runId ? [student.id, runId] : [student.id],
  );
  const [[resource = {}]] = await pool.execute(
    `SELECT MAX(lp.score) best_score,COUNT(rd.id) total_count,
            COUNT(CASE WHEN rd.status='completed' THEN 1 END) completed_count,MAX(lp.completed_at) completed_at
     FROM resource_deliveries rd LEFT JOIN resource_learning_progress lp ON lp.delivery_id=rd.id
     WHERE rd.student_id=? ${runId ? "AND rd.student_learning_run_id=?" : "AND rd.student_learning_run_id IS NULL"}`,
    runId ? [student.id, runId] : [student.id],
  );
  const [interventions] = await pool.execute(
    `SELECT ci.*,n.capability_name
     FROM capability_interventions ci JOIN capability_nodes n ON n.capability_code=ci.capability_code
     WHERE ci.student_id=? ${runId ? "AND ci.student_learning_run_id=?" : "AND ci.student_learning_run_id IS NULL"} ORDER BY ci.created_at DESC,ci.id DESC`,
    runId ? [student.id, runId] : [student.id],
  );
  const [interventionSubmissions] = await pool.execute(
    `SELECT s.*,ci.capability_code,ci.action,t.real_name reviewer_name
     FROM capability_intervention_submissions s
     JOIN capability_interventions ci ON ci.id=s.intervention_id
     LEFT JOIN users t ON t.id=s.reviewed_by
     WHERE s.student_id=? ${runId ? "AND ci.student_learning_run_id=?" : "AND ci.student_learning_run_id IS NULL"} ORDER BY s.submitted_at DESC,s.id DESC`,
    runId ? [student.id, runId] : [student.id],
  );
  return { progress, diagnosis, postclassExercise, submission, tutor, resource, interventions, interventionSubmissions, learningRun };
}

export function buildLearningJourney({
  hasAcceptedTask = false,
  diagnosisStatus = null,
  supportTotal = 0,
  supportCompleted = 0,
  taskCompletionPercent = 0,
  submissionStatus = "draft",
  postclassStatus = null,
} = {}) {
  const diagnosisCompleted = diagnosisStatus === "completed";
  const assignedSupport = Number(supportTotal || 0);
  const completedSupport = Number(supportCompleted || 0);
  const supportFinished = diagnosisCompleted && (assignedSupport === 0 || completedSupport >= assignedSupport);
  const taskPercent = Number(taskCompletionPercent || 0);
  const taskCompleted = taskPercent >= 100 || ["submitted", "reviewed"].includes(submissionStatus);
  const submitted = ["submitted", "reviewed"].includes(submissionStatus);
  const reviewed = submissionStatus === "reviewed";
  const exerciseCompleted = postclassStatus === "completed";
  const exerciseAvailable = Boolean(postclassStatus);
  return [
    { id: "accept", phase: "课前", title: "任务接单", evidence: "案例与岗位确认", status: hasAcceptedTask ? "completed" : "active" },
    { id: "diagnosis", phase: "课前", title: "能力诊断", evidence: "完成基础概念与情景理解诊断", status: diagnosisCompleted ? "completed" : hasAcceptedTask ? "active" : "locked" },
    { id: "support", phase: "课前", title: "学习支持", evidence: assignedSupport === 0 && diagnosisCompleted ? "诊断后本轮无需补强" : `完成 ${completedSupport}/${assignedSupport} 项推荐学习`, status: supportFinished ? "completed" : diagnosisCompleted ? "active" : "locked" },
    { id: "task", phase: "课中", title: "四关任务实施", evidence: `责任与程序、工期与费用、成果形成、核对提交 · ${Math.min(100, taskPercent)}%`, status: taskCompleted ? "completed" : taskPercent > 0 ? "active" : supportFinished ? "active" : "locked" },
    { id: "review", phase: "课中", title: "成果提交与教师评价", evidence: reviewed ? "教师量规评价已完成" : submitted ? "成果已提交，等待教师评价" : "提交岗位成果并等待教师评价", status: reviewed ? "completed" : submitted ? "active" : "locked" },
    { id: "postclass", phase: "课后", title: "课后练习", evidence: exerciseCompleted ? "练习已完成，可查看答案、解析与 AI 总结" : exerciseAvailable ? "完成教师发布的本案例练习" : "等待教师发布本案例练习", status: exerciseCompleted ? "completed" : exerciseAvailable || reviewed ? "active" : "locked" },
  ];
}

function buildProfile(student, nodes, raw, storedScores, recentCases = [], currentCase = null) {
  const { progress, diagnosis, postclassExercise, submission, resource, interventions = [], interventionSubmissions = [], learningRun } = raw;
  const eventScore = scoreEventAnalysis(parse(submission.event_analysis_json, []));
  const claimForm = parse(submission.claim_form_json, {});
  const warmupScore = submission.warmup_score === null || submission.warmup_score === undefined ? 0 : Number(submission.warmup_score);
  const diagnosisScore = diagnosis.score === null || diagnosis.score === undefined ? 0 : Number(diagnosis.score);
  const reviewAbility = submission.status === "reviewed" ? Number(submission.ability_score || 0) : 0;
  const reviewQuality = submission.status === "reviewed" ? Number(submission.quality_score || 0) : 0;
  const formFields = ["eventOverview", "claimBasis", "timeCalculation", "costCalculation", "evidenceList", "claimRequest"];
  const completeFields = formFields.filter(key => String(claimForm[key] || "").trim().length >= 8).length;
  const formCompleteness = completeFields / formFields.length * 100;
  const submitted = ["submitted", "reviewed"].includes(submission.status) ? 1 : 0;
  const reviewed = submission.status === "reviewed" ? 1 : 0;

  const approvedByCapability = new Map();
  for (const item of interventionSubmissions) {
    if (item.status !== "approved" || item.score === null || item.score === undefined) continue;
    const current = approvedByCapability.get(item.capability_code);
    if (!current || Number(item.score) > Number(current.score)) approvedByCapability.set(item.capability_code, item);
  }
  const evidenceByCapability = {
    "CLM-RULES": [
      { type: "diagnosis", label: diagnosis.title || "课前诊断卷", score: diagnosis.score === null || diagnosis.score === undefined ? null : diagnosisScore, source: "概念与迁移诊断", occurredAt: diagnosis.completed_at || null },
      { type: "warmup", label: "索赔资格与28天程序判断", score: submission.warmup_score === null || submission.warmup_score === undefined ? null : warmupScore, source: submission.work_order_code || "WO-5.2.2", occurredAt: submission.updated_at || null },
    ],
    "CLM-METHODS": [
      { type: "diagnosis", label: "工期费用先修诊断", score: diagnosis.score === null || diagnosis.score === undefined ? null : diagnosisScore, source: "课前诊断", occurredAt: diagnosis.completed_at || null },
      { type: "calculation", label: "工期索赔事件复核", score: eventScore.started ? eventScore.time : null, source: "7项事件研判", occurredAt: submission.updated_at || null },
      { type: "calculation", label: "费用索赔事件复核", score: eventScore.started ? eventScore.cost : null, source: "7项事件研判", occurredAt: submission.updated_at || null },
    ],
    "CLM-ANALYZE": [
      { type: "diagnosis", label: diagnosis.title || "课前诊断卷", score: diagnosis.score === null || diagnosis.score === undefined ? null : diagnosisScore, source: "诊断作答", occurredAt: diagnosis.completed_at || null },
      { type: "warmup", label: "索赔资格判断", score: submission.warmup_score === null || submission.warmup_score === undefined ? null : warmupScore, source: submission.work_order_code || "WO-5.2.2", occurredAt: submission.updated_at || null },
      { type: "artifact", label: "7 项索赔事件复核", score: eventScore.started ? eventScore.overall : null, source: "学习成果", occurredAt: submission.updated_at || null },
    ],
    "CLM-TIME": [
      { type: "calculation", label: "9 天工期计算链", score: eventScore.started ? eventScore.time : null, source: "事件复核", occurredAt: submission.updated_at || null },
      { type: "artifact", label: "申请书·工期计算", score: String(claimForm.timeCalculation || "").trim().length >= 8 ? 100 : null, source: "项目索赔申请书", occurredAt: submission.updated_at || null },
    ],
    "CLM-COST": [
      { type: "calculation", label: "3600 元费用计算链", score: eventScore.started ? eventScore.cost : null, source: "事件复核", occurredAt: submission.updated_at || null },
      { type: "artifact", label: "申请书·费用计算", score: String(claimForm.costCalculation || "").trim().length >= 8 ? 100 : null, source: "项目索赔申请书", occurredAt: submission.updated_at || null },
    ],
    "CLM-REPORT": [
      { type: "artifact", label: `申请书六项字段 ${completeFields}/6`, score: Math.round(formCompleteness), source: "项目索赔申请书", occurredAt: submission.updated_at || null },
      { type: "teacher_review", label: "教师岗位能力评价", score: submission.ability_score === null || submission.ability_score === undefined ? null : Math.round(reviewAbility / 50 * 100), source: "30/50/20 量规", occurredAt: submission.reviewed_at || null },
    ],
    "CLM-NEGOTIATE": [
      { type: "teacher_review", label: "成果汇报与多角色评价", score: reviewed ? Math.round(reviewAbility / 50 * 100) : null, source: "任务评价", occurredAt: submission.reviewed_at || null },
    ],
    "CLM-ETHICS": [
      { type: "teacher_review", label: "职业素质评价", score: submission.quality_score === null || submission.quality_score === undefined ? null : Math.round(reviewQuality / 20 * 100), source: "30/50/20 量规", occurredAt: submission.reviewed_at || null },
    ],
  };
  for (const [code, item] of approvedByCapability) {
    if (!evidenceByCapability[code]) evidenceByCapability[code] = [];
    evidenceByCapability[code].push({
      type: "remediation",
      label: "补救任务再次取证",
      score: Number(item.score),
      source: item.reviewer_name ? `${item.reviewer_name}审核` : "教师审核",
      occurredAt: item.reviewed_at || item.submitted_at,
    });
  }

  const capabilities = nodes.map(node => {
    const persisted = storedScores[node.code];
    const score = persisted.score;
    const remediation = approvedByCapability.get(node.code);
    return {
      ...node,
      evidenceRule: remediation ? `${node.evidenceRule}；再次取证按“原始证据20% + 教师审核补救证据80%”取高值重算` : node.evidenceRule,
      score,
      scoreEvidence: persisted.evidenceSummary,
      scoreUpdatedAt: persisted.updatedAt,
      gap: Math.max(0, node.targetScore - score),
      ...formatStatus(score, node.targetScore),
      evidence: (evidenceByCapability[node.code] || []).filter(item => item.score !== null),
    };
  });
  const achievedCount = capabilities.filter(item => item.status === "achieved").length;
  const overallScore = capabilities.length ? Math.round(capabilities.reduce((sum, item) => sum + item.score, 0) / capabilities.length) : 0;
  const priority = [...capabilities].sort((a, b) => b.gap - a.gap)[0];
  const strongest = [...capabilities].sort((a, b) => b.score - a.score)[0];
  const latestSubmissionByIntervention = new Map();
  for (const item of interventionSubmissions) {
    if (!latestSubmissionByIntervention.has(Number(item.intervention_id))) latestSubmissionByIntervention.set(Number(item.intervention_id), item);
  }
  const interventionTasks = interventions.map(item => {
    const latest = latestSubmissionByIntervention.get(Number(item.id));
    return {
      id: Number(item.id), capabilityCode: item.capability_code, capabilityName: item.capability_name,
      action: item.action, status: item.status, createdAt: item.created_at, completedAt: item.completed_at,
      latestSubmission: latest ? {
        id: Number(latest.id), response: latest.response, status: latest.status,
        score: latest.score === null || latest.score === undefined ? null : Number(latest.score),
        feedback: latest.feedback, submittedAt: latest.submitted_at, reviewedAt: latest.reviewed_at,
      } : null,
    };
  });
  const hasAcceptedTask = Number(progress.completed_stages || 0) > 0 || Boolean(diagnosis.status) || Boolean(submission.id);
  const loop = buildLearningJourney({
    hasAcceptedTask: hasAcceptedTask || Boolean(learningRun?.started_at) || Boolean(learningRun && learningRun.status !== "assigned"),
    diagnosisStatus: diagnosis.status || null,
    supportTotal: resource.total_count,
    supportCompleted: resource.completed_count,
    taskCompletionPercent: submission.completion_percent,
    submissionStatus: submission.status || "draft",
    postclassStatus: postclassExercise.status || null,
  });
  return {
    student: { id: Number(student.id), name: student.real_name, studentNo: student.student_no, className: student.class_name },
    overallScore,
    achievedCount,
    totalCapabilities: capabilities.length,
    progress: { percent: Number(progress.progress_percent || 0), completedStages: Number(progress.completed_stages || 0), diagnosticLevel: progress.diagnostic_level || "growth" },
    capabilities,
    interventions: interventionTasks,
    loop,
    evidenceCount: capabilities.reduce((sum, item) => sum + item.evidence.length, 0),
    postclass: {
      reviewed: Boolean(reviewed),
      title: submission.work_order_title || "本轮岗位任务",
      teacherComment: (reviewed && submission.review_comment) || (submitted ? "成果已提交，等待教师给出本轮评价。" : "完成并提交岗位成果后，这里会显示教师评价。"),
      keyResult: reviewed
        ? `本轮已形成 ${achievedCount} 项达标能力，${strongest?.name || "岗位成果"}表现最稳定。`
        : submitted ? "岗位成果已进入审核队列。" : "当前尚未形成可发布的本轮结果。",
      nextFocus: priority?.name || "在下一个案例中继续保持专业判断",
      reviewedAt: reviewed ? submission.reviewed_at || null : null,
    },
    currentCase,
    recentCases,
    nextAction: priority ? {
      capabilityCode: priority.code,
      title: interventionTasks.some(item => item.capabilityCode === priority.code && item.status !== "completed") ? `完成补救任务：${priority.name}` : `优先补强：${priority.name}`,
      detail: interventionTasks.find(item => item.capabilityCode === priority.code && item.status !== "completed")?.action || priority.description,
      gap: priority.gap,
    } : null,
  };
}

export function createCapabilityWorkspace(pool, teachingRunWorkspace = null) {
  async function listNodes() {
    const [rows] = await pool.execute("SELECT * FROM capability_nodes ORDER BY sort_order");
    return rows.map(row => ({
      code: row.capability_code,
      name: row.capability_name,
      category: row.category,
      stage: row.workflow_stage,
      description: row.description,
      targetScore: Number(row.target_score),
      evidenceRule: row.evidence_rule,
    }));
  }

  async function getStudentProfile(student) {
    const learningRun = teachingRunWorkspace ? await teachingRunWorkspace.requireCurrentStudentRun(student) : null;
    const nodes = await listNodes();
    const stored = await ensureStudentCapabilityScores(pool, student.id, { studentLearningRunId: learningRun?.id || null, unitCode: learningRun?.unit_code || "UNIT-04" });
    const storedScores = Object.fromEntries(stored.map(item => [item.capabilityCode, item]));
    const currentOverallScore = stored.length
      ? Math.round(stored.reduce((sum, item) => sum + Number(item.score || 0), 0) / stored.length)
      : null;
    const currentCase = learningRun ? {
      learningRunId: Number(learningRun.id),
      caseCode: learningRun.case_code,
      projectName: learningRun.project_name,
      disputeTitle: learningRun.dispute_title,
      status: learningRun.status,
      completionPercent: Number(learningRun.completion_percent || 0),
      overallScore: learningRun.completed_at ? currentOverallScore : null,
      completedAt: learningRun.completed_at || null,
      updatedAt: learningRun.updated_at,
    } : null;
    const [caseRows] = await pool.execute(
      `SELECT slr.id learning_run_id,slr.status,slr.completion_percent,slr.completed_at,slr.updated_at,
              c.case_code,c.project_name,c.dispute_title,
              (SELECT ROUND(AVG(css.score)) FROM capability_student_scores css
               WHERE css.student_learning_run_id=slr.id AND css.student_id=slr.student_id) overall_score
       FROM student_learning_runs slr
       JOIN learning_teaching_runs tr ON tr.id=slr.teaching_run_id
       JOIN learning_teaching_run_cases trc ON trc.teaching_run_id=tr.id AND trc.case_role='primary'
       JOIN business_case_versions cv ON cv.id=trc.case_version_id
       JOIN business_cases c ON c.id=cv.case_id
       WHERE slr.student_id=? AND slr.completed_at IS NOT NULL ${learningRun ? "AND slr.id<>?" : ""}
       ORDER BY slr.completed_at DESC,slr.id DESC LIMIT 3`,
      learningRun ? [student.id, learningRun.id] : [student.id],
    );
    const recentCases = caseRows.map(row => ({
      learningRunId: Number(row.learning_run_id),
      caseCode: row.case_code,
      projectName: row.project_name,
      disputeTitle: row.dispute_title,
      status: row.status,
      completionPercent: Number(row.completion_percent || 0),
      overallScore: row.overall_score === null || row.overall_score === undefined ? null : Number(row.overall_score),
      completedAt: row.completed_at || null,
      updatedAt: row.updated_at,
    }));
    return buildProfile(student, nodes, await loadRawProfile(pool, student, learningRun), storedScores, recentCases, currentCase);
  }

  async function getTeacherOverview(teacher, classNameOverride) {
    const targetClass = classNameOverride || teacher.class_name;
    const teachingRun = teachingRunWorkspace ? await teachingRunWorkspace.getCurrentTeacherRun(teacher, { className: targetClass }) : null;
    const nodes = await listNodes();
    const [students] = teachingRun ? await pool.execute(
      `SELECT u.id,u.real_name,u.student_no,u.class_name,slr.id student_learning_run_id,? unit_code
       FROM student_learning_runs slr JOIN users u ON u.id=slr.student_id
       WHERE slr.teaching_run_id=? ORDER BY u.student_no`,
      [teachingRun.unit_code || "UNIT-04", teachingRun.id],
    ) : await pool.execute(
      "SELECT id,real_name,student_no,class_name FROM users WHERE role='student' AND class_name=? ORDER BY student_no",
      [targetClass],
    );
    const profiles = [];
    for (const student of students) {
      const stored = await ensureStudentCapabilityScores(pool, student.id, { studentLearningRunId: student.student_learning_run_id || null, unitCode: student.unit_code || "UNIT-04" });
      const storedScores = Object.fromEntries(stored.map(item => [item.capabilityCode, item]));
      const studentRun = student.student_learning_run_id
        ? { id: student.student_learning_run_id, unit_code: student.unit_code }
        : null;
      profiles.push(buildProfile(student, nodes, await loadRawProfile(pool, student, studentRun), storedScores));
    }
    const capabilitySummary = nodes.map(node => {
      const items = profiles.map(profile => profile.capabilities.find(item => item.code === node.code));
      const average = items.length ? Math.round(items.reduce((sum, item) => sum + item.score, 0) / items.length) : 0;
      return { ...node, average, gapCount: items.filter(item => item.score < item.targetScore).length, achievedCount: items.filter(item => item.score >= item.targetScore).length };
    });
    const [interventions] = await pool.execute(
      `SELECT ci.id,ci.action,ci.status,ci.created_at,ci.completed_at,
              u.real_name student_name,u.student_no,n.capability_name,t.real_name teacher_name
       FROM capability_interventions ci
       JOIN users u ON u.id=ci.student_id JOIN users t ON t.id=ci.teacher_id
       JOIN capability_nodes n ON n.capability_code=ci.capability_code
       WHERE u.class_name=? ${teachingRun ? "AND ci.student_learning_run_id IN (SELECT id FROM student_learning_runs WHERE teaching_run_id=?)" : "AND ci.student_learning_run_id IS NULL"} ORDER BY ci.created_at DESC LIMIT 30`,
      teachingRun ? [targetClass, teachingRun.id] : [targetClass],
    );
    const [interventionSubmissions] = await pool.execute(
      `SELECT s.*,ci.capability_code,u.class_name
       FROM capability_intervention_submissions s
       JOIN capability_interventions ci ON ci.id=s.intervention_id
       JOIN users u ON u.id=s.student_id
       WHERE u.class_name=? ${teachingRun ? "AND ci.student_learning_run_id IN (SELECT id FROM student_learning_runs WHERE teaching_run_id=?)" : "AND ci.student_learning_run_id IS NULL"} ORDER BY s.submitted_at DESC,s.id DESC`,
      teachingRun ? [targetClass, teachingRun.id] : [targetClass],
    );
    const latestSubmissionByIntervention = new Map();
    for (const item of interventionSubmissions) {
      if (!latestSubmissionByIntervention.has(Number(item.intervention_id))) latestSubmissionByIntervention.set(Number(item.intervention_id), item);
    }
    return {
      className: targetClass,
      stats: {
        studentCount: profiles.length,
        averageScore: profiles.length ? Math.round(profiles.reduce((sum, item) => sum + item.overallScore, 0) / profiles.length) : 0,
        achievedStudents: profiles.filter(item => item.achievedCount === item.totalCapabilities).length,
        openInterventions: interventions.filter(item => item.status !== "completed").length,
        pendingReviews: interventions.filter(item => item.status === "submitted").length,
      },
      capabilitySummary,
      students: profiles.map(profile => ({
        ...profile.student,
        overallScore: profile.overallScore,
        achievedCount: profile.achievedCount,
        totalCapabilities: profile.totalCapabilities,
        gaps: [...profile.capabilities].sort((a, b) => b.gap - a.gap).filter(item => item.gap > 0).slice(0, 3).map(item => ({ code: item.code, name: item.name, score: item.score, gap: item.gap })),
        activeCapabilityCodes: profile.interventions.filter(item => item.status !== "completed").map(item => item.capabilityCode),
        nextAction: profile.nextAction,
      })),
      interventions: interventions.map(item => {
        const latest = latestSubmissionByIntervention.get(Number(item.id));
        return {
        id: Number(item.id),
        action: item.action,
        status: item.status,
        studentName: item.student_name,
        studentNo: item.student_no,
        capabilityName: item.capability_name,
        teacherName: item.teacher_name,
        createdAt: item.created_at,
        completedAt: item.completed_at,
        latestSubmission: latest ? {
          id: Number(latest.id), response: latest.response, status: latest.status,
          score: latest.score === null || latest.score === undefined ? null : Number(latest.score),
          feedback: latest.feedback, submittedAt: latest.submitted_at, reviewedAt: latest.reviewed_at,
        } : null,
      };
      }),
    };
  }

  async function createIntervention(teacher, body, classNameOverride) {
    const targetClass = classNameOverride || teacher.class_name;
    const studentId = Number(body.studentId);
    const capabilityCode = String(body.capabilityCode || "").trim();
    const action = String(body.action || "").trim();
    if (!Number.isInteger(studentId) || !capabilityCode || action.length < 6) throw new CapabilityWorkspaceError(400, "请明确学生、能力节点和补救任务");
    const teachingRun = teachingRunWorkspace ? await teachingRunWorkspace.getCurrentTeacherRun(teacher, { className: targetClass }) : null;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[student]] = await connection.execute("SELECT id,real_name FROM users WHERE id=? AND role='student' AND class_name=?", [studentId, targetClass]);
      if (!student) throw new CapabilityWorkspaceError(404, "该学生不在当前班级");
      const [[node]] = await connection.execute("SELECT capability_name FROM capability_nodes WHERE capability_code=?", [capabilityCode]);
      if (!node) throw new CapabilityWorkspaceError(404, "能力节点不存在");
      const [[learningRun]] = teachingRun ? await connection.execute(
        "SELECT id FROM student_learning_runs WHERE teaching_run_id=? AND student_id=? LIMIT 1 FOR UPDATE",
        [teachingRun.id, studentId],
      ) : [[null]];
      if (teachingRun && !learningRun) throw new CapabilityWorkspaceError(409, "学生不在当前教学实例中");
      const [[active]] = await connection.execute(
        `SELECT id FROM capability_interventions WHERE student_id=? AND capability_code=? ${learningRun ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"} AND status IN ('open','submitted') ORDER BY id DESC LIMIT 1`,
        learningRun ? [studentId, capabilityCode, learningRun.id] : [studentId, capabilityCode],
      );
      if (active) throw new CapabilityWorkspaceError(409, "该能力已有进行中的补救任务，请等待学生再次取证或完成审核");
      const [result] = await connection.execute(
        "INSERT INTO capability_interventions (student_id,capability_code,teacher_id,student_learning_run_id,action) VALUES (?,?,?,?,?)",
        [studentId, capabilityCode, teacher.id, learningRun?.id || null, action.slice(0, 500)],
      );
      const closure = learningRun ? await recalculateLearningRunClosure(connection, learningRun.id) : null;
      await connection.commit();
      return { id: Number(result.insertId), closure, message: `已为${student.real_name}创建“${node.capability_name}”补救任务` };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }

  async function submitInterventionEvidence(student, interventionId, body) {
    const response = String(body?.response || "").trim();
    if (response.length < 40) throw new CapabilityWorkspaceError(400, "再次取证内容至少40字，请写明事实、依据、计算或改进结论");
    const connection = await pool.getConnection();
    const learningRun = teachingRunWorkspace ? await teachingRunWorkspace.requireCurrentStudentRun(student) : null;
    try {
      await connection.beginTransaction();
      const [[intervention]] = await connection.execute(
        `SELECT ci.id,ci.status,ci.capability_code,ci.action,n.capability_name
         FROM capability_interventions ci JOIN capability_nodes n ON n.capability_code=ci.capability_code
         WHERE ci.id=? AND ci.student_id=? ${learningRun ? "AND ci.student_learning_run_id=?" : "AND ci.student_learning_run_id IS NULL"} FOR UPDATE`,
        learningRun ? [interventionId, student.id, learningRun.id] : [interventionId, student.id],
      );
      if (!intervention) throw new CapabilityWorkspaceError(404, "补救任务不存在");
      if (intervention.status === "completed") throw new CapabilityWorkspaceError(409, "该补救任务已完成，无需重复提交");
      if (intervention.status === "submitted") throw new CapabilityWorkspaceError(409, "再次取证正在等待教师审核");
      const [result] = await connection.execute(
        "INSERT INTO capability_intervention_submissions (intervention_id,student_id,response) VALUES (?,?,?)",
        [interventionId, student.id, response.slice(0, 5000)],
      );
      await connection.execute("UPDATE capability_interventions SET status='submitted' WHERE id=?", [interventionId]);
      const closure = learningRun ? await recalculateLearningRunClosure(connection, learningRun.id) : null;
      await connection.commit();
      return { id: Number(result.insertId), closure, message: `“${intervention.capability_name}”再次取证已提交，等待教师审核` };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }

  async function reviewInterventionEvidence(teacher, interventionId, body, classNameOverride) {
    const targetClass = classNameOverride || teacher.class_name;
    const teachingRun = teachingRunWorkspace ? await teachingRunWorkspace.getCurrentTeacherRun(teacher, { className: targetClass }) : null;
    const decision = String(body?.decision || "");
    const score = Number(body?.score);
    const feedback = String(body?.feedback || "").trim();
    if (!["approve", "revise"].includes(decision)) throw new CapabilityWorkspaceError(400, "审核决定无效");
    if (feedback.length < 6) throw new CapabilityWorkspaceError(400, "请填写具体审核意见");
    if (decision === "approve" && (!Number.isInteger(score) || score < 0 || score > 100)) {
      throw new CapabilityWorkspaceError(400, "再次取证评分应为0至100的整数");
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[intervention]] = await connection.execute(
        `SELECT ci.id,ci.status,ci.student_id,ci.student_learning_run_id,ci.capability_code,n.capability_name,u.real_name student_name
         FROM capability_interventions ci
         JOIN capability_nodes n ON n.capability_code=ci.capability_code
         JOIN users u ON u.id=ci.student_id
         WHERE ci.id=? AND u.class_name=? ${teachingRun ? "AND ci.student_learning_run_id IN (SELECT id FROM student_learning_runs WHERE teaching_run_id=?)" : "AND ci.student_learning_run_id IS NULL"} FOR UPDATE`,
        teachingRun ? [interventionId, targetClass, teachingRun.id] : [interventionId, targetClass],
      );
      if (!intervention) throw new CapabilityWorkspaceError(404, "补救任务不存在或不属于当前班级");
      if (intervention.status !== "submitted") throw new CapabilityWorkspaceError(409, "当前没有待审核的再次取证");
      const [[submission]] = await connection.execute(
        "SELECT id FROM capability_intervention_submissions WHERE intervention_id=? AND status='submitted' ORDER BY submitted_at DESC,id DESC LIMIT 1 FOR UPDATE",
        [interventionId],
      );
      if (!submission) throw new CapabilityWorkspaceError(409, "未找到待审核的再次取证记录");
      const approved = decision === "approve";
      await connection.execute(
        "UPDATE capability_intervention_submissions SET status=?,score=?,feedback=?,reviewed_at=NOW(),reviewed_by=? WHERE id=?",
        [approved ? "approved" : "revision", approved ? score : null, feedback.slice(0, 500), teacher.id, submission.id],
      );
      await connection.execute(
        "UPDATE capability_interventions SET status=?,completed_at=? WHERE id=?",
        [approved ? "completed" : "open", approved ? new Date() : null, interventionId],
      );
      await connection.execute(
        "INSERT INTO teacher_audit_logs (teacher_id,student_id,action_type,description,metadata_json) VALUES (?,?,?,?,?)",
        [teacher.id, intervention.student_id, approved ? "capability_evidence_approved" : "capability_evidence_revision",
          `${approved ? "审核通过" : "退回修改"}${intervention.student_name}的“${intervention.capability_name}”再次取证`,
          JSON.stringify({ interventionId, submissionId: submission.id, capabilityCode: intervention.capability_code, decision, score: approved ? score : null })],
      );
      const updatedScores = approved
        ? await recalculateStudentCapabilities(connection, intervention.student_id, { studentLearningRunId: intervention.student_learning_run_id || null })
        : [];
      const closure = intervention.student_learning_run_id
        ? await recalculateLearningRunClosure(connection, intervention.student_learning_run_id)
        : null;
      await connection.commit();
      const updatedCapability = updatedScores.find(item => item.capabilityCode === intervention.capability_code) || null;
      return {
        message: approved ? `再次取证审核通过，${intervention.capability_name}已重新计分` : "再次取证已退回，学生可以按意见重新提交",
        completed: approved,
        score: approved ? score : null,
        capabilityUpdated: approved,
        capabilityScore: updatedCapability?.score ?? null,
        closure,
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }

  return { getStudentProfile, getTeacherOverview, createIntervention, submitInterventionEvidence, reviewInterventionEvidence };
}
