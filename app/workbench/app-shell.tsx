"use client";

/**
 * 全局 AppShell（§8、§17）
 * - 桌面端 252px 左侧导航 + 64px 顶部上下文栏 + 主工作区
 * - 移动端导航折叠为抽屉（§14.2），Escape 关闭，遮罩点击关闭
 * - 学生端上下文唯一事实源：GET /api/student/session-context（§5.1）
 * - 未认证访问时不渲染业务数据，直接跳转登录页（§9.1）
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { apiGet, getToken } from "./api";
import type { AuthUser, Role, SessionContext } from "./types";
import { DeadlineStatus, SkeletonCard } from "./components";

/* ---------- 导航配置（§7 信息架构） ---------- */
type NavItem = { route: string; icon: string; label: string };
type NavGroup = { id: string; label: string; items: NavItem[] };

export const STUDENT_NAV: NavGroup[] = [
  { id: "home", label: "学习首页", items: [{ route: "/student/overview", icon: "⌂", label: "学习总览" }] },
  {
    id: "pre", label: "课前 · 案例与诊断",
    items: [
      { route: "/student/cases", icon: "◆", label: "案例任务" },
      { route: "/student/awakening", icon: "◎", label: "课前智唤醒" },
      { route: "/student/diagnosis", icon: "◇", label: "能力诊断" },
      { route: "/student/resources", icon: "▤", label: "分层资源" },
    ],
  },
  {
    id: "during", label: "课中 · 实施与质询",
    items: [
      { route: "/student/learning-path", icon: "↗", label: "任务路线" },
      { route: "/student/tutor", icon: "✦", label: "AI 智伴学" },
    ],
  },
  {
    id: "post", label: "课后 · 补救与成长",
    items: [
      { route: "/student/wrong-book", icon: "↺", label: "错题本" },
      { route: "/student/profile", icon: "◈", label: "成长画像" },
    ],
  },
];

export const TEACHER_NAV: NavGroup[] = [
  {
    id: "teach", label: "教学实施",
    items: [
      { route: "/teacher/classroom", icon: "▦", label: "课堂总览" },
      { route: "/teacher/work-orders", icon: "✓", label: "工单审核" },
      { route: "/teacher/capabilities", icon: "◉", label: "能力中心" },
      { route: "/teacher/alerts", icon: "⚠", label: "学情预警" },
      { route: "/teacher/groups", icon: "☷", label: "分层名单" },
    ],
  },
  {
    id: "prepare", label: "教学准备",
    items: [
      { route: "/teacher/cases", icon: "◆", label: "案例工坊" },
      { route: "/teacher/questions", icon: "?", label: "案例题库" },
      { route: "/teacher/diagnostics", icon: "◇", label: "诊断组卷" },
      { route: "/teacher/resources", icon: "▤", label: "资源中心" },
    ],
  },
];

/* ---------- 学生上下文（唯一事实源） ---------- */
type SessionState = {
  context: SessionContext | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
};

const SessionContextReact = createContext<SessionState>({
  context: null,
  loading: true,
  error: null,
  refresh: () => {},
});

export function useSessionContext(): SessionState {
  return useContext(SessionContextReact);
}

