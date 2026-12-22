"use client";

import { teacherFetch } from "../teacher-context";

import { useEffect, useState } from "react";

import type { AuthUser, DiagnosticLevel, EffectData, PkgItem, RecItem } from "../types";

const routingLevels: Array<{ level: DiagnosticLevel; title: string; description: string }> = [
  { level: "foundation", title: "基础补强", description: "概念或情境判断不稳，先补齐当前任务必需知识。" },
  { level: "growth", title: "巩固提升", description: "基础已掌握，通过案例操作强化应用。" },
  { level: "advanced", title: "迁移挑战", description: "诊断表现良好，进入条件变化与迁移任务。" },
];

type RoutingPackage = { id: number; title: string; level: DiagnosticLevel; description: string; durationMinutes: number };

// 资源包与招投标工单的绑定选项（取值与 server/bidding-tasks.mjs 对齐）
const TASK_BIND_OPTIONS = [
  { id: "", label: "通用（不绑定工单）" },
  { id: "bid-decision", label: "01 投标决策" },
  { id: "unbalanced-pricing", label: "02 不平衡报价" },
  { id: "commercial-bid", label: "03 商务标编制" },
];
const STAGE_BIND_OPTIONS = [
  { id: "", label: "工单全程适用" },
  { id: "pre", label: "课前阶段" },
  { id: "during", label: "课中阶段" },
  { id: "post", label: "课后阶段" },
];
function taskBindLabel(taskId?: string | null, taskStage?: string | null): string {
  const task = TASK_BIND_OPTIONS.find(o => o.id && o.id === taskId);
  if (!task) return "";
  const stage = STAGE_BIND_OPTIONS.find(o => o.id && o.id === taskStage);
  return stage ? `${task.label} · ${stage.label.replace("阶段", "")}` : task.label;
}
type RoutingChoice = { packageId: number; required: boolean };

