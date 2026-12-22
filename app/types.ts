export type Role = "student" | "teacher";
export type StudentView = "overview" | "taskhub" | "casehub" | "awakening" | "diagnosis" | "kit" | "path" | "tutor" | "wrong" | "profile" | "bidding" | "settings";
export type TeacherView = "runs" | "classroom" | "workorders" | "capabilities" | "cases" | "questions" | "diagnostics" | "alerts" | "resources" | "workordermodules" | "studentmanagement" | "accountadmin" | "settings";
export type View = StudentView | TeacherView;
export type AuthUser = {
  id: number;
  username: string;
  realName: string;
  role: Role;
  studentNo: string | null;
  className: string;
  avatarColor: string;
  managedClasses: string[];
  isSuper?: boolean;
};

export type DiagnosticLevel = "foundation" | "growth" | "advanced";

export type SessionContext = {
  student: { id: string; name: string; classId: string; isDemoAccount: boolean };
  teachingRun: {
    id: string; code: string; status: string; activityId: string; activityName: string;
    classId: string; className: string; schoolYear: string; courseName: string;
    projectName: string; projectSequence: number; deadlineAt: string | null;
  } | null;
  studentLearningRun: { id: string; status: string; readinessStatus: string; currentStageCode: string | null; completionPercent: number; closureStatus: string } | null;
  notices: Array<{ id: number; type: string; title: string; message: string; metadata: Record<string, unknown>; createdAt: string }>;
  activeCase: { id: string; title: string; roleName: string; targetDeliverable: string; unitCode: string; hasWorkOrder: boolean; project: string; background: string } | null;
  activeWorkOrder: { id: string; code: string; title: string; deadlineAt: string | null; deadlineStatus: string } | null;
  progress: {
    stageProgress: { completed: number; total: number; currentStage: number; currentStageName: string; currentActivity: number; totalActivities: number; currentActivityName: string };
    activityCompletion: { percent: number };
    workOrderCompletion: { percent: number };
    capabilityMastery: { achieved: number; total: number };
    taskMap: { completedNodes: number; totalNodes: number; currentNodeIndex: number; currentNodeCode: string; currentNodeName: string; progressPercent: number };
  };
  nextAction: { nodeCode: string; nodeName: string; estimatedMinutes: number; actionType: string; targetRoute: string };
  grading: { warmupComplete: boolean; eventsComplete: boolean; claimComplete: boolean };
  submissionStatus: string;
  hasActiveResources: boolean;
  closure: {
    policyVersion?: number;
    requiredTasks?: { total: number; completed: number; pending: number; percent: number } | null;
    requiredExercises?: { total: number; completed: number; pending: number };
    status: "not_started" | "in_progress" | "pending_review" | "remediation" | "completed";
    label: string;
    isComplete: boolean;
    workOrder: { status: string; completed: boolean };
    requiredResources: { total: number; completed: number; pending: number };
    interventions: { open: number; submitted: number; pending: number };
    wrongQuestions?: { unresolved: number };
    supplementalDiagnosis?: { pending: number };
  };
};

export type TeacherStudent = {
  id: number; name: string; studentNo: string; level: DiagnosticLevel; levelLabel: string;
  progress: number; completedStages: number;
  closure?: { label: string; isComplete: boolean; closureStatus: string; requiredTasks: { percent: number; completed: number; total: number } | null } | null;
  currentStage: string; status: "smooth" | "stuck"; lastLoginAt: string | null;
};
export type TeacherAlert = {
  id: number; studentId: number; studentName: string; studentNo: string; evidenceCode: string | null;
  type: string; severity: "urgent" | "warning" | "info"; stageName: string; message: string;
  detail: string; minutesOpen: number; detectedAt: string;
};
export type TeacherSnapshot = {
  className: string;
  teachingRun: { id: number; code: string; status: string; caseId: number; caseVersionId: number; unitCode: string; versionNo: number };
  stats: { totalStudents: number; activeStudents: number; completionRate: number; averageCompletedStages: number; stuckCount: number };
  todos: { workOrders: number; alerts: number; missingEvidence: number };
  businessCase: null | {
    code: string; projectName: string; disputeTitle: string; contractName: string; contractAmount: string;
    claimAmount: string; roleTitle: string; deliverableName: string; deliverableFormat: string;
    deadline: string; status: string;
    evidence: Array<{ code: string; name: string; source: string; purpose: string; status: "verified" | "review" | "missing" }>;
  };
  students: TeacherStudent[];
  alerts: TeacherAlert[];
  levelGroups: Array<{ level: DiagnosticLevel; label: string; students: TeacherStudent[] }>;
  stageDistribution: Array<{ index: number; name: string; reachedCount: number; activeCount: number; reachedRate: number }>;
  resourcePackages: Array<{ id: number; code: string; title: string; level: DiagnosticLevel; levelLabel: string; description: string; durationMinutes: number; contents: string[]; deliveredCount: number }>;
  audits: Array<{ id: number; actionType: string; description: string; teacherName: string; studentName: string | null; createdAt: string }>;
};

