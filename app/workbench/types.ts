/**
 * 新前端共享类型定义。
 * 与 server/session-context.mjs 等后端接口返回结构保持一致；
 * session-context 是学生端公共上下文的唯一事实源（§5.1）。
 */

export type Role = "student" | "teacher";

export type AuthUser = {
  id: number;
  username: string;
  realName: string;
  role: Role;
  studentNo: string | null;
  className: string;
  avatarColor: string;
  managedClasses: string[];
};

export type StageProgress = {
  completed: number;
  total: number;
  currentStage: number;
  currentStageName: string;
  currentActivity: number;
  totalActivities: number;
  currentActivityName: string;
};

export type NextAction = {
  nodeCode: string;
  nodeName: string;
  estimatedMinutes: number;
  actionType: string;
  targetRoute: string;
};

export type SessionContext = {
  student: { id: string; name: string; classId: string; isDemoAccount: boolean };
  activeCase: {
    id: string;
    title: string;
    roleName: string;
    targetDeliverable: string;
    unitCode: string;
    hasWorkOrder: boolean;
    project: string;
    background: string;
  } | null;
  activeWorkOrder: {
    id: string;
    code: string;
    title: string;
    deadlineAt: string | null;
    deadlineStatus: string;
  } | null;
  progress: {
    stageProgress: StageProgress;
    activityCompletion: { percent: number };
    capabilityMastery: { achieved: number; total: number };
    taskMap: {
      completedNodes: number;
      totalNodes: number;
      currentNodeIndex: number;
      currentNodeCode: string;
      currentNodeName: string;
      progressPercent: number;
    };
  };
  nextAction: NextAction | null;
  grading: { warmupComplete: boolean; eventsComplete: boolean; claimComplete: boolean };
  submissionStatus: string;
  hasActiveResources: boolean;
  closure: {
    status: "not_started" | "in_progress" | "pending_review" | "remediation" | "completed";
    label: string;
    isComplete: boolean;
    workOrder: { status: string; completed: boolean };
    requiredResources: { total: number; completed: number; pending: number };
    interventions: { open: number; submitted: number; pending: number };
  };
};

/** 8 个教学阶段（§6），名称与节点区间由业务规则固定，仅作展示映射 */
export const STAGE_NAMES = [
  "接单明责",
  "学情诊断",
  "资源补强",
  "事件研判",
  "工期费用计算",
  "索赔申请成稿",
  "同源补救",
  "能力取证完成",
] as const;

/** 证据链脊线节点（§11.5） */
export const EVIDENCE_SPINE_NODES = ["事实", "责任", "条款", "工期", "费用", "证据", "申请书"] as const;
