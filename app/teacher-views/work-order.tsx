"use client";

import { teacherFetch } from "../teacher-context";
import { BiddingReviewPanel } from "./bidding-review-panel";

import { useCallback, useEffect, useRef, useState } from "react";

import type { AuthUser, TeacherView, TeacherWorkOrderData } from "../types";

const CLAIM_LABELS: Record<string, string> = { eventOverview: "事件概述", claimBasis: "索赔依据", timeCalculation: "工期计算", costCalculation: "费用计算", evidenceList: "证据清单", claimRequest: "索赔请求" };
const QUICK_TAGS = ["证据链完整", "计算有误", "程序意识强", "需补强签证", "反思深刻", "关键线路缺失"];
const REVISION_SECTION_LABELS: Record<string, string> = { responsibility: "责任与程序", calculation: "工期与费用", deliverable: "成果申请书", final_check: "最终一致性核对" };

async function requestWorkOrder(path: string, body?: unknown) {
  const token = window.sessionStorage.getItem("qisi_session");
  const response = await teacherFetch(path, { method: body === undefined ? "GET" : "POST", headers: { Authorization: `Bearer ${token || ""}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.message || "成果数据服务暂时不可用"), { status: response.status });
  return result;
}

function escapeDocumentText(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character] || character));
}

function exportClaimDocument(item: TeacherWorkOrderData["submissions"][number], workOrderTitle: string) {
  const sections = Object.entries(item.claimForm).map(([key, value]) => `<h2>${escapeDocumentText(CLAIM_LABELS[key] || key)}</h2><p>${escapeDocumentText(value)}</p>`).join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:"Microsoft YaHei",sans-serif;line-height:1.8;margin:48px;color:#1f2937}h1{text-align:center;font-size:24px}h2{font-size:16px;margin:22px 0 6px;border-left:4px solid #d75536;padding-left:10px}p{white-space:pre-wrap}.meta{padding:12px 16px;background:#f3f4f6}.sign{margin-top:48px;text-align:right}</style></head><body><h1>项目索赔申请书</h1><div class="meta">任务：${escapeDocumentText(workOrderTitle)}<br>学生：${escapeDocumentText(item.studentName)}（${escapeDocumentText(item.studentNo)}）<br>工期主张：${escapeDocumentText(item.timeClaimDays ?? "—")} 天　费用主张：${escapeDocumentText(item.costClaimAmount ?? "—")} 元</div>${sections}${item.reflection ? `<h2>职业反思</h2><p>${escapeDocumentText(item.reflection)}</p>` : ""}<p class="sign">导出日期：${new Date().toLocaleDateString("zh-CN")}</p></body></html>`;
  const blob = new Blob(["\ufeff", html], { type: "application/msword;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = `${item.studentNo}-${item.studentName}-索赔申请书.doc`; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type WorkOrderProps = { notify: (text: string) => void; go: (view: TeacherView) => void; user: AuthUser; selectedClass: string; setSelectedClass: (value: string) => void };

// 成果审核的工单切换：索赔工单（原审核流）+ 招投标三工单（评分/评语/退回重做）
const REVIEW_ORDER_TABS = [
  { id: "claim", label: "工程索赔工单" },
  { id: "bid-decision", label: "01 投标决策" },
  { id: "unbalanced-pricing", label: "02 不平衡报价" },
  { id: "commercial-bid", label: "03 商务标编制" },
] as const;

export function TeacherWorkOrderPanel(props: WorkOrderProps) {
  const [orderTab, setOrderTab] = useState<string>("claim");
  const biddingTab = REVIEW_ORDER_TABS.find(tab => tab.id === orderTab && tab.id !== "claim");
  return (
    <div>
      <div className="tw-filter-tabs" style={{ maxWidth: 560, marginBottom: 14 }}>
        {REVIEW_ORDER_TABS.map(tab => (
          <button key={tab.id} type="button" className={orderTab === tab.id ? "is-active" : ""} onClick={() => setOrderTab(tab.id)}>{tab.label}</button>
        ))}
      </div>
      {biddingTab
        ? <BiddingReviewPanel key={`${props.selectedClass}-${biddingTab.id}`} taskId={biddingTab.id} taskTitle={biddingTab.label} notify={props.notify} />
        : <ClassWorkOrderPanel key={props.selectedClass} {...props} />}
    </div>
  );
}

function ClassWorkOrderPanel({ notify, go, selectedClass }: WorkOrderProps) {
  const alive = useRef(true);
  const loadVersion = useRef(0);
  const selectionVersion = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; loadVersion.current += 1; selectionVersion.current += 1; }; }, []);
  const [data, setData] = useState<TeacherWorkOrderData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selectedIdRef = useRef<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSource, setAiSource] = useState<"ai" | "rule" | null>(null);
  const [review, setReview] = useState({ knowledgeScore: 24, abilityScore: 40, qualityScore: 16, comment: "" });
  const [correctionReason, setCorrectionReason] = useState("");
  const [returnSections, setReturnSections] = useState<string[]>(["deliverable"]);
  const [returnReason, setReturnReason] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "submitted" | "reviewed">("all");
  const [showRubric, setShowRubric] = useState(false);
  const [sidebarPage, setSidebarPage] = useState(0);
  const SIDEBAR_PAGE_SIZE = 10;
  const classParam = selectedClass ? `?class=${encodeURIComponent(selectedClass)}` : "";
  const load = useCallback(async () => {
    if (!alive.current) return;
    const version = ++loadVersion.current;
    setLoading(true); setError("");
    try {
      const result: TeacherWorkOrderData = await requestWorkOrder(`/api/teacher/work-order${classParam}`);
      if (!alive.current || version !== loadVersion.current) return;
      setData(result);
      if (!result.submissions.some(item => item.id && item.id === selectedIdRef.current)) {
        const first = result.submissions.find(item => item.status === "submitted") || result.submissions.find(item => item.status === "reviewed");
        selectedIdRef.current = first?.id || null;
        setSelectedId(selectedIdRef.current);
        setReview(first?.review ? { knowledgeScore: first.review.knowledgeScore, abilityScore: first.review.abilityScore, qualityScore: first.review.qualityScore, comment: first.review.comment } : { knowledgeScore: 24, abilityScore: 40, qualityScore: 16, comment: "" });
      } else {
        const current = result.submissions.find(item => item.id === selectedIdRef.current);
        setReview(current?.review ? { knowledgeScore: current.review.knowledgeScore, abilityScore: current.review.abilityScore, qualityScore: current.review.qualityScore, comment: current.review.comment } : { knowledgeScore: 24, abilityScore: 40, qualityScore: 16, comment: "" });
      }
    } catch (cause) { if (alive.current && version === loadVersion.current) setError(cause instanceof Error ? cause.message : "工单数据加载失败"); }
    finally { if (alive.current && version === loadVersion.current) setLoading(false); }
  }, [classParam]);
  useEffect(() => {
    const timer = window.setTimeout(() => { setSelectedId(null); void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  const choose = (item: TeacherWorkOrderData["submissions"][number]) => {
    if (!item.id) return;
    selectionVersion.current += 1;
    setAiBusy(false);
    selectedIdRef.current = item.id;
    setSelectedId(item.id);
    setReview(item.review ? { knowledgeScore: item.review.knowledgeScore, abilityScore: item.review.abilityScore, qualityScore: item.review.qualityScore, comment: item.review.comment } : { knowledgeScore: 24, abilityScore: 40, qualityScore: 16, comment: "" });
    setAiSource(null);
    setCorrectionReason("");
    setReturnSections(["deliverable"]);
    setReturnReason("");
  };
  const requestAiReview = async () => {
    if (!selectedId) return;
    const selection = selectionVersion.current;
    setAiBusy(true);
    try {
      const result = await requestWorkOrder(`/api/teacher/work-order/submissions/${selectedId}/ai-review${classParam}`, {});
      if (!alive.current || selection !== selectionVersion.current) return;
      const suggestion = result.suggestion;
      setReview({ knowledgeScore: Number(suggestion.knowledgeScore), abilityScore: Number(suggestion.abilityScore), qualityScore: Number(suggestion.qualityScore), comment: String(suggestion.comment || "") });
      setAiSource(suggestion.source === "ai" ? "ai" : "rule");
      notify(result.message);
    } catch (cause) { if (alive.current && selection === selectionVersion.current) notify(cause instanceof Error ? cause.message : "AI 辅助批改失败"); }
    finally { if (alive.current && selection === selectionVersion.current) setAiBusy(false); }
  };
  const submitReview = async (andNext: boolean) => {
    if (!selectedId) return;
    if (review.knowledgeScore < 0 || review.knowledgeScore > 30 || review.abilityScore < 0 || review.abilityScore > 50 || review.qualityScore < 0 || review.qualityScore > 20) {
      notify("请检查评分：知识 0—30、岗位能力 0—50、职业素养 0—20");
      return;
    }
    const selection = selectionVersion.current;
    setBusy(true);
    try {
      const result = await requestWorkOrder(`/api/teacher/work-order/submissions/${selectedId}/review${classParam}`, { ...review, draft: !andNext, reviewVersion: data?.submissions.find(item => item.id === selectedId)?.reviewVersion, correctionReason });
      if (!alive.current || selection !== selectionVersion.current) return;
      notify(result.message);
      setCorrectionReason("");
      if (andNext) {
        const currentData = data;
        await load();
        if (!alive.current || selection !== selectionVersion.current) return;
        if (currentData) {
          const idx = currentData.submissions.findIndex(item => item.id === selectedId);
          const next = currentData.submissions.slice(idx + 1).find(item => item.status === "submitted" && item.id);
          if (next) { selectionVersion.current += 1; setAiBusy(false); setAiSource(null); selectedIdRef.current = next.id; setSelectedId(next.id); setReview(next.review ? { knowledgeScore: next.review.knowledgeScore, abilityScore: next.review.abilityScore, qualityScore: next.review.qualityScore, comment: next.review.comment } : { knowledgeScore: 24, abilityScore: 40, qualityScore: 16, comment: "" }); notify(`已切换到下一位待审核学生：${next.studentName}`); }
          else notify("已无更多待审核学生");
        }
      } else { await load(); }
    }
    catch (cause) {
      if (alive.current && selection === selectionVersion.current) {
        const message = cause instanceof Error ? cause.message : "审核保存失败";
        notify(message);
        if (cause instanceof Error && "status" in cause && cause.status === 409) setError(message);
      }
    }
    finally { if (alive.current) setBusy(false); }
  };
  const appendTag = (tag: string) => {
    setReview(current => {
      const prefix = current.comment.trim() ? current.comment.trim() + " " : "";
      return { ...current, comment: prefix + "+" + tag };
    });
  };
  const returnForRevision = async () => {
    if (!selectedId || !returnSections.length || returnReason.trim().length < 5) return;
    const selection = selectionVersion.current;
    setBusy(true);
    try {
      const selectedSubmission = data?.submissions.find(item => item.id === selectedId);
      const result = await requestWorkOrder(`/api/teacher/work-order/submissions/${selectedId}/return${classParam}`, {
        sections: returnSections, reason: returnReason, lockVersion: selectedSubmission?.lockVersion,
      });
      if (!alive.current || selection !== selectionVersion.current) return;
      notify(result.message);
      setReturnReason("");
      await load();
    } catch (cause) {
      if (alive.current && selection === selectionVersion.current) {
        const message = cause instanceof Error ? cause.message : "退回修改失败";
        notify(message);
        if (cause instanceof Error && "status" in cause && cause.status === 409) await load();
      }
    } finally { if (alive.current) setBusy(false); }
  };
  if (loading) return <section className="panel tw-review-state">正在汇总工单提交数据…</section>;
  if (error || !data) return <section className="panel tw-review-state"><b>工单数据未连接</b><span>{error}</span><button onClick={() => void load()}>重新加载</button></section>;
  const selected = data.submissions.find(item => item.id === selectedId) || null;
  const statusNames = { not_started: "未开始", draft: "草稿", submitted: "待审核", reviewed: "已审核" };
  const total = Number(review.knowledgeScore) + Number(review.abilityScore) + Number(review.qualityScore);
  const filtered = data.submissions.filter(item => {
    if (statusFilter === "submitted" && item.status !== "submitted") return false;
    if (statusFilter === "reviewed" && item.status !== "reviewed") return false;
    if (searchQuery && !item.studentName.includes(searchQuery) && !item.studentNo.includes(searchQuery)) return false;
    return true;
  });
  const filterCounts = { all: data.stats.total, submitted: data.stats.submitted, reviewed: data.stats.reviewed };
  const totalPages = Math.ceil(filtered.length / SIDEBAR_PAGE_SIZE);
  const pageIdx = Math.min(sidebarPage, Math.max(0, totalPages - 1));
  const pageItems = filtered.slice(pageIdx * SIDEBAR_PAGE_SIZE, pageIdx * SIDEBAR_PAGE_SIZE + SIDEBAR_PAGE_SIZE);
  return (
    <section className="tw-review-panel">
      <div className="tw-compact-header">
        <div className="tw-compact-left">
          <button type="button" className="tw-back-btn" onClick={() => go("classroom")}>← 返回</button>
          <span className="tw-breadcrumb">成果审核 / {data.workOrder.code}</span>
          <h2>{data.workOrder.title}</h2>
        </div>
        <div className="tw-compact-right">
          <span className="tw-principle-hint">最终成果统一完成一次岗位量规评价 · 结果直接进入能力画像</span>
        </div>
      </div>

      <div className="tw-body-grid">
        <aside className="tw-sidebar">
          <div className="tw-filter-tabs">
            {(["all", "submitted", "reviewed"] as const).map(tab => (
              <button key={tab} type="button" className={statusFilter === tab ? "is-active" : ""} onClick={() => { setStatusFilter(tab); setSidebarPage(0); }}>
                {tab === "all" ? "全部" : tab === "submitted" ? "待审核" : "已完成"}
                <span className="tw-filter-count">{filterCounts[tab]}</span>
              </button>
            ))}
          </div>
          <div className="tw-search-box">
            <input type="text" placeholder="搜索姓名或学号…" value={searchQuery} onChange={e => { setSearchQuery(e.target.value); setSidebarPage(0); }} />
          </div>
          <div className="tw-student-list">
            {pageItems.map(item => (
              <button key={item.studentId} type="button" className={`tw-student-item ${item.id === selectedId ? "is-selected" : ""} ${item.status}`} disabled={!item.id} onClick={() => choose(item)}>
                <span className="tw-student-avatar">{item.studentName.slice(-1)}</span>
                <div className="tw-student-info">
                  <strong>{item.studentName}</strong>
                  <small>{item.studentNo}</small>
                </div>
                <span className="tw-student-status">{item.revision ? "待修改" : statusNames[item.status]}</span>
              </button>
            ))}
            {!pageItems.length && <p className="tw-empty-list">无匹配学生</p>}
          </div>
          {totalPages > 1 && (
            <div className="tw-pagination">
              <button type="button" disabled={pageIdx === 0} onClick={() => setSidebarPage(p => p - 1)}>上一页</button>
              <span>第 {pageIdx + 1} / {totalPages} 页</span>
              <button type="button" disabled={pageIdx >= totalPages - 1} onClick={() => setSidebarPage(p => p + 1)}>下一页</button>
            </div>
          )}
        </aside>

        <div className="tw-main">
          {selected ? (
            <>
              <div className="tw-student-summary">
                <div className="tw-summary-item">
                  <span className="tw-summary-label">学生</span>
                  <strong>{selected.studentName}</strong>
                  <small>{selected.studentNo}</small>
                </div>
                <div className="tw-summary-item">
                  <span className="tw-summary-label">课前判断</span>
                  <strong>{selected.warmupScore ?? "—"}</strong>
                  <small>满分 100</small>
                </div>
                <div className="tw-summary-item">
                  <span className="tw-summary-label">工期主张</span>
                  <strong>{selected.timeClaimDays ?? "—"} 天</strong>
                </div>
                <div className="tw-summary-item">
                  <span className="tw-summary-label">费用主张</span>
                  <strong>{selected.costClaimAmount?.toLocaleString("zh-CN") ?? "—"}</strong>
                </div>
                <div className="tw-summary-item">
                  <span className="tw-summary-label">成果版本</span>
                  <strong>{selected.submissionVersion ? `第 ${selected.submissionVersion} 版` : "—"}</strong>
                </div>
              </div>

              {selected.revision ? <div className="tw-ref-answer">
                <span>已退回第 {selected.revision.baseSubmissionVersion} 版 · 修改单 {selected.revision.requestNo}</span>
                <p><b>教师要求：</b>{selected.revision.reason}</p>
                <p><b>学生需要处理：</b>{selected.revision.requiredSections.map(section => REVISION_SECTION_LABELS[section] || section).join("、")}</p>
                <p><b>学生进度：</b>{selected.revision.completedSections.length} / {selected.revision.requiredSections.length} 个部分已保存</p>
              </div> : ["submitted", "reviewed"].includes(selected.status) && <div className="tw-grading-box">
                <div className="tw-grading-head"><div><h3>退回指定部分</h3><p>选择需要修改的源头部分；系统会自动加入受其影响的后续核对。</p></div></div>
                <div className="tw-quick-tags">{Object.entries(REVISION_SECTION_LABELS).map(([key, label]) => <label key={key} className="tw-ref-toggle"><input type="checkbox" checked={returnSections.includes(key)} onChange={event => setReturnSections(current => event.target.checked ? [...current, key] : current.filter(item => item !== key))} /><span>{label}</span></label>)}</div>
                <label className="tw-comment-field"><span>退回原因</span><textarea value={returnReason} onChange={event => setReturnReason(event.target.value)} placeholder="明确指出需要修改的证据、计算或表达问题（至少 5 个字）" /></label>
                <div className="tw-action-row"><button type="button" className="tw-btn-draft" disabled={busy || !returnSections.length || returnReason.trim().length < 5} onClick={() => void returnForRevision()}>{busy ? "处理中…" : `退回成果第 ${selected.submissionVersion || 1} 版`}</button></div>
              </div>}

              <div className="tw-claim-section">
                <div className="tw-claim-head">
                  <h3>学生索赔申请书</h3>
                  <div className="tw-claim-actions">
                    <button type="button" className="tw-export-btn" onClick={() => exportClaimDocument(selected, data.workOrder.title)}>导出索赔申请书</button>
                    <label className="tw-ref-toggle"><input type="checkbox" checked={showRubric} onChange={e => setShowRubric(e.target.checked)} /><span>查看本轮评价依据</span></label>
                  </div>
                </div>
                {showRubric && (
                  <div className="tw-ref-answer">
                    <span>当前任务评价量规 · {data.workOrder.code}</span>
                    {data.workOrder.rubric.length ? data.workOrder.rubric.map(item => (
                      <p key={item.key}><b>{item.label}（{item.max} 分）</b>：{item.detail}</p>
                    )) : <p>当前任务尚未配置评价量规，请教师核对任务要求后评价。</p>}
                    <p>当前任务未提供结构化参考答案。请结合本轮案例材料与学生证据核验工期、费用及索赔依据。</p>
                  </div>
                )}
                {Object.keys(selected.claimForm).length ? (
                  <div className="tw-claim-grid">
                    {Object.entries(selected.claimForm).map(([key, value]) => (
                      <article key={key} className="tw-claim-card">
                        <b>{CLAIM_LABELS[key] || key}</b>
                        <p>{value}</p>

                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="tw-claim-empty">学生尚未完成申请书。</p>
                )}
              </div>

              {selected.reflection && (
                <div className="tw-reflection-box">
                  <b>职业反思</b>
                  <p>{selected.reflection}</p>
                </div>
              )}

              {["submitted", "reviewed"].includes(selected.status) ? <div className="tw-grading-box">
                <div className="tw-grading-head">
                  <div><h3>岗位量规评价</h3><p>AI 建议仅供参考，教师可修改分数和评语；确认后才进入学生能力画像。</p></div>
                  <button type="button" className="tw-ai-review-btn" disabled={aiBusy || !selected.id || !["submitted", "reviewed"].includes(selected.status)} onClick={() => void requestAiReview()}>{aiBusy ? "AI 分析中…" : "✦ AI 辅助批改"}</button>
                  <div className="tw-total-score">
                    <span>总分</span>
                    <strong>{total}</strong>
                  </div>
                </div>
                {aiSource && <div className="tw-ai-source"><b>{aiSource === "ai" ? "AI 模型建议已载入" : "规则建议已载入"}</b><span>请对照原始证据逐项核验，可直接修改下方内容。</span></div>}
                <div className="tw-score-inputs">
                  {[["knowledgeScore", "知识掌握", 30], ["abilityScore", "岗位能力", 50], ["qualityScore", "职业素养", 20]].map(([key, label, max]) => (
                    <label key={String(key)} className="tw-score-field">
                      <span>{label}<b>/{max}</b></span>
                      <input type="number" min="0" max={Number(max)} value={review[key as keyof typeof review] as number} onChange={e => setReview(current => ({ ...current, [key]: Number(e.target.value) }))} />
                    </label>
                  ))}
                </div>
                <div className="tw-quick-tags">
                  {QUICK_TAGS.map(tag => (
                    <button key={tag} type="button" className="tw-tag-btn" onClick={() => appendTag(tag)}>+ {tag}</button>
                  ))}
                </div>
                <label className="tw-comment-field">
                  <span>审核意见</span>
                  <textarea value={review.comment} onChange={e => setReview(current => ({ ...current, comment: e.target.value }))} placeholder="指出证据链优点、计算问题与下一步优化建议…" />
                </label>
                {selected.status === "reviewed" && <label className="tw-comment-field"><span>评价已发布 · 版本 {selected.reviewVersion}。更正时请说明原因，原评价将保留。</span><textarea value={correctionReason} onChange={event => setCorrectionReason(event.target.value)} placeholder="填写本次更正的具体原因（至少 5 个字）" /></label>}
                <div className="tw-action-row">
                  <button type="button" className="tw-btn-draft" disabled={busy || !selected.id || selected.status !== "submitted"} onClick={() => void submitReview(false)}>{busy ? "保存中…" : "暂存评价"}</button>
                  <button type="button" className="tw-btn-primary" disabled={busy || !selected.id || !["submitted", "reviewed"].includes(selected.status) || (selected.status === "reviewed" && correctionReason.trim().length < 5)} onClick={() => void submitReview(true)}>{busy ? "提交中…" : selected.status === "reviewed" ? "发布更正评价" : "确认评价并审核下一位"}</button>
                </div>
              </div> : <div className="tw-ref-answer"><span>等待学生重新提交</span><p>本次退回期间暂停评价；学生完成指定部分并形成新版本后，可继续批改。</p></div>}
            </>
          ) : (
            <div className="tw-main-empty">
              <b>↖</b>
              <span>请选择一份已提交工单</span>
              <small>未开始的学生暂不能进入审核。</small>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export function TeacherWorkOrderPage(props: WorkOrderProps) {
  return (
    <div className="page-stack tw-review-page">
      <TeacherWorkOrderPanel {...props} />
    </div>
  );
}