export type WorkOrderQuestion = { id: string; stem: string; options: Array<{ value: string; label: string }> };
export type WorkOrderEvent = { id: string; title: string; fact: string };
export type WorkOrderEventAnswer = {
  id: string;
  claimable: boolean;
  claimabilityChosen?: boolean;
  days: number;
  cost: number;
  reason: string;
  responsibility?: string;
  noticeStatus?: string;
  evidenceId?: string;
  criticalImpact?: boolean;
  overlapDays?: number;
};
export type WorkOrderPayload = {
  workOrder: {
    id: number; code: string; title: string; overview: string; durationMinutes: number;
    objectives: { knowledge: string[]; ability: string[]; quality: string[] };
    stages: Array<{ id: string; phase: string; title: string; detail: string; minutes: number }>;
    implementation: Array<{ id: string; order: number; title: string; stage: string; task: string; deliverable: string; entry: "evidence" | "events" | "claim"; eventIds?: string[]; roles?: string[]; minutes: number }>;
    warmup: WorkOrderQuestion[]; eventTasks: WorkOrderEvent[];
    procedure: Array<{ day: string; title: string; detail: string }>;
    rubric: Array<{ key: string; label: string; max: number; detail: string }>;
    extension: { title: string; prompt: string; answer: string };
    briefing: { script: string; audioUrl: string; durationSeconds: number | null };
    case: { code: string; project: string; disputeTitle: string; background: string; role: string; deliverable: string };
  };
  submission: {
    id: number | null; lockVersion: number; reviewVersion?: number; submissionVersion: number;
    revision: null | { id: number; requestNo: number; requestedSections: string[]; requiredSections: string[]; completedSections: string[]; reason: string; baseSubmissionVersion: number; createdAt: string };
    warmupAnswers: Record<string, string>;
    eventAnalysis: WorkOrderEventAnswer[];
    claimForm: Record<string, string>; reflection: string; warmupScore: number | null;
    timeClaimDays: number | null; costClaimAmount: number | null; completionPercent: number;
    status: "draft" | "submitted" | "reviewed"; submittedAt: string | null;
    review: null | { knowledgeScore: number; abilityScore: number; qualityScore: number; totalScore: number; comment: string };
  };
  grading: {
    warmupResults: Array<{ id: string; correct: boolean; explanation: string; correctAnswer?: string }>;
    eventResults: Array<{ id: string; complete: boolean; correct: boolean; expectedClaimable: boolean; expectedDays: number; expectedCost: number; explanation: string }>;
    warmupScore: number | null; timeClaimDays: number; costClaimAmount: number; completionPercent: number;
    warmupComplete: boolean; responsibilityComplete: boolean; eventsComplete: boolean; implementationComplete: boolean; claimComplete: boolean; finalCheckComplete: boolean; reflectionComplete: boolean;
    validation: { eventFieldsComplete: number; eventFieldsTotal: number; eventReasonsComplete: number; eventCalculationsValid: number; responsibilityComplete: boolean; finalCheckComplete: boolean; canSubmit: boolean };
  };
};

