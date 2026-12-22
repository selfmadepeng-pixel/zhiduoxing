import type { Role, StudentView, TeacherView, View } from "./types";

export const viewRoutes: Record<View, string> = {
  taskhub: "/student/tasks",
  overview: "/student/overview",
  casehub: "/student/cases",
  awakening: "/student/awakening",
  diagnosis: "/student/diagnosis",
  kit: "/student/resources",
  path: "/student/learning-path",
  tutor: "/student/tutor",
  bidding: "/student/bidding",
  wrong: "/student/postclass",
  profile: "/student/profile",
  runs: "/teacher/teaching-runs",
  classroom: "/teacher/classroom",
  workorders: "/teacher/work-orders",
  capabilities: "/teacher/capabilities",
  cases: "/teacher/cases",
  questions: "/teacher/questions",
  diagnostics: "/teacher/diagnostics",
  alerts: "/teacher/alerts",
  resources: "/teacher/resources",
  workordermodules: "/teacher/workorder-modules",
  studentmanagement: "/teacher/students",
  accountadmin: "/teacher/accounts",
  settings: "/settings",
};
export const routeViews = new Map(Object.entries(viewRoutes).map(([view, route]) => [route, view as View]));
routeViews.set("/student/learning-path/workbench", "path");
export const studentViews = new Set<View>(["overview", "taskhub", "casehub", "awakening", "diagnosis", "kit", "path", "tutor", "wrong", "profile", "bidding", "settings"]);
export const teacherViews = new Set<View>(["runs", "classroom", "workorders", "capabilities", "cases", "questions", "diagnostics", "alerts", "resources", "workordermodules", "studentmanagement", "accountadmin", "settings"]);

export function defaultView(role: Role): View {
  return role === "student" ? "taskhub" : "runs";
}

export function permittedView(pathname: string, role: Role): View {
  const requested = routeViews.get(pathname);
  if (requested && (role === "student" ? studentViews : teacherViews).has(requested)) return requested;
  return defaultView(role);
}

export const primarySpaces: Record<Role, Array<{ id: View; icon: string; label: string }>> = {
  teacher: [{ id: "runs", icon: "▦", label: "教学工作台" }, { id: "cases", icon: "◆", label: "内容中心" }, { id: "studentmanagement", icon: "◉", label: "学生管理" }],
  student: [{ id: "overview", icon: "↗", label: "当前学习" }, { id: "profile", icon: "◎", label: "成果与成长" }],
};
export function primarySpaceFor(role: Role, view: View): View | null {
  if (view === "settings") return null;
  if (role === "student") return view === "profile" ? "profile" : "overview";
  if (view === "studentmanagement" || view === "accountadmin") return "studentmanagement";
  if (["cases", "questions", "diagnostics", "resources"].includes(view)) return "cases";
  // runs + 记录与分析（capabilities/alerts/groups/workordermodules）均归教学工作台
  return "runs";
}

// 学生端一级目录（顶部横条）→ 二级目录（左侧长条）。一级在顶部、二级在左侧，层次分明；一级点击导航到其首个二级视图。
export type StudentSpaceId = "learn" | "outcomes" | "account";
export const studentSpaces: Array<{ id: StudentSpaceId; label: string; icon: string; items: Array<{ id: StudentView; icon: string; label: string }> }> = [
  { id: "learn", label: "学习首页", icon: "↗", items: [{ id: "taskhub", icon: "▣", label: "任务工单" }, { id: "tutor", icon: "✦", label: "AI 伴学" }, { id: "wrong", icon: "↺", label: "错题本" }] },
  { id: "outcomes", label: "学习分析", icon: "◎", items: [{ id: "profile", icon: "◈", label: "成果与成长" }, { id: "casehub", icon: "◆", label: "案例库" }] },
  { id: "account", label: "账户管理", icon: "⚙", items: [{ id: "settings", icon: "⚙", label: "设置" }] },
];
// 工单内部流程视图：从学习首页（任务工单）进入的具体工单流程，隐藏侧边栏、全宽专注
export const studentInternalViews: StudentView[] = ["overview", "path", "awakening", "diagnosis", "kit", "bidding"];
export function studentSpaceFor(view: View): StudentSpaceId {
  if (view === "profile" || view === "casehub") return "outcomes";
  if (view === "settings") return "account";
  return "learn";
}
// 全部学生视图（document.title 等 label 查找用）
export const studentNav: Array<{ id: StudentView; icon: string; label: string }> = [
  { id: "taskhub", icon: "▣", label: "任务工单" },
  { id: "overview", icon: "⌂", label: "学习总览" },
  { id: "casehub", icon: "◆", label: "案例库" },
  { id: "awakening", icon: "◎", label: "任务确认" },
  { id: "diagnosis", icon: "◇", label: "快速诊断" },
  { id: "kit", icon: "▤", label: "学习支持" },
  { id: "path", icon: "↗", label: "任务路线" },
  { id: "tutor", icon: "✦", label: "AI 伴学" },
  { id: "wrong", icon: "↺", label: "错题本" },
  { id: "profile", icon: "◈", label: "成果与成长" },
  { id: "bidding", icon: "◈", label: "招投标实训" },
  { id: "settings", icon: "⚙", label: "设置" },
];

