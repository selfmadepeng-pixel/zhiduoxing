import { ensureBriefingDraft } from "./briefing-workspace.mjs";
import { recalculateLearningRunClosure } from "./learning-run-closure-service.mjs";
import { teacherManagedClasses } from "./teacher-class-scope.mjs";

export class TeachingRunWorkspaceError extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function validateTeachingRunSchedule(input, now = new Date()) {
  if (!input?.plannedStartAt || !input?.deadlineAt) {
    throw new TeachingRunWorkspaceError(400, "开放时间和截止时间均为必填");
  }
  const plannedStart = new Date(input.plannedStartAt);
  const deadline = new Date(input.deadlineAt);
  if (Number.isNaN(plannedStart.getTime()) || Number.isNaN(deadline.getTime())) {
    throw new TeachingRunWorkspaceError(400, "开放时间或截止时间格式无效");
  }
  if (plannedStart.getTime() < now.getTime()) {
    throw new TeachingRunWorkspaceError(400, "开放时间不能早于当前时间");
  }
  if (deadline.getTime() <= plannedStart.getTime()) {
    throw new TeachingRunWorkspaceError(400, "截止时间必须晚于开放时间");
  }
  return { plannedStartAt: plannedStart.toISOString(), deadlineAt: deadline.toISOString() };
}

function parse(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === "object") return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

const teachingPackageSteps = Object.freeze([
  { id: "case", label: "选择案例" },
  { id: "briefing", label: "任务说明" },
  { id: "diagnosis", label: "课前诊断" },
  { id: "resources", label: "分层支持" },
  { id: "tasks", label: "任务路线" },
  { id: "postclass", label: "课后检测" },
]);

export function evaluateTeachingPackageReadiness({ run = {}, briefing = null, papers = [], resourceRules = [] } = {}) {
  const content = parse(run.content_snapshot, {});
  const paperByUsage = new Map(papers.map(item => [item.paper_usage, item]));
  const diagnosisCount = Number(paperByUsage.get("diagnosis")?.question_count || 0);
  const postclassCount = Number(paperByUsage.get("postclass")?.question_count || 0);
  const configuredLevels = new Set(resourceRules.filter(item => Boolean(item.has_learning_content)).map(item => item.diagnostic_level));
  const rubric = content.workOrder?.rubric || content.template?.rubric || [];
  const taskReady = Boolean(content.workOrder && Array.isArray(rubric) && rubric.length > 0);
  const scheduleReady = Boolean(run.planned_start_at && run.deadline_at && new Date(run.deadline_at) > new Date(run.planned_start_at));
  const stepState = {
    case: {
      complete: Boolean((run.case_version_id || content.caseVersionId) && content.case && content.workOrder),
      detail: "案例版本、证据和任务工单已冻结",
      blocker: "案例版本或任务工单不完整",
    },
    briefing: {
      complete: briefing?.status === "approved",
      detail: briefing?.status === "approved" ? "任务说明已确认" : "请确认任务音频或文字说明",
      blocker: "任务说明尚未确认",
    },
    diagnosis: {
      complete: diagnosisCount >= 3 && diagnosisCount <= 5,
      detail: diagnosisCount ? `已配置 ${diagnosisCount} 题` : "需要配置 3—5 题",
      blocker: "课前诊断应配置 3—5 题",
    },
    resources: {
      complete: ["foundation", "growth", "advanced"].every(level => configuredLevels.has(level)),
      detail: `已配置 ${configuredLevels.size}/3 档`,
      blocker: "基础补强、巩固提升和迁移挑战资源尚未配齐",
    },
    tasks: {
      complete: taskReady,
      detail: taskReady ? "固定四关和评价量规完整" : "固定四关或评价量规不完整",
      blocker: "固定四关或评价量规不完整",
    },
    postclass: {
      complete: postclassCount >= 3 && postclassCount <= 10,
      detail: postclassCount ? `已配置 ${postclassCount} 题` : "需要配置 3—10 题",
      blocker: "课后检测应配置 3—10 题",
    },
  };
  const steps = teachingPackageSteps.map(step => ({ ...step, ...stepState[step.id] }));
  const blockers = steps.filter(step => !step.complete).map(step => step.blocker);
  if (!scheduleReady) blockers.push("开放时间和截止时间无效");
  return { ready: blockers.length === 0, scheduleReady, steps, blockers };
}

async function loadTeachingPackageReadiness(db, run) {
  const [[briefing]] = await db.execute(
    "SELECT status,script FROM teaching_run_briefings WHERE teaching_run_id=? LIMIT 1",
    [run.id],
  );
  const [papers] = await db.execute(
    `SELECT trp.paper_usage,trp.paper_id,COUNT(pq.question_id) question_count
     FROM teaching_run_papers trp
     JOIN diagnostic_papers p ON p.id=trp.paper_id AND p.paper_usage=trp.paper_usage
     LEFT JOIN diagnostic_paper_questions pq ON pq.paper_id=p.id
     WHERE trp.teaching_run_id=?
     GROUP BY trp.paper_usage,trp.paper_id`,
    [run.id],
  );
  const [resourceRules] = await db.execute(
    `SELECT rr.diagnostic_level,rr.package_id,rr.is_required,
            EXISTS (SELECT 1 FROM resource_learning_materials rm WHERE rm.package_id=rr.package_id) has_learning_content
     FROM teaching_run_resource_rules rr WHERE rr.teaching_run_id=?`,
    [run.id],
  );
  return evaluateTeachingPackageReadiness({ run, briefing, papers, resourceRules });
}

function caseSnapshot(row, evidence) {
  return {
    caseCode: row.case_code,
    unitCode: row.unit_code,
    projectName: row.project_name,
    disputeTitle: row.dispute_title,
    contractName: row.contract_name,
    contractAmount: row.contract_amount,
    claimAmount: row.claim_amount,
    roleTitle: row.role_title,
    deliverableName: row.deliverable_name,
    deliverableFormat: row.deliverable_format,
    deadline: row.deadline,
    background: row.background,
    learningObjectives: parse(row.learning_objectives_json, []),
    parties: parse(row.parties_json, []),
    events: parse(row.events_json, []),
    tasks: parse(row.tasks_json, []),
    sourceNotes: parse(row.source_notes_json, []),
    evidence: evidence.map(item => ({
      code: item.evidence_code,
      name: item.name,
      source: item.source,
      purpose: item.purpose,
      status: item.status,
    })),
  };
}

async function ensureCaseVersion(pool, caseId) {
  const [[existing]] = await pool.execute(
    "SELECT * FROM business_case_versions WHERE case_id=? ORDER BY version_no DESC LIMIT 1",
    [caseId],
  );
  if (existing) return existing;

  const [[row]] = await pool.execute("SELECT * FROM business_cases WHERE id=? LIMIT 1", [caseId]);
  if (!row) throw new TeachingRunWorkspaceError(404, "业务案例不存在");
  const [evidence] = await pool.execute("SELECT * FROM case_evidence WHERE case_id=? ORDER BY evidence_code", [caseId]);
  const reviewStatus = ["approved", "published"].includes(row.lifecycle_status)
    ? "approved"
    : row.lifecycle_status === "rejected" ? "rejected" : "pending_review";
  await pool.execute(
    `INSERT INTO business_case_versions
      (case_id,version_no,content_snapshot,review_status,reviewed_by,reviewed_at)
     VALUES (?,?,?,?,?,?) ON CONFLICT (case_id,version_no) DO NOTHING`,
    [caseId, 1, JSON.stringify(caseSnapshot(row, evidence)), reviewStatus, row.reviewed_by, row.reviewed_at],
  );
  const [[created]] = await pool.execute(
    "SELECT * FROM business_case_versions WHERE case_id=? AND version_no=1 LIMIT 1",
    [caseId],
  );
  return created;
}

