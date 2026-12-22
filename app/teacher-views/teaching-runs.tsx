"use client";

import { teacherFetch, useTeacherContext } from "../teacher-context";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { View } from "../types";

import { TeachingPackageBuilder } from "./teaching-package-builder";
import { BiddingTaskPublishPanel } from "./bidding-task-panel";

type TeachingRunAction = "cancel_draft" | "publish_package" | "submit_review" | "publish" | "start_preclass" | "start_inclass" | "start_review" | "complete" | "force_complete" | "archive" | "pause" | "resume";
type TeachingRunWorkspace = {
  selectedClass: { id: number; code: string; name: string; schoolYear: string };
  classes: Array<{ id: number; code: string; name: string; schoolYear: string }>;
  currentRun: null | {
    id: number; code: string; status: string; previousStatus: string | null; lockVersion: number; versionNo: number;
    caseId: number; caseVersionId: number; caseCode: string; projectName: string; disputeTitle: string;
    plannedStartAt: string | null; deadlineAt: string | null; availableActions: TeachingRunAction[];
    packageReadiness: null | { ready: boolean; scheduleReady: boolean; blockers: string[]; steps: Array<{ id: string; label: string; complete: boolean; detail: string; blocker: string }> };
  };
  activities: Array<{ id: number; code: string; name: string; plannedHours: number; templateVersionId: number; templateVersionNo: number; templateName: string }>;
  cases: Array<{ id: number; code: string; projectName: string; disputeTitle: string; caseVersionId: number; versionNo: number; activityId: number | null; compatibilityStatus: string }>;
};
type TeachingRunBlocker = {
  studentId: number; name: string; studentNo: string; status: string; readinessStatus: string;
  currentStageCode: string | null; completionPercent: number; closureStatus: string;
};
type TeachingRunRequestError = Error & { blockers?: TeachingRunBlocker[]; unfinishedCount?: number };

type RoundReviewSnapshot = {
  stats: { totalStudents: number; completionRate: number; stuckCount: number };
  students: Array<{ id: number; name: string; studentNo: string; level: string; levelLabel: string; progress: number; closure: null | { isComplete?: boolean } }>;
  stageDistribution: Array<{ index: number; name: string; reachedCount: number; activeCount: number; reachedRate: number }>;
};
type RoundReviewCapabilities = {
  stats: { studentCount: number; averageScore: number };
  capabilitySummary: Array<{ code: string; name: string; average: number; gapCount: number; achievedCount: number; targetScore?: number }>;
};
const reviewStatuses = ["completed", "archived", "cancelled", "paused"];

const statusLabels: Record<string, string> = {
  draft: "待完成发布检查", pending_review: "课前包待确认", published: "已发布", preclass_active: "课前准备中",
  inclass_active: "课堂进行中", reviewing: "成果审核中", postclass_active: "评价已发布",
  paused: "已暂停", completed: "本轮已完成", archived: "已归档", cancelled: "草稿已取消",
};
const actionLabels: Record<TeachingRunAction, string> = {
  cancel_draft: "取消草稿",
  publish_package: "检查并发布教学包", submit_review: "完成发布前检查", publish: "确认并发布给学生", start_preclass: "开放课前准备",
  start_inclass: "开始课堂", start_review: "收取最终成果",
  complete: "结束本轮", force_complete: "异常结课", archive: "归档实例", pause: "暂停本轮", resume: "恢复本轮",
};
const runPhases = [
  { id: "prepare", step: "01", label: "准备与发布", hint: "案例、工单、课前包" },
  { id: "preclass", step: "02", label: "课前准备", hint: "学生接单与准备状态" },
  { id: "inclass", step: "03", label: "课堂实施", hint: "四关进度与成果提交" },
  { id: "close", step: "04", label: "评价与结束", hint: "一次审核并形成结果" },
] as const;

