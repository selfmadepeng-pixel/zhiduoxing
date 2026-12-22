import { recordWrongQuestions } from "./wrong-question-workspace.mjs";
import { recalculateStudentCapabilities } from "./capability-score-service.mjs";
import { createLearningSummaryService } from "./ai-learning-summary.mjs";
import { recalculateLearningRunClosure } from "./learning-run-closure-service.mjs";
import { assignDiagnosticSupport } from "./resource-workspace.mjs";

const levelLabels = { foundation: "基础补强", growth: "巩固提升", advanced: "高阶迁移" };
const MAX_STUDENT_DIAGNOSTIC_QUESTIONS = 5;

export const DIAGNOSTIC_ASSIGNMENT_STATES = Object.freeze(["assigned", "in_progress", "completed"]);

export function nextDiagnosticStatus(currentStatus, event) {
  if (!DIAGNOSTIC_ASSIGNMENT_STATES.includes(currentStatus)) return null;
  if (event === "start") {
    if (currentStatus === "assigned") return "in_progress";
    if (currentStatus === "in_progress") return "in_progress";
    return null;
  }
  if (event === "submit") {
    return currentStatus === "assigned" || currentStatus === "in_progress" ? "completed" : null;
  }
  return null;
}

export class DiagnosticWorkspaceError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function seedDiagnostics(pool) {
  const [[teacher]] = await pool.query("SELECT id FROM users WHERE role='teacher' ORDER BY id LIMIT 1");
  const [[businessCase]] = await pool.query("SELECT id FROM business_cases WHERE case_code='CASE-04' LIMIT 1");
  if (!teacher) return;
  const questions = [
    ["SEED-DQ-01", "调价资格", "concept", "钢材价格上涨能否调价，首先应核验哪组信息？", ["项目名称与钢材颜色", "合同计价方式、风险范围与调价条款", "承包人期望与市场新闻", "材料总量与汇报时长"], 1, "foundation", "调价资格应先回到合同约定，核验计价方式、风险范围和调价条件。", ["调价资格", "概念题"]],
    ["SEED-DQ-02", "合同条款", "transfer", "合同明确约定钢材价格风险由承包人承担，且涨幅未超过约定风险幅度时，应如何处理？", ["全部由发包人补偿", "按市场最高价补偿", "原则上由承包人承担", "自动顺延工期"], 2, "foundation", "风险未超过合同约定范围时，应尊重合同风险分配，由承包人承担。", ["合同条款", "迁移题"]],
    ["SEED-DQ-03", "价格指数", "concept", "采用价格指数法计算调价时，基准价格指数通常对应哪个时点？", ["投标基准期", "材料进场后任意一天", "竣工结算日", "争议发生后的最高点"], 0, "growth", "基准指数应使用合同约定的投标基准期或基准日期指数。", ["价格指数", "概念题"]],
    ["SEED-DQ-04", "采购证据", "transfer", "承包人主张钢材涨价差额，最能直接证明实际采购成本的是哪项材料？", ["网络新闻截图", "采购合同、发票与付款凭证", "项目宣传册", "口头情况说明"], 1, "growth", "采购合同、发票与付款凭证能够形成数量、单价和实际支付的证据链。", ["采购证据", "迁移题"]],
    ["SEED-DQ-05", "风险分配", "concept", "审查钢材调价争议时，为什么不能只比较市场价涨幅？", ["市场价不能查询", "还需核验合同风险幅度、计价基准和责任边界", "只需看承包人利润", "所有涨价都不可调"], 1, "growth", "价格变化只是事实，是否调价还取决于合同风险分配和计价规则。", ["风险分配", "概念题"]],
    ["SEED-DQ-06", "调价计算", "transfer", "合同约定超过5%的钢材涨幅部分可调，实际涨幅为12%，可进入调价计算的涨幅是多少？", ["5%", "7%", "12%", "17%"], 1, "growth", "可调部分为实际涨幅12%减去承包人承担的风险幅度5%，即7%。", ["调价计算", "迁移题"]],
    ["SEED-DQ-07", "证据审查", "concept", "一份可复核的钢材调价申请至少应形成哪条证据链？", ["调价结论即可", "合同条款、基准价格、采购数量单价及支付凭证", "施工照片即可", "承包人口头说明即可"], 1, "advanced", "调价主张必须能从合同依据回溯到价格基准、实际采购和付款凭证。", ["证据审查", "概念题"]],
    ["SEED-DQ-08", "反方检验", "transfer", "发包人质疑承包人存在提前锁价机会时，审查意见还应补充什么？", ["忽略质疑", "采购时点、锁价条件与减损义务分析", "仅提高申请金额", "删除采购凭证"], 1, "advanced", "应检验承包人是否履行合理减损义务，并用采购时点和锁价条件回应反方质疑。", ["反方检验", "迁移题"]],
  ];
  for (const q of questions) await pool.execute(
    `INSERT INTO diagnostic_questions (question_code, case_id, source, question_kind, knowledge_point, stem, options_json, correct_index, explanation, tags_json, difficulty, status, created_by)
     VALUES (?, ?, 'manual', ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?) ON DUPLICATE KEY UPDATE case_id=VALUES(case_id),question_kind=VALUES(question_kind),knowledge_point=VALUES(knowledge_point),stem=VALUES(stem),options_json=VALUES(options_json),correct_index=VALUES(correct_index),explanation=VALUES(explanation),tags_json=VALUES(tags_json),difficulty=VALUES(difficulty)`,
    [q[0], businessCase?.id || null, q[2], q[1], q[3], JSON.stringify(q[4]), q[5], q[7], JSON.stringify(q[8]), q[6], teacher.id]);
  await pool.execute("INSERT IGNORE INTO diagnostic_papers (paper_code, case_id, title, teacher_id) VALUES ('SEED-PAPER-UNIT04', ?, '钢材调价争议 · 课前智能诊断', ?)", [businessCase?.id || null, teacher.id]);
  const [[paper]] = await pool.query("SELECT id FROM diagnostic_papers WHERE paper_code='SEED-PAPER-UNIT04'");
  const [rows] = await pool.query("SELECT id FROM diagnostic_questions WHERE question_code LIKE 'SEED-DQ-%' ORDER BY question_code");
  for (let i=0;i<rows.length;i+=1) await pool.execute("INSERT IGNORE INTO diagnostic_paper_questions (paper_id, question_id, position) VALUES (?, ?, ?)", [paper.id, rows[i].id, i+1]);
  await pool.execute("INSERT IGNORE INTO diagnostic_assignments (paper_id, student_id) SELECT ?, id FROM users WHERE role='student'", [paper.id]);
}