async function ensureTemplateVersion(pool) {
  const [[activity]] = await pool.execute(
    "SELECT id FROM curriculum_activities WHERE activity_code='P4-CLAIM-MANAGEMENT' LIMIT 1",
  );
  if (!activity) return null;

  await pool.execute(
    `INSERT INTO learning_work_order_templates (activity_id,template_code,name,work_order_type,status)
     VALUES (?,'CLAIM-COMPREHENSIVE','索赔综合任务工单','claim_comprehensive','active')
     ON CONFLICT (template_code) DO UPDATE SET activity_id=EXCLUDED.activity_id,status='active'`,
    [activity.id],
  );
  const [[template]] = await pool.execute(
    "SELECT * FROM learning_work_order_templates WHERE template_code='CLAIM-COMPREHENSIVE' LIMIT 1",
  );
  const [[existing]] = await pool.execute(
    "SELECT * FROM learning_work_order_template_versions WHERE template_id=? ORDER BY version_no DESC LIMIT 1",
    [template.id],
  );
  if (existing) {
    await pool.execute("UPDATE learning_work_order_templates SET current_version_id=? WHERE id=?", [existing.id, template.id]);
    await pool.execute("UPDATE curriculum_activities SET default_work_order_template_id=? WHERE id=?", [template.id, activity.id]);
    return { activity, template, version: existing };
  }

  const [[workOrder]] = await pool.execute(
    `SELECT w.*,c.role_title,c.deliverable_name,c.deliverable_format,c.created_by
     FROM teaching_work_orders w JOIN business_cases c ON c.id=w.case_id
     ORDER BY w.updated_at DESC,w.id DESC LIMIT 1`,
  );
  if (!workOrder) return null;

  const stages = parse(workOrder.stages_json, []);
  await pool.execute(
    `INSERT INTO learning_work_order_template_versions
      (template_id,version_no,role_schema,objectives_schema,stages_schema,deliverable_schema,
       rubric_schema,case_requirement_schema,support_rule_schema,postclass_rule_schema,created_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (template_id,version_no) DO NOTHING`,
    [
      template.id,
      1,
      JSON.stringify({ roleName: workOrder.role_title }),
      JSON.stringify(parse(workOrder.objectives_json, {})),
      JSON.stringify({
        stages,
        implementation: parse(workOrder.implementation_json, []),
        warmup: parse(workOrder.warmup_json, []),
        eventTasks: parse(workOrder.event_tasks_json, []),
        procedure: parse(workOrder.claim_procedure_json, []),
        extension: parse(workOrder.extension_json, {}),
      }),
      JSON.stringify({ name: workOrder.deliverable_name, format: workOrder.deliverable_format }),
      JSON.stringify(parse(workOrder.rubric_json, [])),
      JSON.stringify({
        requiredCaseFields: ["background", "parties", "events", "tasks"],
        requiredEvidenceFields: ["name", "source", "purpose", "status"],
      }),
      JSON.stringify({
        foundation: ["steps", "concept_card", "error_warning"],
        standard: ["checklist", "evidence_chain"],
        challenge: ["condition_change", "counter_question"],
      }),
      JSON.stringify({ maxAutomaticAttempts: 2, selfReviewAfterLimit: true }),
      workOrder.created_by,
    ],
  );
  const [[version]] = await pool.execute(
    "SELECT * FROM learning_work_order_template_versions WHERE template_id=? AND version_no=1 LIMIT 1",
    [template.id],
  );
  await pool.execute("UPDATE learning_work_order_templates SET current_version_id=? WHERE id=?", [version.id, template.id]);
  await pool.execute("UPDATE curriculum_activities SET default_work_order_template_id=? WHERE id=?", [template.id, activity.id]);
  return { activity, template, version };
}

function learningStatus(submission) {
  if (submission?.status === "reviewed") return "reviewed";
  if (submission?.status === "submitted") return "submitted";
  if (submission) return "inclass_in_progress";
  return "assigned";
}

function snapshotWorkOrder(workOrder) {
  return workOrder ? {
    id: workOrder.id,
    code: workOrder.work_order_code,
    title: workOrder.title,
    overview: workOrder.overview,
    durationMinutes: Number(workOrder.duration_minutes || 0),
    objectives: parse(workOrder.objectives_json, {}),
    stages: parse(workOrder.stages_json, []),
    implementation: parse(workOrder.implementation_json, []),
    warmup: parse(workOrder.warmup_json, []),
    eventTasks: parse(workOrder.event_tasks_json, []),
    procedure: parse(workOrder.claim_procedure_json, []),
    rubric: parse(workOrder.rubric_json, []),
    extension: parse(workOrder.extension_json, {}),
  } : null;
}

const teachingRunActions = Object.freeze({
  cancel_draft: { from: ["draft"], to: "cancelled" },
  publish_package: { from: ["draft"], to: "published" },
  submit_review: { from: ["draft"], to: "pending_review" },
  publish: { from: ["pending_review"], to: "published" },
  start_preclass: { from: ["published"], to: "preclass_active" },
  start_inclass: { from: ["preclass_active"], to: "inclass_active" },
  start_review: { from: ["inclass_active"], to: "reviewing" },
  complete: { from: ["reviewing", "postclass_active"], to: "completed" },
  force_complete: { from: ["reviewing", "postclass_active"], to: "completed" },
  archive: { from: ["completed"], to: "archived" },
});

const pausableTeachingRunStatuses = new Set(["preclass_active", "inclass_active"]);

export function nextTeachingRunState(status, action, previousStatus = null) {
  if (action === "pause") {
    return pausableTeachingRunStatuses.has(status) ? { status: "paused", previousStatus: status } : null;
  }
  if (action === "resume") {
    return status === "paused" && pausableTeachingRunStatuses.has(previousStatus)
      ? { status: previousStatus, previousStatus: null }
      : null;
  }
  const transition = teachingRunActions[action];
  return transition?.from.includes(status) ? { status: transition.to, previousStatus: null } : null;
}

export function availableTeachingRunActions(status, previousStatus = null) {
  return [...Object.keys(teachingRunActions), "pause", "resume"].filter(action => nextTeachingRunState(status, action, previousStatus));
}

export function evaluateCaseCompatibility(caseSnapshot, requirementSchema = {}) {
  const requiredCaseFields = Array.isArray(requirementSchema.requiredCaseFields)
    ? requirementSchema.requiredCaseFields
    : ["background", "parties", "events", "tasks"];
  const requiredEvidenceFields = Array.isArray(requirementSchema.requiredEvidenceFields)
    ? requirementSchema.requiredEvidenceFields
    : ["name", "source", "purpose", "status"];
  const missing = [];
  for (const field of requiredCaseFields) {
    const value = caseSnapshot?.[field];
    if (value == null || value === "" || (Array.isArray(value) && value.length === 0)) missing.push(`case.${field}`);
  }
  const evidence = Array.isArray(caseSnapshot?.evidence) ? caseSnapshot.evidence : [];
  if (!evidence.length) missing.push("case.evidence");
  evidence.forEach((item, index) => {
    for (const field of requiredEvidenceFields) {
      if (item?.[field] == null || item[field] === "") missing.push(`case.evidence[${index}].${field}`);
    }
  });
  return { compatible: missing.length === 0, missing };
}

function diagnosticAnswerCorrect(question, answer) {
  if (question.answer_type === "calculation") {
    const expected = Number(question.numeric_answer);
    const actual = Number(answer);
    const tolerance = Number(question.answer_tolerance ?? 0.01);
    return Number.isFinite(actual) && Number.isFinite(expected) && Math.abs(actual - expected) <= tolerance;
  }
  return Number(answer) === Number(question.correct_index);
}

export function planCaseSwitchContinuity(correctKnowledgePoints, newQuestions) {
  const mastered = new Set((correctKnowledgePoints || []).map(item => String(item).trim()).filter(Boolean));
  const newKnowledgePoints = [...new Set((newQuestions || []).map(item => String(item.knowledge_point || "专业判断").trim()))];
  const reusedKnowledgePoints = newKnowledgePoints.filter(point => mastered.has(point));
  const reused = new Set(reusedKnowledgePoints);
  return {
    reusedKnowledgePoints,
    supplementalQuestions: (newQuestions || []).filter(item => !reused.has(String(item.knowledge_point || "专业判断").trim())),
  };
}

