"use client";

import { teacherFetch } from "./teacher-context";

import { useEffect, useRef, useState } from "react";

import { activeCase } from "./navigation";
import type {
  SessionContext, StudentCapabilityProfile, TeacherSnapshot, WorkOrderPayload,
} from "./types";

/**
 * SSE 流式读取工具：消费 text/event-stream 响应，delta 回调逐块推送增量文本，
 * 返回 done 事件携带的元数据。协议：data: {"delta":"..."} / data: {"done":true,...} / data: {"error":"..."}
 */
export async function readSseStream(
  response: Response,
  onDelta: (delta: string) => void,
): Promise<Record<string, unknown>> {
  if (!response.ok || !response.body) {
    const err = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(err?.message || "服务暂时不可用");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let donePayload: Record<string, unknown> = {};
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split("\n\n");
    buffer = events.pop() || "";
    for (const evt of events) {
      const dataLine = evt.split("\n").find((line) => line.startsWith("data:"));
      if (!dataLine) continue;
      let payload: { delta?: string; error?: string; done?: boolean } & Record<string, unknown>;
      try { payload = JSON.parse(dataLine.slice(5).trim()); } catch { continue; }
      if (payload.error) throw new Error(payload.error);
      if (payload.delta) onDelta(payload.delta);
      if (payload.done) donePayload = payload;
    }
  }
  return donePayload;
}

export function useSessionContext(enabled = true) {

  const [ctx, setCtx] = useState<SessionContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = async () => {
    if (!enabled) return;
    const token = window.sessionStorage.getItem("qisi_session");
    try {
      const response = await teacherFetch("/api/student/session-context", { headers: { Authorization: `Bearer ${token || ""}` } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "上下文加载失败");
      setCtx(data);
    } catch (e) { setError(e instanceof Error ? e.message : "上下文加载失败"); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load().finally(() => { if (active) setLoading(false); });
    const refresh = () => void load();
    window.addEventListener("qisi:progress-updated", refresh);
    return () => { active = false; window.removeEventListener("qisi:progress-updated", refresh); };
  }, [enabled]);
  return { ctx, loading, error, refresh: load };
}

export function useStudentBusinessCase() {
  const [caseInfo, setCaseInfo] = useState<typeof activeCase & { id?: number }>(activeCase);
  const [cases, setCases] = useState<Array<typeof activeCase & { id: number; selected?: boolean; recommendationReason?: string; targetLevel?: string }>>([]);
  const [caseLoading, setCaseLoading] = useState(true);
  const normalizeCase = (businessCase: typeof activeCase & { deadline: string; evidence: Array<{ status: string }>; learningObjectives?: string[] }) => {
    const statusNames: Record<string, string> = { verified: "已核验", review: "待复核", missing: "缺失" };
    return {
      ...businessCase,
      deadline: new Date(businessCase.deadline).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }),
      evidence: businessCase.evidence.map(item => ({ ...item, status: statusNames[item.status] || item.status })),
      deliverable: { ...businessCase.deliverable, criteria: (businessCase.learningObjectives || []).slice(0, 4) },
    } as typeof activeCase & { id: number; selected?: boolean; recommendationReason?: string; targetLevel?: string };
  };
  const load = async () => {
    const token = window.sessionStorage.getItem("qisi_session");
    const response = await teacherFetch("/api/student/cases", { headers: { Authorization: `Bearer ${token || ""}` } });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "推荐案例加载失败");
    const normalized = (result.cases || []).map(normalizeCase);
    setCases(normalized);
    const selected = normalized.find((item: { selected?: boolean }) => item.selected) || normalized[0];
    if (selected) setCaseInfo(selected);
  };
  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load().catch(() => {}).finally(() => { if (active) setCaseLoading(false); });
    return () => { active = false; };
  }, []);
  return { caseInfo, cases, caseLoading };
}

