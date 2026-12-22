export const studentLearningStageLabels: Record<string, string> = {
  task_accept: "任务确认",
  preclass_diagnosis: "快速诊断",
  preclass_map: "学习支持",
  responsibility_procedure: "第 1 关 · 责任与程序",
  time_cost: "第 2 关 · 工期与费用",
  deliverable_draft: "第 3 关 · 成果形成",
  final_check: "第 4 关 · 核对与提交",
  teacher_review: "等待教师审核",
  postclass_path: "课后检测",
  await_reopen: "等待教师安排补交",
  case_switch_diagnosis: "案例切换诊断",
  case_switch_diagnosis_pending: "等待案例切换诊断",
  completed: "本轮已完成",
};

export function studentLearningStageLabel(code?: string | null) {
  if (!code) return "尚未开始";
  return studentLearningStageLabels[code] || "当前任务进行中";
}