export type CapabilityEvidence = { type: string; label: string; score: number; source: string; occurredAt: string | null };
export type CapabilityNode = {
  code: string; name: string; category: "knowledge" | "ability" | "quality"; stage: string;
  description: string; targetScore: number; evidenceRule: string; score: number; gap: number;
  status: "achieved" | "developing" | "starting" | "not_started"; statusLabel: string; evidence: CapabilityEvidence[];
};
export type StudentCapabilityProfile = {
  student: { id: number; name: string; studentNo: string; className: string };
  overallScore: number; achievedCount: number; totalCapabilities: number; evidenceCount: number;
  progress: { percent: number; completedStages: number; diagnosticLevel: DiagnosticLevel };
  capabilities: CapabilityNode[];
  interventions: Array<{
    id: number; capabilityCode: string; capabilityName: string; action: string; status: "open" | "submitted" | "completed";
    createdAt: string; completedAt: string | null;
    latestSubmission: null | { id: number; response: string; status: "submitted" | "approved" | "revision"; score: number | null; feedback: string | null; submittedAt: string; reviewedAt: string | null };
  }>;
  loop: Array<{ id: string; phase: string; title: string; evidence: string; status: "completed" | "active" | "locked" }>;
  postclass: {
    reviewed: boolean; title: string; teacherComment: string; keyResult: string;
    nextFocus: string; reviewedAt: string | null;
  };
  currentCase: null | {
    learningRunId: number; caseCode: string; projectName: string; disputeTitle: string;
    status: string; completionPercent: number; overallScore: number | null;
    completedAt: string | null; updatedAt: string;
  };
  recentCases: Array<{
    learningRunId: number; caseCode: string; projectName: string; disputeTitle: string;
    status: string; completionPercent: number; overallScore: number | null;
    completedAt: string | null; updatedAt: string;
  }>;
  nextAction: null | { capabilityCode: string; title: string; detail: string; gap: number };
};
export type TeacherCapabilityOverview = {
  className: string;
  stats: { studentCount: number; averageScore: number; achievedStudents: number; openInterventions: number; pendingReviews: number };
  capabilitySummary: Array<Omit<CapabilityNode, "score" | "gap" | "status" | "statusLabel" | "evidence"> & { average: number; gapCount: number; achievedCount: number }>;
  students: Array<{ id: number; name: string; studentNo: string; className: string; overallScore: number; achievedCount: number; totalCapabilities: number; gaps: Array<{ code: string; name: string; score: number; gap: number }>; activeCapabilityCodes: string[]; nextAction: StudentCapabilityProfile["nextAction"] }>;
  interventions: Array<{
    id: number; action: string; status: "open" | "submitted" | "completed"; studentName: string; studentNo: string; capabilityName: string; teacherName: string; createdAt: string; completedAt: string | null;
    latestSubmission: null | { id: number; response: string; status: "submitted" | "approved" | "revision"; score: number | null; feedback: string | null; submittedAt: string; reviewedAt: string | null };
  }>;
};

export type StudentResource = { deliveryId:number; title:string; level:DiagnosticLevel; description:string; durationMinutes:number; contents:string[]; status:string; required:boolean; assignedAt:string; teacherName:string;score:number|null;attempts:number;knowledgeCompleted:number;knowledgeCount:number;recommendationReason:string;outcomeTarget:string };
export type ResourceLearningSession={deliveryId:number;title:string;description:string;level:DiagnosticLevel;durationMinutes:number;status:"assigned"|"completed";knowledge:Array<{id:string;title:string;summary:string;keyPoints:string[];caseConnection:string;example:string;read:boolean}>;exercises:Array<{id:string;stem:string;options:string[]}>;progress:{readPointIds:string[];score:number|null;attempts:number}};

