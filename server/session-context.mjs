import { computeWorkOrderNode, gradeWork } from "../domain/work-order-policy.mjs";
import { calculateLearningRunClosure } from "./learning-run-closure-service.mjs";

export class SessionContextError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const TOTAL_NODES = 4;
const TOTAL_STAGES = 4;

const STAGE_DEFINITIONS = [
  { stage: 1, name: "责任与程序", nodeRange: [1, 1] },
  { stage: 2, name: "工期与费用", nodeRange: [2, 2] },
  { stage: 3, name: "成果形成", nodeRange: [3, 3] },
  { stage: 4, name: "核对与提交", nodeRange: [4, 4] },
];

const NODE_DEFINITIONS = [
  { index: 1, code: "responsibility_procedure", name: "完成责任与程序研判", phase: "课中", estimatedMinutes: 25, stage: 1 },
  { index: 2, code: "time_cost", name: "完成工期与费用计算", phase: "课中", estimatedMinutes: 35, stage: 2 },
  { index: 3, code: "deliverable_draft", name: "形成岗位成果", phase: "课中", estimatedMinutes: 30, stage: 3 },
  { index: 4, code: "final_check", name: "核对并提交成果", phase: "课中", estimatedMinutes: 10, stage: 4 },
];

export function deriveSessionWorkOrderProgress(workOrderRow, submissionRow) {
  const safeParse = (value, fallback) => {
    if (value == null) return fallback;
    if (typeof value === "object") return value;
    try { return JSON.parse(value); } catch { return fallback; }
  };
  const submissionStatus = submissionRow?.status || "not_started";
  const grading = gradeWork(workOrderRow, {
    warmupAnswers: safeParse(submissionRow?.warmup_answers_json, {}),
    eventAnalysis: safeParse(submissionRow?.event_analysis_json, []),
    claimForm: safeParse(submissionRow?.claim_form_json, {}),
    reflection: submissionRow?.reflection ?? submissionRow?.reflection_text ?? "",
  });
  const progressGrading = {
    completionPercent: Number(grading.completionPercent || 0),
    warmupComplete: grading.warmupComplete,
    responsibilityComplete: grading.responsibilityComplete,
    eventsComplete: grading.eventsComplete,
    implementationComplete: grading.implementationComplete,
    claimComplete: grading.claimComplete,
    reflectionComplete: grading.reflectionComplete,
    finalCheckComplete: grading.finalCheckComplete,
  };
  return {
    submissionStatus,
    grading: progressGrading,
    currentNodeIndex: computeWorkOrderNode({ ...progressGrading, submissionStatus }),
  };
}

function computeDeadlineStatus(deadlineAt, isSubmitted, isDemo) {
  if (isSubmitted) return "submitted";
  if (!deadlineAt) return isDemo ? "demo_preview" : "in_progress";
  const now = Date.now();
  const diffHours = (new Date(deadlineAt).getTime() - now) / (1000 * 60 * 60);
  if (diffHours < 0) return "overdue";
  if (diffHours <= 24) return "due_soon";
  return isDemo ? "demo_preview" : "in_progress";
}

