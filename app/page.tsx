"use client";

import { useEffect, useState } from "react";

import { TeacherScope } from "./teacher-context";
import { PrimaryNavigation, SidebarNav } from "./components/primary-navigation";
import { AppHeader } from "./components/app-header";
import { LoginScreen } from "./components/login-screen";
import { SettingsPanel } from "./components/settings-panel";
import { defaultView, permittedView, studentInternalViews, studentNav, teacherNav, viewRoutes } from "./navigation";
import { Awakening } from "./student-views/awakening";
import { CaseHub } from "./student-views/case-hub";
import { Diagnosis } from "./student-views/diagnosis";
import { LearningPath } from "./student-views/learning-path";
import { Overview } from "./student-views/overview";
import { TaskHub } from "./student-views/task-hub";
import { Profile } from "./student-views/profile";
import { StudentResourcesPage } from "./student-views/resources";
import { Tutor } from "./student-views/tutor";
import { Bidding } from "./student-views/bidding";
import { WrongBook } from "./student-views/wrong-book";
import { TeacherCapabilityCenter } from "./teacher-views/capability-center";
import { TeacherClassroom } from "./teacher-views/classroom";
import { TeacherDiagnostics } from "./teacher-views/diagnostics";
import { TeacherQuestionBank } from "./teacher-views/question-bank";
import { TeacherResourceCenter } from "./teacher-views/resource-center";
import { TeacherTeachingWorkbench } from "./teacher-views/teaching-workbench";
import { TeacherCases } from "./teacher-views/teacher-cases";
import { TeacherWorkOrderModules } from "./teacher-views/work-order-modules";
import { TeacherStudentManagement } from "./teacher-views/student-management";
import { TeacherAccountAdmin } from "./teacher-views/account-admin";
import { TeacherUtility } from "./teacher-views/utility";
import { TeacherWorkOrderPage } from "./teacher-views/work-order";
import type { AuthUser, Role, StudentView, TeacherView, View } from "./types";