function parse(value) { return typeof value === "string" ? JSON.parse(value) : value; }
export async function getPostclassUnlockState(db, studentId, studentLearningRunId) {
  const [[submission]] = await db.execute(
    `SELECT status,reviewed_at FROM student_work_order_submissions
     WHERE student_id=? AND student_learning_run_id=?
     ORDER BY id DESC LIMIT 1`,
    [studentId, studentLearningRunId],
  );
  const unlocked = submission?.status === "reviewed";
  return {
    unlocked,
    locked: !unlocked,
    reason: unlocked ? "教师成果审核已发布" : "完成四关任务并等待教师发布成果审核后开放",
    reviewedAt: unlocked ? submission.reviewed_at || null : null,
  };
}
export function gradeDiagnosticAnswer(row, answer) {
  if (row.answer_type === "calculation") {
    const actual = Number(answer);
    const expected = Number(row.numeric_answer);
    const tolerance = Math.max(0, Number(row.answer_tolerance ?? 0.01));
    return Number.isFinite(actual) && Number.isFinite(expected) && Math.abs(actual - expected) <= tolerance;
  }
  return Number(answer) === Number(row.correct_index);
}
export function gradePracticeAnswer(row, answer) {
  const presentationType = row.presentation_type || (row.answer_type === "calculation" ? "calculation" : "single_choice");
  if (presentationType === "calculation") {
    const actual = Number(answer);
    const expected = Number(row.numeric_answer);
    const tolerance = Math.max(0, Number(row.answer_tolerance ?? 0.01));
    return Number.isFinite(actual) && Number.isFinite(expected) && Math.abs(actual - expected) <= tolerance;
  }
  if (presentationType === "multiple_choice") {
    const expected = [...(parse(row.correct_answers_json) || [])].map(Number).sort((a, b) => a - b);
    const actual = [...(Array.isArray(answer) ? answer : [])].map(Number).sort((a, b) => a - b);
    return expected.length > 0 && expected.length === actual.length && expected.every((value, index) => value === actual[index]);
  }
  if (presentationType === "evidence_order") {
    const expectedRaw = parse(row.correct_answers_json) || [];
    const expected = (expectedRaw.length ? expectedRaw : [0, 1, 2, 3]).map(Number);
    const actual = (Array.isArray(answer) ? answer : []).map(Number);
    return expected.length > 0 && expected.length === actual.length && expected.every((value, index) => value === actual[index]);
  }
  return Number(answer) === Number(row.correct_index);
}
function buildKnowledgeStatuses(rows, answers) {
  const grouped = new Map();
  rows.forEach((row, index) => {
    const tags = parse(row.tags_json) || [];
    const name = row.knowledge_point || tags[0] || "专业判断";
    const item = grouped.get(name) || { knowledgePoint: name, total: 0, correct: 0, errorLocations: [], resourceTarget: "" };
    const correct = gradeDiagnosticAnswer(row, answers[index]);
    item.total += 1;
    if (correct) item.correct += 1;
    else item.errorLocations.push(row.question_kind === "transfer" ? "情境迁移" : row.answer_type === "calculation" ? "计算过程" : "概念判断");
    item.resourceTarget = row.explanation || `补强${name}的判断依据`;
    grouped.set(name, item);
  });
  return [...grouped.values()].map(item => ({
    ...item,
    status: item.correct === item.total ? "mastered" : item.correct > 0 ? "reinforce" : "attention",
    statusLabel: item.correct === item.total ? "已掌握" : item.correct > 0 ? "先补这个" : "需要关注",
    errorLocations: [...new Set(item.errorLocations)],
  }));
}
function publicQuestion(row, includeAnswer=false) {
  const answerType = row.answer_type || "single_choice";
  const presentationType = row.presentation_type || (answerType === "calculation" ? "calculation" : "single_choice");
  const presentationLabels = { judgment:"判断题", single_choice:"单选题", multiple_choice:"多选题", calculation:"计算题", evidence_order:"证据排序题" };
  const questionUsage = row.question_usage === "postclass" ? "postclass" : "diagnosis";
  const q = { id:Number(row.id), caseId:row.case_id == null ? null : Number(row.case_id), stem:row.stem, options:parse(row.options_json) || [], correctAnswers:includeAnswer ? (parse(row.correct_answers_json) || []) : [], difficulty:row.difficulty, difficultyLabel:levelLabels[row.difficulty], tags:parse(row.tags_json) || [], source:row.source, status:row.status, explanation:includeAnswer ? row.explanation : "", questionKind:row.question_kind || "concept", questionKindLabel:row.question_kind === "transfer" ? "情景理解" : "概念题", knowledgePoint:row.knowledge_point || "专业判断", answerType, answerTypeLabel:presentationLabels[presentationType] || "单选题", presentationType, presentationTypeLabel:presentationLabels[presentationType] || "单选题", questionUsage, questionUsageLabel:questionUsage === "postclass" ? "课后练习" : "课前诊断", answerUnit:row.answer_unit || "", answerTolerance:Number(row.answer_tolerance ?? 0.01) };
  if (includeAnswer) {
    q.correctIndex = Number(row.correct_index);
    q.numericAnswer = row.numeric_answer == null ? null : Number(row.numeric_answer);
  }
  return q;
}

export function classifyQuestionForTeachingCase(question, teachingCaseId, teachingKnowledgePoints = []) {
  if (Number(question.case_id) === Number(teachingCaseId)) return "current";
  if (question.case_id == null) return "common";
  const point = String(question.knowledge_point || "").trim();
  if ((question.question_kind || "concept") === "concept" && point && teachingKnowledgePoints.includes(point)) return "same_knowledge";
  return "unavailable";
}

async function loadTeachingKnowledgePoints(pool, teachingCaseId) {
  const [rows] = await pool.execute(
    "SELECT DISTINCT knowledge_point FROM diagnostic_questions WHERE case_id=? AND status='approved' AND knowledge_point IS NOT NULL",
    [teachingCaseId],
  );
  return rows.map(row => String(row.knowledge_point || "").trim()).filter(Boolean);
}

