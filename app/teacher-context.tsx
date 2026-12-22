"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { AuthUser } from "./types";

type TeachingClass = { id: number; name: string; schoolYear: string };
type Run = { id: number; code: string; status: string; caseTitle: string; versionNo: number; plannedStartAt?: string | null; deadlineAt?: string | null };
type Scope = { userId: number; classId: number; className: string; runId: number | null; status: string };
type ContextValue = { classes: TeachingClass[]; runs: Run[]; scope: Scope; chooseClass: (id: string) => void; chooseRun: (id: string) => void; selectCreatedRun: (classId: number, runId: number) => void };
const Context = createContext<ContextValue | null>(null);
let activeScope: Scope | null = null;
let scopePending = false;
type Selection = { classId: number | null; className: string; runId: number | null };
function positiveId(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}
export function restoreTeacherSelection(saved: unknown, allowed: string[], fallback: string): Selection {
  const value = saved && typeof saved === "object" ? saved as Partial<Selection> : {};
  const classId = positiveId(value.classId);
  const className = typeof value.className === "string" && allowed.includes(value.className) ? value.className : fallback;
  return { classId, className, runId: classId || className === value.className ? positiveId(value.runId) : null };
}
export function teacherSelectionParams(selection: Selection) {
  const params = new URLSearchParams();
  if (selection.classId) params.set("classId", String(selection.classId));
  else if (selection.className) params.set("class", selection.className);
  if (selection.runId) params.set("runId", String(selection.runId));
  return params;
}
export function useTeacherContext() { return useContext(Context); }

export function teacherReadUrl(path: string, scope = activeScope) {
  if (!scope || !path.startsWith("/api/teacher/")) return path;
  const url = new URL(path, "http://localhost");
  url.searchParams.set("classId", String(scope.classId));
  url.searchParams.set("class", scope.className);
  if (scope.runId) url.searchParams.set("runId", String(scope.runId));
  else url.searchParams.delete("runId");
  return `${url.pathname}${url.search}`;
}

export function teacherFetch(input: string, init: RequestInit = {}) {
  if (scopePending && input.startsWith("/api/teacher/")) return Promise.reject(new Error("正在切换教学范围，请加载完成后再操作"));
  const read = !init.method || init.method.toUpperCase() === "GET";
  const crossRunAsset = /^\/api\/teacher\/(questions|cases|bidding)(\/|$)/.test(input)
    || (/^\/api\/teacher\/resources(\/|$)/.test(input) && !/\/push$/.test(input));
  const classOrStudentMgmt = /^\/api\/teacher\/(students|classes|admin)(\/|$)/.test(input);
  if (!read && input.startsWith("/api/teacher/") && activeScope && ["archived", "cancelled", "completed", "paused"].includes(activeScope.status)
      && input !== "/api/teacher/teaching-runs" && !classOrStudentMgmt && !/\/actions\/(archive|resume)$/.test(input) && !crossRunAsset) {
    return Promise.reject(new Error("当前轮次仅供查看，请切换到进行中的轮次后操作"));
  }
  const newRun = !read && input === "/api/teacher/teaching-runs";
  // 账号管理类接口（学生/班级/总管理）是全局权限，不跟随顶部班级/轮次作用域：
  // 注入 scope 会覆盖视图自带的 ?class= 筛选，并把"全部班级"静默改写为当前作用域班级
  const skipScope = classOrStudentMgmt;
  return fetch(newRun || skipScope ? input : teacherReadUrl(input), init);
}

export function TeacherScope({ user, selectedClass, setSelectedClass, children }: {
  user: AuthUser; selectedClass: string; setSelectedClass: (name: string) => void; children: ReactNode;
}) {
  if (user.role !== "teacher") return children;
  return <TeacherScopeBody key={user.id} user={user} selectedClass={selectedClass} setSelectedClass={setSelectedClass}>{children}</TeacherScopeBody>;
}