export type TeacherCaseRecord = {
  id: number; code: string; origin: "manual" | "ai"; lifecycleStatus: "draft" | "pending_review" | "approved" | "published" | "rejected";
  hotTopic: string; project: string; disputeTitle: string; contract: string; contractAmount: string; claimAmount: string;
  role: string; background: string; deliverable: { name: string; format: string }; status: string; reviewComment: string | null;
  learningObjectives: string[]; parties: Array<{ role: string; name: string; stance: string }>;
  events: Array<{ date: string; title: string; detail: string }>; tasks: string[]; sourceNotes: string[];
  evidence: Array<{ code: string; name: string; source: string; purpose: string; status: string }>;
  creatorName: string; createdAt: string; publishedAt: string | null; recommendedCount: number;
};

export type QuestionPresentationType="judgment"|"single_choice"|"multiple_choice"|"calculation"|"evidence_order";
export type BankQuestion={id:number;caseId:number|null;stem:string;options:string[];correctIndex:number;correctAnswers:number[];numericAnswer:number|null;answerUnit:string;answerTolerance:number;answerType:"single_choice"|"calculation";answerTypeLabel:string;presentationType:QuestionPresentationType;presentationTypeLabel:string;questionUsage:"diagnosis"|"postclass";questionUsageLabel:string;difficulty:DiagnosticLevel;difficultyLabel:string;tags:string[];source:"manual"|"ai";status:"draft"|"approved";explanation:string;caseTitle:string;questionKind:"concept"|"transfer";questionKindLabel:string;knowledgePoint:string};
export type DiagnosticPaperSummary={id:number;code:string;title:string;status:string;publishedAt:string;questionCount:number;assignedCount:number;completedCount:number;averageScore:number|null};
export type DiagnosticResponse={studentId:number;studentName:string;studentNo:string;status:"assigned"|"completed";score:number|null;completedAt:string|null;currentLevel:DiagnosticLevel;currentLevelLabel:string;provisionalLevel:DiagnosticLevel|null;details:Array<BankQuestion&{position:number;studentAnswerIndex:number|null;studentAnswer:number|null;correctAnswer:number|null;correct:boolean}>};

export type TeacherWorkOrderData = {
  workOrder: WorkOrderPayload["workOrder"];
  stats: { total: number; started: number; submitted: number; reviewed: number };
  submissions: Array<{
    id: number | null; studentId: number; studentName: string; studentNo: string;
    status: "not_started" | "draft" | "submitted" | "reviewed"; completionPercent: number;
    warmupScore: number | null; timeClaimDays: number | null; costClaimAmount: number | null; submittedAt: string | null;
    claimForm: Record<string, string>; reflection: string; lockVersion: number; reviewVersion: number; submissionVersion: number;
    revision: WorkOrderPayload["submission"]["revision"];
    review: null | { knowledgeScore: number; abilityScore: number; qualityScore: number; totalScore: number; comment: string };
  }>;
};

export type RecItem = {
    id: number; studentId: number; packageId: number; capabilityCode: string; recommendationScore: number;
    errorTags: string[]; reason: string; evidenceType: string; evidenceId: number;
    evidenceSnapshot: { score?: number; targetScore?: number; wrongCount?: number; wrongPoints?: string[]; questionIds?: number[] } | null;
  currentScore: number; targetScore: number; status: string; createdAt: string;
  studentName: string; studentNo: string; className: string;
  packageTitle: string; diagnosticLevel: string; durationMinutes: number; description: string;
  capabilityName: string;
};

export type PkgItem = {
  id: number; code: string; title: string; level: DiagnosticLevel; levelLabel: string;
  description: string; durationMinutes: number; contents: string[]; deliveredCount: number;
  taskId?: string | null; taskStage?: string | null;
};

export type EffectData = {
  summary: { total: number; assigned: number; learning: number; practice_failed: number; transfer_pending: number; remediation: number; completed: number; escalated: number; expired: number; cancelled: number; completionRate: number; escalationCount: number };
  packages: Array<{ id: number; title: string; packageCode: string; diagnosticLevel: string; totalDeliveries: number; completedCount: number; escalatedCount: number; avgPracticeScore: number | null; avgEvidenceScore: number | null }>;
  escalations: Array<{ deliveryId: number; packageTitle: string; packageCode: string; studentName: string; studentNo: string; className: string; practiceScore: number | null; attempts: number | null; status: string; assignedAt: string }>;
};