async function backfillExactLinks(pool) {
  await pool.query(`
    UPDATE student_work_order_submissions s
    SET student_learning_run_id=matched.learning_run_id
    FROM (
      SELECT s2.id submission_id, MAX(slr.id) learning_run_id
      FROM student_work_order_submissions s2
      JOIN teaching_work_orders w ON w.id=s2.work_order_id
      JOIN student_learning_runs slr ON slr.student_id=s2.student_id
      JOIN learning_teaching_run_cases trc ON trc.teaching_run_id=slr.teaching_run_id AND trc.case_role='primary'
      JOIN business_case_versions cv ON cv.id=trc.case_version_id AND cv.case_id=w.case_id
      GROUP BY s2.id
      HAVING COUNT(DISTINCT slr.id)=1
    ) matched
    WHERE s.id=matched.submission_id AND s.student_learning_run_id IS NULL
  `);
  await pool.query(`
    UPDATE diagnostic_assignments d
    SET student_learning_run_id=matched.learning_run_id
    FROM (
      SELECT d2.paper_id,d2.student_id,MAX(slr.id) learning_run_id
      FROM diagnostic_assignments d2
      JOIN diagnostic_papers p ON p.id=d2.paper_id AND p.case_id IS NOT NULL
      JOIN student_learning_runs slr ON slr.student_id=d2.student_id
      JOIN learning_teaching_run_cases trc ON trc.teaching_run_id=slr.teaching_run_id AND trc.case_role='primary'
      JOIN business_case_versions cv ON cv.id=trc.case_version_id AND cv.case_id=p.case_id
      GROUP BY d2.paper_id,d2.student_id
      HAVING COUNT(DISTINCT slr.id)=1
    ) matched
    WHERE d.paper_id=matched.paper_id AND d.student_id=matched.student_id AND d.student_learning_run_id IS NULL
  `);
  await pool.query(`
    UPDATE tutor_conversations tc
    SET student_learning_run_id=matched.learning_run_id
    FROM (
      SELECT tc2.id conversation_id,MAX(slr.id) learning_run_id
      FROM tutor_conversations tc2
      JOIN student_learning_runs slr ON slr.student_id=tc2.student_id
      JOIN learning_teaching_run_cases trc ON trc.teaching_run_id=slr.teaching_run_id AND trc.case_role='primary'
      JOIN business_case_versions cv ON cv.id=trc.case_version_id AND cv.case_id=tc2.case_id
      GROUP BY tc2.id
      HAVING COUNT(DISTINCT slr.id)=1
    ) matched
    WHERE tc.id=matched.conversation_id AND tc.student_learning_run_id IS NULL
  `);
  await pool.query(`
    UPDATE resource_deliveries rd
    SET student_learning_run_id=matched.learning_run_id
    FROM (
      SELECT rd2.id delivery_id,MAX(slr.id) learning_run_id
      FROM resource_deliveries rd2
      JOIN student_learning_runs slr ON slr.student_id=rd2.student_id
      GROUP BY rd2.id
      HAVING COUNT(DISTINCT slr.id)=1
    ) matched
    WHERE rd.id=matched.delivery_id AND rd.student_learning_run_id IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM resource_deliveries dup
        WHERE dup.student_learning_run_id=matched.learning_run_id AND dup.package_id=rd.package_id
      )
  `);
  await pool.query(`
    UPDATE student_wrong_questions swq
    SET student_learning_run_id=matched.learning_run_id
    FROM (
      SELECT swq2.id wrong_id,MAX(slr.id) learning_run_id
      FROM student_wrong_questions swq2
      JOIN student_learning_runs slr ON slr.student_id=swq2.student_id
      GROUP BY swq2.id
      HAVING COUNT(DISTINCT slr.id)=1
    ) matched
    WHERE swq.id=matched.wrong_id AND swq.student_learning_run_id IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM student_wrong_questions dup
        WHERE dup.student_learning_run_id=matched.learning_run_id
          AND dup.source_type=swq.source_type AND dup.source_key=swq.source_key
      )
  `);
  await pool.query(`
    UPDATE resource_capability_evidence evidence
    SET student_learning_run_id=rd.student_learning_run_id
    FROM resource_deliveries rd
    WHERE evidence.delivery_id=rd.id AND evidence.student_learning_run_id IS NULL
  `);
  await pool.query(`
    UPDATE learning_alerts alert
    SET student_learning_run_id=matched.learning_run_id
    FROM (
      SELECT alert2.id alert_id,MAX(slr.id) learning_run_id
      FROM learning_alerts alert2
      JOIN student_learning_runs slr ON slr.student_id=alert2.student_id
      GROUP BY alert2.id
      HAVING COUNT(DISTINCT slr.id)=1
    ) matched
    WHERE alert.id=matched.alert_id AND alert.student_learning_run_id IS NULL
  `);
}

export async function ensureLegacyTeachingRuns(pool) {
  const templateContext = await ensureTemplateVersion(pool);
  if (!templateContext) return { runs: 0, studentRuns: 0 };

  const [groups] = await pool.execute(
    `SELECT ca.case_id,ca.teacher_id,u.class_name
     FROM case_assignments ca
     JOIN users u ON u.id=ca.student_id AND u.role='student'
     JOIN business_cases c ON c.id=ca.case_id
     WHERE c.lifecycle_status='published'
     GROUP BY ca.case_id,ca.teacher_id,u.class_name
     ORDER BY ca.case_id,ca.teacher_id,u.class_name`,
  );
  let runCount = 0;
  let studentRunCount = 0;

  for (const group of groups) {
    const [[classRow]] = await pool.execute(
      "SELECT id FROM teaching_classes WHERE name=? AND school_year='legacy' LIMIT 1",
      [group.class_name],
    );
    if (!classRow) continue;
    const caseVersion = await ensureCaseVersion(pool, group.case_id);
    const [[businessCase]] = await pool.execute("SELECT * FROM business_cases WHERE id=?", [group.case_id]);
    const runCode = `LEGACY-${group.case_id}-${classRow.id}-${group.teacher_id}`;
    const [[workOrder]] = await pool.execute(
      "SELECT * FROM teaching_work_orders WHERE case_id=? ORDER BY updated_at DESC,id DESC LIMIT 1",
      [group.case_id],
    );
    const runStatus = workOrder ? "inclass_active" : "published";
    await pool.execute(
      `INSERT INTO learning_teaching_runs
        (run_code,activity_id,template_version_id,class_id,teacher_id,status,planned_start_at,deadline_at,published_at,closure_rule_snapshot,content_snapshot)
       VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (run_code) DO NOTHING`,
      [
        runCode,
        templateContext.activity.id,
        templateContext.version.id,
        classRow.id,
        group.teacher_id,
        runStatus,
        businessCase.published_at,
        businessCase.deadline,
        businessCase.published_at,
        JSON.stringify({ requiredFinalReview: true, maxAutomaticAttempts: 2 }),
        JSON.stringify({
          caseVersionId: caseVersion.id,
          templateVersionId: templateContext.version.id,
          workOrder: snapshotWorkOrder(workOrder),
        }),
      ],
    );
    const [[run]] = await pool.execute("SELECT * FROM learning_teaching_runs WHERE run_code=? LIMIT 1", [runCode]);
    if (!run) continue;
    runCount += 1;
    await pool.execute(
      `INSERT INTO learning_teaching_run_cases (teaching_run_id,case_version_id,case_role,sequence_no)
       VALUES (?,?,'primary',1) ON CONFLICT (teaching_run_id,case_role,sequence_no) DO NOTHING`,
      [run.id, caseVersion.id],
    );

    const [students] = await pool.execute(
      `SELECT ca.student_id,s.id submission_id,s.status submission_status,s.completion_percent
       FROM case_assignments ca
       LEFT JOIN LATERAL (
         SELECT candidate.id
         FROM teaching_work_orders candidate
         WHERE candidate.case_id=ca.case_id
         ORDER BY candidate.updated_at DESC,candidate.id DESC
         LIMIT 1
       ) w ON true
       LEFT JOIN student_work_order_submissions s ON s.work_order_id=w.id AND s.student_id=ca.student_id
       JOIN users u ON u.id=ca.student_id AND u.class_name=?
       WHERE ca.case_id=? AND ca.teacher_id=?`,
      [group.class_name, group.case_id, group.teacher_id],
    );
    for (const student of students) {
      const status = learningStatus(student.submission_id ? { status: student.submission_status } : null);
      const completion = Number(student.completion_percent || 0);
      await pool.execute(
        `INSERT INTO student_learning_runs
          (teaching_run_id,student_id,status,readiness_status,current_stage_code,completion_percent,closure_status,started_at)
         VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT (teaching_run_id,student_id) DO UPDATE SET
           status=EXCLUDED.status,
           completion_percent=GREATEST(student_learning_runs.completion_percent,EXCLUDED.completion_percent),
           updated_at=NOW()`,
        [
          run.id,
          student.student_id,
          status,
          "incomplete",
          status === "assigned" ? null : "task_analysis",
          completion,
          status === "reviewed" ? "open" : "open",
          status === "assigned" ? null : new Date(),
        ],
      );
      studentRunCount += 1;
    }
  }
  await backfillExactLinks(pool);
  return { runs: runCount, studentRuns: studentRunCount };
}