export function computeNextAction(currentNodeIndex, learningRun = null, closure = null) {
  if (!learningRun) return { nodeCode: "await_publication", nodeName: "等待教师发布本轮任务", estimatedMinutes: 0, actionType: "wait", targetRoute: "/student/overview" };
  if (learningRun.teaching_run_status === "paused") return { nodeCode: "round_paused", nodeName: "本轮已暂停，等待教师恢复", estimatedMinutes: 0, actionType: "wait", targetRoute: "/student/overview" };
  if (["completed", "archived"].includes(learningRun.teaching_run_status) && closure && !closure.isComplete) return { nodeCode: "await_reopen", nodeName: "本轮已结束，等待教师安排补交", estimatedMinutes: 0, actionType: "wait", targetRoute: "/student/profile" };
  if (learningRun?.status === "assigned") {
    return { nodeCode: "task_accept", nodeName: "接受当前任务", estimatedMinutes: 1, actionType: "navigate", targetRoute: "/student/awakening" };
  }
  if (closure?.policyVersion === 2 && closure.supplementalDiagnosis?.pending > 0) {
    return { nodeCode: "supplemental_diagnosis", nodeName: "完成本轮补充诊断", estimatedMinutes: 5, actionType: "navigate", targetRoute: "/student/diagnosis" };
  }
  if (closure?.policyVersion === 2 && ["reviewed", "completed", "remediation", "submitted"].includes(learningRun.status)) {
    if (closure.requiredExercises?.pending > 0) return { nodeCode: "required_postclass", nodeName: "完成本轮必做练习", estimatedMinutes: 10, actionType: "navigate", targetRoute: "/student/postclass" };
    if (closure.requiredResources?.pending > 0) return { nodeCode: "required_support", nodeName: "完成本轮必做补强", estimatedMinutes: 10, actionType: "navigate", targetRoute: "/student/resources" };
    if (closure.isComplete) return { nodeCode: "closure_complete", nodeName: "查看本轮评价与成长画像", estimatedMinutes: 5, actionType: "complete", targetRoute: "/student/profile" };
    return { nodeCode: "teacher_review", nodeName: "查看成果审核状态", estimatedMinutes: 1, actionType: "wait", targetRoute: "/student/learning-path" };
  }
  if (learningRun?.status === "accepted" || learningRun?.current_stage_code === "preclass_diagnosis") {
    return { nodeCode: "pre_test", nodeName: "开始快速诊断", estimatedMinutes: 5, actionType: "navigate", targetRoute: "/student/diagnosis" };
  }
  if (learningRun?.status === "reviewed" || learningRun?.status === "completed") {
    return { nodeCode: "closure_complete", nodeName: "查看本轮评价与成长画像", estimatedMinutes: 5, actionType: "complete", targetRoute: "/student/profile" };
  }
  if (learningRun?.status === "submitted") {
    return { nodeCode: "teacher_review", nodeName: "查看成果审核状态", estimatedMinutes: 1, actionType: "wait", targetRoute: "/student/learning-path" };
  }
  const node = NODE_DEFINITIONS.find(n => n.index === currentNodeIndex) || NODE_DEFINITIONS[0];
  return { nodeCode: node.code, nodeName: node.name, estimatedMinutes: node.estimatedMinutes, actionType: currentNodeIndex === 4 ? "submit" : "navigate", targetRoute: "/student/learning-path" };
}

export function deriveClosureStatus({ submissionStatus, requiredTotal = 0, requiredCompleted = 0, openInterventions = 0, submittedInterventions = 0 }) {
  const requiredPending = Math.max(0, Number(requiredTotal) - Number(requiredCompleted));
  let status = "not_started";
  let label = "尚未开始";
  if (submissionStatus === "submitted") {
    status = "pending_review"; label = "工单待审核";
  } else if (submissionStatus === "reviewed") {
    status = "completed"; label = "本轮已完成";
  } else if (submissionStatus !== "not_started") {
    status = "in_progress"; label = "工单进行中";
  }
  return {
    status,
    label,
    isComplete: status === "completed",
    workOrder: { status: submissionStatus, completed: submissionStatus === "reviewed" },
    requiredResources: { total: Number(requiredTotal), completed: Number(requiredCompleted), pending: requiredPending },
    interventions: { open: Number(openInterventions), submitted: Number(submittedInterventions), pending: Number(openInterventions) + Number(submittedInterventions) },
  };
}