function TeacherScopeBody({ user, selectedClass, setSelectedClass, children }: {
  user: AuthUser; selectedClass: string; setSelectedClass: (name: string) => void; children: ReactNode;
}) {
  const storageKey = `qisi_teacher_scope_${user.id}`;
  const [selection, setSelection] = useState<Selection | null>(null);
  const [context, setContext] = useState<{ classes: TeachingClass[]; runs: Run[]; scope: Scope } | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const generation = useRef(0);
  const invalidate = () => { generation.current += 1; activeScope = null; scopePending = true; setContext(null); setError(""); };
  const changeSelection = (next: Selection) => { invalidate(); setSelection(next); setSelectedClass(next.className); setRevision(value => value + 1); };
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      let saved = null;
      try { saved = JSON.parse(sessionStorage.getItem(storageKey) || "null"); } catch { /* Ignore invalid local preference. */ }
      const allowed = user.managedClasses?.length ? user.managedClasses : [user.className];
      const restored = restoreTeacherSelection(saved, allowed, selectedClass);
      setSelectedClass(restored.className);
      changeSelection(restored);
    });
    return () => { cancelled = true; generation.current += 1; activeScope = null; scopePending = false; };
  }, [storageKey]);
  useEffect(() => {
    if (selection && selectedClass !== selection.className) {
      queueMicrotask(() => changeSelection({ classId: null, className: selectedClass, runId: null }));
    }
  }, [selectedClass, selection]);
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1);
    window.addEventListener("qisi:progress-updated", refresh);
    return () => window.removeEventListener("qisi:progress-updated", refresh);
  }, []);
  const selectionQuery = selection ? teacherSelectionParams(selection).toString() : null;
  useEffect(() => {
    if (!selection || (!selection.classId && !selection.className)) return;
    const controller = new AbortController();
    const requestGeneration = generation.current;

    fetch(`/api/teacher/teaching-runs?${selectionQuery}`, { signal: controller.signal, headers: { Authorization: `Bearer ${sessionStorage.getItem("qisi_session") || ""}` } })
      .then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.message); return data; })
      .then(data => {
        if (controller.signal.aborted || requestGeneration !== generation.current) return;
        setError("");
        const scope: Scope = { userId: Number(user.id), classId: data.selectedClass.id, className: data.selectedClass.name,
          runId: data.currentRun?.id || null, status: data.currentRun?.status || "empty" };
        activeScope = scope;
        scopePending = false;
        try { sessionStorage.setItem(storageKey, JSON.stringify({ classId: scope.classId, className: scope.className, runId: scope.runId })); } catch { /* Storage can be disabled. */ }
        // The ID is authoritative, including after a class rename.
        if (selection.className !== scope.className) setSelection({ ...selection, className: scope.className });
        setSelectedClass(scope.className);
        setContext({ classes: data.classes, runs: data.runs || [], scope });
      }).catch(cause => { if (!controller.signal.aborted && requestGeneration === generation.current) { activeScope = null; scopePending = true; setError(cause.message || "教学上下文加载失败"); } });
    return () => controller.abort();
  }, [selectionQuery, revision, storageKey, user.id]);
  const ready = context && context.scope.className === selectedClass && context.scope.className === selection?.className
    && (!selection.classId || context.scope.classId === selection.classId)
    && (!selection.runId || context.scope.runId === selection.runId);
  if (!selection) return <main className="auth-loading">正在恢复教学范围…</main>;
  if (!selection.classId && !selection.className) return <main className="auth-loading">管理员尚未分配负责班级。<button onClick={() => window.location.reload()}>重新检查</button></main>;
  if (error) return <main className="auth-loading"><p>{error}</p><button onClick={() => changeSelection({ ...selection, runId: null })}>返回本班当前轮次</button><button onClick={() => changeSelection({ classId: null, className: user.managedClasses?.[0] || user.className, runId: null })}>重新选择可用班级</button></main>;
  if (!ready) return <main className="auth-loading">正在同步班级与教学轮次…</main>;
  const chooseClass = (id: string) => {
    const target = context.classes.find(item => item.id === Number(id));
    if (!target) return;
    changeSelection({ classId: target.id, className: target.name, runId: null });
    setSelectedClass(target.name);
  };
  const chooseRun = (id: string) => changeSelection({ classId: context.scope.classId, className: context.scope.className, runId: id ? Number(id) : null });
  const contextGeneration = generation.current;
  const selectCreatedRun = (classId: number, runId: number) => {
    if (generation.current !== contextGeneration || !positiveId(runId)) return;
    // 支持跨班创建：备课发布可选择名下任意班级，创建成功后作用域切换到目标班级
    const target = context.classes.find(item => item.id === classId);
    if (!target) return;
    changeSelection({ classId, className: target.name, runId });
  };
  return <Context.Provider value={{ ...context, chooseClass, chooseRun, selectCreatedRun }}><div key={`${context.scope.classId}:${context.scope.runId}`}>{children}</div></Context.Provider>;
}

export function TeacherContextBar() {
  const ctx = useContext(Context);
  if (!ctx) return null;
  return <section className="teacher-context-bar" aria-label="当前教学范围" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 22, padding: "15px 28px", borderBottom: "1px solid #dbe4eb", background: "#fff" }}>
    <label>班级 <select value={ctx.scope.classId} onChange={e => ctx.chooseClass(e.target.value)}>{ctx.classes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <label>教学轮次 <select value={ctx.scope.runId || ""} onChange={e => ctx.chooseRun(e.target.value)}><option value="">本班当前轮次</option>{ctx.runs.map(item => <option key={item.id} value={item.id}>{item.caseTitle} · 第 {item.versionNo} 轮{item.status === "archived" ? " · 已归档" : item.status === "completed" ? " · 已结束" : item.status === "cancelled" ? " · 已取消" : ""}</option>)}</select></label>
    {["archived", "cancelled", "completed", "paused"].includes(ctx.scope.status) && <span>历史或暂停轮次 · 仅供查看</span>}
  </section>;
}
