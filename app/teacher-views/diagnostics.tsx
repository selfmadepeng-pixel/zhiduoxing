"use client";

import { teacherFetch } from "../teacher-context";

import { useEffect, useState } from "react";

import { TeacherDataState } from "../components/common";
import type { BankQuestion, DiagnosticLevel, DiagnosticPaperSummary, DiagnosticResponse } from "../types";

const dgIcons = {
  bank: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></svg>,
  check: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><path d="m9 11 3 3L22 4" /></svg>,
  cap: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="m22 10-10-5L2 10l10 5 10-5z" /><path d="M6 12.5V17c0 1.66 2.69 3 6 3s6-1.34 6-3v-4.5" /></svg>,
  clock: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></svg>,
  spark: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9L12 2z" /><path d="M19.5 14.5l.8 2.7 2.7.8-2.7.8-.8 2.7-.8-2.7-2.7-.8 2.7-.8.8-2.7z" opacity=".55" /></svg>,
  search: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>,
};

export function TeacherDiagnostics({ notify }: { notify: (text: string) => void }) {
  const [questions, setQuestions] = useState<BankQuestion[]>([]);
  const [teachingCase, setTeachingCase] = useState<{ id: number; title: string } | null>(null);
  const [papers, setPapers] = useState<DiagnosticPaperSummary[]>([]);
  const [responses, setResponses] = useState<DiagnosticResponse[]>([]);
  const [responsePaperId, setResponsePaperId] = useState<number | null>(null);
  const [expandedResponse, setExpandedResponse] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [title, setTitle] = useState("工单 5.2.2 · 课前诊断卷");
  const [studentSearch, setStudentSearch] = useState("");
  const [respPage, setRespPage] = useState(0);
  const [respStatusFilter, setRespStatusFilter] = useState<"all" | "completed" | "assigned">("completed");
  const RESP_PAGE_SIZE = 10;
  const [activeMode, setActiveMode] = useState<"creator" | "analytics">("creator");
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [viewMode, setViewMode] = useState<"list" | "card">("list");
  const [bankSearch, setBankSearch] = useState("");
  const [filterCase, setFilterCase] = useState("all");
  const [filterType, setFilterType] = useState("all");
  const [filterDiff, setFilterDiff] = useState("all");
  const [filterPoint, setFilterPoint] = useState("all");
  const [previewQ, setPreviewQ] = useState<BankQuestion | null>(null);
  const [showAllPoints, setShowAllPoints] = useState(false);
  const request = async (path: string, body?: unknown) => {
    const token = window.sessionStorage.getItem("qisi_session");
    const response = await teacherFetch(path, { method: body === undefined ? "GET" : "POST", headers: { Authorization: `Bearer ${token || ""}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "操作失败");
    return result;
  };
  const loadResponses = async (paperId?: number | null) => {
    const data = await request(`/api/teacher/diagnostics/responses${paperId ? `?paperId=${paperId}` : ""}`);
    setResponses(data.responses || []);
    setResponsePaperId(data.selectedPaperId || null);
  };
  const load = async () => {
    try {
      const data = await request("/api/teacher/questions");
      setQuestions(data.questions);
      setTeachingCase(data.teachingCase || null);
      setPapers(data.papers || []);
      await loadResponses(responsePaperId);
    } catch (e) { notify(e instanceof Error ? e.message : "诊断卷加载失败"); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
    // Initial workspace load is intentionally run once; later refreshes are driven by explicit actions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toggle = (id: number) => setSelected(value => {
    if (value.includes(id)) return value.filter(item => item !== id);
    if (value.length >= 5) { notify("课前快速诊断最多选择 5 题"); return value; }
    return [...value, id];
  });
  const changeResponsePaper = async (id: number) => {
    setResponsePaperId(id); setBusy("responses"); setRespPage(0);
    try { await loadResponses(id); }
    catch (e) { notify(e instanceof Error ? e.message : "作答明细加载失败"); }
    finally { setBusy(""); }
  };
  const approvedQuestions = questions.filter(q => q.status === "approved" && q.caseId === teachingCase?.id && ["judgment", "single_choice"].includes(q.presentationType));
  const selectedQuestions = selected.map(id => approvedQuestions.find(q => q.id === id)).filter((q): q is BankQuestion => Boolean(q));
  const conceptCount = selectedQuestions.filter(q => q.questionKind === "concept").length;
  const transferCount = selectedQuestions.length - conceptCount;
  const singleCount = selectedQuestions.filter(q => q.presentationType === "single_choice").length;
  const judgmentCount = selectedQuestions.filter(q => q.presentationType === "judgment").length;
  const allPoints = Array.from(new Set(approvedQuestions.map(q => q.knowledgePoint)));
  const coveredPoints = new Set(selectedQuestions.map(q => q.knowledgePoint));
  const estimatedMinutes = Math.round(selectedQuestions.length * 1.5);
  const diffStats = ([["foundation", "基础"], ["growth", "巩固"], ["advanced", "高阶"]] as const).map(([key, label]) => ({ key, label, count: selectedQuestions.filter(q => q.difficulty === key).length }));
  const pointCoverage = allPoints.map(point => ({ point, total: approvedQuestions.filter(q => q.knowledgePoint === point).length, chosen: selectedQuestions.filter(q => q.knowledgePoint === point).length })).sort((a, b) => (b.chosen > 0 ? 1 : 0) - (a.chosen > 0 ? 1 : 0) || b.total - a.total);
  const visibleCoverage = showAllPoints ? pointCoverage : pointCoverage.slice(0, 5);
  const caseOptions = Array.from(new Set(approvedQuestions.map(q => q.caseTitle || "未关联案例")));
  const filteredQuestions = approvedQuestions.filter(q => {
    const kw = bankSearch.trim();
    if (kw && !q.stem.includes(kw) && !q.knowledgePoint.includes(kw) && !q.tags.some(tag => tag.includes(kw))) return false;
    if (filterCase !== "all" && (q.caseTitle || "未关联案例") !== filterCase) return false;
    if (filterType !== "all" && q.presentationType !== filterType) return false;
    if (filterDiff !== "all" && q.difficulty !== filterDiff) return false;
    if (filterPoint !== "all" && q.knowledgePoint !== filterPoint) return false;
    return true;
  });
  const filteredGroups = Object.entries(filteredQuestions.reduce<Record<string, BankQuestion[]>>((groups, q) => {
    const key = q.caseTitle || "未关联案例";
    (groups[key] ||= []).push(q);
    return groups;
  }, {}));
  const hasFilters = bankSearch.trim() !== "" || filterCase !== "all" || filterType !== "all" || filterDiff !== "all" || filterPoint !== "all";
  const clearFilters = () => { setBankSearch(""); setFilterCase("all"); setFilterType("all"); setFilterDiff("all"); setFilterPoint("all"); };
  const tips: string[] = [];
  if (selected.length < 3) tips.push(`还需补充 ${3 - selected.length} 题，快速诊断至少需要 3 题`);
  else if (selected.length > 5) tips.push(`已选 ${selected.length} 题，超过 5 题上限，请精简`);
  const weakPoint = pointCoverage.find(p => p.total >= 2 && p.chosen === 0);
  if (weakPoint && selected.length >= 3) tips.push(`知识点「${weakPoint.point}」覆盖不足，建议补充`);
  const globalNum = (q: BankQuestion) => approvedQuestions.findIndex(item => item.id === q.id) + 1;
  const structureChecks = [
    { label: "题量", value: `${selected.length} 题`, ok: selected.length >= 3 && selected.length <= 5, hint: "要求 3–5 题" },
    { label: "题型结构", value: `单选 ${singleCount} · 判断 ${judgmentCount}`, ok: singleCount > 0 || judgmentCount > 0, hint: "诊断只保留基础客观题" },
    { label: "概念 / 情景", value: `${conceptCount} / ${transferCount}`, ok: conceptCount > 0 && transferCount > 0, hint: "兼顾概念识别与基础情景理解" },
    { label: "知识点覆盖", value: `${coveredPoints.size}/${allPoints.length}`, ok: allPoints.length === 0 || coveredPoints.size >= Math.min(4, allPoints.length), hint: "覆盖越全，分层越准" },
    { label: "预计时长", value: `${estimatedMinutes} 分钟`, ok: estimatedMinutes > 0 && estimatedMinutes <= 20, hint: "课前诊断建议 20 分钟内" },
  ];
  const smartFill = (fromScratch: boolean) => {
    const base = fromScratch ? [] : [...selected];
    if (!fromScratch && base.length >= 5) { notify("已选题目已达 5 题上限"); return; }
    const target = fromScratch ? 5 : Math.min(5, Math.max(3, base.length + 2));
    const caseOf = (q: BankQuestion) => q.caseTitle || "未关联案例";
    const baseQuestions = approvedQuestions.filter(q => base.includes(q.id));
    const activeCase = filterCase !== "all" ? filterCase
      : baseQuestions.length ? caseOf(baseQuestions[0])
      : caseOptions.filter(c => c !== "未关联案例").map(c => ({ c, n: approvedQuestions.filter(q => caseOf(q) === c).length })).sort((a, b) => b.n - a.n)[0]?.c ?? caseOptions[0];
    const pool = approvedQuestions.filter(q => !base.includes(q.id) && caseOf(q) === activeCase);
    if (!pool.length) { notify(`案例「${activeCase}」内暂无可补充的题目，请切换案例或手动选题`); return; }
    const covered = new Set(baseQuestions.map(q => q.knowledgePoint));
    let concept = baseQuestions.filter(q => q.questionKind === "concept").length;
    let transfer = baseQuestions.length - concept;
    const additions: number[] = [];
    for (const q of pool) {
      if (base.length + additions.length >= target) break;
      if (covered.has(q.knowledgePoint)) continue;
      additions.push(q.id); covered.add(q.knowledgePoint);
      if (q.questionKind === "concept") concept++; else transfer++;
    }
    for (const q of pool) {
      if (base.length + additions.length >= target) break;
      if (additions.includes(q.id)) continue;
      if ((concept <= transfer) === (q.questionKind === "concept")) { additions.push(q.id); if (q.questionKind === "concept") concept++; else transfer++; }
    }
    for (const q of pool) {
      if (base.length + additions.length >= target) break;
      if (!additions.includes(q.id)) additions.push(q.id);
    }
    if (!additions.length) { notify("暂无可补充的合适题目"); return; }
    const beforePoints = new Set(baseQuestions.map(q => q.knowledgePoint));
    const newPoints = Array.from(new Set(approvedQuestions.filter(q => additions.includes(q.id)).map(q => q.knowledgePoint).filter(p => !beforePoints.has(p))));
    setSelected(fromScratch ? additions : [...base, ...additions]);
    setStep(1);
    notify(newPoints.length ? `已在案例「${activeCase}」内智能${fromScratch ? "组卷" : "补充"} ${additions.length} 题，新增覆盖知识点：${newPoints.join("、")}` : `已在案例「${activeCase}」内智能${fromScratch ? "组卷" : "补充"} ${additions.length} 题`);
  };
  const moveQuestion = (id: number, dir: -1 | 1) => setSelected(prev => {
    const idx = prev.indexOf(id);
    const next = idx + dir;
    if (idx < 0 || next < 0 || next >= prev.length) return prev;
    const copy = [...prev];
    [copy[idx], copy[next]] = [copy[next], copy[idx]];
    return copy;
  });
  const removeQuestion = (id: number) => setSelected(prev => prev.filter(item => item !== id));
  const publish = async () => {
    setBusy("publish");
    try {
      const data = await request("/api/teacher/diagnostics/publish", { title, questionIds: selected });
      notify(data.message);
      setSelected([]); setStep(1); setActiveMode("analytics");
      await load();
    } catch (e) { notify(e instanceof Error ? e.message : "发布失败"); }
    finally { setBusy(""); }
  };
  const diagnosticLevelName = (level: DiagnosticLevel | null) => level === null ? "等待作答" : level === "foundation" ? "基础补强" : level === "advanced" ? "高阶迁移" : "巩固提升";
  const statusFilteredResponses = responses.filter(r => {
    if (respStatusFilter === "completed") return r.status === "completed";
    if (respStatusFilter === "assigned") return r.status === "assigned";
    return true;
  }).filter(r => !studentSearch.trim() || r.studentName.includes(studentSearch.trim()) || r.studentNo.includes(studentSearch.trim()));
  const respTotalPages = Math.max(1, Math.ceil(statusFilteredResponses.length / RESP_PAGE_SIZE));
  const respPageIdx = Math.min(respPage, respTotalPages - 1);
  const visibleResponses = statusFilteredResponses.slice(respPageIdx * RESP_PAGE_SIZE, (respPageIdx + 1) * RESP_PAGE_SIZE);
  const completedCount = responses.filter(r => r.status === "completed").length;
  const assignedCount = responses.filter(r => r.status === "assigned").length;
  if (loading) return <TeacherDataState loading error="" retry={() => void load()} />;

  return (
    <div className="page-stack dg-dashboard">
      <header className="dg-header">
        <div>
          <span className="dg-kicker">DIAGNOSTIC PAPER · 诊断组卷</span>
          <h1>诊断组卷</h1>
          <p>只选择概念题和基础情景理解题，快速发布 3—5 题诊断并查看作答结果。</p>
        </div>
      </header>

      <nav className="dg-mode-tabs">
        <button className={activeMode === "creator" ? "active" : ""} onClick={() => setActiveMode("creator")}>
          新建与组卷工作台
        </button>
        <button className={activeMode === "analytics" ? "active" : ""} onClick={() => setActiveMode("analytics")}>
          已发试卷与作答分析
          {papers.length > 0 && <span className="dg-tab-badge">{papers.length}</span>}
        </button>
      </nav>

      {activeMode === "creator" && (
        <div className="dg-creator">
          <nav className="dg-stepper" aria-label="组卷流程">
            <button type="button" className={step === 1 ? "dg-step active" : step > 1 ? "dg-step done" : "dg-step"} onClick={() => setStep(1)}>
              <span className="dg-step-num">{step > 1 ? "✓" : "1"}</span>
              <span className="dg-step-label">选择题目</span>
            </button>
            <span className={step > 1 ? "dg-step-line done" : "dg-step-line"} />
            <button type="button" className={step === 2 ? "dg-step active" : step > 2 ? "dg-step done" : "dg-step"} onClick={() => step > 1 && setStep(2)} disabled={step < 2}>
              <span className="dg-step-num">{step > 2 ? "✓" : "2"}</span>
              <span className="dg-step-label">检查结构</span>
            </button>
            <span className={step > 2 ? "dg-step-line done" : "dg-step-line"} />
            <button type="button" className={step === 3 ? "dg-step active" : "dg-step"} onClick={() => step > 2 && setStep(3)} disabled={step < 3}>
              <span className="dg-step-num">3</span>
              <span className="dg-step-label">发布诊断</span>
            </button>
          </nav>

          {step === 1 && (
            <>
              <section className="dg-metrics">
                <div className="dg-metric">
                  <span className="dg-metric-icon i-bank">{dgIcons.bank}</span>
                  <div><strong>{approvedQuestions.length}<small>题</small></strong><span>题库总量</span></div>
                </div>
                <div className="dg-metric">
                  <span className="dg-metric-icon i-pick">{dgIcons.check}</span>
                  <div><strong className={selected.length >= 3 && selected.length <= 5 ? "dg-ok" : ""}>{selected.length}<small>题</small></strong><span>已选题目</span></div>
                </div>
                <div className="dg-metric">
                  <span className="dg-metric-icon i-point">{dgIcons.cap}</span>
                  <div><strong>{coveredPoints.size}<small>/{allPoints.length}</small></strong><span>覆盖知识点</span></div>
                </div>
                <div className="dg-metric">
                  <span className="dg-metric-icon i-time">{dgIcons.clock}</span>
                  <div><strong>{estimatedMinutes}<small>分钟</small></strong><span>预计完成时间</span></div>
                </div>
              </section>

              <div className="dg-stage1">
                <section className="dg-bank">
                  <div className="dg-bank-head">
                    <h3>题库选题</h3>
                    <div className="dg-bank-head-actions">
                      <div className="dg-view-toggle">
                        <button type="button" className={viewMode === "list" ? "active" : ""} onClick={() => setViewMode("list")}>列表</button>
                        <button type="button" className={viewMode === "card" ? "active" : ""} onClick={() => setViewMode("card")}>卡片</button>
                      </div>
                      <button type="button" className="dg-ai-fill-btn compact" disabled={!approvedQuestions.length} onClick={() => smartFill(true)}>{dgIcons.spark}AI 智能组卷</button>
                    </div>
                  </div>
                  <div className="dg-bank-toolbar">
                    <div className="dg-bank-search">
                      {dgIcons.search}
                      <input placeholder="搜索题目、知识点或标签" value={bankSearch} onChange={event => setBankSearch(event.target.value)} aria-label="搜索题目" />
                    </div>
                    <div className="dg-bank-filters">
                      <select value={filterCase} onChange={event => setFilterCase(event.target.value)} aria-label="按案例筛选">
                        <option value="all">案例 · 全部</option>
                        {caseOptions.map(item => <option key={item} value={item}>{item}</option>)}
                      </select>
                      <select value={filterType} onChange={event => setFilterType(event.target.value)} aria-label="按题型筛选">
                        <option value="all">题型 · 全部</option>
                        <option value="single_choice">单选题</option>
                        <option value="judgment">判断题</option>
                      </select>
                      <select value={filterDiff} onChange={event => setFilterDiff(event.target.value)} aria-label="按难度筛选">
                        <option value="all">难度 · 全部</option>
                        <option value="foundation">基础补强</option>
                        <option value="growth">巩固提升</option>
                        <option value="advanced">高阶迁移</option>
                      </select>
                      <select value={filterPoint} onChange={event => setFilterPoint(event.target.value)} aria-label="按知识点筛选">
                        <option value="all">知识点 · 全部</option>
                        {allPoints.map(item => <option key={item} value={item}>{item}</option>)}
                      </select>
                      {hasFilters && <button type="button" className="dg-bank-clear" onClick={clearFilters}>清空</button>}
                    </div>
                    {hasFilters && (
                      <div className="dg-filter-chips">
                        {bankSearch.trim() !== "" && <span className="dg-chip">关键词: {bankSearch.trim()}<button type="button" onClick={() => setBankSearch("")} aria-label="移除关键词筛选">×</button></span>}
                        {filterCase !== "all" && <span className="dg-chip">案例: {filterCase}<button type="button" onClick={() => setFilterCase("all")} aria-label="移除案例筛选">×</button></span>}
                        {filterType !== "all" && <span className="dg-chip">题型: {filterType === "single_choice" ? "单选题" : "判断题"}<button type="button" onClick={() => setFilterType("all")} aria-label="移除题型筛选">×</button></span>}
                        {filterDiff !== "all" && <span className="dg-chip">难度: {filterDiff === "foundation" ? "基础补强" : filterDiff === "growth" ? "巩固提升" : "高阶迁移"}<button type="button" onClick={() => setFilterDiff("all")} aria-label="移除难度筛选">×</button></span>}
                        {filterPoint !== "all" && <span className="dg-chip">知识点: {filterPoint}<button type="button" onClick={() => setFilterPoint("all")} aria-label="移除知识点筛选">×</button></span>}
                        <button type="button" className="dg-chip-clear" onClick={clearFilters}>清空全部</button>
                      </div>
                    )}
                  </div>
                  {approvedQuestions.length === 0 ? (
                    <div className="dg-empty"><span>暂无已审核题目</span><small>请先在案例题库页面审核通过题目</small></div>
                  ) : filteredGroups.length === 0 ? (
                    <div className="dg-empty"><span>没有符合筛选条件的题目</span><small>试试调整搜索词或清空筛选条件</small></div>
                  ) : (
                    <div className="dg-bank-groups">
                      {filteredGroups.map(([caseName, caseQuestions]) => (
                        <div className="dg-bank-group" key={caseName}>
                          <div className="dg-bank-group-head">
                            <span className="dg-bank-group-name">{caseName}</span>
                            <span className="dg-bank-group-count">{caseQuestions.length} 题 · 已选 {caseQuestions.filter(q => selected.includes(q.id)).length}</span>
                          </div>
                          {viewMode === "list" ? (
                            <div className="dg-qrows">
                              {caseQuestions.map(q => (
                                <div className={selected.includes(q.id) ? "dg-qrow selected" : "dg-qrow"} key={q.id} onClick={() => toggle(q.id)}>
                                  <span className="dg-qcheck">{selected.includes(q.id) ? "✓" : ""}</span>
                                  <span className="dg-qrow-num">Q{String(globalNum(q)).padStart(3, "0")}</span>
                                  <div className="dg-qrow-body">
                                    <p className="dg-qrow-stem">{q.stem}</p>
                                    <div className="dg-qrow-meta">
                                      <span className="dg-badge dg-badge-type">{q.answerTypeLabel}</span>
                                      <span className="dg-badge dg-badge-kind">{q.questionKindLabel}</span>
                                      <span className={`dg-badge dg-diff-${q.difficulty}`}>{q.difficultyLabel}</span>
                                      <span className="dg-qrow-point">知识点 · {q.knowledgePoint}</span>
                                    </div>
                                  </div>
                                  <div className="dg-qrow-actions">
                                    <button type="button" className="dg-row-btn" onClick={event => { event.stopPropagation(); setPreviewQ(q); }}>预览</button>
                                    <button type="button" className={selected.includes(q.id) ? "dg-row-btn added" : "dg-row-btn add"} onClick={event => { event.stopPropagation(); toggle(q.id); }}>{selected.includes(q.id) ? "已加入" : "加入"}</button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="dg-qcards">
                              {caseQuestions.map(q => (
                                <div className={selected.includes(q.id) ? "dg-qcard selected" : "dg-qcard"} key={q.id} onClick={() => toggle(q.id)}>
                                  <div className="dg-qcard-top">
                                    <span className="dg-qcheck">{selected.includes(q.id) ? "✓" : ""}</span>
                                    <span className="dg-qrow-num">Q{String(globalNum(q)).padStart(3, "0")}</span>
                                    <span className="dg-badge dg-badge-type">{q.answerTypeLabel}</span>
                                    <span className={`dg-badge dg-diff-${q.difficulty}`}>{q.difficultyLabel}</span>
                                  </div>
                                  <p className="dg-qcard-stem">{q.stem}</p>
                                  <div className="dg-qcard-foot">
                                    <span className="dg-qrow-point">知识点 · {q.knowledgePoint}</span>
                                    <button type="button" className={selected.includes(q.id) ? "dg-row-btn added" : "dg-row-btn add"} onClick={event => { event.stopPropagation(); toggle(q.id); }}>{selected.includes(q.id) ? "已加入" : "加入"}</button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <aside className="dg-side">
                  <div className="dg-side-card">
                    <header className="dg-side-head">
                      <h4>本次诊断卷</h4>
                      <span className={selected.length >= 3 && selected.length <= 5 ? "ok" : ""}>已选 {selected.length}/5 题</span>
                    </header>
                    <div className="dg-side-stats">
                      <div><strong>{singleCount}</strong><span>单选题</span></div>
                      <div><strong>{judgmentCount}</strong><span>判断题</span></div>
                      <div><strong>{coveredPoints.size}</strong><span>知识点</span></div>
                      <div><strong>{estimatedMinutes}<em>分</em></strong><span>预计时长</span></div>
                    </div>
                  </div>
                  <div className="dg-side-card">
                    <header className="dg-side-head"><h4>难度分布</h4></header>
                    {selected.length === 0 ? <p className="dg-side-empty">选择题目后展示分布</p> : diffStats.map(item => (
                      <div className="dg-dist-row" key={item.key}>
                        <span>{item.label}</span>
                        <div className="dg-dist-bar"><i className={`df-${item.key}`} style={{ width: `${Math.round((item.count / selected.length) * 100)}%` }} /></div>
                        <b>{Math.round((item.count / selected.length) * 100)}%</b>
                      </div>
                    ))}
                  </div>
                  <div className="dg-side-card">
                    <header className="dg-side-head"><h4>知识点覆盖</h4><span>已覆盖 {coveredPoints.size}/{allPoints.length}</span></header>
                    {allPoints.length === 0 ? <p className="dg-side-empty">题库暂无知识点</p> : visibleCoverage.map(item => (
                      <div className="dg-cov-row" key={item.point}>
                        <span title={item.point}>{item.point}</span>
                        <div className="dg-cov-bar"><i style={{ width: `${(item.chosen / item.total) * 100}%` }} /></div>
                        <b>{item.chosen}/{item.total}</b>
                      </div>
                    ))}
                    {pointCoverage.length > 5 && <button type="button" className="dg-cov-more" onClick={() => setShowAllPoints(value => !value)}>{showAllPoints ? "收起知识点" : "查看全部知识点"}</button>}
                  </div>
                  {tips.length > 0 && (
                    <div className="dg-notice">
                      <span className="dg-notice-icon">!</span>
                      <div>{tips.map(text => <p key={text}>{text}</p>)}</div>
                    </div>
                  )}
                  <div className="dg-side-actions">
                    <button type="button" className="dg-ai-fill-btn" disabled={!approvedQuestions.length} onClick={() => smartFill(false)}>{dgIcons.spark}AI 补充缺口</button>
                    <button type="button" className="dg-next-btn" disabled={selected.length === 0} onClick={() => setStep(2)}>下一步：检查结构 →</button>
                  </div>
                </aside>
              </div>
            </>
          )}

          {step === 2 && (
            <div className="dg-stage2">
              <section className="dg-panel-card">
                <header className="dg-structure-head">
                  <div>
                    <h3>试卷结构检查</h3>
                    <p>检查题量、题型配比与知识点覆盖，调整题目顺序后进入发布。</p>
                  </div>
                  <span className="dg-structure-badge">{selected.length} 题 · 约 {estimatedMinutes} 分钟</span>
                </header>
                <div className="dg-structure-grid">
                  {structureChecks.map(item => (
                    <div className={item.ok ? "dg-structure-item ok" : "dg-structure-item warn"} key={item.label}>
                      <span>{item.ok ? "✓" : "!"} {item.label}</span>
                      <strong>{item.value}</strong>
                      <small>{item.hint}</small>
                    </div>
                  ))}
                </div>
              </section>
              <section className="dg-panel-card">
                <header className="dg-structure-head">
                  <div>
                    <h3>题目顺序</h3>
                    <p>使用上下按钮调整作答顺序，移除的题目可回到第一步重新加入。</p>
                  </div>
                </header>
                {selectedQuestions.length === 0 ? (
                  <div className="dg-empty"><span>尚未选择题目</span><small>回到第一步从题库选题</small></div>
                ) : (
                  <div className="dg-order-list">
                    {selectedQuestions.map((q, i) => (
                      <div className="dg-order-item" key={q.id}>
                        <span className="dg-order-num">Q{i + 1}</span>
                        <div className="dg-order-body">
                          <p>{q.stem}</p>
                          <div className="dg-order-meta">
                            <span className="dg-badge dg-badge-type">{q.answerTypeLabel}</span>
                            <span className="dg-badge dg-badge-kind">{q.questionKindLabel}</span>
                            <span className={`dg-badge dg-diff-${q.difficulty}`}>{q.difficultyLabel}</span>
                            <span className="dg-order-point">知识点 · {q.knowledgePoint}</span>
                          </div>
                        </div>
                        <div className="dg-order-actions">
                          <button type="button" disabled={i === 0} onClick={() => moveQuestion(q.id, -1)} aria-label="上移">↑</button>
                          <button type="button" disabled={i === selectedQuestions.length - 1} onClick={() => moveQuestion(q.id, 1)} aria-label="下移">↓</button>
                          <button type="button" className="remove" onClick={() => removeQuestion(q.id)}>移除</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
              <footer className="dg-step-foot">
                <button type="button" className="dg-back-btn" onClick={() => setStep(1)}>← 上一步</button>
                <button type="button" className="dg-next-btn" disabled={selected.length < 3 || selected.length > 5} onClick={() => setStep(3)}>下一步：发布诊断 →</button>
              </footer>
            </div>
          )}

          {step === 3 && (
            <div className="dg-stage3">
              <section className="dg-panel-card">
                <header className="dg-structure-head">
                  <div>
                    <h3>发布课前诊断卷</h3>
                    <p>确认试卷信息后发布，全班学生将在课前收到诊断任务并自动初筛分层。</p>
                  </div>
                  <span className="dg-structure-badge">{selected.length} 题 · 约 {estimatedMinutes} 分钟</span>
                </header>
                <label className="dg-publish-field">
                  <span>诊断卷名称</span>
                  <input value={title} onChange={event => setTitle(event.target.value)} placeholder="输入诊断卷名称" aria-label="诊断卷名称" />
                </label>
                <div className="dg-publish-summary">
                  <div><span>题目数量</span><strong>{selected.length} 题</strong></div>
                  <div><span>题型构成</span><strong>单选 {singleCount} · 判断 {judgmentCount}</strong></div>
                  <div><span>概念 / 情景</span><strong>{conceptCount} / {transferCount}</strong></div>
                  <div><span>知识点覆盖</span><strong>{coveredPoints.size}/{allPoints.length}</strong></div>
                  <div><span>难度分布</span><strong>{diffStats.map(item => `${item.label} ${item.count}`).join(" · ")}</strong></div>
                </div>
              </section>
              <section className="dg-panel-card">
                <header className="dg-structure-head">
                  <div>
                    <h3>最终题目清单</h3>
                    <p>学生将按以下顺序作答。</p>
                  </div>
                </header>
                <div className="dg-final-table">
                  <div className="dg-final-tr dg-final-thead">
                    <span>序号</span>
                    <span>题型</span>
                    <span>题干</span>
                    <span>知识点</span>
                    <span>难度</span>
                  </div>
                  {selectedQuestions.map((q, i) => (
                    <div className="dg-final-tr" key={q.id}>
                      <span className="dg-final-num">{String(i + 1).padStart(2, "0")}</span>
                      <span><span className="dg-badge dg-badge-type">{q.answerTypeLabel}</span></span>
                      <span className="dg-final-stem" title={q.stem}>{q.stem}</span>
                      <span className="dg-final-kp" title={q.knowledgePoint}>{q.knowledgePoint}</span>
                      <span><span className={`dg-badge dg-diff-${q.difficulty}`}>{q.difficultyLabel}</span></span>
                    </div>
                  ))}
                </div>
              </section>
              <footer className="dg-step-foot">
                <button type="button" className="dg-back-btn" onClick={() => setStep(2)}>← 上一步</button>
                <button type="button" className="dg-publish-main" disabled={selected.length < 3 || selected.length > 5 || busy === "publish" || title.trim() === ""} onClick={() => void publish()}>
                  {busy === "publish" ? "发布中…" : "确认发布诊断卷"}
                </button>
              </footer>
            </div>
          )}
        </div>
      )}

      {activeMode === "analytics" && (
        <div className="dg-analytics">
          <section className="dg-papers-row">
            <h3 className="dg-section-title">已发布诊断卷 ({papers.length} 份)</h3>
            {papers.length === 0 ? (
              <div className="dg-empty"><span>暂无已发布诊断卷</span><small>请在“新建与组卷工作台”中发布</small></div>
            ) : (
              <div className="dg-paper-cards">
                {papers.map(paper => (
                  <button className={responsePaperId === paper.id ? "dg-paper-card active" : "dg-paper-card"} key={paper.id} disabled={busy === "responses"} onClick={() => void changeResponsePaper(paper.id)}>
                    <span className="dg-paper-code">{paper.code}</span>
                    <h4>{paper.title}</h4>
                    <div className="dg-paper-stats">
                      <span>{paper.questionCount} 题</span>
                      <span>·</span>
                      <span className="dg-paper-completion">{paper.completedCount}/{paper.assignedCount} 完成</span>
                    </div>
                    <strong>{paper.averageScore === null ? "暂无成绩" : `${paper.averageScore} 分`}</strong>
                    <small>{new Date(paper.publishedAt).toLocaleDateString("zh-CN")}</small>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="dg-responses">
            <div className="dg-responses-head">
              <h3 className="dg-section-title">学生原始作答明细</h3>
              <div className="dg-responses-controls">
                <div className="dg-status-filters">
                  <button className={respStatusFilter === "all" ? "active" : ""} onClick={() => { setRespStatusFilter("all"); setRespPage(0); }}>全部 {responses.length}</button>
                  <button className={respStatusFilter === "completed" ? "active" : ""} onClick={() => { setRespStatusFilter("completed"); setRespPage(0); }}>已提交 {completedCount}</button>
                  <button className={respStatusFilter === "assigned" ? "active" : ""} onClick={() => { setRespStatusFilter("assigned"); setRespPage(0); }}>未提交 {assignedCount}</button>
                </div>
                <input className="dg-student-search" placeholder="搜索学号或姓名…" value={studentSearch} onChange={event => { setStudentSearch(event.target.value); setRespPage(0); }} />
              </div>
            </div>

            {visibleResponses.length === 0 ? (
              <div className="dg-empty"><span>暂无符合条件的学生记录</span></div>
            ) : (
              <div className="dg-response-list">
                {visibleResponses.map(response => (
                  <article className={response.status === "completed" ? "dg-response-item completed" : "dg-response-item"} key={response.studentId}>
                    <div className="dg-response-main" onClick={() => setExpandedResponse(value => value === response.studentId ? null : response.studentId)}>
                      <span className="dg-response-avatar">{response.studentName.slice(-1)}</span>
                      <div className="dg-response-info">
                        <b>{response.studentName}</b>
                        <small>{response.studentNo} · {response.status === "completed" ? `${response.score} 分` : "未提交"}</small>
                      </div>
                      <span className="dg-response-level">{response.currentLevelLabel}</span>
                      <button type="button" className="dg-response-btn" onClick={event => { event.stopPropagation(); setExpandedResponse(value => value === response.studentId ? null : response.studentId); }}>
                        {expandedResponse === response.studentId ? "收起 ↑" : "查看答卷与纠偏 →"}
                      </button>
                    </div>
                    {expandedResponse === response.studentId && (
                      <div className="dg-response-detail">
                        <div className="dg-level-correction">
                          <span>系统初筛：{diagnosticLevelName(response.provisionalLevel)}</span>
                          <span>当前建议路径：{response.currentLevelLabel}</span>
                        </div>
                        {response.details.map(detail => (
                          <article className={detail.correct ? "dg-detail-item correct" : "dg-detail-item wrong"} key={detail.id}>
                            <span>Q{detail.position} · {detail.knowledgePoint} / {detail.questionKindLabel} / {detail.answerTypeLabel}</span>
                            <h4>{detail.stem}</h4>
                            <p>学生答案：<b>{detail.answerType==="calculation"?(detail.studentAnswer===null?"未作答":`${detail.studentAnswer} ${detail.answerUnit}`):(detail.studentAnswerIndex === null ? "未作答" : `${String.fromCharCode(65 + detail.studentAnswerIndex)}. ${detail.options[detail.studentAnswerIndex]}`)}</b></p>
                            <p>正确答案：<b>{detail.answerType==="calculation"?`${detail.correctAnswer} ${detail.answerUnit}`:`${String.fromCharCode(65 + detail.correctIndex)}. ${detail.options[detail.correctIndex]}`}</b></p>
                            <small>{detail.explanation}</small>
                          </article>
                        ))}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
            {respTotalPages > 1 && (
              <div className="dg-pagination">
                <button disabled={respPageIdx === 0} onClick={() => setRespPage(p => p - 1)}>‹</button>
                {Array.from({ length: respTotalPages }, (_, i) => i).map(i => <button key={i} className={i === respPageIdx ? "active" : ""} onClick={() => setRespPage(i)}>{i + 1}</button>)}
                <button disabled={respPageIdx >= respTotalPages - 1} onClick={() => setRespPage(p => p + 1)}>›</button>
              </div>
            )}
          </section>
        </div>
      )}

      {previewQ && (
        <div className="dg-preview-overlay" onClick={() => setPreviewQ(null)}>
          <div className="dg-preview-card" onClick={event => event.stopPropagation()}>
            <header className="dg-preview-head">
              <span className="dg-preview-qnum">Q{String(globalNum(previewQ)).padStart(3, "0")}</span>
              <span className="dg-preview-tags">
                <span className="dg-badge dg-badge-type">{previewQ.answerTypeLabel}</span>
                <span className="dg-badge dg-badge-kind">{previewQ.questionKindLabel}</span>
                <span className={`dg-badge dg-diff-${previewQ.difficulty}`}>{previewQ.difficultyLabel}</span>
              </span>
              <button type="button" className="dg-preview-close" onClick={() => setPreviewQ(null)} aria-label="关闭预览">✕</button>
            </header>
            <p className="dg-preview-stem">{previewQ.stem}</p>
            {previewQ.answerType === "single_choice" ? (
              <ul className="dg-preview-opts">
                {previewQ.options.map((opt, i) => (
                  <li key={i} className={i === previewQ.correctIndex ? "correct" : ""}>
                    <i>{String.fromCharCode(65 + i)}</i>
                    {opt}
                    {i === previewQ.correctIndex && <b>正确答案</b>}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="dg-preview-calc">正确答案：{previewQ.numericAnswer} {previewQ.answerUnit}（容差 ±{previewQ.answerTolerance} {previewQ.answerUnit}）</div>
            )}
            <div className="dg-preview-meta">
              <span className="dg-preview-source">知识点 · {previewQ.knowledgePoint}</span>
              <span className="dg-preview-source">来源 · {previewQ.source === "ai" ? "AI 生成" : "手工创建"}</span>
            </div>
            <p className="dg-preview-explanation">解析：{previewQ.explanation}</p>
            <footer className="dg-preview-foot">
              <button type="button" className="dg-back-btn" onClick={() => setPreviewQ(null)}>关闭</button>
              <button type="button" className={selected.includes(previewQ.id) ? "dg-row-btn added" : "dg-publish-main"} onClick={() => { toggle(previewQ.id); setPreviewQ(null); }}>
                {selected.includes(previewQ.id) ? "移出诊断卷" : "加入诊断卷"}
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}