export function createTeachingRunWorkspace(pool) {
  async function getTeacherRunWorkspace(teacher, { className = null } = {}) {
    const requestedClass = className || teacher.class_name;
    const [classRows] = await pool.execute(
      `SELECT tc.id,tc.class_code,tc.name,tc.school_year
       FROM teaching_classes tc
       JOIN class_memberships cm ON cm.class_id=tc.id AND cm.member_role='teacher' AND cm.left_at IS NULL
       WHERE cm.user_id=? AND tc.status='active' ORDER BY tc.name`,
      [teacher.id],
    );
    const selectedClass = classRows.find(item => teacher.selectedClassId ? Number(item.id) === Number(teacher.selectedClassId) : item.name === requestedClass);
    if (!selectedClass) throw new TeachingRunWorkspaceError(403, "该班级不在当前教师管理范围内");
    const [runRows] = await pool.execute(
      `SELECT tr.*,cv.id case_version_id,cv.case_id,c.case_code,c.unit_code,c.project_name,c.dispute_title
       FROM learning_teaching_runs tr
       JOIN learning_teaching_run_cases trc ON trc.teaching_run_id=tr.id AND trc.case_role='primary'
       JOIN business_case_versions cv ON cv.id=trc.case_version_id
       JOIN business_cases c ON c.id=cv.case_id
       WHERE tr.class_id=?
       ORDER BY CASE tr.status
         WHEN 'reviewing' THEN 1 WHEN 'inclass_active' THEN 2 WHEN 'preclass_active' THEN 3
         WHEN 'postclass_active' THEN 4 WHEN 'published' THEN 5 WHEN 'pending_review' THEN 6
         WHEN 'draft' THEN 7 WHEN 'paused' THEN 8 WHEN 'completed' THEN 9 ELSE 10 END,
         tr.updated_at DESC`,
      [selectedClass.id],
    );
    const requestedRunId = teacher.selectedTeachingRunId;
    const run = requestedRunId != null
      ? runRows.find(item => Number(item.id) === Number(requestedRunId))
      : runRows.find(item => !["archived", "cancelled"].includes(item.status));
    if (requestedRunId != null && !run) throw new TeachingRunWorkspaceError(404, "所选教学轮次不存在");
    const [activityRows] = await pool.execute(
      `SELECT a.id,a.activity_code,a.name,a.planned_hours,v.id template_version_id,v.version_no template_version_no,t.name template_name
       FROM curriculum_activities a
       JOIN learning_work_order_templates t ON t.activity_id=a.id AND t.status='active'
       JOIN learning_work_order_template_versions v ON v.id=t.current_version_id
       WHERE a.status='active' ORDER BY a.id`,
    );
    const [caseRows] = await pool.execute(
      `SELECT c.id,c.case_code,c.project_name,c.dispute_title,cv.id case_version_id,cv.version_no,
              link.activity_id,link.compatibility_status
       FROM business_cases c
       JOIN LATERAL (
         SELECT source.* FROM business_case_versions source
         WHERE source.case_id=c.id AND source.review_status='approved'
         ORDER BY source.version_no DESC LIMIT 1
       ) cv ON true
       LEFT JOIN case_activity_links link ON link.case_version_id=cv.id AND link.recommended_role='primary'
       WHERE c.lifecycle_status='published' ORDER BY c.published_at DESC,c.id DESC`,
    );
    const packageReadiness = run ? await loadTeachingPackageReadiness(pool, run) : null;
    return {
      selectedClass: { id: Number(selectedClass.id), code: selectedClass.class_code, name: selectedClass.name, schoolYear: selectedClass.school_year },
      classes: classRows.map(item => ({ id: Number(item.id), code: item.class_code, name: item.name, schoolYear: item.school_year })),
      runs: runRows.map(item => ({ id: Number(item.id), code: item.run_code, status: item.status,
        caseTitle: item.dispute_title, versionNo: Number(item.version_no),
        plannedStartAt: item.planned_start_at, deadlineAt: item.deadline_at })),
      currentRun: run ? {
        id: Number(run.id), code: run.run_code, status: run.status, previousStatus: run.previous_status,
        lockVersion: Number(run.lock_version), versionNo: Number(run.version_no), caseId: Number(run.case_id),
        caseVersionId: Number(run.case_version_id), caseCode: run.case_code, projectName: run.project_name,
        disputeTitle: run.dispute_title, plannedStartAt: run.planned_start_at, deadlineAt: run.deadline_at,
        packageReadiness,
        availableActions: availableTeachingRunActions(run.status, run.previous_status),
      } : null,
      activities: activityRows.map(item => ({
        id: Number(item.id), code: item.activity_code, name: item.name, plannedHours: Number(item.planned_hours),
        templateVersionId: Number(item.template_version_id), templateVersionNo: Number(item.template_version_no), templateName: item.template_name,
      })),
      cases: caseRows.map(item => ({
        id: Number(item.id), code: item.case_code, projectName: item.project_name, disputeTitle: item.dispute_title,
        caseVersionId: Number(item.case_version_id), versionNo: Number(item.version_no), activityId: item.activity_id ? Number(item.activity_id) : null,
        compatibilityStatus: item.compatibility_status || "unchecked",
      })),
    };
  }

  async function createTeachingRun(teacher, input, idempotencyKey = null) {
    const activityId = Number(input.activityId);
    const templateVersionId = Number(input.templateVersionId);
    const classId = Number(input.classId);
    const caseId = Number(input.caseId);
    if (![activityId, templateVersionId, classId, caseId].every(value => Number.isInteger(value) && value > 0)) {
      throw new TeachingRunWorkspaceError(400, "活动、模板版本、班级和主案例均为必填");
    }
    const schedule = validateTeachingRunSchedule(input);
    const operation = "create_teaching_run";
    const requestKey = String(idempotencyKey || input.idempotencyKey || "").trim().slice(0, 120);
    if (!requestKey) throw new TeachingRunWorkspaceError(400, "缺少幂等键");
    const [[prior]] = await pool.execute(
      "SELECT response_snapshot FROM request_idempotency WHERE actor_id=? AND operation=? AND idempotency_key=? LIMIT 1",
      [teacher.id, operation, requestKey],
    );
    if (prior) return { ...parse(prior.response_snapshot, {}), idempotent: true };

    const [[context]] = await pool.execute(
      `SELECT a.activity_code,a.name activity_name,tc.name class_name,v.*,t.name template_name,
              cv.id case_version_id,cv.content_snapshot case_snapshot,c.case_code,c.unit_code,c.dispute_title,
              link.compatibility_status
       FROM curriculum_activities a
       JOIN learning_work_order_templates t ON t.activity_id=a.id
       JOIN learning_work_order_template_versions v ON v.id=? AND v.template_id=t.id
       JOIN teaching_classes tc ON tc.id=? AND tc.status='active'
       JOIN class_memberships cm ON cm.class_id=tc.id AND cm.user_id=? AND cm.member_role='teacher' AND cm.left_at IS NULL
       JOIN business_cases c ON c.id=? AND c.lifecycle_status='published'
       JOIN LATERAL (
         SELECT source.* FROM business_case_versions source
         WHERE source.case_id=c.id AND source.review_status='approved'
         ORDER BY source.version_no DESC LIMIT 1
       ) cv ON true
       LEFT JOIN case_activity_links link ON link.case_version_id=cv.id AND link.activity_id=a.id AND link.recommended_role='primary'
       WHERE a.id=? AND a.status='active' LIMIT 1`,
      [templateVersionId, classId, teacher.id, caseId, activityId],
    );
    if (!context) throw new TeachingRunWorkspaceError(409, "教学实例配置无效或教师没有该班级权限");
    const [[workOrder]] = await pool.execute(
      "SELECT * FROM teaching_work_orders WHERE case_id=? ORDER BY updated_at DESC,id DESC LIMIT 1",
      [caseId],
    );
    if (!workOrder) throw new TeachingRunWorkspaceError(409, "主案例尚未生成任务工单");
    const compatibility = evaluateCaseCompatibility(
      parse(context.case_snapshot, {}),
      parse(context.case_requirement_schema, {}),
    );
    if (!compatibility.compatible) {
      throw new TeachingRunWorkspaceError(409, `主案例缺少工单必需数据：${compatibility.missing.join("、")}`);
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [existingRuns] = await connection.execute(
        `SELECT id,status FROM learning_teaching_runs
         WHERE class_id=? AND status NOT IN ('completed','archived','cancelled') FOR UPDATE`,
        [classId],
      );
      if (existingRuns.length) throw new TeachingRunWorkspaceError(409, "该班级已有未结束的教学实例");
      const [[versionRow]] = await connection.execute(
        "SELECT COALESCE(MAX(version_no),0)+1 next_version FROM learning_teaching_runs WHERE activity_id=? AND class_id=?",
        [activityId, classId],
      );
      const versionNo = Number(versionRow.next_version || 1);
      const runCode = `${context.activity_code}-${classId}-${Date.now().toString(36).toUpperCase()}-V${versionNo}`.slice(0, 80);
      const closureRules = { ...parse(context.postclass_rule_schema, {}), policyVersion: 2, requiredFinalReview: true, maxAutomaticAttempts: 2 };
      const contentSnapshot = {
        activity: { id: activityId, code: context.activity_code, name: context.activity_name },
        templateVersionId,
        template: {
          id: templateVersionId, versionNo: Number(context.version_no), name: context.template_name,
          role: parse(context.role_schema, {}), objectives: parse(context.objectives_schema, {}),
          stages: parse(context.stages_schema, {}), deliverable: parse(context.deliverable_schema, {}),
          rubric: parse(context.rubric_schema, []), caseRequirements: parse(context.case_requirement_schema, {}),
          supportRules: parse(context.support_rule_schema, {}), postclassRules: parse(context.postclass_rule_schema, {}),
        },
        caseVersionId: Number(context.case_version_id), case: parse(context.case_snapshot, {}),
        workOrder: snapshotWorkOrder(workOrder),
      };
      const [created] = await connection.execute(
        `INSERT INTO learning_teaching_runs
          (run_code,activity_id,template_version_id,class_id,teacher_id,status,planned_start_at,deadline_at,
           closure_rule_snapshot,content_snapshot,version_no)
         VALUES (?,?,?,?,?,'draft',?,?,?,?,?) RETURNING id`,
        [runCode, activityId, templateVersionId, classId, teacher.id, schedule.plannedStartAt,
         schedule.deadlineAt, JSON.stringify(closureRules), JSON.stringify(contentSnapshot), versionNo],
      );
      const teachingRunId = Number(created.insertId);
      await connection.execute(
        "INSERT INTO learning_teaching_run_cases (teaching_run_id,case_version_id,case_role,sequence_no) VALUES (?,?,'primary',1)",
        [teachingRunId, context.case_version_id],
      );
      await ensureBriefingDraft(connection, {
        teachingRunId,
        caseVersionId: Number(context.case_version_id),
        caseSnapshot: parse(context.case_snapshot, {}),
      });
      await connection.execute(
        `INSERT INTO case_activity_links
          (case_version_id,activity_id,recommended_role,compatibility_status,compatibility_result)
         VALUES (?,?,'primary','compatible',?)
         ON CONFLICT (case_version_id,activity_id,recommended_role) DO UPDATE SET
           compatibility_status='compatible',compatibility_result=EXCLUDED.compatibility_result`,
        [context.case_version_id, activityId, JSON.stringify({ checkedBy: "teaching-run-create", missing: [] })],
      );
      const response = { message: "教学实例草稿已创建", teachingRunId, code: runCode, status: "draft", lockVersion: 1, versionNo };
      await connection.execute(
        "INSERT INTO teacher_audit_logs (teacher_id,action_type,description,metadata_json) VALUES (?,'teaching_run_created',?,?)",
        [teacher.id, `创建教学实例 ${runCode}`, JSON.stringify({ teachingRunId, activityId, templateVersionId, classId, caseId, versionNo })],
      );
      await connection.execute(
        `INSERT INTO request_idempotency
          (idempotency_key,actor_id,operation,scope_type,scope_id,response_status,response_snapshot)
         VALUES (?,?,?,'teaching_class',?,201,?)`,
        [requestKey, teacher.id, operation, classId, JSON.stringify(response)],
      );
      await connection.commit();
      return response;
    } catch (error) {
      await connection.rollback();
      if (error?.code === "23505" && String(error.constraint || "").includes("one_active_per_class")) {
        throw new TeachingRunWorkspaceError(409, "该班级已有未结束的教学实例，请刷新后继续");
      }
      throw error;
    } finally {
      connection.release();
    }
  }

  async function transitionTeachingRun(teacher, teachingRunId, action, input = {}, idempotencyKey = null) {
    const runId = Number(teachingRunId);
    const expectedLockVersion = Number(input.lockVersion);
    if (!Number.isInteger(runId) || runId <= 0) throw new TeachingRunWorkspaceError(400, "教学实例编号无效");
    if (!Number.isInteger(expectedLockVersion) || expectedLockVersion <= 0) throw new TeachingRunWorkspaceError(400, "缺少教学实例版本号");
    const operation = `teaching_run_${action}`.slice(0, 60);
    const requestKey = String(idempotencyKey || input.idempotencyKey || "").trim().slice(0, 120);
    if (!requestKey) throw new TeachingRunWorkspaceError(400, "缺少幂等键");
    const [[prior]] = await pool.execute(
      "SELECT response_snapshot FROM request_idempotency WHERE actor_id=? AND operation=? AND idempotency_key=? LIMIT 1",
      [teacher.id, operation, requestKey],
    );
    if (prior) return { ...parse(prior.response_snapshot, {}), idempotent: true };

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[run]] = await connection.execute(
        `SELECT tr.* FROM learning_teaching_runs tr
         JOIN class_memberships cm ON cm.class_id=tr.class_id AND cm.user_id=? AND cm.member_role='teacher' AND cm.left_at IS NULL
         WHERE tr.id=? FOR UPDATE`,
        [teacher.id, runId],
      );
      if (!run) throw new TeachingRunWorkspaceError(404, "教学实例不存在");
      if (Number(run.lock_version) !== expectedLockVersion) throw new TeachingRunWorkspaceError(409, "教学实例已被更新，请刷新后重试");
      const next = nextTeachingRunState(run.status, action, run.previous_status);
      if (!next) throw new TeachingRunWorkspaceError(409, `教学实例不能从 ${run.status} 执行 ${action}`);
      if (["submit_review", "publish", "publish_package"].includes(action)) {
        const packageReadiness = await loadTeachingPackageReadiness(connection, run);
        if (!packageReadiness.ready) {
          throw new TeachingRunWorkspaceError(409, "教学包尚未准备完整", { packageReadiness });
        }
      }
      if (action === "complete" || action === "force_complete") {
        const [participants] = await connection.execute("SELECT id FROM student_learning_runs WHERE teaching_run_id=? ORDER BY id", [runId]);
        for (const participant of participants) await recalculateLearningRunClosure(connection, participant.id);
        const [[closure]] = await connection.execute(
          `SELECT COUNT(*) total,COUNT(*) FILTER (WHERE closure_status='completed') completed
           FROM student_learning_runs WHERE teaching_run_id=?`,
          [runId],
        );
        const [unfinishedStudents] = await connection.execute(
            `SELECT u.id student_id,u.real_name,u.student_no,
                    slr.status,slr.readiness_status,slr.current_stage_code,
                    slr.completion_percent,slr.closure_status
             FROM student_learning_runs slr
             JOIN users u ON u.id=slr.student_id
             WHERE slr.teaching_run_id=? AND slr.closure_status<>'completed'
             ORDER BY slr.updated_at DESC,u.student_no
             LIMIT 20`,
          [runId],
        );
        const unfinishedCount = Number(closure.total) - Number(closure.completed);
        if (action === "complete" && (!Number(closure.total) || unfinishedCount > 0)) {
          throw new TeachingRunWorkspaceError(409, `仍有 ${unfinishedCount} 名学生未完成成果审核或补救闭环，不能结束教学实例`, {
            unfinishedCount,
            blockers: unfinishedStudents.map(item => ({
              studentId: Number(item.student_id),
              name: item.real_name,
              studentNo: item.student_no,
              status: item.status,
              readinessStatus: item.readiness_status,
              currentStageCode: item.current_stage_code,
              completionPercent: Number(item.completion_percent || 0),
              closureStatus: item.closure_status,
            })),
          });
        }
        if (action === "force_complete") {
          const reason = String(input.reason || "").trim();
          if (reason.length < 8 || reason.length > 500) throw new TeachingRunWorkspaceError(400, "异常结课原因需填写 8—500 字");
          if (!unfinishedCount) throw new TeachingRunWorkspaceError(409, "全部学生均已完成，请使用正常结束本轮");
          const studentSnapshot = unfinishedStudents.map(item => ({
            studentId: Number(item.student_id), name: item.real_name, studentNo: item.student_no,
            status: item.status, readinessStatus: item.readiness_status, currentStageCode: item.current_stage_code,
            completionPercent: Number(item.completion_percent || 0), closureStatus: item.closure_status,
          }));
          await connection.execute(
            `INSERT INTO teaching_run_exception_closures
              (teaching_run_id,closed_by,reason,unfinished_count,student_snapshot)
             VALUES (?,?,?,?,?) ON CONFLICT (teaching_run_id) DO NOTHING`,
            [runId, teacher.id, reason, unfinishedCount, JSON.stringify(studentSnapshot)],
          );
          await connection.execute(
            `UPDATE student_learning_runs SET closure_status='remediation',status='remediation',
               current_stage_code='await_reopen',updated_at=NOW(),lock_version=lock_version+1
             WHERE teaching_run_id=? AND closure_status<>'completed'`,
            [runId],
          );
        }
      }
      if (action === "publish" || action === "publish_package") {
        await connection.execute(
          `INSERT INTO student_learning_runs (teaching_run_id,student_id,status,readiness_status,closure_status)
           SELECT ?,cm.user_id,'assigned','incomplete','open'
           FROM class_memberships cm
           WHERE cm.class_id=? AND cm.member_role='student' AND cm.left_at IS NULL
           ON CONFLICT (teaching_run_id,student_id) DO NOTHING`,
          [runId, run.class_id],
        );
        await connection.execute(
          `INSERT INTO diagnostic_assignments (paper_id,student_id,student_learning_run_id,status)
           SELECT trp.paper_id,slr.student_id,slr.id,'assigned'
           FROM teaching_run_papers trp
           JOIN student_learning_runs slr ON slr.teaching_run_id=trp.teaching_run_id
           WHERE trp.teaching_run_id=?
           ON CONFLICT (paper_id,student_id) DO NOTHING`,
          [runId],
        );
      }
      await connection.execute(
        `UPDATE learning_teaching_runs SET status=?,previous_status=?,
           published_at=CASE WHEN ?='published' THEN COALESCE(published_at,NOW()) ELSE published_at END,
           completed_at=CASE WHEN ?='completed' THEN COALESCE(completed_at,NOW()) ELSE completed_at END,
           cancelled_at=CASE WHEN ?='cancelled' THEN COALESCE(cancelled_at,NOW()) ELSE cancelled_at END,
           cancel_reason=CASE WHEN ?='cancelled' THEN ? ELSE cancel_reason END,
           lock_version=lock_version+1,updated_at=NOW()
         WHERE id=?`,
        [next.status, next.previousStatus, next.status, next.status, next.status, next.status,
         next.status === "cancelled" ? String(input.reason || "教师取消未发布草稿").trim().slice(0, 500) : null, runId],
      );
      if (action === "start_inclass") await connection.execute(
        `UPDATE student_learning_runs SET status=CASE
           WHEN status IN ('assigned','accepted','preclass_in_progress','preclass_ready','preclass_incomplete') THEN 'inclass_in_progress'
           ELSE status END,updated_at=NOW() WHERE teaching_run_id=?`,
        [runId],
      );
      const response = {
        message: action === "force_complete" ? "异常结课已记录，未完成学生已转入待补救" : action === "publish_package" ? "完整教学包已发布给学生" : `教学实例状态已更新为 ${next.status}`,
        teachingRunId: runId, status: next.status, previousStatus: next.previousStatus,
        lockVersion: expectedLockVersion + 1, availableActions: availableTeachingRunActions(next.status, next.previousStatus),
      };
      await connection.execute(
        "INSERT INTO teacher_audit_logs (teacher_id,action_type,description,metadata_json) VALUES (?,?,?,?)",
        [teacher.id, operation, `教学实例 ${run.run_code}：${run.status} → ${next.status}`, JSON.stringify({ teachingRunId: runId, action, from: run.status, to: next.status })],
      );
      await connection.execute(
        `INSERT INTO request_idempotency
          (idempotency_key,actor_id,operation,scope_type,scope_id,response_status,response_snapshot)
         VALUES (?,?,?,'teaching_run',?,200,?)`,
        [requestKey, teacher.id, operation, runId, JSON.stringify(response)],
      );
      await connection.commit();
      return response;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async function getCurrentStudentRun(student) {
    const [rows] = await pool.execute(
      `SELECT slr.*,tr.run_code,tr.status teaching_run_status,tr.activity_id,tr.template_version_id,
              tr.class_id,tr.teacher_id,tr.deadline_at,tr.content_snapshot,
              tc.name class_name,tc.school_year,
              a.name activity_name,p.sequence_no project_sequence,p.name curriculum_project_name,
              course.name course_name,
              cv.id case_version_id,cv.case_id,cv.content_snapshot case_snapshot,
              c.case_code,c.unit_code,c.project_name,c.dispute_title,c.role_title,c.deliverable_name,c.background,c.deadline
       FROM student_learning_runs slr
       JOIN learning_teaching_runs tr ON tr.id=slr.teaching_run_id
       JOIN teaching_classes tc ON tc.id=tr.class_id
       JOIN curriculum_activities a ON a.id=tr.activity_id
       JOIN curriculum_projects p ON p.id=a.project_id
       JOIN curriculum_courses course ON course.id=p.course_id
       JOIN learning_teaching_run_cases trc ON trc.teaching_run_id=tr.id AND trc.case_role='primary'
       JOIN business_case_versions cv ON cv.id=trc.case_version_id
       JOIN business_cases c ON c.id=cv.case_id
       WHERE slr.student_id=? AND tr.status IN (
         'published','preclass_active','inclass_active','reviewing','postclass_active','paused','completed'
       )
       ORDER BY CASE tr.status
                  WHEN 'inclass_active' THEN 1 WHEN 'preclass_active' THEN 2 WHEN 'postclass_active' THEN 3
                  WHEN 'reviewing' THEN 4 WHEN 'published' THEN 5 WHEN 'paused' THEN 6
                  WHEN 'completed' THEN 7 ELSE 8 END,
                tr.updated_at DESC,slr.updated_at DESC
       LIMIT 1`,
      [student.id],
    );
    return rows[0] || null;
  }

  async function requireCurrentStudentRun(student) {
    const run = await getCurrentStudentRun(student);
    if (!run) throw new TeachingRunWorkspaceError(409, "当前没有可用的学生学习实例，请等待教师发布任务");
    return run;
  }

  async function getCurrentTeacherRun(teacher, { className = null } = {}) {
    const resolvedClass = String(className || teacher.class_name || teacher.className || teacherManagedClasses(teacher)[0] || "").trim();
    if (!resolvedClass) throw new TeachingRunWorkspaceError(403, "管理员尚未为当前教师分配负责班级");
    const requestedId = teacher.selectedTeachingRunId;
    const hasSelectedRun = requestedId !== undefined && requestedId !== null;
    const selectedRunId = Number(requestedId);
    if (hasSelectedRun && (!/^[1-9]\d*$/.test(String(requestedId)) || !Number.isSafeInteger(selectedRunId))) {
      throw new TeachingRunWorkspaceError(400, "教学实例编号无效");
    }
    const [rows] = await pool.execute(
      `SELECT tr.*,cv.id case_version_id,cv.case_id,cv.content_snapshot case_snapshot,
              c.case_code,c.unit_code,c.project_name,c.dispute_title,c.role_title,c.deliverable_name,c.background,c.deadline
        FROM learning_teaching_runs tr
        JOIN teaching_classes tc ON tc.id=tr.class_id
       JOIN learning_teaching_run_cases trc ON trc.teaching_run_id=tr.id AND trc.case_role='primary'
       JOIN business_case_versions cv ON cv.id=trc.case_version_id
       JOIN business_cases c ON c.id=cv.case_id
        JOIN class_memberships cm ON cm.class_id=tr.class_id AND cm.user_id=? AND cm.member_role='teacher' AND cm.left_at IS NULL
        WHERE tc.name=? AND ${teacher.selectedClassId ? "tr.class_id=? AND " : ""}${hasSelectedRun ? "tr.id=?" : `tr.status IN (
         'published','preclass_active','inclass_active','reviewing','postclass_active','paused','completed'
       )`}
       ORDER BY CASE tr.status
                  WHEN 'reviewing' THEN 1 WHEN 'inclass_active' THEN 2 WHEN 'preclass_active' THEN 3
                  WHEN 'postclass_active' THEN 4 WHEN 'published' THEN 5 WHEN 'paused' THEN 6
                  WHEN 'completed' THEN 7 ELSE 8 END,
                tr.updated_at DESC
       LIMIT 1`,
      [teacher.id, resolvedClass, ...(teacher.selectedClassId ? [Number(teacher.selectedClassId)] : []), ...(hasSelectedRun ? [selectedRunId] : [])],
    );
    if (hasSelectedRun && !rows[0]) throw new TeachingRunWorkspaceError(404, "教学实例不存在或不属于当前班级");
    return rows[0] || null;
  }

  async function switchPrimaryCase(teacher, teachingRunId, newCaseId, idempotencyKey = null) {
    const operation = "switch_teaching_run_case";
    const requestKey = String(idempotencyKey || `run-${teachingRunId}-case-${newCaseId}`).slice(0, 120);
    const [[prior]] = await pool.execute(
      "SELECT response_snapshot FROM request_idempotency WHERE actor_id=? AND operation=? AND idempotency_key=? LIMIT 1",
      [teacher.id, operation, requestKey],
    );
    if (prior) return { ...parse(prior.response_snapshot, {}), idempotent: true };

    const [[sourceRun]] = await pool.execute(
      `SELECT tr.*,cv.case_id current_case_id
       FROM learning_teaching_runs tr
       JOIN learning_teaching_run_cases trc ON trc.teaching_run_id=tr.id AND trc.case_role='primary'
       JOIN business_case_versions cv ON cv.id=trc.case_version_id
       JOIN class_memberships cm ON cm.class_id=tr.class_id AND cm.user_id=? AND cm.member_role='teacher' AND cm.left_at IS NULL
       WHERE tr.id=? LIMIT 1`,
      [teacher.id, teachingRunId],
    );
    if (!sourceRun) throw new TeachingRunWorkspaceError(404, "教学实例不存在");
    if (["draft", "pending_review", "completed", "archived"].includes(sourceRun.status)) throw new TeachingRunWorkspaceError(409, "当前教学实例状态不允许切换案例");
    if (Number(sourceRun.current_case_id) === Number(newCaseId)) {
      return { message: "当前教学实例已使用该案例", teachingRunId: Number(sourceRun.id), caseId: Number(newCaseId), idempotent: true };
    }

    const [[businessCase]] = await pool.execute(
      "SELECT * FROM business_cases WHERE id=? AND lifecycle_status='published' LIMIT 1",
      [newCaseId],
    );
    if (!businessCase) throw new TeachingRunWorkspaceError(409, "新案例必须先完成审核并发布");
    let [[caseVersion]] = await pool.execute(
      "SELECT * FROM business_case_versions WHERE case_id=? AND review_status='approved' ORDER BY version_no DESC LIMIT 1",
      [newCaseId],
    );
    if (!caseVersion) {
      caseVersion = await ensureCaseVersion(pool, newCaseId);
      if (caseVersion?.review_status !== "approved") throw new TeachingRunWorkspaceError(409, "新案例版本必须先完成审核");
    }
    const [[workOrder]] = await pool.execute(
      "SELECT * FROM teaching_work_orders WHERE case_id=? ORDER BY updated_at DESC,id DESC LIMIT 1",
      [newCaseId],
    );
    if (!workOrder) throw new TeachingRunWorkspaceError(409, "新案例尚未生成兼容工单，不能切换");
    const sourceContent = parse(sourceRun.content_snapshot, {});
    const compatibility = evaluateCaseCompatibility(
      parse(caseVersion.content_snapshot, {}),
      sourceContent.template?.caseRequirements || {},
    );
    if (!compatibility.compatible) {
      throw new TeachingRunWorkspaceError(409, `新案例缺少工单必需数据：${compatibility.missing.join("、")}`);
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[lockedRun]] = await connection.execute(
        `SELECT tr.* FROM learning_teaching_runs tr
         JOIN class_memberships cm ON cm.class_id=tr.class_id AND cm.user_id=? AND cm.member_role='teacher' AND cm.left_at IS NULL
         WHERE tr.id=? FOR UPDATE`,
        [teacher.id, teachingRunId],
      );
      if (!lockedRun) throw new TeachingRunWorkspaceError(404, "教学实例不存在");
      const [[versionRow]] = await connection.execute(
        "SELECT COALESCE(MAX(version_no),0)+1 next_version FROM learning_teaching_runs WHERE activity_id=? AND class_id=?",
        [lockedRun.activity_id, lockedRun.class_id],
      );
      const nextVersion = Number(versionRow.next_version || 1);
      const runCode = `${String(lockedRun.run_code).slice(0, 58)}-SW-${newCaseId}-V${nextVersion}`;
      const effectiveStatus = lockedRun.status === "paused" ? (lockedRun.previous_status || "published") : lockedRun.status;
      const nextStatus = ["inclass_active", "reviewing", "postclass_active"].includes(effectiveStatus) ? "inclass_active" : effectiveStatus;
      await connection.execute(
        "UPDATE learning_teaching_runs SET previous_status=CASE WHEN status='paused' THEN previous_status ELSE status END,status='paused',lock_version=lock_version+1,updated_at=NOW() WHERE id=?",
        [lockedRun.id],
      );
      const [created] = await connection.execute(
        `INSERT INTO learning_teaching_runs
          (run_code,activity_id,template_version_id,class_id,teacher_id,status,planned_start_at,deadline_at,published_at,
           closure_rule_snapshot,content_snapshot,version_no,replaced_from_run_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
        [runCode, lockedRun.activity_id, lockedRun.template_version_id, lockedRun.class_id, teacher.id, nextStatus,
         lockedRun.planned_start_at, businessCase.deadline || lockedRun.deadline_at, new Date(), lockedRun.closure_rule_snapshot,
         JSON.stringify({ caseVersionId: caseVersion.id, templateVersionId: lockedRun.template_version_id, workOrder: snapshotWorkOrder(workOrder) }),
         nextVersion, lockedRun.id],
      );
      const newRunId = Number(created.insertId);
      await connection.execute(
        "INSERT INTO learning_teaching_run_cases (teaching_run_id,case_version_id,case_role,sequence_no) VALUES (?,?,'primary',1)",
        [newRunId, caseVersion.id],
      );
      await ensureBriefingDraft(connection, {
        teachingRunId: newRunId,
        caseVersionId: Number(caseVersion.id),
        caseSnapshot: parse(caseVersion.content_snapshot, {}),
      });
      const sourceSnapshot = parse(lockedRun.content_snapshot, {});
      await connection.execute(
        "UPDATE learning_teaching_runs SET content_snapshot=? WHERE id=?",
        [JSON.stringify({
          ...sourceSnapshot,
          caseVersionId: Number(caseVersion.id),
          case: parse(caseVersion.content_snapshot, {}),
          workOrder: snapshotWorkOrder(workOrder),
        }), newRunId],
      );
      const isInclassSwitch = ["inclass_active", "reviewing", "postclass_active"].includes(effectiveStatus);
      await connection.execute(
        `INSERT INTO student_learning_runs
          (teaching_run_id,student_id,status,readiness_status,current_stage_code,completion_percent,closure_status,started_at)
         SELECT ?,student_id,
           CASE WHEN ? THEN 'inclass_in_progress'
                WHEN status IN ('accepted','preclass_in_progress','preclass_ready','preclass_incomplete') THEN status
                ELSE 'assigned' END,
           readiness_status,
           CASE WHEN ? THEN 'case_switch_diagnosis' ELSE current_stage_code END,
           CASE WHEN ? THEN LEAST(completion_percent,36) ELSE completion_percent END,
           'open',started_at
         FROM student_learning_runs WHERE teaching_run_id=?`,
        [newRunId, isInclassSwitch, isInclassSwitch, isInclassSwitch, lockedRun.id],
      );

      const [newQuestions] = await connection.execute(
        `SELECT q.* FROM diagnostic_questions q
         WHERE q.case_id=? AND q.status='approved'
         ORDER BY CASE q.question_kind WHEN 'concept' THEN 1 ELSE 2 END,q.id DESC LIMIT 5`,
        [newCaseId],
      );
      const [sourceAssignments] = await connection.execute(
        `SELECT a.student_id,a.paper_id,a.answers_json,slr.id source_learning_run_id
         FROM diagnostic_assignments a
         JOIN student_learning_runs slr ON slr.id=a.student_learning_run_id
         WHERE slr.teaching_run_id=? AND a.status='completed'`,
        [lockedRun.id],
      );
      const sourceQuestionsByPaper = new Map();
      for (const paperId of [...new Set(sourceAssignments.map(item => Number(item.paper_id)))]) {
        const [questions] = await connection.execute(
          `SELECT q.* FROM diagnostic_paper_questions pq
           JOIN diagnostic_questions q ON q.id=pq.question_id
           WHERE pq.paper_id=? ORDER BY pq.position`,
          [paperId],
        );
        sourceQuestionsByPaper.set(paperId, questions);
      }
      const sourceAssignmentByStudent = new Map(sourceAssignments.map(item => [Number(item.student_id), item]));
      const [targetLearningRuns] = await connection.execute(
        "SELECT id,student_id FROM student_learning_runs WHERE teaching_run_id=? ORDER BY id",
        [newRunId],
      );
      let reusedEvidenceCount = 0;
      let supplementalAssignmentCount = 0;
      for (const targetRun of targetLearningRuns) {
        const sourceAssignment = sourceAssignmentByStudent.get(Number(targetRun.student_id));
        const sourceQuestions = sourceAssignment ? sourceQuestionsByPaper.get(Number(sourceAssignment.paper_id)) || [] : [];
        const sourceAnswers = sourceAssignment ? parse(sourceAssignment.answers_json, []) : [];
        const correctKnowledgePoints = sourceQuestions
          .filter((question, index) => diagnosticAnswerCorrect(question, sourceAnswers[index]))
          .map(question => question.knowledge_point || "专业判断");
        const continuity = planCaseSwitchContinuity(correctKnowledgePoints, newQuestions);
        for (const knowledgePoint of continuity.reusedKnowledgePoints) {
          await connection.execute(
            `INSERT INTO learning_evidence_reuse
              (source_student_learning_run_id,target_student_learning_run_id,student_id,evidence_type,evidence_key,source_evidence_ref,evidence_snapshot)
             VALUES (?,?,?,'diagnostic_knowledge',?,?,?)
             ON CONFLICT (target_student_learning_run_id,evidence_type,evidence_key) DO NOTHING`,
            [sourceAssignment.source_learning_run_id, targetRun.id, targetRun.student_id, knowledgePoint,
             `diagnostic_assignment:${sourceAssignment.paper_id}:${sourceAssignment.student_id}`,
             JSON.stringify({ knowledgePoint, score: 100, reusedFromTeachingRunId: Number(lockedRun.id) })],
          );
          reusedEvidenceCount += 1;
        }
        if (continuity.supplementalQuestions.length) {
          const paperCode = `SW-${newRunId}-${targetRun.student_id}-${Date.now().toString(36).toUpperCase()}`.slice(0, 80);
          const [paper] = await connection.execute(
            `INSERT INTO diagnostic_papers (paper_code,case_id,title,teacher_id,status,published_at)
             VALUES (?,?,'案例切换补充诊断',?,'published',NOW()) RETURNING id`,
            [paperCode, newCaseId, teacher.id],
          );
          for (let index = 0; index < continuity.supplementalQuestions.length; index += 1) {
            await connection.execute(
              "INSERT INTO diagnostic_paper_questions (paper_id,question_id,position) VALUES (?,?,?)",
              [paper.insertId, continuity.supplementalQuestions[index].id, index + 1],
            );
          }
          await connection.execute(
            "INSERT INTO diagnostic_assignments (paper_id,student_id,student_learning_run_id,status) VALUES (?,?,?,'assigned')",
            [paper.insertId, targetRun.student_id, targetRun.id],
          );
          await connection.execute(
            "UPDATE student_learning_runs SET readiness_status='attention',current_stage_code='case_switch_diagnosis',updated_at=NOW() WHERE id=?",
            [targetRun.id],
          );
          supplementalAssignmentCount += 1;
        } else if (newQuestions.length) {
          await connection.execute(
            "UPDATE student_learning_runs SET readiness_status='ready',updated_at=NOW() WHERE id=?",
            [targetRun.id],
          );
        } else {
          await connection.execute(
            "UPDATE student_learning_runs SET readiness_status='attention',current_stage_code='case_switch_diagnosis_pending',updated_at=NOW() WHERE id=?",
            [targetRun.id],
          );
        }
        await connection.execute(
          `INSERT INTO student_learning_run_notices
            (student_learning_run_id,notice_type,title,message,metadata_json)
           VALUES (?,'case_changed','本轮案例已更新',?,?)`,
          [targetRun.id,
           newQuestions.length
             ? `教师已切换主案例；复用 ${continuity.reusedKnowledgePoints.length} 个相同知识点，并分配 ${continuity.supplementalQuestions.length} 道补充诊断。`
             : "教师已切换主案例；原学习记录已保留，补充诊断等待教师配置。",
           JSON.stringify({ fromTeachingRunId: Number(lockedRun.id), toTeachingRunId: newRunId, newCaseId: Number(newCaseId), reusedKnowledgePoints: continuity.reusedKnowledgePoints })],
        );
      }
      const response = {
        message: `原教学实例已暂停，已基于《${businessCase.dispute_title}》创建新实例`,
        teachingRunId: newRunId,
        replacedFromRunId: Number(lockedRun.id),
        caseId: Number(newCaseId),
        status: nextStatus,
        reusedEvidenceCount,
        supplementalAssignmentCount,
      };
      await connection.execute(
        `INSERT INTO request_idempotency
          (idempotency_key,actor_id,operation,scope_type,scope_id,response_status,response_snapshot)
         VALUES (?,?,?,'teaching_run',?,200,?)`,
        [requestKey, teacher.id, operation, lockedRun.id, JSON.stringify(response)],
      );
      await connection.commit();
      return response;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  return {
    getTeacherRunWorkspace, createTeachingRun, transitionTeachingRun,
    getCurrentStudentRun, requireCurrentStudentRun, getCurrentTeacherRun, switchPrimaryCase,
  };
}