export default function Home() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [selectedTeacherClass, setSelectedTeacherClass] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [view, setView] = useState<View>("overview");
  const [biddingTaskId, setBiddingTaskId] = useState("");
  const [toast, setToast] = useState("");
  const [showGuide, setShowGuide] = useState(false);
  const notify = (text: string) => { setToast(text); window.setTimeout(() => setToast(""), 2600); };
  const navigate = (nextView: View, mode: "push" | "replace" = "push") => {
    setView(nextView);
    const route = viewRoutes[nextView];
    if (window.location.pathname !== route) window.history[mode === "push" ? "pushState" : "replaceState"]({}, "", route);
  };
  const openBiddingTask = (taskId: string) => { setBiddingTaskId(taskId); navigate("bidding"); };
  useEffect(() => {
    const token = window.sessionStorage.getItem("qisi_session");
    if (!token) {
      if (window.location.pathname !== "/login") window.history.replaceState({}, "", "/login");
      Promise.resolve().then(() => setAuthReady(true));
      return;
    }
    fetch("/api/auth/me", { headers: { Authorization: `Bearer ${token}` } })
      .then(async response => { if (!response.ok) throw new Error(); return response.json(); })
      .then(data => {
        const nextView = permittedView(window.location.pathname, data.user.role);
        setUser(data.user); setView(nextView);
        if (data.user.role === "teacher") setSelectedTeacherClass(data.user.managedClasses?.[0] || data.user.className || "");
        if (window.location.pathname !== viewRoutes[nextView]) window.history.replaceState({}, "", viewRoutes[nextView]);
      })
      .catch(() => {
        window.sessionStorage.removeItem("qisi_session");
        if (window.location.pathname !== "/login") window.history.replaceState({}, "", "/login");
      })
      .finally(() => setAuthReady(true));
  }, []);
  useEffect(() => {
    const handleHistory = () => {
      if (!user) {
        if (window.location.pathname !== "/login") window.history.replaceState({}, "", "/login");
        return;
      }
      const nextView = permittedView(window.location.pathname, user.role);
      setView(nextView);
      if (window.location.pathname !== viewRoutes[nextView]) window.history.replaceState({}, "", viewRoutes[nextView]);
    };
    window.addEventListener("popstate", handleHistory);
    return () => window.removeEventListener("popstate", handleHistory);
  }, [user]);
  useEffect(() => {
    const label = [...studentNav, ...teacherNav].find(item => item.id === view)?.label;
    if (user && label) document.title = `${label}｜智多星伴学`;
  }, [user, view]);
  const applyAuth = (token: string, authUser: AuthUser) => {
    window.sessionStorage.setItem("qisi_session", token);
    setUser(authUser); navigate(defaultView(authUser.role));
    if (authUser.role === "teacher") setSelectedTeacherClass(authUser.managedClasses?.[0] || authUser.className || "");
  };
  const login = async (username: string, password: string) => {
    setLoggingIn(true); setLoginError("");
    try {
      const response = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "登录失败，请重试");
      applyAuth(data.token, data.user);
    } catch (error) { setLoginError(error instanceof Error ? error.message : "登录失败，请重试"); }
    finally { setLoggingIn(false); }
  };
  const logout = () => {
    const token = window.sessionStorage.getItem("qisi_session");
    if (token) void fetch("/api/auth/logout", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    window.sessionStorage.removeItem("qisi_session"); setUser(null); setView("overview");
    if (window.location.pathname !== "/login") window.history.pushState({}, "", "/login");
  };
  const refreshUser = async () => {
    const token = window.sessionStorage.getItem("qisi_session");
    if (!token) return;
    try {
      const response = await fetch("/api/auth/me", { headers: { Authorization: `Bearer ${token}` } });
      if (response.ok) { const data = await response.json(); setUser(data.user); }
    } catch {}
  };
  if (!authReady) return <main className="auth-loading"><div className="brand-mark"><i /><i /><i /></div><span>正在连接伴学空间…</span></main>;
  if (!user) return <LoginScreen onLogin={login} loading={loggingIn} error={loginError} />;
  const role = user.role;
  return (
    <TeacherScope user={user} selectedClass={selectedTeacherClass} setSelectedClass={setSelectedTeacherClass}>
    <main className={`app-shell learning-shell role-${role}`}>
      {/* 顶部横贯导航：logo + 一级目录 + 工具（一级目录在顶部） */}
      <PrimaryNavigation role={role} view={view} go={navigate} onHelp={()=>setShowGuide(true)} user={user} onLogout={logout} activeClassName={role === "teacher" ? selectedTeacherClass : undefined} />
      {/* 学生端工单内部流程视图隐藏左侧菜单、内容区全宽；左侧长条显示当前一级下的二级目录 */}
      {!(role === "student" && studentInternalViews.includes(view as StudentView)) && <SidebarNav role={role} view={view} go={navigate} user={user} />}
      <section className={`workspace${role === "student" && studentInternalViews.includes(view as StudentView) ? " workspace-full" : ""}`}>
        {role === "student" && <AppHeader user={user} />}
        <div className={`content${role === "student" && view === "awakening" ? " content-awakening" : ""}`}>
          {role === "student" && view === "taskhub" && <TaskHub go={next => navigate(next)} user={user} openBiddingTask={openBiddingTask} />}
          {role === "student" && view === "overview" && <Overview go={next => navigate(next)} user={user} />}
          {role === "student" && view === "casehub" && <CaseHub go={next => navigate(next)} />}
          {role === "student" && view === "awakening" && <Awakening notify={notify} go={next => navigate(next)} />}
          {role === "student" && view === "diagnosis" && <Diagnosis notify={notify} />}
          {role === "student" && view === "kit" && <StudentResourcesPage />}
          {role === "student" && view === "path" && <LearningPath notify={notify} go={next => navigate(next)} />}
          {role === "student" && view === "tutor" && <Tutor notify={notify} />}
          {role === "student" && view === "bidding" && <Bidding notify={notify} initialTaskId={biddingTaskId} onInitialTaskConsumed={() => setBiddingTaskId("")} go={next => navigate(next)} />}
          {role === "student" && view === "wrong" && <WrongBook notify={notify} go={next => navigate(next)} />}
          {role === "student" && view === "profile" && <Profile notify={notify} />}
          {role === "student" && view === "settings" && <SettingsPanel user={user} onUpdated={refreshUser} notify={notify} />}
          {role === "teacher" && view === "runs" && (
            <TeacherTeachingWorkbench
              notify={notify}
              user={user}
              selectedClass={selectedTeacherClass}
              setSelectedClass={setSelectedTeacherClass}
              go={next => navigate(next)}
            />
          )}
          {role === "teacher" && view === "classroom" && <TeacherClassroom notify={notify} user={user} go={next => navigate(next)} selectedClass={selectedTeacherClass} setSelectedClass={setSelectedTeacherClass} />}
          {role === "teacher" && view === "workorders" && <TeacherWorkOrderPage notify={notify} go={next => navigate(next)} user={user} selectedClass={selectedTeacherClass} setSelectedClass={setSelectedTeacherClass} />}
          {role === "teacher" && view === "capabilities" && <TeacherCapabilityCenter notify={notify} user={user} selectedClass={selectedTeacherClass} setSelectedClass={setSelectedTeacherClass} go={navigate} />}
          {role === "teacher" && view === "cases" && <TeacherCases notify={notify} />}
          {role === "teacher" && view === "questions" && <TeacherQuestionBank notify={notify} />}
          {role === "teacher" && view === "diagnostics" && <TeacherDiagnostics notify={notify} />}
          {role === "teacher" && view === "resources" && <TeacherResourceCenter notify={notify} user={user} />}
          {role === "teacher" && view === "workordermodules" && <TeacherWorkOrderModules notify={notify} go={navigate} />}
          {role === "teacher" && view === "studentmanagement" && <TeacherStudentManagement notify={notify} />}
          {role === "teacher" && view === "accountadmin" && (user.isSuper ? <TeacherAccountAdmin notify={notify} user={user} /> : <main className="teacher-denied"><h2>该账号没有总管理权限</h2><p>账号与班级管理仅对总管理教师开放。</p></main>)}
          {role === "teacher" && view === "alerts" && <TeacherUtility view={view as TeacherView} notify={notify} />}
          {role === "teacher" && view === "settings" && <SettingsPanel user={user} onUpdated={refreshUser} notify={notify} />}
        </div>
      </section>
      {toast && <div className="toast"><span>✓</span>{toast}</div>}
      {showGuide && <div className="usage-guide" role="dialog" aria-modal="true" aria-label="使用帮助"><article><button onClick={() => setShowGuide(false)} aria-label="关闭使用帮助">×</button><span className="section-kicker">HOW TO USE · {role === "student" ? "学生端" : "教师端"}</span><h2>{role === "student" ? "沿着课前、课中和成长记录完成本轮学习" : "围绕一个教学实例，完成一轮教学"}</h2>{role === "student" ? <ol><li><b>课前</b><span>确认任务、完成快速诊断并查看个人准备资源。</span></li><li><b>课中</b><span>沿任务路线形成岗位成果，需要时向 AI 询问当前案例问题。</span></li><li><b>课后</b><span>查看教师评价、回顾本轮过程并更新成长画像。</span></li></ol> : <ol><li><b>实例与发布</b><span>选择班级、教学活动和案例，确认课前包后发布。</span></li><li><b>课堂运行</b><span>在四关看板中查看进度，并处理卡关和证据风险。</span></li><li><b>成果与分析</b><span>统一完成岗位量规评价，再用能力结果调整下一轮教学。</span></li></ol>}<footer><span>课堂和能力数据来自当前教学实例的真实学习记录。</span><button className="primary-button" onClick={() => setShowGuide(false)}>我知道了</button></footer></article></div>}
    </main>
    </TeacherScope>
  );
}
