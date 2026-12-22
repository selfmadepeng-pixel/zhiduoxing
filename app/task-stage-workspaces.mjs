export const OUTCOME_GATES = Object.freeze({
  responsibility: { id: "responsibility", title: "责任与程序", evidence: "责任与程序研判表" },
  calculation: { id: "calculation", title: "工期与费用", evidence: "工期费用计算表" },
  deliverable: { id: "deliverable", title: "成果形成", evidence: "申请书草稿与证据目录" },
  submit: { id: "submit", title: "核对与提交", evidence: "核对记录与最终成果" },
});

const PERSISTED_STAGE_GATES = Object.freeze({
  task_accept: "responsibility",
  task_prepare: "responsibility",
  pre_test: "responsibility",
  task_analysis: "responsibility",
  knowledge_prepare: "responsibility",
  event_review: "responsibility",
  responsibility_procedure: "responsibility",
  time_cost: "calculation",
  claim_draft: "deliverable",
  deliverable_draft: "deliverable",
  reflection: "submit",
  multi_eval: "submit",
  submit_review: "submit",
  final_check: "submit",
  post_extension: "submit",
});

export function getStageWorkspace(stageId) {
  if (OUTCOME_GATES[stageId]) return stageId;
  return PERSISTED_STAGE_GATES[stageId] || "responsibility";
}

export function getStageImplementationView(stageId) {
  return getStageWorkspace(stageId);
}