export function TeacherResourceCenter({ notify, user }: { notify: (text: string) => void; user: AuthUser }) {
  const managed = user.managedClasses ?? (user.className ? [user.className] : []);
  const [selectedClass, setSelectedClass] = useState(managed[0] || "");
  const [activeTab, setActiveTab] = useState<"routing" | "recommendations" | "packages" | "effects">("routing");
  const [routingPackages, setRoutingPackages] = useState<RoutingPackage[]>([]);
  const [routingChoices, setRoutingChoices] = useState<Record<DiagnosticLevel, RoutingChoice>>({
    foundation: { packageId: 0, required: true }, growth: { packageId: 0, required: true }, advanced: { packageId: 0, required: false },
  });
  const [routingRun, setRoutingRun] = useState<{ code: string; caseTitle: string } | null>(null);
  const [routingLoading, setRoutingLoading] = useState(true);
  const [routingBusy, setRoutingBusy] = useState(false);
  const [recommendations, setRecommendations] = useState<RecItem[]>([]);
  const [recLoading, setRecLoading] = useState(true);
  const [recBusy, setRecBusy] = useState("");
  const [effects, setEffects] = useState<EffectData | null>(null);
  const [effLoading, setEffLoading] = useState(true);
  const [resourcePackages, setResourcePackages] = useState<PkgItem[]>([]);
  const [pkgLoading, setPkgLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({ title: "", diagnosticLevel: "foundation" as DiagnosticLevel, description: "", durationMinutes: 20, contents: [""], taskId: "", taskStage: "" });
  const [formBusy, setFormBusy] = useState(false);
  const [delBusy, setDelBusy] = useState("");
  const [pushBusy, setPushBusy] = useState("");
  const [pushResult, setPushResult] = useState<{ packageTitle: string; newlyPushed: string[]; totalRecipients: number; assignedCount: number } | null>(null);
  const token = typeof window !== "undefined" ? window.sessionStorage.getItem("qisi_session") : null;
  const classParam = selectedClass ? `?class=${encodeURIComponent(selectedClass)}` : "";
  const authHeaders = { Authorization: `Bearer ${token || ""}` };

  const loadRecs = async () => {
    setRecLoading(true);
    try {
      const res = await teacherFetch(`/api/teacher/recommendations${classParam}`, { headers: authHeaders });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      setRecommendations((data.recommendations || []).map((r: Record<string, unknown>) => ({
        id: r.id as number, studentId: r.student_id as number, packageId: r.package_id as number,
        capabilityCode: r.capability_code as string, recommendationScore: r.recommendation_score as number,
        errorTags: r.error_tags as string[], reason: r.reason as string, evidenceType: r.evidence_type as string,
        evidenceId: r.evidence_id as number,
        evidenceSnapshot: r.evidence_snapshot as RecItem["evidenceSnapshot"],
        currentScore: r.current_score as number, targetScore: r.target_score as number,
        status: r.status as string, createdAt: r.created_at as string,
        studentName: r.student_name as string, studentNo: r.student_no as string, className: r.class_name as string,
        packageTitle: r.package_title as string, diagnosticLevel: r.diagnostic_level as string,
        durationMinutes: r.duration_minutes as number, description: r.description as string,
        capabilityName: r.capability_name as string,
      })));
    } catch (e) { notify(e instanceof Error ? e.message : "推荐列表加载失败"); }
    finally { setRecLoading(false); }
  };

  const loadEffects = async () => {
    setEffLoading(true);
    try {
      const res = await teacherFetch(`/api/teacher/resource-effects${classParam}`, { headers: authHeaders });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      setEffects({
        summary: data.summary,
        packages: (data.packages || []).map((p: Record<string, unknown>) => ({
          id: p.id as number, title: p.title as string, packageCode: p.package_code as string,
          diagnosticLevel: p.diagnostic_level as string,
          totalDeliveries: p.total_deliveries as number, completedCount: p.completed_count as number,
          escalatedCount: p.escalated_count as number,
          avgPracticeScore: p.avg_practice_score as number | null,
          avgEvidenceScore: p.avg_evidence_score as number | null,
        })),
        escalations: (data.escalations || []).map((e: Record<string, unknown>) => ({
          deliveryId: e.delivery_id as number, packageTitle: e.package_title as string,
          packageCode: e.package_code as string, studentName: e.student_name as string,
          studentNo: e.student_no as string, className: e.class_name as string,
          practiceScore: e.practice_score as number | null, attempts: e.attempts as number | null,
          status: e.status as string, assignedAt: e.assigned_at as string,
        })),
      });
    } catch (e) { notify(e instanceof Error ? e.message : "资源效果加载失败"); }
    finally { setEffLoading(false); }
  };

  const loadPackages = async () => {
    setPkgLoading(true);
    try {
      const res = await teacherFetch(`/api/teacher/snapshot${classParam}`, { headers: authHeaders });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      setResourcePackages(data.resourcePackages || []);
    } catch (e) { notify(e instanceof Error ? e.message : "资源包加载失败"); }
    finally { setPkgLoading(false); }
  };

  const loadRouting = async () => {
    setRoutingLoading(true);
    try {
      const res = await teacherFetch(`/api/teacher/resource-rules${classParam}`, { headers: authHeaders });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      const packages = (data.packages || []) as RoutingPackage[];
      const saved = (data.rules || []) as Array<{ level: DiagnosticLevel; packageId: number; required: boolean }>;
      setRoutingRun(data.teachingRun || null);
      setRoutingPackages(packages);
      setRoutingChoices(Object.fromEntries(routingLevels.map(({ level }) => {
        const prior = saved.find(rule => rule.level === level);
        const fallback = packages.find(item => item.level === level);
        return [level, { packageId: prior?.packageId || fallback?.id || 0, required: prior?.required ?? level !== "advanced" }];
      })) as Record<DiagnosticLevel, RoutingChoice>);
    } catch (e) { notify(e instanceof Error ? e.message : "自动分层配置加载失败"); }
    finally { setRoutingLoading(false); }
  };

  const saveRouting = async () => {
    if (routingLevels.some(({ level }) => !routingChoices[level].packageId)) return notify("请为三档学生各选择一个资源包");
    setRoutingBusy(true);
    try {
      const res = await teacherFetch(`/api/teacher/resource-rules${classParam}`, {
        method: "POST", headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ rules: routingLevels.map(({ level }) => ({ level, ...routingChoices[level] })) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      notify(data.message); await loadRouting();
    } catch (e) { notify(e instanceof Error ? e.message : "自动分层规则保存失败"); }
    finally { setRoutingBusy(false); }
  };

  useEffect(() => { const timer=window.setTimeout(()=>{void loadRecs()},0);return()=>window.clearTimeout(timer) }, [selectedClass]);
  useEffect(() => { const timer=window.setTimeout(()=>{if (activeTab === "routing") void loadRouting()},0);return()=>window.clearTimeout(timer) }, [activeTab, selectedClass]);
  useEffect(() => { const timer=window.setTimeout(()=>{if (activeTab === "effects") void loadEffects()},0);return()=>window.clearTimeout(timer) }, [activeTab, selectedClass]);
  useEffect(() => { const timer=window.setTimeout(()=>{if (activeTab === "packages") void loadPackages()},0);return()=>window.clearTimeout(timer) }, [activeTab, selectedClass]);

  const confirmRec = async (id: number) => {
    setRecBusy(`confirm-${id}`);
    try {
      const res = await teacherFetch(`/api/teacher/recommendations/${id}/confirm`, { method: "POST", headers: { ...authHeaders, "Content-Type": "application/json" }, body: JSON.stringify({ required: true }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      notify(data.message); await loadRecs();
    } catch (e) { notify(e instanceof Error ? e.message : "确认失败"); }
    finally { setRecBusy(""); }
  };

  const dismissRec = async (id: number) => {
    setRecBusy(`dismiss-${id}`);
    try {
      const res = await teacherFetch(`/api/teacher/recommendations/${id}/dismiss`, { method: "POST", headers: { ...authHeaders, "Content-Type": "application/json" }, body: JSON.stringify({ reason: "教师手动忽略" }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      notify(data.message); await loadRecs();
    } catch (e) { notify(e instanceof Error ? e.message : "忽略失败"); }
    finally { setRecBusy(""); }
  };

  const batchConfirm = async () => {
    const pending = recommendations.filter(r => r.status === "pending");
    if (!pending.length) return notify("没有待确认推荐");
    setRecBusy("batch");
    try {
      const res = await teacherFetch(`/api/teacher/recommendations/batch-confirm`, { method: "POST", headers: { ...authHeaders, "Content-Type": "application/json" }, body: JSON.stringify({ ids: pending.map(r => r.id) }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      const successCount = (data.results || []).filter((r: { id: number; error?: string }) => !r.error).length;
      notify(`批量确认完成：${successCount}/${pending.length} 条成功`); await loadRecs();
    } catch (e) { notify(e instanceof Error ? e.message : "批量确认失败"); }
    finally { setRecBusy(""); }
  };

  const resetForm = () => { setForm({ title: "", diagnosticLevel: "foundation", description: "", durationMinutes: 20, contents: [""], taskId: "", taskStage: "" }); setEditingId(null); setShowForm(false); };
  const startEdit = (pkg: PkgItem) => { setEditingId(pkg.id); setShowForm(true); setForm({ title: pkg.title, diagnosticLevel: pkg.level, description: pkg.description, durationMinutes: pkg.durationMinutes, contents: pkg.contents.length ? [...pkg.contents] : [""], taskId: pkg.taskId || "", taskStage: pkg.taskStage || "" }); };
  const submitForm = async () => {
    if (!form.title.trim() || !form.description.trim()) return notify("标题和描述为必填");
    const contents = form.contents.filter(c => c.trim());
    setFormBusy(true);
    try {
      const headers = { ...authHeaders, "Content-Type": "application/json" };
      if (editingId) {
        const res = await teacherFetch(`/api/teacher/resources/${editingId}`, { method: "PUT", headers, body: JSON.stringify({ ...form, contents }) });
        const data = await res.json(); if (!res.ok) throw new Error(data.message); notify(data.message);
      } else {
        const res = await teacherFetch(`/api/teacher/resources`, { method: "POST", headers, body: JSON.stringify({ ...form, contents }) });
        const data = await res.json(); if (!res.ok) throw new Error(data.message); notify(data.message);
      }
      resetForm(); await loadPackages();
    } catch (e) { notify(e instanceof Error ? e.message : "操作失败"); }
    finally { setFormBusy(false); }
  };
  const deletePkg = async (id: number, title: string) => {
    if (!confirm(`确认删除资源包《${title}》？`)) return;
    setDelBusy(`del-${id}`);
    try {
      const res = await teacherFetch(`/api/teacher/resources/${id}`, { method: "DELETE", headers: authHeaders });
      const data = await res.json(); if (!res.ok) throw new Error(data.message);
      notify(data.message); await loadPackages();
    } catch (e) { notify(e instanceof Error ? e.message : "删除失败"); }
    finally { setDelBusy(""); }
  };
  const pushPkg = async (id: number, title: string) => {
    setPushBusy(`push-${id}`);
    try {
      const required = confirm("确定设为必修资源吗？\n选择“确定”为必修，选择“取消”为推荐资源。");
      const res = await teacherFetch(`/api/teacher/resources/${id}/push${classParam}`, { method: "POST", headers: { ...authHeaders, "Content-Type": "application/json" }, body: JSON.stringify({ required }) });
      const data = await res.json(); if (!res.ok) throw new Error(data.message);
      notify(data.message);
      setPushResult({ packageTitle: title, newlyPushed: data.newlyPushed || [], totalRecipients: data.totalRecipients || 0, assignedCount: data.assignedCount || 0 });
      await loadPackages();
    } catch (e) { notify(e instanceof Error ? e.message : "推送失败"); }
    finally { setPushBusy(""); }
  };

  const levelLabels: Record<string, string> = { foundation: "基础补强", growth: "巩固提升", advanced: "高阶迁移" };
  const evidenceLabels: Record<string, string> = { diagnostic: "诊断错题", work_order: "工单审核", postclass: "课后练习" };

  return (
    <div className="page-stack">
      <div className="rc-header">
        <div className="rc-header-left">
          <span className="section-kicker">LEARNING SUPPORT · UNIT-04</span>
          <h1>学习支持</h1>
          <p>教师先设置三档学习支持，学生完成诊断后由系统按结果自动推送。</p>
        </div>
        {managed.length > 1 && (
          <select className="rc-class-select" value={selectedClass} onChange={e => setSelectedClass(e.target.value)}>
            {managed.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
      </div>

      <div className="rc-tabs">
        <button className={activeTab === "routing" ? "rc-tab active" : "rc-tab"} onClick={() => setActiveTab("routing")}>
          <span className="rc-tab-label">自动分层</span>
        </button>
        <button className={activeTab === "recommendations" ? "rc-tab active" : "rc-tab"} onClick={() => setActiveTab("recommendations")}>
          <span className="rc-tab-label">支持建议</span>
          {recommendations.filter(r => r.status === "pending").length > 0 && <span className="rc-tab-badge">{recommendations.filter(r => r.status === "pending").length}</span>}
        </button>
        <button className={activeTab === "packages" ? "rc-tab active" : "rc-tab"} onClick={() => setActiveTab("packages")}>
          <span className="rc-tab-label">资源库</span>
        </button>
        <button className={activeTab === "effects" ? "rc-tab active" : "rc-tab"} onClick={() => setActiveTab("effects")}>
          <span className="rc-tab-label">资源效果</span>
        </button>
      </div>

      {activeTab === "routing" && (
        <section className="rc-routing-section">
          <header className="rc-routing-head">
            <div>
              <span className="section-kicker">DIAGNOSIS ROUTING · 诊断分流</span>
              <h2>教师先设三档，诊断完成自动推送</h2>
              <p>学生不能自行选择层级；系统依据本轮诊断结果，只分配对应的一档学习支持。</p>
            </div>
            {routingRun && <div className="rc-routing-run"><small>当前教学实例</small><strong>{routingRun.caseTitle}</strong><span>{routingRun.code}</span></div>}
          </header>
          {routingLoading ? (
            <div className="rc-empty"><span>↻</span><p>正在读取本轮分层规则…</p></div>
          ) : (
            <>
              <div className="rc-routing-grid">
                {routingLevels.map(({ level, title, description }, index) => {
                  const choices = routingPackages.filter(item => item.level === level);
                  return (
                    <article className={`rc-routing-card rc-routing-card-${level}`} key={level}>
                      <div className="rc-routing-index">0{index + 1}</div>
                      <div className="rc-routing-title"><strong>{title}</strong><span>{description}</span></div>
                      <label><span>自动推送资源</span>
                        <select value={routingChoices[level].packageId} onChange={e => setRoutingChoices(value => ({ ...value, [level]: { ...value[level], packageId: Number(e.target.value) } }))}>
                          <option value={0}>请选择可学习资源包</option>
                          {choices.map(item => <option key={item.id} value={item.id}>{item.title} · {item.durationMinutes} 分钟</option>)}
                        </select>
                      </label>
                      {choices.length === 0 && <p className="rc-routing-warning">资源库中还没有这一档的完整学习内容。</p>}
                      <label className="rc-routing-required">
                        <input type="checkbox" checked={routingChoices[level].required} onChange={e => setRoutingChoices(value => ({ ...value, [level]: { ...value[level], required: e.target.checked } }))} />
                        <span>作为本轮必学内容</span>
                      </label>
                    </article>
                  );
                })}
              </div>
              <footer className="rc-routing-footer">
                <p>保存后，对已完成诊断但尚未收到资源的学生立即补发；以后提交诊断的学生自动接收。</p>
                <button className="rc-submit-btn" disabled={routingBusy} onClick={() => void saveRouting()}>{routingBusy ? "保存中…" : "保存三档自动推送规则"}</button>
              </footer>
            </>
          )}
        </section>
      )}

      {activeTab === "recommendations" && (
        <section className="rc-rec-section">
          <header className="rc-support-review-head">
            <div><span className="section-kicker">SMART SUPPORT · 智帮扶</span><h2>系统先定位缺口，教师确认后再推送。</h2></div>
            <p>课后练习低于 80 分时，每名学生只形成一条本轮补强建议。</p>
          </header>
          <div className="rc-rec-toolbar">
            <span className="rc-rec-count">共 {recommendations.filter(r => r.status === "pending").length} 条待确认</span>
            {recommendations.some(r => r.status === "pending") && (
              <button className="rc-batch-btn" disabled={recBusy === "batch"} onClick={() => void batchConfirm()}>
                {recBusy === "batch" ? "批量确认中…" : "全部确认"}
              </button>
            )}
            <button className="rc-refresh-btn" onClick={() => void loadRecs()}>刷新</button>
          </div>

          {recLoading ? (
            <div className="rc-empty"><span>↻</span><p>正在加载推荐…</p></div>
          ) : recommendations.length === 0 ? (
            <div className="rc-empty"><span>◇</span><h2>暂无待确认建议</h2><p>学生完成诊断或课后练习后，系统会在这里汇总需要教师确认的支持建议。</p></div>
          ) : (
            <div className="rc-rec-list">
              {recommendations.map(rec => (
                <article key={rec.id} className={`rc-rec-card ${rec.status !== "pending" ? "rc-rec-card-done" : ""}`}>
                  <div className="rc-rec-main">
                    <div className="rc-rec-top">
                      <div className="rc-rec-student">
                        <span className="rc-rec-avatar" style={{ background: "#4F46E5" }}>{rec.studentName?.slice(-1) || "?"}</span>
                        <div>
                          <strong>{rec.studentName}</strong>
                          <small>{rec.studentNo} · {rec.className}</small>
                        </div>
                      </div>
                      <span className={`rc-rec-status rc-rec-status-${rec.status}`}>{rec.status === "pending" ? "待确认" : rec.status === "confirmed" ? "已确认" : "已忽略"}</span>
                    </div>
                    <div className="rc-rec-package">
                      {rec.evidenceType === "postclass" && <span className="rc-rec-smart-badge">本轮智帮扶</span>}
                      <span className="rc-rec-pkg-badge">{levelLabels[rec.diagnosticLevel] || rec.diagnosticLevel}</span>
                      <strong>{rec.packageTitle}</strong>
                      <small>{rec.durationMinutes} 分钟</small>
                    </div>
                    <p className="rc-rec-desc">{rec.description}</p>
                    <div className="rc-rec-meta">
                      <div className="rc-rec-meta-item">
                        <span className="rc-rec-meta-label">推荐来源</span>
                        <span className="rc-rec-meta-value">{evidenceLabels[rec.evidenceType] || rec.evidenceType}</span>
                      </div>
                      {rec.evidenceType === "postclass" ? <div className="rc-rec-meta-item">
                        <span className="rc-rec-meta-label">达标差距</span>
                        <span className="rc-rec-meta-value rc-rec-score">当前 {rec.currentScore} / 目标 {rec.targetScore}</span>
                      </div> : <div className="rc-rec-meta-item">
                        <span className="rc-rec-meta-label">匹配度</span>
                        <span className="rc-rec-meta-value rc-rec-score">{rec.recommendationScore}</span>
                      </div>}
                      <div className="rc-rec-meta-item">
                        <span className="rc-rec-meta-label">能力节点</span>
                        <span className="rc-rec-meta-value">{rec.capabilityName || rec.capabilityCode}</span>
                      </div>
                    </div>
                    <div className="rc-rec-reason">{rec.reason}</div>
                    {rec.evidenceSnapshot && typeof rec.evidenceSnapshot === "object" && "wrongCount" in rec.evidenceSnapshot && (
                      <div className="rc-rec-evidence">
                        <span>错题 {rec.evidenceSnapshot.wrongCount} 道</span>
                        {(rec.evidenceSnapshot.wrongPoints || []).slice(0, 3).map(point => <span key={point}>{point}</span>)}
                      </div>
                    )}
                  </div>
                  {rec.status === "pending" && (
                    <div className="rc-rec-actions">
                      <button className="rc-confirm-btn" disabled={!!recBusy} onClick={() => void confirmRec(rec.id)}>
                        {recBusy === `confirm-${rec.id}` ? "确认中…" : "确认并推送"}
                      </button>
                      <button className="rc-dismiss-btn" disabled={!!recBusy} onClick={() => void dismissRec(rec.id)}>
                        {recBusy === `dismiss-${rec.id}` ? "…" : "忽略"}
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === "packages" && (
        <section className="rc-pkg-section">
          <div className="rc-pkg-toolbar">
            <button className="rc-toggle-btn" onClick={() => { if (editingId) resetForm(); else setShowForm(v => !v); }}>
              {showForm ? "− 收起表单" : "+ 新建资源包"}
            </button>
          </div>

          {showForm && (
            <div className="rc-form-panel">
              <h3>{editingId ? "编辑资源包" : "创建资源包"}</h3>
              <div className="rc-form-grid">
                <label className="rc-form-item"><span>资源包标题 *</span><input value={form.title} onChange={e => setForm(v => ({ ...v, title: e.target.value }))} placeholder="如：工期索赔计算支架" /></label>
                <label className="rc-form-item"><span>适用起点 *</span>
                  <select value={form.diagnosticLevel} onChange={e => setForm(v => ({ ...v, diagnosticLevel: e.target.value as DiagnosticLevel }))}>
                    <option value="foundation">基础补强</option>
                    <option value="growth">巩固提升</option>
                    <option value="advanced">高阶迁移</option>
                  </select>
                </label>
                <label className="rc-form-item"><span>预计时长（分钟）*</span><input type="number" min={5} max={120} value={form.durationMinutes} onChange={e => setForm(v => ({ ...v, durationMinutes: Number(e.target.value) }))} /></label>
                <label className="rc-form-item"><span>适用工单</span>
                  <select value={form.taskId} onChange={e => setForm(v => ({ ...v, taskId: e.target.value, taskStage: e.target.value ? v.taskStage : "" }))}>
                    {TASK_BIND_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                </label>
                <label className="rc-form-item"><span>适用阶段</span>
                  <select value={form.taskStage} disabled={!form.taskId} onChange={e => setForm(v => ({ ...v, taskStage: e.target.value }))}>
                    {STAGE_BIND_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                </label>
              </div>
              <label className="rc-form-full"><span>资源描述 *</span><textarea value={form.description} onChange={e => setForm(v => ({ ...v, description: e.target.value }))} placeholder="描述这个资源包的学习目标与适用场景" rows={2} /></label>
              <div className="rc-contents">
                <span>内容条目</span>
                {form.contents.map((item, index) => (
                  <div className="rc-content-row" key={index}>
                    <input value={item} onChange={e => setForm(v => ({ ...v, contents: v.contents.map((c, idx) => idx === index ? e.target.value : c) }))} placeholder={`内容条目 ${index + 1}`} />
                    {form.contents.length > 1 && <button type="button" onClick={() => setForm(v => ({ ...v, contents: v.contents.filter((_, idx) => idx !== index) }))}>×</button>}
                  </div>
                ))}
                <button type="button" className="rc-add-content" onClick={() => setForm(v => ({ ...v, contents: [...v.contents, ""] }))}>+ 添加条目</button>
              </div>
              <div className="rc-form-actions">
                <button className="rc-cancel-btn" onClick={resetForm}>取消</button>
                <button className="rc-submit-btn" disabled={formBusy} onClick={() => void submitForm()}>{formBusy ? "保存中…" : editingId ? "保存修改" : "创建资源包"}</button>
              </div>
            </div>
          )}

          {pkgLoading ? (
            <div className="rc-empty"><span>↻</span><p>正在加载资源包…</p></div>
          ) : resourcePackages.length === 0 ? (
            <div className="rc-empty"><span>◇</span><h2>暂无资源包</h2><p>点击上方“+ 新建资源包”创建第一个资源包</p></div>
          ) : (
            <div className="rc-pkg-grid">
              {resourcePackages.map(pkg => (
                <article key={pkg.id} className="rc-pkg-card">
                  <div className="rc-pkg-head">
                  <span className={`rc-pkg-level rc-pkg-level-${pkg.level}`}>适用起点 · {pkg.levelLabel}</span>
                    {taskBindLabel(pkg.taskId, pkg.taskStage) ? <span className="rc-pkg-taskbind">{taskBindLabel(pkg.taskId, pkg.taskStage)}</span> : null}
                    <div className="rc-pkg-actions">
                      <button className="rc-edit-btn" onClick={() => startEdit(pkg)}>编辑</button>
                      <button className="rc-del-btn" disabled={delBusy === `del-${pkg.id}`} onClick={() => void deletePkg(pkg.id, pkg.title)}>{delBusy === `del-${pkg.id}` ? "…" : "删除"}</button>
                    </div>
                  </div>
                  <strong>{pkg.title}</strong>
                  <p>{pkg.description}</p>
                  <ul className="rc-pkg-contents">{pkg.contents.map((c, ci) => <li key={ci}>{typeof c === "string" ? c : (c as { title?: string })?.title || "资源条目"}</li>)}</ul>
                  <div className="rc-pkg-footer">
                    <span>预计 {pkg.durationMinutes} 分钟</span>
                    <b>已触达 {pkg.deliveredCount} 人</b>
                  </div>
                  <button className="rc-push-btn" disabled={pushBusy === `push-${pkg.id}`} onClick={() => void pushPkg(pkg.id, pkg.title)}>
                    {pushBusy === `push-${pkg.id}` ? "推送中…" : "推送并选择必修/推荐"}
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {pushResult && (
        <div className="resource-learning-overlay" role="dialog" aria-modal="true" aria-label="推送结果" onClick={(e) => { if (e.target === e.currentTarget) setPushResult(null); }}>
          <article className="rc-push-result">
            <header>
              <span className="section-kicker">PUSH RESULT · 触达明细</span>
              <h2>《{pushResult.packageTitle}》推送结果</h2>
              <button className="resource-learning-close" onClick={() => setPushResult(null)} aria-label="关闭">×</button>
            </header>
            <div className="rc-push-summary">
              <span>匹配学生 <strong>{pushResult.totalRecipients}</strong> 人</span>
              <span>新增触达 <strong>{pushResult.assignedCount}</strong> 人</span>
              <span>已推送过 <strong>{pushResult.totalRecipients - pushResult.assignedCount}</strong> 人</span>
            </div>
            {pushResult.newlyPushed.length > 0 ? (
              <div className="rc-push-names">
                <span className="rc-push-names-label">本次新增触达学生：</span>
                <div className="rc-push-names-grid">
                  {pushResult.newlyPushed.map((name, i) => (
                    <span key={i} className="rc-push-name-chip">{name}</span>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rc-push-names"><p>所有匹配学生此前已收到该资源包，无新增触达。</p></div>
            )}
            <button className="primary-button" onClick={() => setPushResult(null)}>确认</button>
          </article>
        </div>
      )}

      {activeTab === "effects" && (
        <section className="rc-eff-section">
          {effLoading || !effects ? (
            <div className="rc-empty"><span>↻</span><p>正在加载资源效果…</p></div>
          ) : (
            <>
              <div className="rc-eff-kpi-row">
                <div className="rc-eff-kpi">
                  <span className="rc-eff-kpi-label">总推送</span>
                  <span className="rc-eff-kpi-value">{effects.summary.total}</span>
                </div>
                <div className="rc-eff-kpi rc-eff-kpi-green">
                  <span className="rc-eff-kpi-label">已完成</span>
                  <span className="rc-eff-kpi-value">{effects.summary.completed}</span>
                </div>
                <div className="rc-eff-kpi rc-eff-kpi-blue">
                  <span className="rc-eff-kpi-label">完成率</span>
                  <span className="rc-eff-kpi-value">{effects.summary.completionRate}%</span>
                </div>
                <div className="rc-eff-kpi rc-eff-kpi-red">
                  <span className="rc-eff-kpi-label">已升级</span>
                  <span className="rc-eff-kpi-value">{effects.summary.escalationCount}</span>
                </div>
              </div>

              <div className="rc-eff-status-bar">
                {Object.entries({ assigned: "待学习", learning: "学习中", practice_failed: "练习未达标", transfer_pending: "待迁移", remediation: "补强中", completed: "已完成", escalated: "已升级" }).map(([key, label]) => (
                  effects.summary[key as keyof typeof effects.summary] > 0 && (
                    <div key={key} className={`rc-eff-status-chip rc-eff-status-${key}`}>
                      <span>{label}</span>
                      <b>{effects.summary[key as keyof typeof effects.summary] as number}</b>
                    </div>
                  )
                ))}
              </div>

              <h3 className="rc-eff-subtitle">按资源包统计</h3>
              <div className="rc-eff-pkg-table">
                <div className="rc-eff-pkg-row rc-eff-pkg-header">
                  <span>资源包</span><span>适用起点</span><span>推送</span><span>完成</span><span>转人工</span><span>平均练习分</span>
                </div>
                {effects.packages.map(pkg => (
                  <div key={pkg.id} className="rc-eff-pkg-row">
                    <span className="rc-eff-pkg-title">{pkg.title}</span>
                    <span className={`rc-pkg-level rc-pkg-level-${pkg.diagnosticLevel}`}>{levelLabels[pkg.diagnosticLevel] || pkg.diagnosticLevel}</span>
                    <span>{pkg.totalDeliveries}</span>
                    <span className="rc-eff-green">{pkg.completedCount}</span>
                    <span className="rc-eff-red">{pkg.escalatedCount}</span>
                    <span>{pkg.avgPracticeScore ? Math.round(Number(pkg.avgPracticeScore)) : "—"}</span>
                  </div>
                ))}
              </div>

              {effects.escalations.length > 0 && (
                <>
                  <h3 className="rc-eff-subtitle">升级预警列表</h3>
                  <div className="rc-eff-esc-list">
                    {effects.escalations.map(esc => (
                      <div key={esc.deliveryId} className="rc-eff-esc-card">
                        <div className="rc-eff-esc-student">
                          <strong>{esc.studentName}</strong>
                          <small>{esc.studentNo} · {esc.className}</small>
                        </div>
                        <span className="rc-eff-esc-pkg">{esc.packageTitle}</span>
                        <span className="rc-eff-esc-score">练习 {esc.practiceScore ?? "—"} · {esc.attempts ?? 0} 次</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
