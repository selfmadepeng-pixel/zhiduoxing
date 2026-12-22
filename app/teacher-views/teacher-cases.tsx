"use client";

import { useEffect, useState } from "react";

import { TeacherDataState } from "../components/common";
import type { TeacherCaseRecord } from "../types";


export function TeacherCases({ notify }: { notify: (text: string) => void }) {
  const [cases, setCases] = useState<TeacherCaseRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"manual" | "ai">("manual");
  const [busy, setBusy] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [manual, setManual] = useState({ projectName: "", disputeTitle: "", contractName: "建设工程施工合同", contractAmount: "", claimAmount: "", roleTitle: "项目合约专员", deliverableName: "工程争议研判意见", background: "" });
  const [aiInput, setAiInput] = useState({ topic: "近期工程建设领域热点争议", focus: "合同风险分配、证据链与多方协商" });
  const statusLabel: Record<TeacherCaseRecord["lifecycleStatus"], string> = { draft: "案例草稿", pending_review: "等待审核", approved: "审核通过", published: "已发布", rejected: "已退回" };

  const request = async (path: string, init?: RequestInit) => {
    const token = window.sessionStorage.getItem("qisi_session");
    const response = await fetch(path, { ...init, headers: { Authorization: `Bearer ${token || ""}`, ...(init?.body ? { "Content-Type": "application/json" } : {}) } });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "案例操作失败");
    return result;
  };
  const load = async () => {
    try { setError(""); setCases((await request("/api/teacher/cases")).cases); }
    catch (loadError) { setError(loadError instanceof Error ? loadError.message : "案例列表加载失败"); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    let active = true;
    const token = window.sessionStorage.getItem("qisi_session");
    fetch("/api/teacher/cases", { headers: { Authorization: `Bearer ${token || ""}` } })
      .then(async response => { const result = await response.json(); if (!response.ok) throw new Error(result.message || "案例列表加载失败"); return result; })
      .then(result => { if (active) setCases(result.cases); })
      .catch(loadError => { if (active) setError(loadError instanceof Error ? loadError.message : "案例列表加载失败"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const mutate = async (key: string, path: string, body?: unknown) => {
    setBusy(key);
    try { const result = await request(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) }); notify(result.message); await load(); return true; }
    catch (mutationError) { notify(mutationError instanceof Error ? mutationError.message : "操作失败"); return false; }
    finally { setBusy(""); }
  };
  const createManual = async () => {
    const success = await mutate("manual", "/api/teacher/cases/manual", {
      ...manual,
      hotTopic: "教师根据当前课程与行业问题自建",
      learningObjectives: ["识别争议关键事实", "构建合同证据链", "形成岗位化研判成果"],
      parties: [{ role: "发包人", name: "项目建设单位", stance: "关注合同边界、投资控制与履约风险" }, { role: "承包人", name: "项目施工单位", stance: "主张获得合理补偿并维持施工条件" }, { role: "咨询方", name: "项目咨询机构", stance: "要求证据充分、计算可复核" }],
      events: [{ date: "01.10", title: "合同签订", detail: "项目各方确认合同范围、计价模式和风险分配原则。" }, { date: "03.18", title: "争议发生", detail: manual.background.slice(0, 80) }, { date: "03.25", title: "提交主张", detail: "争议方提交书面材料与金额主张，等待专业复核。" }, { date: "03.30", title: "限时研判", detail: "项目负责人要求形成可复核、可协商的书面意见。" }],
      tasks: ["梳理争议事实与各方立场", "核验合同依据和证据证明目的", "形成研判意见并准备反方质询"],
      sourceNotes: ["教师提供的课程资料与项目背景，审核时需再次核验"],
    });
    if (success) setManual(value => ({ ...value, projectName: "", disputeTitle: "", contractAmount: "", claimAmount: "", background: "" }));
  };

  const [showForm, setShowForm] = useState(true);
  const [casePage, setCasePage] = useState(0);
  const CASE_PAGE_SIZE = 3;
  const charCount = manual.background.length;
  if (loading) return <TeacherDataState loading error="" retry={() => void load()} />;
  if (error) return <TeacherDataState loading={false} error={error} retry={() => void load()} />;
  const totalCasePages = Math.ceil(cases.length / CASE_PAGE_SIZE);
  const pagedCases = cases.slice(casePage * CASE_PAGE_SIZE, casePage * CASE_PAGE_SIZE + CASE_PAGE_SIZE);
  return <div className="page-stack teacher-case-studio">
    <div className="tc-header">
      <div className="tc-header-left"><span className="section-kicker">CASE STUDIO · 教师内容工作流</span><h1>业务案例工坊</h1><p>创建只是起点；审核决定案例能否成为学生任务。</p></div>
      <button className={`tc-toggle-btn ${showForm ? "active" : ""}`} onClick={() => setShowForm(v => !v)}>{showForm ? "− 收起表单" : "+ 新建案例工坊"}</button>
    </div>
    {showForm && <section className="tc-form-panel">
      <div className="tc-form-head"><div className="tc-form-tabs"><button className={mode === "manual" ? "active" : ""} onClick={() => setMode("manual")}>手工创建</button><button className={mode === "ai" ? "active" : ""} onClick={() => setMode("ai")}>✨ AI 热点生成</button></div><span className="tc-form-hint">完善下方信息以生成标准案例库</span></div>
      {mode === "manual" ? <div className="tc-form-body">
        <div className="tc-form-grid">
          <label><span>项目名称 <i className="tc-req">*</i></span><input value={manual.projectName} onChange={event => setManual({ ...manual, projectName: event.target.value })} placeholder="例如：城市更新综合体项目" /></label>
          <label><span>争议主题 <i className="tc-req">*</i></span><input value={manual.disputeTitle} onChange={event => setManual({ ...manual, disputeTitle: event.target.value })} placeholder="例如：工期延误责任与费用索赔" /></label>
          <label><span>合同名称</span><input value={manual.contractName} onChange={event => setManual({ ...manual, contractName: event.target.value })} /></label>
          <label><span>学生岗位</span><input value={manual.roleTitle} onChange={event => setManual({ ...manual, roleTitle: event.target.value })} /></label>
          <label><span>合同金额（万元）</span><input type="number" value={manual.contractAmount} onChange={event => setManual({ ...manual, contractAmount: event.target.value })} /></label>
          <label><span>争议金额（万元）</span><input type="number" value={manual.claimAmount} onChange={event => setManual({ ...manual, claimAmount: event.target.value })} /></label>
        </div>
        <label className="tc-form-wide"><span>完整案例背景（至少80字）<i className={charCount >= 80 ? "tc-char-count done" : "tc-char-count"}>{charCount}/80 字</i></span><textarea value={manual.background} onChange={event => setManual({ ...manual, background: event.target.value })} placeholder="写明项目阶段、合同模式、争议起因、各方主张、现有材料和需要学生解决的问题…" /></label>
        <div className="tc-form-grid tc-form-bottom">
          <label className="tc-form-span2"><span>交付成果</span><input value={manual.deliverableName} onChange={event => setManual({ ...manual, deliverableName: event.target.value })} /></label>
          <div className="tc-form-submit"><button className="primary-button" disabled={busy === "manual"} onClick={() => void createManual()}>{busy === "manual" ? "正在保存…" : "保存为案例草稿"}</button></div>
        </div>
      </div>
      : <div className="tc-ai-builder"><div className="tc-ai-header"><span className="tc-ai-orb">AI</span><div><h2>从近期行业热点生成教学案例</h2><p>系统将联网检索公开热点并进行教学化改编。生成结果必须由教师审核，不会自动发布。</p></div></div><label><span>热点方向</span><input value={aiInput.topic} onChange={event => setAiInput({ ...aiInput, topic: event.target.value })} /></label><label><span>教学侧重点</span><textarea value={aiInput.focus} onChange={event => setAiInput({ ...aiInput, focus: event.target.value })} /></label><button className="primary-button" disabled={busy === "ai"} onClick={() => void mutate("ai", "/api/teacher/cases/generate", aiInput)}>{busy === "ai" ? "正在检索热点并生成…" : "生成待审案例"}</button></div>}
    </section>}
    <section className="tc-list"><div className="panel-heading"><div><span className="section-kicker">REVIEW QUEUE</span><h2>案例版本、审核与兼容性</h2></div><span>{cases.length} 个版本</span></div>
      {pagedCases.map(item => <article key={item.id} className={`tc-card ${item.lifecycleStatus}`}>
        <div className="tc-card-main">
          <div className="tc-card-top">
            <div className="tc-card-meta"><span className={`tc-badge ${item.lifecycleStatus}`}>{statusLabel[item.lifecycleStatus]}</span><span className="tc-origin">{item.origin === "ai" ? "AI 生成" : "教师创建"}</span><small>{item.creatorName}</small></div>
            <h3>{item.project} · {item.disputeTitle}</h3>
            <p className="tc-card-summary">{item.background}</p>
          </div>
          <div className="tc-card-bottom">
            <div className="tc-pills"><span className="tc-pill">👥 {item.parties.length} 参与方</span><span className="tc-pill">⚡ {item.events.length} 事件</span><span className="tc-pill">📑 {item.evidence.length} 证据</span><span className="tc-pill">模板兼容 · 待实例选择</span></div>
            <button className="link-button" onClick={() => setExpanded(expanded === item.id ? null : item.id)}>{expanded === item.id ? "收起审核材料 ↑" : "查看完整案例材料 →"}</button>
          </div>
        </div>
        <aside className="tc-card-side">
          <div className="tc-side-info">
            <span className="tc-side-label">热点搜索背景</span><p className="tc-side-clamp">{item.hotTopic || "教师自建情境"}</p>
            <span className="tc-side-label">学生交付成果</span><strong>{item.deliverable.name}</strong>
          </div>
          <div className="tc-side-actions">
            {["draft", "pending_review", "rejected"].includes(item.lifecycleStatus) && <><button className="tc-btn-indigo" disabled={busy === `review-${item.id}`} onClick={() => void mutate(`review-${item.id}`, `/api/teacher/cases/${item.id}/review`, { decision: "approve", comment: "事实完整、证据用途清晰、适合当前教学目标" })}>审核通过</button><button className="tc-btn-reject" disabled={busy === `review-${item.id}`} onClick={() => void mutate(`review-${item.id}`, `/api/teacher/cases/${item.id}/review`, { decision: "reject", comment: "需补充来源核验或证据细节" })}>退回</button></>}
            {item.lifecycleStatus === "approved" && <button className="tc-btn-emerald" disabled={busy === `publish-${item.id}`} onClick={() => void mutate(`publish-${item.id}`, `/api/teacher/cases/${item.id}/publish`)}>{busy === `publish-${item.id}` ? "发布中…" : "发布案例"}</button>}
            {item.lifecycleStatus === "published" && <div className="tc-case-ready"><span>✓ 内容资产可用</span><small>请在“教学实例”中选择为主案例、备用案例或迁移案例。</small></div>}
          </div>
        </aside>
        {expanded === item.id && <div className="tc-card-detail"><section><span>参与方立场</span>{item.parties.map(party => <p key={`${party.role}-${party.name}`}><b>{party.role} · {party.name}</b>{party.stance}</p>)}</section><section><span>证据与证明目的</span>{item.evidence.map(evidence => <p key={evidence.code}><b>{evidence.code} · {evidence.name}</b>{evidence.purpose}</p>)}</section><section><span>公开热点线索</span>{item.sourceNotes.map(note => <p key={note}>{note}</p>)}</section></div>}
      </article>)}
      {totalCasePages > 1 && <div className="tc-pagination"><button disabled={casePage === 0} onClick={() => setCasePage(p => p - 1)}>‹ 上一页</button><span>第 {casePage + 1} / {totalCasePages} 页</span><button disabled={casePage >= totalCasePages - 1} onClick={() => setCasePage(p => p + 1)}>下一页 ›</button></div>}
    </section>
  </div>;
}