export const teacherNav: Array<{ id: TeacherView; icon: string; label: string }> = [
  { id: "runs", icon: "◇", label: "教学工作台" },
  { id: "classroom", icon: "▦", label: "课堂总览" },
  { id: "capabilities", icon: "◉", label: "能力分析" },
  { id: "workorders", icon: "✓", label: "成果审核" },
  { id: "workordermodules", icon: "▣", label: "工单学情" },
  { id: "studentmanagement", icon: "◉", label: "学生管理" },
  { id: "accountadmin", icon: "♛", label: "账号与班级" },
  { id: "cases", icon: "◆", label: "内容中心" },
  { id: "questions", icon: "▤", label: "题库与诊断" },
  { id: "diagnostics", icon: "◈", label: "组卷与发布" },
  { id: "alerts", icon: "!", label: "学情干预" },
  { id: "resources", icon: "↑", label: "学习支持" },
  { id: "settings", icon: "⚙", label: "个人设置" },
];
export const teacherNavGroups: Array<{ id: "home" | "pre" | "during" | "post"; label: string; phase: string; items: Array<{ id: TeacherView; icon: string; label: string }> }> = [
  { id: "home", label: "教学工作台", phase: "实例 · 课堂 · 审核", items: teacherNav.filter(item => item.id === "runs") },
  { id: "pre", label: "内容中心", phase: "案例 · 题目 · 资源", items: teacherNav.filter(item => item.id === "cases") },
  { id: "during", label: "教学分析", phase: "能力 · 趋势", items: teacherNav.filter(item => item.id === "capabilities") },
];

export const pathStages = [
  { num: "01", phase: "课前", title: "任务接单", detail: "确认岗位、成果和评价标准", status: "done", time: "5 分钟" },
  { num: "02", phase: "课前", title: "任务准备", detail: "查看图谱、分配业主/监理/承包人/仲裁者角色", status: "done", time: "5 分钟" },
  { num: "03", phase: "课前", title: "先学先测", detail: "学习工期费用方法并完成能力诊断", status: "done", time: "20 分钟" },
  { num: "04", phase: "课中", title: "任务分析", detail: "明确 7 项事件、证据缺口与程序节点", status: "active", time: "进行中" },
  { num: "05", phase: "课中", title: "知识准备", detail: "解决共同延误、可索赔费用与计算口径", status: "next", time: "20 分钟" },
  { num: "06", phase: "课中", title: "课前判断", detail: "完成索赔资格与程序热身判断", status: "locked", time: "10 分钟" },
  { num: "07", phase: "课中", title: "事件复核", detail: "逐项判断可索赔性与工期费用计算", status: "locked", time: "20 分钟" },
  { num: "08", phase: "课中", title: "索赔申请", detail: "形成完整的索赔申请书", status: "locked", time: "15 分钟" },
  { num: "09", phase: "课中", title: "职业反思", detail: "撰写职业素质与大国建造反思", status: "locked", time: "10 分钟" },
  { num: "10", phase: "课中", title: "多元评价", detail: "四方质询、教师评价、当堂修订", status: "locked", time: "26 分钟" },
  { num: "11", phase: "课中", title: "提交审核", detail: "提交索赔工单，等待教师量规审核", status: "locked", time: "5 分钟" },
  { num: "12", phase: "课后", title: "后测拓展", detail: "完成后测、优化稿与大国建造反思", status: "locked", time: "40 分钟" },
];

export const activeCase = {
  code: "CASE-04",
  project: "北岸会展中心二期工程",
  disputeTitle: "钢材调价争议",
  contract: "钢结构专业分包合同",
  contractAmount: "2,860 万元",
  claimAmount: "146 万元",
  role: "发包方合约专员",
  deadline: "7 月 30 日 16:00",
  status: "待形成审查意见",
  background: "北岸会展中心二期工程采用固定总价模式实施钢结构专业分包。施工阶段钢材综合价格较投标基准期上涨约18%，承包人提交146万元调价申请。双方对异常市场波动是否成立、承包人是否及时锁价以及索赔计算口径存在争议。",
  hotTopic: "大宗材料价格异常波动与固定总价风险分配",
  learningObjectives: ["识别合同风险边界", "核验价格与采购证据", "形成可复核研判", "回应相对方质询"],
  parties: [
    { role: "发包人", name: "北岸会展中心建设指挥部", stance: "主张固定总价不予调整" },
    { role: "承包人", name: "东澜建设集团", stance: "申请补偿钢材异常涨价" },
    { role: "监理人", name: "中衡工程咨询", stance: "认为现有证据不足" },
  ],
  events: [
    { date: "05.18", title: "合同签订", detail: "固定总价，专用条款 11.1 保留异常波动协商口径" },
    { date: "07.08", title: "采购报价", detail: "钢材综合采购价较投标基准上涨 18%" },
    { date: "07.20", title: "索赔申报", detail: "承包人提交 146 万元调价申请及计算书" },
    { date: "07.28", title: "限时研判", detail: "项目经理要求两日内形成书面审查意见" },
  ],
  evidence: [
    { code: "E01", name: "专用合同条款 11.1", source: "合同文件", purpose: "确认异常波动例外与协商边界", status: "已核验" },
    { code: "E02", name: "省造价信息钢材指数", source: "官方信息价", purpose: "证明基准期与施工期价格变化", status: "已核验" },
    { code: "E03", name: "承包人调价计算书", source: "索赔附件", purpose: "复核数量、期间与计算公式", status: "待复核" },
    { code: "E04", name: "采购询价与锁价记录", source: "承包人留档", purpose: "判断是否履行合理采购与减损义务", status: "缺失" },
  ],
  tasks: ["复核异常波动是否满足合同适用条件", "核验索赔数量、价格期间与计算公式", "形成审查意见并准备回应承包人质询"],
  sourceNotes: ["省级工程造价信息钢材指数", "建设工程施工合同风险分配规则", "采购询价与锁价行为记录"],
  deliverable: {
    name: "工程价款调整审查意见",
    format: "一页研判单 + 3 分钟汇报",
    criteria: ["事实准确", "条款适用", "计算可复核", "反方可回应"],
  },
};