/* ---------- AppShell ---------- */
export function AppShell({
  role,
  activeRoute,
  children,
}: {
  role: Role;
  activeRoute: string;
  children: ReactNode;
}) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [session, setSession] = useState<SessionContext | null>(null);
  const [sessionLoading, setSessionLoading] = useState(role === "student");
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [sessionVersion, setSessionVersion] = useState(0);

  // 认证检查：未登录不渲染任何业务数据
  useEffect(() => {
    const controller = new AbortController();
    if (!getToken()) {
      window.location.assign("/login");
      return;
    }
    apiGet<{ user: AuthUser }>("/api/auth/me", controller.signal)
      .then((data) => setUser(data.user))
      .catch(() => {/* 401 已由请求层统一跳转 */})
      .finally(() => setAuthChecked(true));
    return () => controller.abort();
  }, []);

  // 学生端：拉取 session-context
  useEffect(() => {
    if (role !== "student" || !user) return;
    const controller = new AbortController();
    // 异步重置加载态，避免在 effect 体内同步 setState 造成级联渲染
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setSessionLoading(true);
        setSessionError(null);
      }
    });
    apiGet<SessionContext>("/api/student/session-context", controller.signal)
      .then((data) => setSession(data))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setSessionError(error instanceof Error ? error.message : "学习上下文加载失败");
      })
      .finally(() => setSessionLoading(false));
    return () => controller.abort();
  }, [role, user, sessionVersion]);

  const refresh = useCallback(() => setSessionVersion((v) => v + 1), []);

  // 移动端抽屉：Escape 关闭
  useEffect(() => {
    if (!navOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNavOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [navOpen]);

  if (!authChecked || !user) {
    return (
      <div className="wb">
        <div className="wb-content" style={{ paddingTop: 40 }}>
          <SkeletonCard lines={2} />
        </div>
      </div>
    );
  }

  const navGroups = role === "student" ? STUDENT_NAV : TEACHER_NAV;

  return (
    <div className="wb">
      <SessionContextReact.Provider value={{ context: session, loading: sessionLoading, error: sessionError, refresh }}>
        <div className="wb-shell">
          {navOpen ? (
            <button type="button" className="wb-drawer-mask" aria-label="关闭导航" onClick={() => setNavOpen(false)} />
          ) : null}

          <aside className={`wb-sidebar ${navOpen ? "wb-sidebar--open" : ""}`} aria-label="主导航">
            <div className="wb-sidebar__brand">
              <span className="wb-sidebar__seal" aria-hidden="true">智</span>
              <div>
                <strong>智多星伴学</strong>
                <small>工程合同能力取证工作台</small>
              </div>
            </div>
            <nav className="wb-nav">
              {navGroups.map((group) => (
                <section key={group.id}>
                  <div className="wb-nav__group-label">{group.label}</div>
                  {group.items.map((item) => (
                    <a
                      key={item.route}
                      href={item.route}
                      className="wb-nav__item"
                      aria-current={activeRoute === item.route ? "page" : undefined}
                      onClick={() => setNavOpen(false)}
                    >
                      <span className="wb-nav__icon" aria-hidden="true">{item.icon}</span>
                      {item.label}
                    </a>
                  ))}
                </section>
              ))}
            </nav>
            <div className="wb-sidebar__foot">
              {role === "student" ? "学生端 · 承包方索赔业务助理" : "教师端 · 教学能力闭环管理"}
            </div>
          </aside>

          <div className="wb-main">
            <header className="wb-contextbar">
              <button
                type="button"
                className="wb-icon-btn wb-menu-btn"
                aria-label="打开导航菜单"
                aria-expanded={navOpen}
                onClick={() => setNavOpen(true)}
              >
                ☰
              </button>
              {role === "student" ? (
                <div className="wb-contextbar__case">
                  <span className="wb-contextbar__case-label">当前案例</span>
                  <span className="wb-contextbar__case-name">
                    {session?.activeCase?.title ?? (sessionLoading ? "加载中…" : "尚未选择案例")}
                  </span>
                  {session?.activeWorkOrder ? (
                    <DeadlineStatus
                      status={session.activeWorkOrder.deadlineStatus}
                      deadlineAt={session.activeWorkOrder.deadlineAt}
                    />
                  ) : null}
                </div>
              ) : (
                <div className="wb-contextbar__case">
                  <span className="wb-contextbar__case-label">当前班级</span>
                  <span className="wb-contextbar__case-name">{user.className || "未选择班级"}</span>
                </div>
              )}
              <div className="wb-contextbar__spacer" />
              <button type="button" className="wb-icon-btn" aria-label="通知">♪</button>
              <div className="wb-contextbar__user">
                <span className="wb-contextbar__avatar" style={user.avatarColor ? { background: user.avatarColor } : undefined}>
                  {user.realName?.slice(0, 1) ?? "?"}
                </span>
                <span className="wb-contextbar__username">{user.realName}</span>
              </div>
            </header>

            <main className="wb-content">{children}</main>
          </div>
        </div>
      </SessionContextReact.Provider>
    </div>
  );
}
