"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { teacherFetch, useTeacherContext } from "../teacher-context";
import { renderDraftSummary } from "./work-order-modules";

// 招投标三工单成果审核面板：按工单查看本班提交物，评分（0-100）+评语，支持退回重做。
// 与索赔工单审核并列——同属"本轮教学"的成果审核闭环。

type QueueItem = {
  userId: number; realName: string; studentNo: string; status: string;
  stepsCompleted: number; stepsTotal?: number; messageCount: number;
  draft?: string | null; attachmentName?: string | null; attachmentSize?: number | null;
  teacherScore: number | null; teacherComment: string | null; reviewStatus: string; reviewedAt?: string | null;
  lastActiveAt?: string | null;
};

function fmtSize(size?: number | null) {
  if (!size) return "";
  if (size < 1024) return `${size}B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)}KB`;
  return `${(size / 1024 / 1024).toFixed(1)}MB`;
}

export function BiddingReviewPanel({ taskId, taskTitle, notify }: { taskId: string; taskTitle: string; notify: (text: string) => void }) {
  const context = useTeacherContext();
  const className = context?.scope.className || "";
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selectedIdRef = useRef<number | null>(null);
  const [score, setScore] = useState<string>("");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async () => {
    if (!className) { setLoading(false); return; }
    setLoading(true); setError("");
    try {
      const res = await teacherFetch(`/api/teacher/bidding/review-queue?taskId=${encodeURIComponent(taskId)}`, { headers: { Authorization: `Bearer ${window.sessionStorage.getItem("qisi_session") || ""}` } });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || "审核队列加载失败");
      if (!alive.current) return;
      setQueue(data.queue || []);
      // 默认选中第一个已提交待审核的学生
      if (!selectedIdRef.current || !(data.queue || []).some((q: QueueItem) => q.userId === selectedIdRef.current)) {
        const first = (data.queue || []).find((q: QueueItem) => q.status === "submitted") || (data.queue || [])[0];
        selectedIdRef.current = first?.userId ?? null;
        setSelectedId(selectedIdRef.current);
      }
    } catch (cause) { if (alive.current) setError(cause instanceof Error ? cause.message : "加载失败"); }
    finally { if (alive.current) setLoading(false); }
  }, [className, taskId]);
  useEffect(() => { const t = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(t); }, [load]);

  const selected = queue.find(q => q.userId === selectedId) || null;
  useEffect(() => {
    setScore(selected?.teacherScore === null || selected?.teacherScore === undefined ? "" : String(selected.teacherScore));
    setComment(selected?.teacherComment || "");
  }, [selectedId, selected?.userId]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (item: QueueItem) => { selectedIdRef.current = item.userId; setSelectedId(item.userId); };

  const doReview = async (action: "approve" | "return") => {
    if (!selected) return;
    const num = score.trim() === "" ? null : Number(score);
    if (num !== null && (Number.isNaN(num) || num < 0 || num > 100)) { notify("评分需在 0—100 之间"); return; }
    if (action === "approve" && num === null) { notify("请给出评分（0—100）"); return; }
    if (action === "return" && !comment.trim()) { notify("退回时请填写评语，说明需要修改的内容"); return; }
    setBusy(true);
    try {
      const res = await teacherFetch("/api/teacher/bidding/review", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${window.sessionStorage.getItem("qisi_session") || ""}` },
        body: JSON.stringify({ className, taskId, userId: selected.userId, score: num, comment: comment.trim(), action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || "审核提交失败");
      notify(data.message || "审核完成");
      await load();
    } catch (cause) { notify(cause instanceof Error ? cause.message : "审核提交失败"); }
    finally { setBusy(false); }
  };

  const downloadAttachment = async () => {
    if (!selected?.attachmentName || downloading) return;
    setDownloading(true);
    try {
      const res = await teacherFetch(`/api/teacher/bidding/attachment-url?taskId=${encodeURIComponent(taskId)}&userId=${selected.userId}`, { headers: { Authorization: `Bearer ${window.sessionStorage.getItem("qisi_session") || ""}` } });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || "获取下载地址失败");
      const fileRes = await fetch(data.url);
      const blob = await fileRes.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = data.name || selected.attachmentName;
      link.click();
      window.URL.revokeObjectURL(blobUrl);
    } catch (cause) { notify(cause instanceof Error ? cause.message : "下载失败"); }
    finally { setDownloading(false); }
  };

  if (!className) return <div className="tw-empty-list">请先选择班级</div>;
  if (loading) return <div className="tw-empty-list">加载审核队列…</div>;
  if (error) return <div className="tw-empty-list">{error}</div>;

  const submittedCount = queue.filter(q => q.status === "submitted").length;
  const reviewedCount = queue.filter(q => q.reviewStatus === "reviewed").length;
  const draftRows = renderDraftSummary(selected?.draft);

  return (
    <div className="tw-body-grid">
      <aside className="tw-sidebar">
        <div className="tw-filter-tabs">
          <span className="tw-filter-count" style={{ margin: "auto" }}>已提交 {submittedCount} · 已审核 {reviewedCount} / 共 {queue.length} 人</span>
        </div>
        <div className="tw-student-list">
          {queue.map(item => (
            <button key={item.userId} type="button" className={`tw-student-item ${item.userId === selectedId ? "is-selected" : ""} ${item.status}`} onClick={() => choose(item)}>
              <span className="tw-student-avatar">{(item.realName || "?").slice(-1)}</span>
              <div className="tw-student-info">
                <strong>{item.realName}</strong>
                <small>{item.studentNo}</small>
              </div>
              <span className="tw-student-status">
                {item.status !== "submitted"
                  ? (item.reviewStatus === "returned" ? "退回重做中" : `进行中 ${item.stepsCompleted}/${item.stepsTotal || "?"}`)
                  : item.reviewStatus === "reviewed" ? `已审核 ${item.teacherScore ?? "—"}分` : "待审核"}
              </span>
            </button>
          ))}
          {!queue.length && <p className="tw-empty-list">本班暂无学生开始此工单</p>}
        </div>
      </aside>

      <div className="tw-main">
        {selected ? (
          <>
            <div className="tw-student-summary">
              <div className="tw-summary-item">
                <span className="tw-summary-label">学生</span>
                <strong>{selected.realName}</strong>
                <small>{selected.studentNo}</small>
              </div>
              <div className="tw-summary-item">
                <span className="tw-summary-label">步骤完成</span>
                <strong>{selected.stepsCompleted}/{selected.stepsTotal || "?"}</strong>
                <small>智能体对话 {selected.messageCount} 轮</small>
              </div>
              <div className="tw-summary-item">
                <span className="tw-summary-label">成果文件</span>
                {selected.attachmentName ? (
                  <button type="button" className="tw-link-btn" onClick={() => void downloadAttachment()} disabled={downloading}>
                    {downloading ? "下载中…" : `${selected.attachmentName}（${fmtSize(selected.attachmentSize)}）`}
                  </button>
                ) : <strong>—</strong>}
              </div>
            </div>

            <div className="tw-detail-block">
              <h4>步骤作答</h4>
              {draftRows.length ? (
                <ul className="tw-kv-list">
                  {draftRows.map(row => <li key={row.step}><span>步骤 {row.step}</span><strong>{row.label}</strong></li>)}
                </ul>
              ) : <p className="tw-empty-list">暂无作答内容</p>}
            </div>

            {selected.reviewStatus === "reviewed" && (
              <div className="tw-detail-block">
                <h4>已审核</h4>
                <p>评分 <strong>{selected.teacherScore ?? "—"}</strong> 分{selected.teacherComment ? ` · 评语：${selected.teacherComment}` : ""}</p>
              </div>
            )}
            {selected.reviewStatus === "returned" && (
              <div className="tw-detail-block">
                <h4>已退回重做</h4>
                <p>{selected.teacherComment ? `退回原因：${selected.teacherComment}` : "等待学生修改后重新提交"}</p>
              </div>
            )}

            {selected.status === "submitted" ? (
              <div className="tw-detail-block">
                <h4>成果评价（0—100 分）</h4>
                <div className="tw-review-form">
                  <label>
                    <span>评分</span>
                    <input type="number" min={0} max={100} value={score} onChange={e => setScore(e.target.value)} placeholder="0—100" />
                  </label>
                  <label className="tw-review-comment">
                    <span>评语</span>
                    <textarea rows={3} value={comment} onChange={e => setComment(e.target.value)} placeholder="针对本组成果的评价与改进建议；退回时必填" />
                  </label>
                  <div className="tw-review-actions">
                    <button type="button" className="tw-primary-btn" disabled={busy} onClick={() => void doReview("approve")}>通过并计入能力</button>
                    <button type="button" className="tw-ghost-btn" disabled={busy} onClick={() => void doReview("return")}>退回重做</button>
                  </div>
                </div>
              </div>
            ) : (
              <p className="tw-empty-list">该学生尚未提交成果，暂不可审核</p>
            )}
          </>
        ) : <p className="tw-empty-list">请选择学生</p>}
      </div>
    </div>
  );
}
