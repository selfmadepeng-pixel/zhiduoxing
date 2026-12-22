export function deriveLearningRunClosure({
  policyVersion = 1,
  workOrderReviewed = false,
  requiredResourcesTotal = 0,
  requiredResourcesCompleted = 0,
  openInterventions = 0,
  submittedInterventions = 0,
  unresolvedWrongQuestions = 0,
  pendingSupplementalDiagnosis = 0,
  requiredExercisesTotal = 0,
  requiredExercisesCompleted = 0,
  supplementalDiagnosisTotal = 0,
} = {}) {
  const resourcesPending = Math.max(0, Number(requiredResourcesTotal) - Number(requiredResourcesCompleted));
  const interventionPending = Number(openInterventions) + Number(submittedInterventions);
  const exercisesPending = Math.max(0, Number(requiredExercisesTotal) - Number(requiredExercisesCompleted));
  const requiredPending = resourcesPending + exercisesPending + Number(pendingSupplementalDiagnosis);
  const versioned = Number(policyVersion) === 2;
  const status = !workOrderReviewed ? "open" : versioned && requiredPending > 0 ? "remediation" : "completed";
  const total = 1 + Number(requiredResourcesTotal) + Number(requiredExercisesTotal) + Number(supplementalDiagnosisTotal);
  const completed = Number(workOrderReviewed) + Number(requiredResourcesCompleted) + Number(requiredExercisesCompleted)
    + Math.max(0, Number(supplementalDiagnosisTotal) - Number(pendingSupplementalDiagnosis));
  return {
    policyVersion: versioned ? 2 : 1,
    closureStatus: status,
    status: status === "open" ? "pending_review" : status,
    label: status === "open" ? "等待成果审核" : status === "remediation" ? "待完成本轮必做任务" : "本轮已完成",
    isComplete: status === "completed",
    requiredTasks: versioned ? { total, completed, pending: Math.max(0, total - completed), percent: Math.min(100, Math.floor(completed / total * 100)) } : null,
    workOrder: { status: workOrderReviewed ? "reviewed" : "pending", completed: workOrderReviewed },
    requiredResources: { total: Number(requiredResourcesTotal), completed: Number(requiredResourcesCompleted), pending: resourcesPending },
    interventions: { open: Number(openInterventions), submitted: Number(submittedInterventions), pending: interventionPending },
    wrongQuestions: { unresolved: Number(unresolvedWrongQuestions) },
    supplementalDiagnosis: { pending: Number(pendingSupplementalDiagnosis) },
    requiredExercises: { total: Number(requiredExercisesTotal), completed: Number(requiredExercisesCompleted), pending: exercisesPending },
  };
}

