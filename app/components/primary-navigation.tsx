"use client";

import { primarySpaceFor, primarySpaces, studentInternalViews, studentSpaceFor, studentSpaces } from "../navigation";
import { useTeacherContext } from "../teacher-context";
import type { AuthUser, Role, StudentView, TeacherView, View } from "../types";

type TeacherSpaceId = "runs" | "cases" | "studentmanagement";

export const teacherSectionGroups: Array<{ space: TeacherSpaceId; label: string; items: Array<{ id: TeacherView; icon: string; label: string }> }> = [
  { space: "runs", label: "本轮教学", items: [{ id: "runs", icon: "◇", label: "备课与发布" }, { id: "classroom", icon: "▦", label: "课堂运行" }, { id: "workorders", icon: "✓", label: "成果审核" }] },
  { space: "runs", label: "学情分析", items: [{ id: "workordermodules", icon: "▣", label: "工单学情" }, { id: "capabilities", icon: "◎", label: "能力记录" }, { id: "alerts", icon: "!", label: "学情干预" }] },
  { space: "cases", label: "教学内容", items: [{ id: "cases", icon: "◆", label: "案例库" }, { id: "questions", icon: "▤", label: "题库" }, { id: "resources", icon: "↑", label: "资源库" }] },
  { space: "studentmanagement", label: "账号管理", items: [{ id: "studentmanagement", icon: "◉", label: "学生名录" }, { id: "accountadmin", icon: "♛", label: "账号与班级" }] },
];