export function createSessionContextService(pool, teachingRunWorkspace = null) {
  async function getSessionContext(student) {
    const isDemoAccount = process.env.DEMO_MODE === "true" && student.username === "20264001";
    const currentRun = teachingRunWorkspace
      ? await teachingRunWorkspace.getCurrentStudentRun(student)
      : null;
    const runCaseSnapshot = currentRun ? (() => {
      if (typeof currentRun.case_snapshot === "object") return currentRun.case_snapshot;
      try { return JSON.parse(currentRun.case_snapshot || "{}"); } catch { return {}; }
    })() : null;
    const runContentSnapshot = currentRun ? (() => {
      if (typeof currentRun.content_snapshot === "object") return currentRun.content_snapshot;
      try { return JSON.parse(currentRun.content_snapshot || "{}"); } catch { return {}; }
    })() : null;
    const unitCode = currentRun?.unit_code || runCaseSnapshot?.unitCode || "UNIT-04";

    const [[selectedCase]] = await pool.execute(
      `SELECT c.* FROM student_case_selections s JOIN business_cases c ON c.id=s.case_id
       WHERE s.student_id=? AND c.lifecycle_status='published' LIMIT 1`,
      [student.id],
    );

    const [[activeCaseRow]] = await pool.execute(
      "SELECT active_case_id FROM users WHERE id=?",
      [student.id],
    );

    let activeCase = currentRun ? {
      id: currentRun.case_id,
      case_code: runCaseSnapshot?.caseCode || currentRun.case_code,
      unit_code: runCaseSnapshot?.unitCode || currentRun.unit_code,
      project_name: runCaseSnapshot?.projectName || currentRun.project_name,
      dispute_title: runCaseSnapshot?.disputeTitle || currentRun.dispute_title,
      role_title: runCaseSnapshot?.roleTitle || currentRun.role_title,
      deliverable_name: runCaseSnapshot?.deliverableName || currentRun.deliverable_name,
      background: runCaseSnapshot?.background || currentRun.background,
      deadline: runCaseSnapshot?.deadline || currentRun.deadline,
    } : null;
    if (!activeCase && activeCaseRow?.active_case_id) {
      [[activeCase]] = await pool.execute(
        "SELECT * FROM business_cases WHERE id=? AND lifecycle_status='published' LIMIT 1",
        [activeCaseRow.active_case_id],
      );
    }

    if (!activeCase && selectedCase) {
      activeCase = selectedCase;
    } else if (!activeCase) {
      const [[fallbackCase]] = await pool.execute(
        `SELECT c.* FROM student_case_recommendations scr JOIN case_recommendations cr ON cr.id=scr.recommendation_id
         JOIN business_cases c ON c.id=cr.case_id WHERE scr.student_id=? AND c.lifecycle_status='published'
         ORDER BY cr.created_at DESC,cr.id DESC LIMIT 1`,
        [student.id],
      );
      activeCase = fallbackCase;
    }

    const activeCaseId = activeCase?.id || null;

    let workOrderRow = null;
    const snapshotWorkOrder = runContentSnapshot?.workOrder || null;
    if (snapshotWorkOrder?.id) {
      workOrderRow = {
        id: Number(snapshotWorkOrder.id),
        work_order_code: snapshotWorkOrder.code,
        code: snapshotWorkOrder.code,
        case_id: activeCaseId,
        title: snapshotWorkOrder.title,
        overview: snapshotWorkOrder.overview,
        duration_minutes: Number(snapshotWorkOrder.durationMinutes || 0),
        objectives_json: snapshotWorkOrder.objectives || {},
        stages_json: snapshotWorkOrder.stages || [],
        implementation_json: snapshotWorkOrder.implementation || [],
        warmup_json: snapshotWorkOrder.warmup || [],
        event_tasks_json: snapshotWorkOrder.eventTasks || [],
        claim_procedure_json: snapshotWorkOrder.procedure || [],
        rubric_json: snapshotWorkOrder.rubric || [],
        extension_json: snapshotWorkOrder.extension || {},
        case_code: activeCase?.case_code,
        project_name: activeCase?.project_name,
        dispute_title: activeCase?.dispute_title,
        background: activeCase?.background,
        role_title: activeCase?.role_title,
        deliverable_name: activeCase?.deliverable_name,
        deadline_at: currentRun?.deadline_at || activeCase?.deadline || null,
      };
    } else if (activeCaseId) {
      [[workOrderRow]] = await pool.execute(
        `SELECT w.*,w.work_order_code AS code,c.case_code,c.project_name,c.dispute_title,c.background,c.role_title,c.deliverable_name,c.deadline AS deadline_at
         FROM teaching_work_orders w JOIN business_cases c ON c.id=w.case_id
         WHERE w.case_id=? AND c.lifecycle_status='published' LIMIT 1`,
        [activeCaseId],
      );
    }

    let activeWorkOrder = null;
    let grading = null;
    let submissionStatus = "not_started";
    let hasWorkOrder = false;

    if (workOrderRow) {
      hasWorkOrder = true;
      const [[submissionRow]] = currentRun
        ? await pool.execute(
          `SELECT * FROM student_work_order_submissions
           WHERE work_order_id=? AND student_id=?
             AND (student_learning_run_id=? OR student_learning_run_id IS NULL)
           ORDER BY CASE WHEN student_learning_run_id=? THEN 0 ELSE 1 END,updated_at DESC LIMIT 1`,
          [workOrderRow.id, student.id, currentRun.id, currentRun.id],
        )
        : await pool.execute(
          "SELECT * FROM student_work_order_submissions WHERE work_order_id=? AND student_id=? ORDER BY updated_at DESC LIMIT 1",
          [workOrderRow.id, student.id],
        );
      const progress = deriveSessionWorkOrderProgress(workOrderRow, submissionRow);
      submissionStatus = progress.submissionStatus;
      grading = progress.grading;
      activeWorkOrder = {
        id: Number(workOrderRow.id),
        code: workOrderRow.code,
        title: workOrderRow.title,
        deadlineAt: workOrderRow.deadline_at || null,
        deadlineStatus: computeDeadlineStatus(workOrderRow.deadline_at, submissionStatus === "submitted" || submissionStatus === "reviewed", isDemoAccount),
      };
    }

    const [[resourceStats]] = currentRun
      ? await pool.execute(
        `SELECT COUNT(*) AS total,COUNT(CASE WHEN status='completed' THEN 1 END) AS completed
         FROM resource_deliveries
         WHERE student_id=? AND COALESCE(is_required,TRUE)=TRUE
           AND (student_learning_run_id=? OR (student_learning_run_id IS NULL AND unit_code=?))`,
        [student.id, currentRun.id, unitCode],
      )
      : await pool.execute(
        `SELECT COUNT(*) AS total,COUNT(CASE WHEN status='completed' THEN 1 END) AS completed
         FROM resource_deliveries
         WHERE student_id=? AND unit_code=? AND COALESCE(is_required,TRUE)=TRUE`,
        [student.id, unitCode],
      );
    let [[interventionStats]] = currentRun
      ? await pool.execute(
        `SELECT COUNT(CASE WHEN status='open' THEN 1 END) AS open_count,
                COUNT(CASE WHEN status='submitted' THEN 1 END) AS submitted_count
         FROM capability_interventions WHERE student_id=? AND student_learning_run_id=?`,
        [student.id, currentRun.id],
      )
      : await pool.execute(
        `SELECT COUNT(CASE WHEN status='open' THEN 1 END) AS open_count,
                COUNT(CASE WHEN status='submitted' THEN 1 END) AS submitted_count
         FROM capability_interventions WHERE student_id=?`,
        [student.id],
      );
    if (currentRun && Number(interventionStats?.open_count || 0) + Number(interventionStats?.submitted_count || 0) === 0) {
      [[interventionStats]] = await pool.execute(
        `SELECT COUNT(CASE WHEN status='open' THEN 1 END) AS open_count,
                COUNT(CASE WHEN status='submitted' THEN 1 END) AS submitted_count
         FROM capability_interventions WHERE student_id=? AND student_learning_run_id IS NULL`,
        [student.id],
      );
    }
    const closure = currentRun
      ? await calculateLearningRunClosure(pool, currentRun.id)
      : deriveClosureStatus({
        submissionStatus,
        requiredTotal: Number(resourceStats?.total || 0),
        requiredCompleted: Number(resourceStats?.completed || 0),
        openInterventions: Number(interventionStats?.open_count || 0),
        submittedInterventions: Number(interventionStats?.submitted_count || 0),
      });
    const hasActiveResources = closure.requiredResources.pending > 0;

    const currentNodeIndex = computeWorkOrderNode({ ...grading, submissionStatus });
    const completedNodes = submissionStatus === "reviewed" ? TOTAL_NODES : Math.min(currentNodeIndex - 1, TOTAL_NODES);


    const currentNodeDef = NODE_DEFINITIONS.find(n => n.index === currentNodeIndex) || NODE_DEFINITIONS[0];
    const currentStage = currentNodeDef.stage;
    const stageDef = STAGE_DEFINITIONS.find(s => s.stage === currentStage) || STAGE_DEFINITIONS[0];
    const completedStageCount = submissionStatus === "reviewed" ? TOTAL_STAGES : Math.max(0, currentStage - 1);
    const activityPercent = Math.round((completedNodes / TOTAL_NODES) * 100);

    const [[capStats]] = await pool.execute(
      `SELECT COUNT(*) AS total,
              COUNT(CASE WHEN target_score >= 80 THEN 1 END) AS achieved
       FROM capability_nodes`,
    );

    const [studentCapScores] = await pool.execute(
      `SELECT capability_code,score FROM capability_student_scores
       WHERE student_id=? ${currentRun ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"}`,
      currentRun ? [student.id, currentRun.id] : [student.id],
    );
    const achievedCount = studentCapScores.filter(s => Number(s.score) >= 80).length;

    const [noticeRows] = currentRun ? await pool.execute(
      `SELECT id,notice_type,title,message,metadata_json,created_at
       FROM student_learning_run_notices
       WHERE student_learning_run_id=? AND read_at IS NULL
       ORDER BY created_at DESC,id DESC LIMIT 3`,
      [currentRun.id],
    ) : [[]];

    const nextAction = computeNextAction(currentNodeIndex, currentRun, closure);

    const nodeDef = currentNodeDef;

    return {
      student: {
        id: String(student.id),
        name: student.real_name,
        classId: currentRun ? String(currentRun.class_id) : student.class_name,
        isDemoAccount,
      },
      teachingRun: currentRun ? {
        id: String(currentRun.teaching_run_id),
        code: currentRun.run_code,
        status: currentRun.teaching_run_status,
        activityId: String(currentRun.activity_id),
        activityName: currentRun.activity_name || runContentSnapshot?.activity?.name || "当前教学活动",
        classId: String(currentRun.class_id),
        className: currentRun.class_name || student.class_name,
        schoolYear: currentRun.school_year || "",
        courseName: currentRun.course_name || "当前课程",
        projectName: currentRun.curriculum_project_name || "当前课程项目",
        projectSequence: Number(currentRun.project_sequence || 0),
        deadlineAt: currentRun.deadline_at || null,
      } : null,
      studentLearningRun: currentRun ? {
        id: String(currentRun.id),
        status: closure?.policyVersion === 2 && closure.isComplete ? "completed" : closure?.policyVersion === 2 && closure.closureStatus === "remediation" ? "remediation" : currentRun.status,
        readinessStatus: currentRun.readiness_status,
        currentStageCode: currentRun.current_stage_code,
        completionPercent: closure?.requiredTasks?.percent ?? Number(currentRun.completion_percent || 0),
        closureStatus: closure?.closureStatus || currentRun.closure_status,
      } : null,
      notices: noticeRows.map(row => ({
        id: Number(row.id), type: row.notice_type, title: row.title, message: row.message,
        metadata: typeof row.metadata_json === "string" ? parse(row.metadata_json, {}) : row.metadata_json,
        createdAt: row.created_at,
      })),
      activeCase: activeCase ? {
        id: String(activeCase.id),
        title: activeCase.dispute_title || activeCase.project_name || "",
        roleName: activeCase.role_title || "造价工程师",
        targetDeliverable: activeCase.deliverable_name || "索赔审查意见",
        unitCode: activeCase.unit_code || unitCode,
        hasWorkOrder,
        project: activeCase.project_name || "",
        background: activeCase.background || "",
      } : null,
      activeWorkOrder,
      progress: {
        stageProgress: {
          completed: completedStageCount,
          total: TOTAL_STAGES,
          currentStage,
          currentStageName: stageDef.name,
          currentActivity: currentNodeIndex,
          totalActivities: TOTAL_NODES,
          currentActivityName: nodeDef.name,
        },
        activityCompletion: {
          percent: activityPercent,
        },
        workOrderCompletion: {
          percent: Number(grading?.completionPercent || 0),
        },
        capabilityMastery: {
          achieved: achievedCount,
          total: Number(capStats?.total || 8),
        },
        taskMap: {
          completedNodes,
          totalNodes: TOTAL_NODES,
          currentNodeIndex,
          currentNodeCode: nodeDef.code,
          currentNodeName: nodeDef.name,
          progressPercent: Math.round((completedNodes / TOTAL_NODES) * 100),
        },
      },
      nextAction,
      grading: grading || { warmupComplete: false, eventsComplete: false, claimComplete: false },
      submissionStatus,
      hasActiveResources,
      closure,
    };
  }

  return { getSessionContext };
}