export function createDiagnosticWorkspace(pool, generator, teachingRunWorkspace = null, learningSummaryService = createLearningSummaryService()) {
  async function currentLearningRun(student) {
    return teachingRunWorkspace ? teachingRunWorkspace.requireCurrentStudentRun(student) : null;
  }

  async function listQuestions(teacher) {
    const teachingRun = teachingRunWorkspace ? await teachingRunWorkspace.getCurrentTeacherRun(teacher) : null;
    const [rows] = await pool.query(`SELECT q.*, c.project_name, c.dispute_title FROM diagnostic_questions q LEFT JOIN business_cases c ON c.id=q.case_id ORDER BY q.created_at DESC, q.id DESC`);
    const [caseRows] = await pool.query("SELECT id, project_name, dispute_title FROM business_cases WHERE lifecycle_status='published' ORDER BY published_at DESC, id DESC");
    const [paperRows] = await pool.query(`SELECT p.id,p.paper_code,p.title,p.status,p.published_at,COUNT(DISTINCT a.student_id) assigned_count,
      COUNT(DISTINCT CASE WHEN a.status='completed' THEN a.student_id END) completed_count,ROUND(AVG(a.score),1) average_score,COUNT(DISTINCT pq.question_id) question_count
      FROM diagnostic_papers p LEFT JOIN diagnostic_assignments a ON a.paper_id=p.id
      LEFT JOIN diagnostic_paper_questions pq ON pq.paper_id=p.id
      WHERE p.paper_usage='diagnosis'
      GROUP BY p.id,p.paper_code,p.title,p.status,p.published_at ORDER BY p.published_at DESC,p.id DESC`);
    let configuredQuestionIds = { diagnosis: [], postclass: [] };
    if (teachingRun) {
      const [configuredRows] = await pool.execute(
        `SELECT trp.paper_usage,pq.question_id
         FROM teaching_run_papers trp
         JOIN diagnostic_paper_questions pq ON pq.paper_id=trp.paper_id
         WHERE trp.teaching_run_id=?
         ORDER BY trp.paper_usage,pq.position`,
        [teachingRun.id],
      );
      configuredQuestionIds = {
        diagnosis: configuredRows.filter(row => row.paper_usage === "diagnosis").map(row => Number(row.question_id)),
        postclass: configuredRows.filter(row => row.paper_usage === "postclass").map(row => Number(row.question_id)),
      };
    }
    const teachingKnowledgePoints = teachingRun ? await loadTeachingKnowledgePoints(pool, teachingRun.case_id) : [];
    return {
      questions: rows.map(row => ({...publicQuestion(row,true), caseTitle:row.project_name ? `${row.project_name} · ${row.dispute_title}` : "通用题库"})),
      papers: paperRows.map(row => ({ id:Number(row.id), code:row.paper_code, title:row.title, status:row.status, publishedAt:row.published_at, questionCount:Number(row.question_count), assignedCount:Number(row.assigned_count), completedCount:Number(row.completed_count), averageScore:row.average_score===null?null:Number(row.average_score) })),
      cases: caseRows.map(row => ({ id:Number(row.id), title:`${row.project_name} · ${row.dispute_title}` })),
      currentCase: teachingRun ? { id:Number(teachingRun.case_id), title:`${teachingRun.project_name} · ${teachingRun.dispute_title}` } : caseRows.length ? {id:Number(caseRows[0].id), title:`${caseRows[0].project_name} · ${caseRows[0].dispute_title}`} : null,
      teachingCase: teachingRun ? { id:Number(teachingRun.case_id), title:`${teachingRun.project_name} · ${teachingRun.dispute_title}` } : null,
      teachingKnowledgePoints,
      configuredQuestionIds,
      aiConfigured:generator.configured,
    };
  }
  async function createManualQuestion(teacher, body) {
    const options = Array.isArray(body.options) ? body.options.map(v=>String(v).trim()).filter(Boolean) : [];
    const presentationType = ["judgment","single_choice","multiple_choice","calculation","evidence_order"].includes(body.presentationType) ? body.presentationType : (body.answerType === "calculation" ? "calculation" : "single_choice");
    const answerType = presentationType === "calculation" ? "calculation" : "single_choice";
    const questionUsage = body.questionUsage === "postclass" ? "postclass" : "diagnosis";
    const correctAnswers = [...new Set((body.correctAnswers || []).map(Number).filter(Number.isInteger))];
    const numericAnswer = Number(body.numericAnswer);
    const answerTolerance = Number(body.answerTolerance ?? 0.01);
    if (!String(body.stem||"").trim()) throw new DiagnosticWorkspaceError(400,"请填写题干");
    if (["single_choice","multiple_choice","evidence_order"].includes(presentationType) && options.length!==4) throw new DiagnosticWorkspaceError(400,"该题型需要填写4个有效选项");
    if (presentationType === "judgment" && options.length!==2) throw new DiagnosticWorkspaceError(400,"判断题需要填写两个判断选项");
    if (["single_choice","judgment"].includes(presentationType) && (body.correctIndex === "" || body.correctIndex === null || body.correctIndex === undefined || !Number.isInteger(Number(body.correctIndex)) || Number(body.correctIndex)<0 || Number(body.correctIndex)>=options.length)) throw new DiagnosticWorkspaceError(400,"请选择正确答案");
    if (presentationType === "multiple_choice" && (correctAnswers.length<2 || correctAnswers.some(index=>index<0||index>=options.length))) throw new DiagnosticWorkspaceError(400,"多选题至少需要选择两个正确答案");
    if (answerType === "calculation" && (!Number.isFinite(numericAnswer) || !Number.isFinite(answerTolerance) || answerTolerance < 0)) throw new DiagnosticWorkspaceError(400,"计算题需要填写数值答案和非负误差范围");
    let caseId = null;
    if (body.caseScope !== "common") {
      if (body.caseId) {
        const [[caseRow]] = await pool.execute("SELECT id FROM business_cases WHERE id=? AND lifecycle_status='published' LIMIT 1", [Number(body.caseId)]);
        if (caseRow) caseId = caseRow.id;
      }
      if (!caseId) {
        const [[latest]] = await pool.query("SELECT id FROM business_cases WHERE lifecycle_status='published' ORDER BY published_at DESC, id DESC LIMIT 1");
        caseId = latest?.id || null;
      }
    }
    const code=`MANUAL-DQ-${Date.now()}-${Math.random().toString(36).slice(2,6)}`;
    const questionKind = body.questionKind === "transfer" ? "transfer" : "concept";
    const knowledgePoint = String(body.knowledgePoint || "专业判断").trim().slice(0,80);
    await pool.execute(`INSERT INTO diagnostic_questions (question_code,case_id,source,question_kind,question_usage,presentation_type,correct_answers_json,knowledge_point,answer_type,numeric_answer,answer_unit,answer_tolerance,stem,options_json,correct_index,explanation,tags_json,difficulty,status,created_by) VALUES (?,?,'manual',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'approved',?)`, [code,caseId,questionKind,questionUsage,presentationType,JSON.stringify(presentationType === "multiple_choice" ? correctAnswers : presentationType === "evidence_order" ? [0,1,2,3] : []),knowledgePoint,answerType,answerType==="calculation"?numericAnswer:null,String(body.answerUnit||"").trim().slice(0,40)||null,answerType==="calculation"?answerTolerance:0.01,String(body.stem).trim(),JSON.stringify(answerType==="calculation"?[]:options),answerType==="calculation"?0:Number(body.correctIndex),String(body.explanation||"由教师审核确认。 ").trim(),JSON.stringify(body.tags||[knowledgePoint,presentationType]),["foundation","growth","advanced"].includes(body.difficulty)?body.difficulty:"growth",teacher.id]);
    return {message:"题目已加入可选题库"};
  }
  async function generateQuestions(teacher, body={}) {
    const isCommon = body.caseScope === "common";
    let businessCase = null;
    if (!isCommon && body.caseId) {
      const [[row]] = await pool.execute("SELECT * FROM business_cases WHERE id=? AND lifecycle_status='published' LIMIT 1", [Number(body.caseId)]);
      businessCase = row;
    }
    if (!isCommon && !businessCase) {
      const [[latest]] = await pool.query("SELECT * FROM business_cases WHERE lifecycle_status='published' ORDER BY published_at DESC, id DESC LIMIT 1");
      businessCase = latest;
    }
    if (!isCommon && !businessCase) throw new DiagnosticWorkspaceError(409,"请先发布一个业务案例");
    const scopeClause=isCommon?"case_id IS NULL":(businessCase?"case_id=?":"case_id IS NOT NULL");
    const scopeParams=isCommon?[]:(businessCase?[businessCase.id]:[]);
    const [existingRows]=await pool.query(`SELECT stem FROM diagnostic_questions WHERE ${scopeClause} ORDER BY id DESC LIMIT 100`,scopeParams);
    const existingStems=existingRows.map(r=>String(r.stem||"")).filter(Boolean);
    const questions=await generator.generate(businessCase, body, existingStems);
    const questionUsage = body.purpose === "diagnosis" ? "diagnosis" : "postclass";
    const presentationType = ["judgment","single_choice","multiple_choice","calculation","evidence_order"].includes(body.questionType) ? body.questionType : "single_choice";
    const normalizeStem=(s)=>String(s||"").trim().toLowerCase().replace(/\s+/g,"");
    const existingSet=new Set(existingStems.map(normalizeStem));
    const uniqueQuestions=questions.filter(q=>{const n=normalizeStem(q.stem);if(existingSet.has(n))return false;existingSet.add(n);return true;});
    for (const q of uniqueQuestions) await pool.execute(`INSERT INTO diagnostic_questions (question_code,case_id,source,question_kind,question_usage,presentation_type,correct_answers_json,knowledge_point,answer_type,numeric_answer,answer_unit,answer_tolerance,stem,options_json,correct_index,explanation,tags_json,difficulty,status,created_by) VALUES (?,?,'ai',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'draft',?)`, [`AI-DQ-${Date.now()}-${Math.random().toString(36).slice(2,8)}`,businessCase?.id || null,q.questionKind,questionUsage,presentationType,JSON.stringify(q.correctAnswers||[]),q.knowledgePoint,q.answerType||"single_choice",q.numericAnswer??null,q.answerUnit||null,q.answerTolerance??0.01,q.stem,JSON.stringify(q.options||[]),q.correctIndex||0,q.explanation,JSON.stringify(q.tags),q.difficulty,teacher.id]);
    const skipped=questions.length-uniqueQuestions.length;
    return {message:`AI 已生成 ${uniqueQuestions.length} 道${isCommon?"通用":"案例"}题待审核草稿${skipped>0?`（已自动跳过 ${skipped} 道重复题）`:""}`,count:uniqueQuestions.length};
  }
  async function approveQuestion(teacher,id) { const [result]=await pool.execute("UPDATE diagnostic_questions SET status='approved' WHERE id=? AND source='ai'",[id]); if(!result.affectedRows) throw new DiagnosticWorkspaceError(404,"待审核题目不存在"); return {message:"题目已审核，可用于组卷"}; }
  async function requireDraftRun(connection, teachingRun) {
    const [[lockedRun]] = await connection.execute(
      "SELECT id,status FROM learning_teaching_runs WHERE id=? FOR UPDATE",
      [teachingRun.id],
    );
    if (!lockedRun) throw new DiagnosticWorkspaceError(404, "教学实例不存在");
    if (lockedRun.status !== "draft") throw new DiagnosticWorkspaceError(409, "教学包只能在草稿阶段配置；已提交检查或发布的内容不可直接替换");
  }
  async function bindDraftPaper(connection, teachingRun, paperUsage, paperId, teacherId) {
    await connection.execute(
      `INSERT INTO teaching_run_papers (teaching_run_id,paper_usage,paper_id,configured_by)
       VALUES (?,?,?,?)
       ON CONFLICT (teaching_run_id,paper_usage) DO UPDATE SET
         paper_id=EXCLUDED.paper_id,configured_by=EXCLUDED.configured_by,updated_at=NOW()`,
      [teachingRun.id, paperUsage, paperId, teacherId],
    );
  }
  async function publishPaper(teacher,body) {
    const ids=[...new Set((body.questionIds||[]).map(Number).filter(Number.isInteger))]; if(ids.length<3||ids.length>5) throw new DiagnosticWorkspaceError(400,"课前诊断卷应选择3–5道已审核题目");
    const teachingRun = teachingRunWorkspace ? await teachingRunWorkspace.getCurrentTeacherRun(teacher) : null;
    if (!teachingRun) throw new DiagnosticWorkspaceError(409,"当前班级没有可发布诊断的教学实例");
    const marks=ids.map(()=>"?").join(","); const [questions]=await pool.execute(`SELECT id,case_id,status,question_usage,presentation_type,question_kind,knowledge_point FROM diagnostic_questions WHERE id IN (${marks})`,ids);
    if(questions.length!==ids.length || questions.some(q=>q.status!=="approved")) throw new DiagnosticWorkspaceError(409,"诊断卷只能包含已审核题目");
    if(questions.some(q=>!["judgment","single_choice"].includes(q.presentation_type))) throw new DiagnosticWorkspaceError(409,"课前诊断仅支持判断题和单选题");
    const teachingKnowledgePoints = await loadTeachingKnowledgePoints(pool, teachingRun.case_id);
    if (questions.some(item => classifyQuestionForTeachingCase(item, teachingRun.case_id, teachingKnowledgePoints) === "unavailable")) throw new DiagnosticWorkspaceError(409,"所选题目必须属于当前案例、通用题库或相同知识点");
    const paperCaseId=Number(teachingRun.case_id);
    const conn=await pool.getConnection();
    try {
      await conn.beginTransaction();
      await requireDraftRun(conn, teachingRun);
      const code=`PAPER-${Date.now()}-${Math.random().toString(36).slice(2,6)}`;
      const [result]=await conn.execute(
        "INSERT INTO diagnostic_papers (paper_code,case_id,title,teacher_id,paper_usage) VALUES (?,?,?,?,'diagnosis')",
        [code,paperCaseId,String(body.title||"课前智能诊断").trim(),teacher.id],
      );
      for(let i=0;i<ids.length;i+=1) {
        await conn.execute("INSERT INTO diagnostic_paper_questions VALUES (?,?,?)",[result.insertId,ids[i],i+1]);
      }
      await bindDraftPaper(conn, teachingRun, "diagnosis", Number(result.insertId), teacher.id);
      await conn.commit();
      return {
        message:`课前诊断已配置，共 ${ids.length} 题`,
        paperId:Number(result.insertId),
        teachingRunId:Number(teachingRun.id),
        configured:true,
      };
    } catch(e){await conn.rollback();throw e} finally{conn.release()}
  }
  async function getStudentDiagnosis(student) {
    const learningRun = await currentLearningRun(student);
    const scope = learningRun ? "AND a.student_learning_run_id=?" : "AND a.student_learning_run_id IS NULL";
    const params = learningRun ? [student.id, learningRun.id] : [student.id];
    const [[paper]]=await pool.execute(`SELECT p.*,a.status assignment_status,a.score,a.completed_at,a.answers_json FROM diagnostic_assignments a JOIN diagnostic_papers p ON p.id=a.paper_id WHERE a.student_id=? ${scope} AND p.paper_usage='diagnosis' AND p.status='published' ORDER BY p.published_at DESC,p.id DESC LIMIT 1`,params);
    if(!paper) return {paper:null}; const [rows]=await pool.execute(`SELECT q.* FROM diagnostic_paper_questions pq JOIN diagnostic_questions q ON q.id=pq.question_id WHERE pq.paper_id=? ORDER BY pq.position`,[paper.id]);
    const isCompleted = paper.assignment_status === 'completed';
    const answers = paper.answers_json ? (typeof paper.answers_json === 'string' ? JSON.parse(paper.answers_json) : paper.answers_json) : [];
    const assignedRows = rows.slice(0, isCompleted && answers.length ? answers.length : MAX_STUDENT_DIAGNOSTIC_QUESTIONS);
    return {paper:{id:Number(paper.id),title:paper.title,status:paper.assignment_status,score:paper.score===null?null:Number(paper.score),completedAt:paper.completed_at,questions:isCompleted?[]:assignedRows.map(row=>publicQuestion(row,false)),isCompleted,answers:isCompleted?answers:[],questionCount:assignedRows.length,knowledgeStatuses:isCompleted?buildKnowledgeStatuses(assignedRows,answers):[]}};
  }
  async function listResponses(teacher, requestedPaperId=0) {
    const [paperRows] = await pool.execute(
      `SELECT p.id,p.paper_code,p.title,p.published_at,
              COUNT(CASE WHEN u.id IS NOT NULL THEN a.student_id END) assigned_count,
              SUM(CASE WHEN u.id IS NOT NULL AND a.status='completed' THEN 1 ELSE 0 END) completed_count
       FROM diagnostic_papers p
       LEFT JOIN diagnostic_assignments a ON a.paper_id=p.id
       LEFT JOIN users u ON u.id=a.student_id AND u.class_name=?
       WHERE p.teacher_id=? AND p.paper_usage='diagnosis'
       GROUP BY p.id,p.paper_code,p.title,p.published_at ORDER BY p.published_at DESC,p.id DESC`,
      [teacher.class_name, teacher.id],
    );
    const paperId = Number(requestedPaperId) || Number(paperRows[0]?.id || 0);
    if (!paperId) return { papers: [], selectedPaperId: null, responses: [] };
    const [questionRows] = await pool.execute(
      `SELECT q.* FROM diagnostic_paper_questions pq JOIN diagnostic_questions q ON q.id=pq.question_id
       JOIN diagnostic_papers p ON p.id=pq.paper_id WHERE pq.paper_id=? AND p.teacher_id=? ORDER BY pq.position`,
      [paperId, teacher.id],
    );
    const [assignmentRows] = await pool.execute(
      `SELECT a.student_id,a.status,a.score,a.answers_json,a.completed_at,u.real_name,u.student_no,
              COALESCE(lp.diagnostic_level,'growth') current_level
       FROM diagnostic_assignments a JOIN users u ON u.id=a.student_id
       JOIN diagnostic_papers p ON p.id=a.paper_id
       LEFT JOIN learning_progress lp ON lp.user_id=u.id AND lp.unit_code='UNIT-04'
       WHERE a.paper_id=? AND p.teacher_id=? AND u.class_name=? ORDER BY u.student_no`,
      [paperId, teacher.id, teacher.class_name],
    );
    const responses = assignmentRows.map(row => {
      const answers = row.answers_json ? parse(row.answers_json) : [];
      const score = row.score === null ? null : Number(row.score);
      return {
        studentId:Number(row.student_id), studentName:row.real_name, studentNo:row.student_no,
        status:row.status, score, completedAt:row.completed_at, currentLevel:row.current_level,
        currentLevelLabel:levelLabels[row.current_level], provisionalLevel:score===null?null:score>=85?"advanced":score>=60?"growth":"foundation",
        details:questionRows.slice(0, row.status === "completed" && answers.length ? answers.length : MAX_STUDENT_DIAGNOSTIC_QUESTIONS).map((question,index) => ({
          ...publicQuestion(question,true), position:index+1,
          studentAnswerIndex:question.answer_type === "calculation" ? null : Number.isInteger(Number(answers[index]))?Number(answers[index]):null,
          studentAnswer:question.answer_type === "calculation" && answers[index] !== undefined ? Number(answers[index]) : null,
          correctAnswer:question.answer_type === "calculation" ? Number(question.numeric_answer) : null,
          correct:gradeDiagnosticAnswer(question, answers[index]),
        })),
      };
    });
    return {
      papers:paperRows.map(row=>({id:Number(row.id),code:row.paper_code,title:row.title,publishedAt:row.published_at,assignedCount:Number(row.assigned_count),completedCount:Number(row.completed_count||0)})),
      selectedPaperId:paperId,
      responses,
    };
  }
  async function submitDiagnosis(student,paperId,body) {
    const learningRun = await currentLearningRun(student);
    const assignmentScope = learningRun ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL";
    const assignmentParams = learningRun ? [paperId, student.id, learningRun.id] : [paperId, student.id];
    const [[assignment]] = await pool.execute(
      `SELECT status,score,answers_json FROM diagnostic_assignments WHERE paper_id=? AND student_id=? ${assignmentScope}`,
      assignmentParams,
    );
    if (!assignment) throw new DiagnosticWorkspaceError(404, "\u8bca\u65ad\u4efb\u52a1\u4e0d\u5b58\u5728");
    if (assignment.status === "completed") {
      const storedScore = Number(assignment.score || 0);
      const storedAnswers = parse(assignment.answers_json) || [];
      const [allStoredRows] = await pool.execute("SELECT q.* FROM diagnostic_paper_questions pq JOIN diagnostic_questions q ON q.id=pq.question_id WHERE pq.paper_id=? ORDER BY pq.position", [paperId]);
      const storedRows = allStoredRows.slice(0, storedAnswers.length || MAX_STUDENT_DIAGNOSTIC_QUESTIONS);
      const closure = learningRun ? await recalculateLearningRunClosure(pool, learningRun.id) : null;
      return { score: storedScore, correct: storedRows.filter((row,index)=>gradeDiagnosticAnswer(row,storedAnswers[index])).length, total: storedRows.length, knowledgeStatuses: buildKnowledgeStatuses(storedRows,storedAnswers), idempotent: true, details: [], closure };
    }
    if (!nextDiagnosticStatus(assignment.status, "submit")) throw new DiagnosticWorkspaceError(409, "诊断状态不允许提交");

    const [allRows]=await pool.execute(`SELECT q.* FROM diagnostic_assignments a JOIN diagnostic_paper_questions pq ON pq.paper_id=a.paper_id JOIN diagnostic_questions q ON q.id=pq.question_id WHERE a.paper_id=? AND a.student_id=? ${learningRun ? "AND a.student_learning_run_id=?" : "AND a.student_learning_run_id IS NULL"} ORDER BY pq.position`,assignmentParams); const rows=allRows.slice(0,MAX_STUDENT_DIAGNOSTIC_QUESTIONS); if(!rows.length) throw new DiagnosticWorkspaceError(404,"诊断任务不存在");
    const answers=Array.isArray(body.answers)?body.answers:[]; if(answers.length!==rows.length || answers.some(answer=>answer===null||answer===undefined||String(answer).trim()==="")) throw new DiagnosticWorkspaceError(400,"请完成全部题目后再提交"); let correct=0; const details=rows.map((row,i)=>{const ok=gradeDiagnosticAnswer(row,answers[i]);if(ok)correct+=1;return {questionId:Number(row.id),knowledgePoint:row.knowledge_point||parse(row.tags_json)?.[0]||"专业判断",correct:ok,correctIndex:Number(row.correct_index),numericAnswer:row.numeric_answer==null?null:Number(row.numeric_answer),answerUnit:row.answer_unit||"",explanation:row.explanation}}); const score=Math.round(correct/rows.length*100); const level=score>=85?"advanced":score>=60?"growth":"foundation"; const knowledgeStatuses=buildKnowledgeStatuses(rows,answers);
    const [[paper]] = await pool.execute("SELECT title FROM diagnostic_papers WHERE id=?", [paperId]);
    const conn=await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [transition] = await conn.execute(
        `UPDATE diagnostic_assignments SET status='completed',score=?,answers_json=?,completed_at=NOW() WHERE paper_id=? AND student_id=? ${learningRun ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"} AND status IN ('assigned','in_progress')`,
        [score,JSON.stringify(answers),...assignmentParams],
      );
      if (!transition.affectedRows) throw new DiagnosticWorkspaceError(409, "\u8bca\u65ad\u72b6\u6001\u5df2\u53d8\u66f4\uff0c\u8bf7\u5237\u65b0\u540e\u67e5\u770b\u7ed3\u679c");
      await conn.execute(
        "INSERT INTO learning_progress (user_id,unit_code,diagnostic_level,progress_percent,completed_stages) VALUES (?,?,?,36,3) ON DUPLICATE KEY UPDATE diagnostic_level=VALUES(diagnostic_level),progress_percent=GREATEST(progress_percent,36),completed_stages=GREATEST(completed_stages,3)",
        [student.id,learningRun?.unit_code || "UNIT-04",level],
      );
      if (learningRun) await conn.execute(
        `UPDATE student_learning_runs SET
           status=CASE WHEN status IN ('assigned','accepted','preclass_in_progress','preclass_ready','preclass_incomplete') THEN 'preclass_in_progress' ELSE status END,
           readiness_status=?,current_stage_code='preclass_map',completion_percent=GREATEST(completion_percent,36),started_at=COALESCE(started_at,NOW())
         WHERE id=?`,
        [level === "foundation" ? "incomplete" : "ready", learningRun.id],
      );
      await recordWrongQuestions(conn, student.id, "diagnostic", paper?.title || "课前智能诊断", rows.map((row, index) => {
        const isCalculation = row.answer_type === "calculation";
        const expected = Number(row.numeric_answer);
        const actual = Number(answers[index]);
        const unit = row.answer_unit || "";
        const calculationOptions = [`${expected} ${unit}`.trim(), `${actual} ${unit}`.trim(), "需要重新核验计算过程", "缺少必要计算依据"];
        return {
          sourceKey: `paper-${paperId}-question-${row.id}`,
          stem: row.stem,
          options: isCalculation ? calculationOptions : parse(row.options_json),
          correctIndex: isCalculation ? 0 : Number(row.correct_index),
          studentAnswerIndex: isCalculation ? 1 : Number(answers[index]),
          correct: gradeDiagnosticAnswer(row, answers[index]),
          explanation: row.explanation,
          tags: parse(row.tags_json),
          errorReason: isCalculation
            ? `计算结果为 ${actual} ${unit}，与标准结果 ${expected} ${unit} 不一致，需要复核公式、代入值与单位。`
            : `在“${parse(row.tags_json)[0] || "专业判断"}”环节未能把事实、规则与证据对应起来。`,
        };
      }), { studentLearningRunId: learningRun?.id || null, unitCode: learningRun?.unit_code || "UNIT-04" });
      await recalculateStudentCapabilities(conn, student.id, { studentLearningRunId: learningRun?.id || null });
      const supportAssignment = learningRun ? await assignDiagnosticSupport(conn, {
        studentId: student.id,
        studentLearningRunId: learningRun.id,
        teachingRunId: learningRun.teaching_run_id,
        level,
      }) : { assigned: false, reason: "no_learning_run" };
      const closure = learningRun ? await recalculateLearningRunClosure(conn, learningRun.id) : null;
      await conn.commit();
      return {score,correct,total:rows.length,knowledgeStatuses,details,supportAssignment,closure};
    } catch(e) { await conn.rollback(); throw e; } finally { conn.release(); }
  }

  async function publishPostclassPaper(teacher, body) {
    const ids = [...new Set((body.questionIds || []).map(Number).filter(Number.isInteger))];
    if (ids.length < 3 || ids.length > 10) throw new DiagnosticWorkspaceError(400, "课后练习应选择 3—10 道已审核题目");
    const teachingRun = teachingRunWorkspace ? await teachingRunWorkspace.getCurrentTeacherRun(teacher, { className: body.className || null }) : null;
    if (!teachingRun) throw new DiagnosticWorkspaceError(409, "当前班级没有可发布练习的教学实例");
    const marks = ids.map(() => "?").join(",");
    const [questions] = await pool.execute(
      `SELECT id,case_id,status,question_usage,question_kind,knowledge_point FROM diagnostic_questions WHERE id IN (${marks})`, ids,
    );
    if (questions.length !== ids.length || questions.some(item => item.status !== "approved")) {
      throw new DiagnosticWorkspaceError(409, "课后练习只能包含已审核题目");
    }
    const teachingKnowledgePoints = await loadTeachingKnowledgePoints(pool, teachingRun.case_id);
    if (questions.some(item => classifyQuestionForTeachingCase(item, teachingRun.case_id, teachingKnowledgePoints) === "unavailable")) throw new DiagnosticWorkspaceError(409, "所选题目必须属于当前案例、通用题库或相同知识点");
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await requireDraftRun(connection, teachingRun);
      const code = `POST-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const [created] = await connection.execute(
        "INSERT INTO diagnostic_papers (paper_code,case_id,title,teacher_id,paper_usage) VALUES (?,?,?,?,'postclass')",
        [code, teachingRun.case_id, String(body.title || `${teachingRun.dispute_title} · 课后练习`).trim(), teacher.id],
      );
      for (let index = 0; index < ids.length; index += 1) {
        await connection.execute("INSERT INTO diagnostic_paper_questions (paper_id,question_id,position) VALUES (?,?,?)", [created.insertId, ids[index], index + 1]);
      }
      await bindDraftPaper(connection, teachingRun, "postclass", Number(created.insertId), teacher.id);
      await connection.commit();
      return {
        message: `课后检测已配置，共 ${ids.length} 题`,
        paperId: Number(created.insertId),
        teachingRunId: Number(teachingRun.id),
        configured: true,
      };
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }

  async function getStudentPostclassExercise(student, requestedPaperId = null) {
    const learningRun = await currentLearningRun(student);
    const [papers] = await pool.execute(
      `SELECT p.id,p.title,p.published_at,a.status,a.score,a.answers_json,a.ai_summary_json,a.completed_at
       FROM diagnostic_assignments a JOIN diagnostic_papers p ON p.id=a.paper_id
       WHERE a.student_id=? AND a.student_learning_run_id=? AND p.paper_usage='postclass' AND p.status='published'
       ORDER BY CASE WHEN a.status='completed' THEN 1 ELSE 0 END,p.published_at,p.id`,
      [student.id, learningRun.id],
    );
    const exercises = papers.map(item => ({ id: Number(item.id), title: item.title, completed: item.status === "completed" }));
    const selectedId = requestedPaperId === null ? null : Number(requestedPaperId);
    if (selectedId !== null && (!Number.isSafeInteger(selectedId) || selectedId <= 0)) throw new DiagnosticWorkspaceError(400, "练习编号无效");
    const paper = selectedId === null ? papers[0] : papers.find(item => Number(item.id) === selectedId);
    if (!paper && selectedId !== null) throw new DiagnosticWorkspaceError(404, "本轮未分配该练习");
    const unlock = await getPostclassUnlockState(pool, student.id, learningRun.id);
    if (!paper || unlock.locked) return { exercise: null, exercises, ...unlock };
    const [rows] = await pool.execute(
      `SELECT q.* FROM diagnostic_paper_questions pq JOIN diagnostic_questions q ON q.id=pq.question_id
       WHERE pq.paper_id=? ORDER BY pq.position`, [paper.id],
    );
    const completed = paper.status === "completed";
    const answers = parse(paper.answers_json) || [];
    let learningSummary = completed ? parse(paper.ai_summary_json) : null;
    if (completed && !learningSummary) {
      try {
      const details = rows.map((row, index) => ({ questionId: Number(row.id), correct: gradePracticeAnswer(row, answers[index]), explanation: row.explanation }));
      learningSummary = await learningSummaryService.summarize({
        studentId: student.id,
        score: Number(paper.score || 0),
        caseTitle: `${learningRun.project_name || "当前项目"} · ${learningRun.dispute_title || "当前案例"}`,
        questions: rows,
        details,
      });
      await pool.execute(
        "UPDATE diagnostic_assignments SET ai_summary_json=? WHERE paper_id=? AND student_id=? AND student_learning_run_id=? AND ai_summary_json IS NULL",
        [JSON.stringify(learningSummary), paper.id, student.id, learningRun.id],
      );
      } catch { /* Answers and completion remain readable without the optional summary. */ }
    }
    const [[supportRecommendation]] = completed ? await pool.execute(
      `SELECT r.id,r.status,r.reason,r.current_score,r.target_score,r.evidence_snapshot,
              rp.title package_title,rp.duration_minutes
       FROM resource_recommendations r JOIN resource_packages rp ON rp.id=r.package_id
       WHERE r.student_id=? AND r.evidence_type='postclass' AND r.evidence_id=? AND r.status<>'dismissed'
       ORDER BY r.created_at DESC,r.id DESC LIMIT 1`,
      [student.id, paper.id],
    ) : [[null]];
    let support = null;
    if (supportRecommendation) {
      const [[delivery]] = supportRecommendation.status === "confirmed" ? await pool.execute(
        `SELECT id,status,completed_at FROM resource_deliveries
         WHERE student_id=? AND student_learning_run_id=? AND package_id=(SELECT package_id FROM resource_recommendations WHERE id=?)
         ORDER BY assigned_at DESC,id DESC LIMIT 1`,
        [student.id, learningRun.id, supportRecommendation.id],
      ) : [[null]];
      const snapshot = parse(supportRecommendation.evidence_snapshot) || {};
      support = {
        recommendationId: Number(supportRecommendation.id),
        status: delivery?.status || supportRecommendation.status,
        title: supportRecommendation.package_title,
        reason: supportRecommendation.reason,
        currentScore: Number(supportRecommendation.current_score || 0),
        targetScore: Number(supportRecommendation.target_score || 80),
        wrongPoints: snapshot.wrongPoints || [],
        durationMinutes: Number(supportRecommendation.duration_minutes || 0),
        deliveryId: delivery ? Number(delivery.id) : null,
        completedAt: delivery?.completed_at || null,
      };
    }
    return { exercises, ...unlock, exercise: {
      id: Number(paper.id), title: paper.title, caseTitle: learningRun.dispute_title || paper.title, publishedAt: paper.published_at,
      status: paper.status, completed, score: paper.score === null ? null : Number(paper.score), completedAt: paper.completed_at,
      learningSummary, support,
      questions: rows.map((row, index) => ({
        ...publicQuestion(row, completed), position: index + 1,
        ...(completed ? { studentAnswer: answers[index], correct: gradePracticeAnswer(row, answers[index]) } : {}),
      })),
    } };
  }

  async function submitPostclassExercise(student, paperId, body) {
    const learningRun = await currentLearningRun(student);
    const [[assignment]] = await pool.execute(
      `SELECT a.status,a.score,a.answers_json,a.ai_summary_json FROM diagnostic_assignments a
       JOIN diagnostic_papers p ON p.id=a.paper_id
       WHERE a.paper_id=? AND a.student_id=? AND a.student_learning_run_id=? AND p.paper_usage='postclass'`,
      [paperId, student.id, learningRun.id],
    );
    if (!assignment) throw new DiagnosticWorkspaceError(404, "课后练习不存在");
    const unlock = await getPostclassUnlockState(pool, student.id, learningRun.id);
    if (unlock.locked) throw new DiagnosticWorkspaceError(409, unlock.reason);
    if (assignment.status === "completed") return { message: "本套练习已经提交", score: Number(assignment.score || 0), learningSummary: parse(assignment.ai_summary_json), idempotent: true };
    const [rows] = await pool.execute(
      `SELECT q.* FROM diagnostic_paper_questions pq JOIN diagnostic_questions q ON q.id=pq.question_id
       WHERE pq.paper_id=? ORDER BY pq.position`, [paperId],
    );
    const answers = Array.isArray(body.answers) ? body.answers : [];
    const missing = rows.some((row, index) => {
      const value = answers[index];
      return value === null || value === undefined || String(value).trim() === "" || (["multiple_choice", "evidence_order"].includes(row.presentation_type) && (!Array.isArray(value) || value.length === 0));
    });
    if (answers.length !== rows.length || missing) throw new DiagnosticWorkspaceError(400, "请完成全部课后练习后再提交");
    const details = rows.map((row, index) => ({
      questionId: Number(row.id),
      correct: gradePracticeAnswer(row, answers[index]),
      explanation: row.explanation,
      knowledgePoint: row.knowledge_point || parse(row.tags_json)?.[0] || "当前案例关键判断",
      presentationType: row.presentation_type || row.answer_type || "single_choice",
    }));
    const correct = details.filter(item => item.correct).length;
    const score = rows.length ? Math.round(correct / rows.length * 100) : 0;
    const connection = await pool.getConnection();
    let closure;
    try {
      await connection.beginTransaction();
      const [[openRun]] = await connection.execute(`SELECT tr.status FROM learning_teaching_runs tr
        JOIN student_learning_runs sr ON sr.teaching_run_id=tr.id WHERE sr.id=? AND sr.student_id=? FOR SHARE OF tr`, [learningRun.id, student.id]);
      if (!openRun || !["published", "preclass_active", "inclass_active", "reviewing", "postclass_active"].includes(openRun.status)) throw new DiagnosticWorkspaceError(409, "当前轮次未开放，暂不能提交课后练习");
      const [updated] = await connection.execute(
      `UPDATE diagnostic_assignments SET status='completed',score=?,answers_json=?,completed_at=NOW()
       WHERE paper_id=? AND student_id=? AND student_learning_run_id=? AND status IN ('assigned','in_progress')`,
      [score, JSON.stringify(answers), paperId, student.id, learningRun.id],
    );
    if (!updated.affectedRows) throw new DiagnosticWorkspaceError(409, "练习状态已变化，请刷新查看");
      closure = await recalculateLearningRunClosure(connection, learningRun.id);
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
    let learningSummary = null;
    try {
      learningSummary = await learningSummaryService.summarize({
      studentId: student.id,
      score,
      caseTitle: `${learningRun.project_name || "当前项目"} · ${learningRun.dispute_title || "当前案例"}`,
      questions: rows,
      details,
    });
    await pool.execute(
      "UPDATE diagnostic_assignments SET ai_summary_json=? WHERE paper_id=? AND student_id=? AND student_learning_run_id=?",
      [JSON.stringify(learningSummary), paperId, student.id, learningRun.id],
    );
    } catch { /* The persisted evidence remains complete if optional summary generation fails. */ }
    return { id: paperId, message: `课后练习已完成，得分 ${score}`, score, correct, total: rows.length, details, learningSummary, closure };
  }
  async function startDiagnosis(student, paperId) {
    const learningRun = await currentLearningRun(student);
    const scope = learningRun ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL";
    const params = learningRun ? [paperId, student.id, learningRun.id] : [paperId, student.id];
    const [[assignment]] = await pool.execute(
      `SELECT status FROM diagnostic_assignments WHERE paper_id=? AND student_id=? ${scope}`,
      params,
    );
    if (!assignment) throw new DiagnosticWorkspaceError(404, "诊断任务不存在");
    if (assignment.status === "completed") throw new DiagnosticWorkspaceError(409, "诊断已完成，请查看结果");
    const nextStatus = nextDiagnosticStatus(assignment.status, "start");
    if (nextStatus === "in_progress" && assignment.status !== nextStatus) {
      await pool.execute(
        `UPDATE diagnostic_assignments SET status='in_progress',started_at=COALESCE(started_at,NOW()) WHERE paper_id=? AND student_id=? ${scope} AND status='assigned'`,
        params,
      );
      if (learningRun) await pool.execute(
        `UPDATE student_learning_runs SET
           status=CASE WHEN status IN ('assigned','accepted','preclass_in_progress','preclass_ready','preclass_incomplete') THEN 'preclass_in_progress' ELSE status END,
           current_stage_code='preclass_diagnosis',started_at=COALESCE(started_at,NOW())
         WHERE id=?`,
        [learningRun.id],
      );
    }
    return { message: "诊断已开始", status: assignment.status === "assigned" ? "in_progress" : assignment.status };
  }
  return {listQuestions,createManualQuestion,generateQuestions,approveQuestion,publishPaper,publishPostclassPaper,getStudentDiagnosis,submitDiagnosis,getStudentPostclassExercise,submitPostclassExercise,listResponses,startDiagnosis,recommendationHook: null};
}