async function requestTeachingRun(path: string, options: RequestInit = {}) {
  const token = window.sessionStorage.getItem("qisi_session");
  const response = await teacherFetch(path, { ...options, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token || ""}`, ...(options.headers || {}) } });
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.message || "教学实例操作失败") as TeachingRunRequestError;
    error.blockers = Array.isArray(result.blockers) ? result.blockers : [];
    error.unfinishedCount = Number(result.unfinishedCount || 0);
    throw error;
  }
  return result;
}

function phaseIndex(status: string | undefined) {
  if (["draft", "pending_review", "published"].includes(status || "")) return 0;
  if (status === "preclass_active") return 1;
  if (status === "inclass_active") return 2;
  if (["reviewing", "postclass_active", "completed", "archived"].includes(status || "")) return 3;
  return -1;
}

function toLocalDateTimeInput(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

// 教学工作台按工单组织：索赔（案例教学轮次，本页完整承载备课/课堂/成果）+ 招投标三任务（备课在任务发布、课堂/成果在工单学情）。
const TEACH_WORK_ORDERS = [
  { id: "claim", code: "04", title: "工程索赔", desc: "案例教学轮次 · 备课/课堂/成果全流程" },
  { id: "bid-decision", code: "01", title: "投标决策", desc: "招投标任务 · 发布与本班学情" },
  { id: "unbalanced-pricing", code: "02", title: "不平衡报价", desc: "招投标任务 · 发布与本班学情" },
  { id: "commercial-bid", code: "03", title: "商务标编制", desc: "招投标任务 · 发布与本班学情" },
] as const;

export function TeacherTeachingRuns({ notify, selectedClass, go }: { notify: (text: string) => void; selectedClass: string; setSelectedClass: (value: string) => void; go: (view: View) => void }) {
  const teachingContext = useTeacherContext();
  const [data, setData] = useState<TeachingRunWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [activeOrder, setActiveOrder] = useState<string>("claim");
  const [form, setForm] = useState({ activityId: 0, caseId: 0, plannedStartAt: "", deadlineAt: "", classId: 0 });
  const [actionBlockers, setActionBlockers] = useState<{ message: string; unfinishedCount: number; blockers: TeachingRunBlocker[] } | null>(null);
  const [showExceptionalClose, setShowExceptionalClose] = useState(false);
  const [exceptionCloseReason, setExceptionCloseReason] = useState("");
  const createPanelRef = useRef<HTMLElement | null>(null);
  const [review, setReview] = useState<{ runId: number; loading: boolean; error: string; snapshot: RoundReviewSnapshot | null; capabilities: RoundReviewCapabilities | null }>({ runId: 0, loading: false, error: "", snapshot: null, capabilities: null });
  const [adviceDraft, setAdviceDraft] = useState("");
  const [adviceTouched, setAdviceTouched] = useState(false);
  const [adviceConfirmed, setAdviceConfirmed] = useState(false);
  const [adviceRunId, setAdviceRunId] = useState(0);
  const [minimumStartAt] = useState(() => {
    const nextMinute = new Date(Date.now() + 60_000);
    nextMinute.setSeconds(0, 0);
    return toLocalDateTimeInput(nextMinute);
  });

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const result = await requestTeachingRun(`/api/teacher/teaching-runs?class=${encodeURIComponent(selectedClass)}`);
      setData(result);
      setActionBlockers(null);
      setForm(current => ({ ...current, activityId: current.activityId || result.activities[0]?.id || 0, caseId: current.caseId || result.cases[0]?.id || 0, classId: 0 }));
      if (!result.currentRun) setShowCreate(true);
    } catch (loadError) { setError(loadError instanceof Error ? loadError.message : "教学实例加载失败"); }
    finally { setLoading(false); }
  }, [selectedClass]);
  useEffect(() => {
    if (!selectedClass) return;
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load, selectedClass]);

  // 轮次进入复盘状态（已结束/已归档/已取消/已暂停）时，汇总本轮真实数据用于教学总结
  const reviewRun = data?.currentRun && reviewStatuses.includes(data.currentRun.status) ? data.currentRun : null;
  useEffect(() => {
    if (!reviewRun) return;
    let active = true;
    const headers = { Authorization: `Bearer ${window.sessionStorage.getItem("qisi_session") || ""}` };
    void Promise.resolve()
      .then(() => {
        if (active) setReview(current => ({ ...current, runId: reviewRun.id, loading: true, error: "" }));
        return Promise.all([
          teacherFetch("/api/teacher/snapshot", { headers }).then(async response => { const result = await response.json(); if (!response.ok) throw new Error(result.message || "学情快照加载失败"); return result as RoundReviewSnapshot; }),
          teacherFetch("/api/teacher/capabilities", { headers }).then(async response => { const result = await response.json(); if (!response.ok) throw new Error(result.message || "能力数据加载失败"); return result as RoundReviewCapabilities; }),
        ]);
      })
      .then(([snapshot, capabilities]) => { if (active) setReview({ runId: reviewRun.id, loading: false, error: "", snapshot, capabilities }); })
      .catch(cause => { if (active) setReview({ runId: reviewRun.id, loading: false, error: cause instanceof Error ? cause.message : "本轮总结加载失败", snapshot: null, capabilities: null }); });
    return () => { active = false; };
  }, [reviewRun?.id, reviewRun?.status, reviewRun]);

  const reviewInsights = useMemo(() => {
    if (!review.snapshot || !review.capabilities || review.runId !== reviewRun?.id) return null;
    const students = review.snapshot.students || [];
    const total = review.snapshot.stats?.totalStudents ?? students.length;
    const completedCount = students.filter(student => student.closure?.isComplete).length;
    const reviewedCount = students.filter(student => student.progress === 100).length;
    const needRemedy = students.filter(student => !student.closure?.isComplete);
    const completionRate = total ? Math.round((completedCount / total) * 100) : 0;
    const caps = (review.capabilities.capabilitySummary || []).filter(item => item.average > 0);
    const strongest = [...caps].sort((a, b) => b.average - a.average).slice(0, 2);
    const weakest = [...caps].sort((a, b) => a.average - b.average).slice(0, 2);
    const stages = review.snapshot.stageDistribution || [];
    const stuckStage = stages.length ? [...stages].sort((a, b) => b.activeCount - a.activeCount || a.reachedRate - b.reachedRate)[0] : null;
    return { total, completedCount, reviewedCount, needRemedy, completionRate, strongest, weakest, stuckStage, averageScore: review.capabilities.stats?.averageScore ?? 0 };
  }, [review, reviewRun?.id]);

  const generatedAdvice = useMemo(() => {
    if (!reviewInsights) return "";
    const lines: string[] = [];
    if (reviewInsights.completionRate >= 85) lines.push(`· 本轮完成率 ${reviewInsights.completionRate}%，任务节奏与时间安排整体合理，建议保留当前教学设计并复用到下一轮。`);
    else if (reviewInsights.completionRate >= 60) lines.push(`· 本轮完成率 ${reviewInsights.completionRate}%，基本达成教学目标，建议下一轮在课堂中段增加一次整体进度提醒。`);
    else lines.push(`· 本轮完成率仅 ${reviewInsights.completionRate}%，建议下一轮适当延长开放时间，或将复杂任务拆分为两个阶段推进。`);
    const weakest = reviewInsights.weakest[0];
    if (weakest) lines.push(`· 「${weakest.name}」是当前主要薄弱环节（平均 ${weakest.average} 分，${weakest.gapCount} 人未达标），建议下一轮诊断卷增加该能力题目，并在课前包补充对应学习资源。`);
    const strongest = reviewInsights.strongest[0];
    if (strongest && strongest.code !== weakest?.code) lines.push(`· 「${strongest.name}」整体表现稳定（平均 ${strongest.average} 分），可保持现有教学支持强度。`);
    if (reviewInsights.stuckStage) lines.push(`· 「${reviewInsights.stuckStage.name}」是本轮主要卡点，建议下一轮在该关卡前安排 10 分钟集中讲解或示例演示。`);
    if (reviewInsights.needRemedy.length) lines.push(`· ${reviewInsights.needRemedy.length} 名学生未完成闭环，建议先完成补救跟踪，再开始下一轮教学。`);
    lines.push("· 建议导出本轮数据归档，并以本轮案例与时间配置为基准创建下一轮。");
    return lines.join("\n");
  }, [reviewInsights]);

  // 切换轮次时重置复盘草稿（render 期间调整状态，避免 effect 级联渲染）
  if (reviewRun && reviewRun.id !== adviceRunId) {
    setAdviceRunId(reviewRun.id);
    setAdviceDraft("");
    setAdviceTouched(false);
    setAdviceConfirmed(false);
  }

  const openCreatePanel = (copyConfig: boolean) => {
    if (copyConfig && reviewRun) setForm(current => ({ ...current, caseId: reviewRun.caseId, plannedStartAt: "", deadlineAt: "" }));
    setShowCreate(true);
    window.setTimeout(() => createPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };

  const exportReview = () => {
    if (!reviewRun || !reviewInsights || !review.snapshot || !review.capabilities) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      teachingRun: { id: reviewRun.id, versionNo: reviewRun.versionNo, status: statusLabels[reviewRun.status] || reviewRun.status, caseTitle: reviewRun.disputeTitle, projectName: reviewRun.projectName, plannedStartAt: reviewRun.plannedStartAt, deadlineAt: reviewRun.deadlineAt },
      summary: { totalStudents: reviewInsights.total, completedStudents: reviewInsights.completedCount, reviewedSubmissions: reviewInsights.reviewedCount, studentsNeedingRemedy: reviewInsights.needRemedy.length, completionRate: reviewInsights.completionRate, averageCapabilityScore: reviewInsights.averageScore },
      capabilitySummary: review.capabilities.capabilitySummary,
      stageDistribution: review.snapshot.stageDistribution,
      studentsNeedingRemedy: reviewInsights.needRemedy.map(student => ({ name: student.name, studentNo: student.studentNo, level: student.levelLabel, progress: student.progress })),
      reviewAdvice: adviceTouched ? adviceDraft : generatedAdvice,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = `第${reviewRun.versionNo}轮教学总结-${selectedClass}.json`; link.click();
    window.URL.revokeObjectURL(url);
    notify("本轮教学总结已导出");
  };

  const selectedActivity = useMemo(() => data?.activities.find(item => item.id === form.activityId) || null, [data, form.activityId]);
  const createRun = async () => {
    if (!data || !selectedActivity || !form.caseId) return notify("请选择教学活动和主案例");
    if (!form.plannedStartAt || !form.deadlineAt) return notify("请设置开放时间和截止时间");
    if (new Date(form.plannedStartAt).getTime() < Date.now()) return notify("开放时间不能早于当前时间");
    if (new Date(form.deadlineAt).getTime() <= new Date(form.plannedStartAt).getTime()) return notify("截止时间必须晚于开放时间");
    // 备课与发布可选目标班级：默认当前作用域班级，也可发布到名下其他班级（后端校验教师班级归属）
    const targetClassId = form.classId || data.selectedClass.id;
    setBusy("create");
    try {
      const result = await requestTeachingRun("/api/teacher/teaching-runs", {
        method: "POST", headers: { "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ activityId: form.activityId, caseId: form.caseId, plannedStartAt: form.plannedStartAt, deadlineAt: form.deadlineAt, classId: targetClassId, templateVersionId: selectedActivity.templateVersionId }),
      });
      notify(result.message); setShowCreate(false);
      if (teachingContext) teachingContext.selectCreatedRun(targetClassId, Number(result.teachingRunId));
      else await load();
    } catch (createError) { notify(createError instanceof Error ? createError.message : "创建失败"); }
    finally { setBusy(""); }
  };
  const transition = async (action: TeachingRunAction, payload: Record<string, unknown> = {}) => {
    if (!data?.currentRun) return false;
    if (["cancel_draft", "publish_package", "publish", "complete", "archive"].includes(action) && !window.confirm(`确认${actionLabels[action]}？该操作会改变当前教学状态。`)) return false;
    setBusy(action);
    setActionBlockers(null);
    try {
      const result = await requestTeachingRun(`/api/teacher/teaching-runs/${data.currentRun.id}/actions/${action}`, {
        method: "POST", headers: { "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ lockVersion: data.currentRun.lockVersion, ...payload }),
      });
      notify(result.message); await load(); window.dispatchEvent(new Event("qisi:progress-updated")); return true;
    } catch (transitionError) {
      const requestError = transitionError as TeachingRunRequestError;
      if (action === "complete" && requestError.blockers?.length) {
        setActionBlockers({ message: requestError.message, unfinishedCount: requestError.unfinishedCount || requestError.blockers.length, blockers: requestError.blockers });
      }
      notify(transitionError instanceof Error ? transitionError.message : "状态推进失败");
      return false;
    }
    finally { setBusy(""); }
  };
  if (loading) return <div className="teacher-data-state"><span>◇</span><h2>正在读取教学实例</h2><p>正在核对班级、活动、模板和案例版本。</p></div>;
  if (error || !data) return <div className="teacher-data-state"><span>!</span><h2>教学实例暂不可用</h2><p>{error}</p><button className="primary-button" onClick={() => void load()}>重新加载</button></div>;
  const run = data.currentRun;
  const displayStatus = run?.status === "paused" ? run.previousStatus || "paused" : run?.status;
  const currentIndex = phaseIndex(displayStatus);
  const canCreate = !run || ["completed", "cancelled", "archived"].includes(run.status);
  const reviewMode = Boolean(run && reviewStatuses.includes(run.status));
  const mainAction = run?.availableActions.find(action => !["pause", "resume", "archive"].includes(action));
  const preparingPackage = Boolean(run && ["draft", "pending_review"].includes(run.status));
  const utilityActions = run?.availableActions.filter(action => ["cancel_draft", "force_complete", "pause", "resume", "archive"].includes(action)) || [];

  return <div className="page-stack tr-page">
    <div className="tr-order-picker">
      {TEACH_WORK_ORDERS.map(order => (
        <button key={order.id} type="button" className={`tr-order-tab${activeOrder === order.id ? " is-active" : ""}`} onClick={() => setActiveOrder(order.id)}>
          <span>工单 {order.code}</span>
          <b>{order.title}</b>
          <small>{order.desc}</small>
        </button>
      ))}
    </div>

    {activeOrder !== "claim" ? (
      <BiddingTaskPublishPanel notify={notify} taskId={activeOrder} go={go} />
    ) : (<>
    {run && <section className={`tr-current-card${preparingPackage ? " is-preparing" : ""}`}>
      <div className="tr-current-main"><span>当前教学实例 · 第 {run.versionNo} 轮</span><h2>{run.disputeTitle}</h2><p>{run.projectName}</p><div><b className={`tr-status ${run.status}`}>{statusLabels[run.status] || run.status}</b></div></div>
      <div className="tr-run-meta"><span>主案例快照<strong>已锁定 · 第 {run.versionNo} 轮</strong></span><span>开放时间<strong>{run.plannedStartAt ? new Date(run.plannedStartAt).toLocaleString("zh-CN") : "教师确认后开放"}</strong></span><span>截止时间<strong>{run.deadlineAt ? new Date(run.deadlineAt).toLocaleString("zh-CN") : "未设置"}</strong></span></div>
      {!preparingPackage && !reviewMode && <div className="tr-release-checks">
        {(run.packageReadiness?.steps || []).map(step => <span key={step.id}><i>{step.complete ? "✓" : "○"}</i><b>{step.label}</b><small>{step.detail}</small></span>)}
      </div>}
      <div className="tr-actions">
        {utilityActions.map(action => <button key={action} disabled={Boolean(busy)} onClick={() => action === "force_complete" ? setShowExceptionalClose(true) : void transition(action)}>{busy === action ? "处理中…" : actionLabels[action]}</button>)}
        {mainAction && !preparingPackage && <button className="primary" disabled={Boolean(busy)} onClick={() => void transition(mainAction)}>{busy === mainAction ? "处理中…" : `${actionLabels[mainAction]} →`}</button>}
      </div>
    </section>}

    {run && preparingPackage && <TeachingPackageBuilder run={run} selectedClass={selectedClass} notify={notify} onChanged={load} onTransition={async action => { await transition(action); }} transitionBusy={busy} />}

    {actionBlockers && <section className="tr-blockers-panel">
      <header><div><span className="section-kicker">CLOSURE BLOCKERS · 结束阻塞</span><h2>待完成学生</h2><p>{actionBlockers.message}</p></div><strong>{actionBlockers.unfinishedCount} 人</strong></header>
      <div className="tr-blocker-list">
        {actionBlockers.blockers.map(student => <article key={student.studentId}>
          <b>{student.name}</b><span>{student.studentNo}</span><small>{student.closureStatus === "open" ? "未完成闭环" : student.closureStatus} · {student.currentStageCode || student.status} · {student.completionPercent}%</small>
        </article>)}
      </div>
      {actionBlockers.unfinishedCount > actionBlockers.blockers.length && <p>仅展示最近 {actionBlockers.blockers.length} 名，请进入成果审核查看完整名单。</p>}
    </section>}

    {showExceptionalClose && <section className="tr-exception-close-panel">
      <div><span className="section-kicker">EXCEPTION CLOSE · 异常结课</span><h2>保留未完成记录后结束本轮</h2><p>未完成学生会转入待补救状态，原因和学生名单将写入审计记录。</p></div>
      <label><span>异常结课原因</span><textarea value={exceptionCloseReason} maxLength={500} placeholder="例如：学期结束，未完成学生转入下一轮统一补做" onChange={event => setExceptionCloseReason(event.target.value)} /></label>
      <footer><button onClick={() => setShowExceptionalClose(false)}>返回</button><button className="primary-button" disabled={exceptionCloseReason.trim().length < 8 || Boolean(busy)} onClick={async () => { if (await transition("force_complete", { reason: exceptionCloseReason.trim() })) { setShowExceptionalClose(false); setExceptionCloseReason(""); } }}>{busy === "force_complete" ? "处理中…" : "确认异常结课"}</button></footer>
    </section>}

    {!preparingPackage && <section className="tr-timeline tr-timeline-simple" aria-label="教学实例状态进度">{runPhases.map((phase, index) => <div key={phase.id} className={index < currentIndex ? "done" : index === currentIndex ? "current" : ""}><i>{index < currentIndex ? "✓" : phase.step}</i><span>{phase.label}</span><small>{index === currentIndex ? "当前阶段" : index < currentIndex ? "已完成" : phase.hint}</small></div>)}</section>}

    {reviewMode && run && <section className="tr-review" aria-label="本轮教学总结">
      <header className="tr-review__head">
        <div>
          <span className="section-kicker">ROUND REVIEW · 本轮教学总结</span>
          <h2>第 {run.versionNo} 轮教学{run.status === "paused" ? "已暂停" : "已结束"}，查看结果并规划下一轮。</h2>
          <p>以下数据来自本轮学生的真实学习记录、成果审核与能力评分。</p>
        </div>
        {canCreate && <button className="primary-button" onClick={() => openCreatePanel(false)}>创建下一轮教学 →</button>}
      </header>

      {review.loading && <div className="teacher-data-state"><span>◇</span><h2>正在汇总本轮数据</h2><p>统计学生完成情况、成果审核与能力表现。</p></div>}
      {!review.loading && review.error && <div className="teacher-data-state"><span>!</span><h2>本轮总结暂不可用</h2><p>{review.error}</p><button className="primary-button" onClick={() => void load()}>重新加载</button></div>}

      {!review.loading && !review.error && reviewInsights && <>
        <div className="tr-review-stats">
          <article><span>应参与学生</span><strong>{reviewInsights.total}</strong><small>本班加入本轮的学生</small></article>
          <article><span>已完成学生</span><strong>{reviewInsights.completedCount}</strong><small>完成全部闭环 · {reviewInsights.completionRate}%</small></article>
          <article><span>已审核成果</span><strong>{reviewInsights.reviewedCount}</strong><small>教师已完成量规评价</small></article>
          <article className={reviewInsights.needRemedy.length ? "attention" : ""}><span>需要补救学生</span><strong>{reviewInsights.needRemedy.length}</strong><small>轮次结束时未完成闭环</small></article>
        </div>

        <div className="tr-review-grid">
          <div className="tr-review-panel">
            <h3>本轮能力表现</h3>
            <div className="tr-review-caps">
              <div>
                <h4>掌握较好的能力</h4>
                {reviewInsights.strongest.map(item => <p key={item.code}><b>{item.name}</b><span>平均 {item.average} 分 · {item.achievedCount} 人达标</span></p>)}
                {!reviewInsights.strongest.length && <p><span>本轮暂无能力评分数据</span></p>}
              </div>
              <div>
                <h4>普遍薄弱的能力</h4>
                {reviewInsights.weakest.map(item => <p key={item.code}><b>{item.name}</b><span>平均 {item.average} 分 · {item.gapCount} 人待提升</span></p>)}
                {!reviewInsights.weakest.length && <p><span>本轮暂无能力评分数据</span></p>}
              </div>
            </div>
            {reviewInsights.stuckStage && <p className="tr-review-stage-note">主要卡点关卡：<b>{reviewInsights.stuckStage.name}</b>{reviewInsights.stuckStage.activeCount > 0 ? `（${reviewInsights.stuckStage.activeCount} 名学生曾在此滞留）` : ""}，是下一轮重点补强位置。</p>}
          </div>

          <aside className="tr-review-panel tr-review-advice">
            <h3>教学复盘建议</h3>
            <textarea
              rows={9}
              value={adviceTouched ? adviceDraft : generatedAdvice}
              onChange={event => { setAdviceTouched(true); setAdviceDraft(event.target.value); setAdviceConfirmed(false); }}
              aria-label="教学复盘建议，可直接修改"
            />
            <div><small>基于本轮数据自动整理的草稿，可直接修改。{adviceConfirmed ? " · 已确认" : ""}</small><button type="button" disabled={adviceConfirmed} onClick={() => setAdviceConfirmed(true)}>{adviceConfirmed ? "已确认" : "确认复盘建议"}</button></div>
          </aside>
        </div>

        {reviewInsights.needRemedy.length > 0 && <div className="tr-review-panel">
          <h3>需要关注的学生</h3>
          <div className="tr-review-students">
            {reviewInsights.needRemedy.slice(0, 8).map(student => <article key={student.id}><b>{student.name}</b><span>{student.studentNo}</span><small>{student.levelLabel} · 进度 {student.progress}%</small></article>)}
          </div>
          {reviewInsights.needRemedy.length > 8 && <p className="tr-review-more">其余 {reviewInsights.needRemedy.length - 8} 人请进入成果审核查看完整名单。</p>}
        </div>}

        <footer className="tr-review-actions">
          <button type="button" onClick={() => go("workorders")}>查看成果审核</button>
          <button type="button" onClick={() => go("capabilities")}>查看能力分析</button>
          <button type="button" onClick={exportReview}>导出本轮数据</button>
          {canCreate && <button type="button" onClick={() => openCreatePanel(true)}>复制本轮配置</button>}
        </footer>
      </>}
    </section>}

    {canCreate && <section ref={createPanelRef} className="tr-create-panel">
      <header><div><span className="section-kicker">NEW ROUND · 新教学轮次</span><h2>{run ? "创建下一轮教学" : "创建本轮教学实例"}</h2><p>选定教学活动和主案例后形成草稿，再完成一次发布前检查即可发布。</p></div><button onClick={() => setShowCreate(value => !value)}>{showCreate ? "收起设置" : "+ 创建新实例"}</button></header>
      {showCreate && <div className="tr-form">
        <label><span>发布班级</span><select value={form.classId || data.selectedClass.id} onChange={event => setForm({ ...form, classId: Number(event.target.value) })}>{data.classes.map(item => <option key={item.id} value={item.id}>{item.name}{item.schoolYear ? `（${item.schoolYear}）` : ""}</option>)}</select><small>默认当前班级，可发布到名下其他班级；创建后自动切换过去</small></label>
        <label><span>教学活动</span><select value={form.activityId} onChange={event => setForm({ ...form, activityId: Number(event.target.value) })}>{data.activities.map(item => <option key={item.id} value={item.id}>{item.name} · {item.plannedHours} 课时</option>)}</select><small>{selectedActivity ? `${selectedActivity.templateName} V${selectedActivity.templateVersionNo}` : "请选择活动"}</small></label>
        <label className="wide"><span>主案例</span><select value={form.caseId} onChange={event => setForm({ ...form, caseId: Number(event.target.value) })}>{data.cases.map(item => <option key={item.id} value={item.id}>{item.disputeTitle}{item.compatibilityStatus === "compatible" ? " · 已兼容" : " · 待检查"}</option>)}</select><small>创建时自动检查工单必需字段和证据结构，不兼容的案例不会进入草稿</small></label>
        <label><span>开放时间</span><input type="datetime-local" min={minimumStartAt} value={form.plannedStartAt} onChange={event => setForm({ ...form, plannedStartAt: event.target.value, deadlineAt: form.deadlineAt && event.target.value >= form.deadlineAt ? "" : form.deadlineAt })}/><small>只能选择当前时间之后</small></label>
        <label><span>截止时间</span><input type="datetime-local" min={form.plannedStartAt || minimumStartAt} value={form.deadlineAt} onChange={event => setForm({ ...form, deadlineAt: event.target.value })}/><small>必须晚于开放时间</small></label>
        <button className="primary-button" disabled={busy === "create" || !selectedActivity || !form.caseId} onClick={() => void createRun()}>{busy === "create" ? "正在创建…" : "创建本轮草稿"}</button>
      </div>}
    </section>}
    </>)}
  </div>;
}