export async function calculateLearningRunClosure(db, studentLearningRunId) {
  const runId = Number(studentLearningRunId);
  if (!Number.isInteger(runId) || runId <= 0) throw new Error("studentLearningRunId is required");
  const [[context]] = await db.execute(`SELECT tr.closure_rule_snapshot FROM student_learning_runs sr
    JOIN learning_teaching_runs tr ON tr.id=sr.teaching_run_id WHERE sr.id=?`, [runId]);
  const rules = typeof context?.closure_rule_snapshot === "string" ? JSON.parse(context.closure_rule_snapshot) : context?.closure_rule_snapshot || {};
  const [[workOrder]] = await db.execute(
    `SELECT COUNT(*) FILTER (WHERE status='reviewed') reviewed_count
     FROM student_work_order_submissions WHERE student_learning_run_id=?`,
    [runId],
  );
  const [[resources]] = await db.execute(
    `SELECT COUNT(*) FILTER (WHERE COALESCE(is_required,TRUE)=TRUE) total,
            COUNT(*) FILTER (WHERE COALESCE(is_required,TRUE)=TRUE AND status='completed') completed
     FROM resource_deliveries WHERE student_learning_run_id=?`,
    [runId],
  );
  const [[interventions]] = await db.execute(
    `SELECT COUNT(*) FILTER (WHERE status='open') open_count,
            COUNT(*) FILTER (WHERE status='submitted') submitted_count
     FROM capability_interventions WHERE student_learning_run_id=?`,
    [runId],
  );
  const [[wrongQuestions]] = await db.execute(
    `SELECT COUNT(*) FILTER (
       WHERE status='open' AND COALESCE(resolution_status,'open') NOT IN ('achieved','carry_forward')
     ) unresolved_count
     FROM student_wrong_questions WHERE student_learning_run_id=?`,
    [runId],
  );
  const [[diagnosis]] = await db.execute(
    `SELECT COUNT(*) total,COUNT(*) FILTER (WHERE a.status<>'completed') pending_count
     FROM diagnostic_assignments a
     JOIN diagnostic_papers p ON p.id=a.paper_id AND p.title='案例切换补充诊断'
     WHERE a.student_learning_run_id=?`,
    [runId],
  );
  const [[exercises]] = Number(rules.policyVersion) === 2 ? await db.execute(`SELECT COUNT(*) total,
    COUNT(*) FILTER (WHERE a.status='completed') completed FROM diagnostic_assignments a
    JOIN diagnostic_papers p ON p.id=a.paper_id AND p.paper_usage='postclass' AND p.status='published'
    WHERE a.student_learning_run_id=?`, [runId]) : [[{}]];
  return deriveLearningRunClosure({
    policyVersion: rules.policyVersion || 1,
    workOrderReviewed: Number(workOrder?.reviewed_count || 0) > 0,
    requiredResourcesTotal: Number(resources?.total || 0),
    requiredResourcesCompleted: Number(resources?.completed || 0),
    openInterventions: Number(interventions?.open_count || 0),
    submittedInterventions: Number(interventions?.submitted_count || 0),
    unresolvedWrongQuestions: Number(wrongQuestions?.unresolved_count || 0),
    pendingSupplementalDiagnosis: Number(diagnosis?.pending_count || 0),
    supplementalDiagnosisTotal: Number(diagnosis?.total || 0),
    requiredExercisesTotal: Number(exercises?.total || 0),
    requiredExercisesCompleted: Number(exercises?.completed || 0),
  });
}

export async function recalculateLearningRunClosure(db, studentLearningRunId) {
  // Serialize concurrent evidence updates before reading the completion counts.
  await db.execute("SELECT id FROM student_learning_runs WHERE id=? FOR UPDATE", [Number(studentLearningRunId)]);
  const closure = await calculateLearningRunClosure(db, studentLearningRunId);
  if (closure.policyVersion === 2) {
    await db.execute(`UPDATE student_learning_runs SET closure_status=?,
      status=CASE WHEN ?='completed' THEN 'completed' WHEN ?='remediation' THEN 'remediation' ELSE status END,
      completion_percent=?,completed_at=CASE WHEN ?='completed' THEN COALESCE(completed_at,NOW()) ELSE NULL END,
      lock_version=lock_version+1,updated_at=NOW() WHERE id=?`,
    [closure.closureStatus, closure.closureStatus, closure.closureStatus, closure.requiredTasks.percent, closure.closureStatus, Number(studentLearningRunId)]);
    return closure;
  }
  await db.execute(
    `UPDATE student_learning_runs SET closure_status=?,
       status=CASE
         WHEN ?='completed' THEN 'completed'
         ELSE status END,
       completion_percent=CASE WHEN ?='completed' THEN 100
         ELSE completion_percent END,
       completed_at=CASE WHEN ?='completed' THEN COALESCE(completed_at,NOW()) ELSE NULL END,
       lock_version=lock_version+1,updated_at=NOW()
     WHERE id=?`,
    [closure.closureStatus, closure.closureStatus, closure.closureStatus,
     closure.closureStatus, Number(studentLearningRunId)],
  );
  return closure;
}