export function useStudentWorkOrder(notify: (text: string) => void) {
  const versionRef = useRef(0);
  const [data, setData] = useState<WorkOrderPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const request = async (path: string, body?: unknown) => {
    const token = window.sessionStorage.getItem("qisi_session");
    const response = await teacherFetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${token || ""}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) {
      const err = new Error(result.message || "任务工单服务暂时不可用") as Error & { status?: number };
      err.status = response.status;
      throw err;
    }
    return result;
  };
  const load = async () => {
    setLoading(true); setError("");
    try { const result = await request("/api/student/work-order"); versionRef.current = result.submission.lockVersion || 0; setData(result); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "任务工单加载失败"); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  // 静默同步最新 lockVersion（不触发 loading、不覆盖本地输入），用于 409 冲突后恢复可保存状态
  const syncVersion = async () => {
    try {
      const result = await request("/api/student/work-order");
      versionRef.current = result.submission?.lockVersion ?? versionRef.current;
    } catch { /* 同步失败则保持现状，下次保存再试 */ }
  };
  const save = async (section: string, body: unknown) => {
    setBusy(section);
    try {
      const result = await request("/api/student/work-order/save", { ...(body as object), section, lockVersion: versionRef.current });
      versionRef.current = result.submission?.lockVersion ?? versionRef.current;
      setData(current => current ? { ...current, submission: { ...current.submission, ...result.submission }, grading: result.grading } : current);
      window.dispatchEvent(new Event("qisi:progress-updated")); notify(result.message);
      return true;
    } catch (cause) {
      if ((cause as { status?: number }).status === 409) {
        await syncVersion();
        notify("工单已在其他页面更新，已同步最新版本，请点击重新保存（你的填写内容已保留）");
      } else {
        notify(cause instanceof Error ? cause.message : "工单保存失败");
      }
      return false;
    }
    finally { setBusy(""); }
  };
  const submit = async () => {
    setBusy("submit");
    try {
      const result = await request("/api/student/work-order/submit", { lockVersion: versionRef.current });
      versionRef.current = result.submission?.lockVersion ?? versionRef.current;
      setData(current => current ? { ...current, submission: { ...current.submission, status: result.status, completionPercent: result.completionPercent, submissionVersion: result.submissionVersion ?? current.submission.submissionVersion, revision: null } } : current);
      window.dispatchEvent(new Event("qisi:progress-updated")); notify(result.message); return true;
    } catch (cause) {
      if ((cause as { status?: number }).status === 409) {
        await syncVersion();
        notify("工单已在其他页面更新，已同步最新版本，请点击重新提交");
      } else {
        notify(cause instanceof Error ? cause.message : "工单提交失败");
      }
      return false;
    }
    finally { setBusy(""); }
  };
  return { data, loading, error, busy, refresh: load, save, submit };
}

export function useStudentCapabilities() {
  const [data, setData] = useState<StudentCapabilityProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const token = window.sessionStorage.getItem("qisi_session");
      const response = await teacherFetch("/api/student/capabilities", { headers: { Authorization: `Bearer ${token || ""}` } });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "能力画像加载失败");
      setData(payload); setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "能力画像加载失败");
    } finally { setLoading(false); }
  };
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    const sync = () => { if (document.visibilityState === "visible") void load(true); };
    const interval = window.setInterval(sync, 30_000);
    const handleVisibility = () => sync();
    window.addEventListener("qisi:progress-updated", sync);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener("qisi:progress-updated", sync);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);
  return { data, loading, error, refresh: () => load(false) };
}

export function useTeacherWorkspace(notify: (text: string) => void, className?: string) {
  const [data, setData] = useState<TeacherSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [mutating, setMutating] = useState("");

  const buildEndpoint = () => {
    const base = "/api/teacher/snapshot";
    return className ? `${base}?class=${encodeURIComponent(className)}` : base;
  };

  const request = async (path: string, init?: RequestInit) => {
    const token = window.sessionStorage.getItem("qisi_session");
    const response = await teacherFetch(path, {
      ...init,
      headers: {
        Authorization: `Bearer ${token || ""}`,
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...init?.headers,
      },
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.message || "教师工作台请求失败");
    return payload;
  };

  const refresh = async (showLoading = false) => {
    if (showLoading) setLoading(true);
    try {
      setError("");
      setData(await request(buildEndpoint()));
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : "数据加载失败");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const loadSnapshot = async (showLoading = false) => {
      if (showLoading) setLoading(true);
      const endpoint = className ? `/api/teacher/snapshot?class=${encodeURIComponent(className)}` : "/api/teacher/snapshot";
      const token = window.sessionStorage.getItem("qisi_session");
      try {
        const response = await teacherFetch(endpoint, { headers: { Authorization: `Bearer ${token || ""}` } });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.message || "教师工作台请求失败");
        if (active) { setData(payload); setError(""); }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "数据加载失败");
      } finally {
        if (active) setLoading(false);
      }
    };
    const timer = window.setTimeout(() => { void loadSnapshot(true); }, 0);
    const poller = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadSnapshot();
    }, 8000);
    const refreshVisible = () => { if (document.visibilityState === "visible") void loadSnapshot(); };
    window.addEventListener("focus", refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.clearInterval(poller);
      window.removeEventListener("focus", refreshVisible);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [className]);

  const mutate = async (key: string, path: string, body?: unknown) => {
    setMutating(key);
    try {
      const result = await request(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
      notify(result.message || "操作已完成");
      await refresh();
      return result;
    } catch (mutationError) {
      notify(mutationError instanceof Error ? mutationError.message : "操作失败，请重试");
      return null;
    } finally {
      setMutating("");
    }
  };

  return {
    data, loading, error, mutating, refresh: () => refresh(true),
    handleAlert: (alertId: number, action: string) => mutate(`alert-${alertId}`, `/api/teacher/alerts/${alertId}/handle`, { action, teachingRunId: data?.teachingRun?.id }),
    pushResource: (packageId: number) => mutate(`resource-${packageId}`, `/api/teacher/resources/${packageId}/push${className ? `?class=${encodeURIComponent(className)}` : ""}`),
  };
}