export function PrimaryNavigation({ role, view, go, onHelp, user, onLogout }: { role: Role; view: View; go: (view: View) => void; onHelp: () => void; user?: AuthUser; onLogout?: () => void; activeClassName?: string }) {
  const teacherActive = role === "teacher" ? primarySpaceFor(role, view) : null;
  const studentActive = role === "student" ? studentSpaceFor(view) : null;
  const teachingContext = useTeacherContext();
  return <header className="space-header">
    <button className="space-brand" onClick={() => go(role === "teacher" ? "runs" : "taskhub")} aria-label="智多星首页"><span className="brand-mark"><i /><i /><i /></span><span><strong>智多星</strong><small>{role === "teacher" ? "教学空间" : "学习空间"}</small></span></button>
    <nav className="space-navigation" aria-label={role === "teacher" ? "教师主导航" : "学生主导航"}>
      {role === "teacher"
        ? primarySpaces.teacher.map(item => <button key={item.id} aria-current={teacherActive === item.id ? "page" : undefined} onClick={() => go(item.id)}><i aria-hidden="true">{item.icon}</i><span>{item.label}</span></button>)
        : studentSpaces.map(space => <button key={space.id} aria-current={studentActive === space.id ? "page" : undefined} onClick={() => go(space.items[0].id)}><i aria-hidden="true">{space.icon}</i><span>{space.label}</span></button>)}
    </nav>
    {role === "teacher" && teachingContext && <div className="space-scope">
      <select title="切换班级" value={teachingContext.scope.classId} onChange={e => teachingContext.chooseClass(e.target.value)}>{teachingContext.classes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      <select title="切换教学轮次" value={teachingContext.scope.runId || ""} onChange={e => teachingContext.chooseRun(e.target.value)}><option value="">本班当前轮次</option>{teachingContext.runs.map(item => <option key={item.id} value={item.id}>第 {item.versionNo} 轮{item.status === "archived" ? " · 归档" : item.status === "completed" ? " · 已结束" : item.status === "cancelled" ? " · 已取消" : ""}</option>)}</select>
    </div>}
    <div className="space-tools"><button onClick={onHelp}>帮助</button><button className="space-user" aria-current={view === "settings" ? "page" : undefined} onClick={() => go("settings")}><i aria-hidden="true">{user?.realName.slice(0, 1) || "我"}</i><span>{user?.realName || "个人设置"}</span></button>{onLogout && <button className="space-logout" onClick={onLogout}>退出</button>}</div>
  </header>;
}

export function LearningTools({ view, go }: { view: View; go: (view: View) => void }) {
  // 招投标工单（bidding）由任务工单页直达，其课前/课中/课后在 bidding 视图内部闭环，不重复显示索赔学习路径导航
  if (["profile", "settings", "bidding"].includes(view)) return null;
  const groups: Array<{ number: string; label: string; items: Array<{ id: View; label: string }> }> = [
    { number: "01", label: "课前", items: [{ id: "casehub", label: "案例任务" }, { id: "awakening", label: "任务确认" }, { id: "diagnosis", label: "快速诊断" }, { id: "kit", label: "学习支持" }] },
    { number: "02", label: "课中", items: [{ id: "path", label: "任务路线" }, { id: "tutor", label: "AI 帮助" }] },
    { number: "03", label: "课后", items: [{ id: "wrong", label: "课后检测" }] },
  ];
  return <nav className="learning-tools student-learning-tools" aria-label="本轮学习导航">
    <button className="student-learning-home" aria-current={view === "taskhub" || view === "overview" ? "page" : undefined} onClick={() => go("taskhub")}><i aria-hidden="true">⌂</i><span>学习首页</span></button>
    <div className="student-phase-navigation">{groups.map(group => {
      const isCurrent = group.items.some(item => item.id === view);
      return <section aria-label={`${group.label}学习阶段`} className={`student-phase-group${isCurrent ? " current" : ""}`} key={group.label}>
        <header><i aria-hidden="true">{group.number}</i><span>{group.label}</span></header>
        <div className="student-phase-actions">{group.items.map(item => <button key={item.id} aria-current={view === item.id ? "page" : undefined} onClick={() => go(item.id)}>{item.label}</button>)}</div>
      </section>;
    })}</div>
  </nav>;
}

export function TeacherSectionNavigation({ view, go }: { view: View; go: (view: View) => void }) {
  // 顶部标签导航：功能标签 + 班级/轮次选择器合并为一行
  const teachingContext = useTeacherContext();
  const activeSpace = primarySpaceFor("teacher", view);
  const groups = activeSpace ? teacherSectionGroups.filter(group => group.space === activeSpace) : teacherSectionGroups;
  const allItems = groups.flatMap(group => group.items);
  return <nav className="teacher-section-nav" aria-label="教师功能导航">
    <div className="teacher-section-nav__tabs">
      {allItems.map(item => <button key={item.id} type="button" aria-current={view === item.id ? "page" : undefined} onClick={() => go(item.id)}><i aria-hidden="true">{item.icon}</i><span>{item.label}</span></button>)}
    </div>
    {teachingContext && <div className="teacher-section-nav__context">
      <label>班级 <select value={teachingContext.scope.classId} onChange={e => teachingContext.chooseClass(e.target.value)}>{teachingContext.classes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>教学轮次 <select value={teachingContext.scope.runId || ""} onChange={e => teachingContext.chooseRun(e.target.value)}><option value="">本班当前轮次</option>{teachingContext.runs.map(item => <option key={item.id} value={item.id}>{item.caseTitle} · 第 {item.versionNo} 轮{item.status === "archived" ? " · 已归档" : item.status === "completed" ? " · 已结束" : item.status === "cancelled" ? " · 已取消" : ""}</option>)}</select></label>
      {["archived", "cancelled", "completed", "paused"].includes(teachingContext.scope.status) && <span className="teacher-section-nav__history">历史或暂停轮次 · 仅供查看</span>}
    </div>}
  </nav>;
}

// 左侧菜单栏：二级目录（学生端学习阶段分组 / 教师端当前板块功能分组）。
// 复用项目预置的 .sidebar 深色侧边栏样式（桌面左侧固定 260px / 移动端折叠为底部导航），
// 替代原先位于顶部的第二行标签导航（LearningTools / TeacherSectionNavigation）。
export function SidebarNav({ role, view, go, user }: { role: Role; view: View; go: (view: View) => void; user?: AuthUser }) {
  if (role === "student") {
    // 工单内部流程视图（学习路径/招投标实训等）全宽专注，不显示侧边栏
    if (studentInternalViews.includes(view as StudentView)) return null;
    // 左侧长条只显示当前顶部一级目录下的二级目录（一级在顶部、二级在左侧）
    const space = studentSpaces.find(item => item.id === studentSpaceFor(view));
    if (!space) return null;
    return <aside className="sidebar" aria-label={`${space.label}导航`}>
      <nav className="student-nav-groups">
        <div className="nav-group-items sidebar-flat-items">
          {space.items.map(item => <button key={item.id} type="button" title={item.label} className={view === item.id ? "active" : ""} aria-current={view === item.id ? "page" : undefined} onClick={() => go(item.id)}><span>{item.icon}</span>{item.label}<i /></button>)}
        </div>
      </nav>
    </aside>;
  }
  const activeSpace = primarySpaceFor("teacher", view);
  // 非超管教师隐藏"账号与班级"（总管理入口），仅保留学生名录
  const groups = teacherSectionGroups
    .filter(group => group.space === activeSpace)
    .map(group => user?.isSuper ? group : { ...group, items: group.items.filter(item => item.id !== "accountadmin") })
    .filter(group => group.items.length > 0);
  return <aside className="sidebar" aria-label="教师功能导航">
    <nav className="student-nav-groups">
      {groups.map(group => <section key={group.label} className="open">
        <div className="nav-group-toggle" aria-hidden="true"><span>{group.label}</span></div>
        <div className="nav-group-items">
          {group.items.map(item => <button key={item.id} type="button" title={item.label} className={view === item.id ? "active" : ""} aria-current={view === item.id ? "page" : undefined} onClick={() => go(item.id)}><span>{item.icon}</span>{item.label}<i /></button>)}
        </div>
      </section>)}
    </nav>
  </aside>;
}
