function parse(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

// 保留导出名称，兼容旧调用；新流程只校验专业信息是否存在，不再设置机械字数门槛。
export const MIN_EVENT_REASON_LENGTH = 1;

export function isValidEventReason(value) {
  return /[A-Za-z\p{Script=Han}]/u.test(String(value ?? "").trim());
}

export function isResponsibilityDecisionComplete(answer) {
  if (!answer || typeof answer.claimable !== "boolean") return false;
  const legacyEvidence = isValidEventReason(answer.reason);
  const legacyFormat = !answer.responsibility && !answer.noticeStatus && !answer.evidenceId && legacyEvidence;
  if (legacyFormat) return true;
  const structuredDecision = Boolean(answer.responsibility)
    && Boolean(answer.noticeStatus)
    && Boolean(answer.evidenceId)
    && legacyEvidence;
  // 历史版本把“选择不具备索赔入口”保存成 claimabilityChosen=false，
  // 但其责任、通知、证据与理由均已完整。完整的结构化记录本身即可证明学生做过选择。
  return structuredDecision;
}

export function isValidEventDecision(answer) {
  if (!isResponsibilityDecisionComplete(answer)) return false;
  if (!answer.claimable) return true;
  const criticalComplete = typeof answer.criticalImpact === "boolean" || isValidEventReason(answer.reason);
  return criticalComplete && (Number(answer.days || 0) > 0 || Number(answer.cost || 0) > 0);
}

export function computeWorkOrderNode({ responsibilityComplete, eventsComplete, implementationComplete, claimComplete, finalCheckComplete, reflectionComplete, submissionStatus }) {
  if (submissionStatus === "reviewed" || submissionStatus === "submitted") return 4;
  if ((finalCheckComplete || reflectionComplete) && claimComplete && eventsComplete) return 4;
  if (claimComplete && eventsComplete) return 4;
  if (eventsComplete) return 3;
  if (responsibilityComplete || implementationComplete) return 2;
  return 1;
}

export const WORK_ORDER_STAGE_NAMES = ["责任与程序", "工期与费用", "成果形成", "核对与提交"];
export const WORK_ORDER_NODE_STAGES = [1, 2, 3, 4];

export function gradeWork(row, submission) {
  const questions = parse(row.warmup_json, []);
  const eventTasks = parse(row.event_tasks_json, []);
  const warmupAnswers = submission.warmupAnswers || {};
  const warmupResults = questions.map(question => ({ id: question.id, correct: String(warmupAnswers[question.id] || "") === String(question.answer), explanation: question.explanation }));
  const warmupComplete = questions.length > 0 && questions.every(question => String(warmupAnswers[question.id] || "").length > 0);
  if (warmupComplete) warmupResults.forEach((result, index) => { result.correctAnswer = String(questions[index].answer); });
  const warmupScore = warmupComplete ? Math.round(warmupResults.filter(item => item.correct).length / questions.length * 100) : null;

  const analysisById = new Map((submission.eventAnalysis || []).map(item => [item.id, item]));
  const eventResults = eventTasks.map(event => {
    const answer = analysisById.get(event.id);
    const claimableCorrect = Boolean(answer?.claimable) === Boolean(event.expectedClaimable);
    const daysCorrect = Number(answer?.days || 0) === Number(event.expectedDays || 0);
    const costCorrect = Number(answer?.cost || 0) === Number(event.expectedCost || 0);
    return {
      id: event.id,
      judgmentComplete: isResponsibilityDecisionComplete(answer),
      complete: isValidEventDecision(answer),
      correct: Boolean(answer) && claimableCorrect && daysCorrect && costCorrect,
      expectedClaimable: event.expectedClaimable,
      expectedDays: event.expectedDays,
      expectedCost: event.expectedCost,
      explanation: event.explanation,
    };
  });
  const responsibilityComplete = eventResults.length > 0 && eventResults.every(item => item.judgmentComplete);
  const eventsComplete = eventResults.length > 0 && eventResults.every(item => item.complete);

  const form = submission.claimForm || {};
  const formFields = ["eventOverview", "claimBasis", "timeCalculation", "costCalculation", "evidenceList", "claimRequest"];
  const claimComplete = formFields.every(key => String(form[key] || "").trim().length > 0);
  const finalCheckComplete = form.finalCheck === "confirmed";

  // 兼容教师端既有字段名；其含义已经分别变为第一关与第四关完成状态。
  const implementationComplete = responsibilityComplete;
  const reflectionComplete = finalCheckComplete;
  const completionPercent = (responsibilityComplete ? 25 : 0) + (eventsComplete ? 25 : 0) + (claimComplete ? 25 : 0) + (finalCheckComplete ? 25 : 0);
  const eventFieldsComplete = eventResults.filter(item => item.complete).length;
  const eventReasonsComplete = eventResults.filter(item => item.judgmentComplete).length;
  const eventCalculationsValid = eventResults.filter(item => {
    const answer = analysisById.get(item.id);
    if (!answer?.claimable) return true;
    return Number(answer.days || 0) > 0 || Number(answer.cost || 0) > 0;
  }).length;
  const validation = {
    eventFieldsComplete,
    eventFieldsTotal: eventResults.length,
    eventReasonsComplete,
    eventCalculationsValid,
    responsibilityComplete,
    finalCheckComplete,
    canSubmit: responsibilityComplete && eventsComplete && claimComplete && finalCheckComplete,
  };
  return {
    warmupResults,
    eventResults,
    warmupScore,
    timeClaimDays: (submission.eventAnalysis || []).reduce((sum, event) => sum + (event.claimable ? Number(event.days || 0) : 0), 0),
    costClaimAmount: (submission.eventAnalysis || []).reduce((sum, event) => sum + (event.claimable ? Number(event.cost || 0) : 0), 0),
    completionPercent,
    warmupComplete,
    responsibilityComplete,
    eventsComplete,
    implementationComplete,
    claimComplete,
    finalCheckComplete,
    reflectionComplete,
    validation,
  };
}
