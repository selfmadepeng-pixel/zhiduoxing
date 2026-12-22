"use client";

import { useCallback, useEffect, useState } from "react";

import { TeacherDataState } from "../components/common";
import { teacherFetch, useTeacherContext } from "../teacher-context";
import type { TeacherView } from "../types";

// 教师端工单模块化学情分析：与学生端"任务工单"对称的四个工单模块。
// 进入一个工单模块 → 看该工单下本班学生的进度/成果/智能体辅导对话。
// 招投标三工单读 bidding_task_progress/messages（本轮新落库）；索赔工单复用现有教学轮次学情。
const BIDDING_MODULES = [
  { id: "bid-decision", code: "01", title: "投标决策" },
  { id: "unbalanced-pricing", code: "02", title: "不平衡报价" },
  { id: "commercial-bid", code: "03", title: "商务标编制" },
] as const;

type OverviewItem = { taskId: string; engaged: number; submitted: number; totalMessages: number; avgStepsCompleted?: number; lastActiveAt?: string | null };
type ProgressStudent = {
  userId: number; realName: string; studentNo: string; avatarColor?: string | null;
  status: string; messageCount: number; stepsCompleted?: number; stepsTotal?: number;
  lastStudentMessage?: string | null; lastAiReply?: string | null;
  draft?: string | null; startedAt?: string | null; lastActiveAt?: string | null;
  attachmentName?: string | null; attachmentSize?: number | null;
  teacherScore?: number | null; teacherComment?: string | null;
  reviewStatus?: string | null; reviewedAt?: string | null;
};
// 学生步骤作答（JSON 草稿）解析后的结构
type DraftStepInput = { table?: string[]; blanks?: string[]; checks?: boolean[]; text?: string; review?: string[] };

// 把学生保存的结构化草稿（stepInputs JSON）渲染为教师可读的摘要行
export function renderDraftSummary(draft?: string | null): { step: number; label: string }[] {
  if (!draft) return [];
  try {
    const parsed = JSON.parse(draft) as Record<string, DraftStepInput>;
    return Object.entries(parsed)
      .map(([key, value]) => {
        const step = Number(key) + 1;
        if (Array.isArray(value.table)) {
          const filled = value.table.filter(cell => String(cell || "").trim()).length;
          if (filled > 0) return { step, label: `表格作答：已填 ${filled}/${value.table.length} 格` };
        }
        if (Array.isArray(value.blanks)) {
          const filled = value.blanks.filter(cell => String(cell || "").trim()).length;
          if (filled > 0) return { step, label: `计算填空：已答 ${filled}/${value.blanks.length} 空` };
        }
        if (Array.isArray(value.checks)) {
          const checked = value.checks.filter(Boolean).length;
          if (checked > 0) return { step, label: `合规清单：已勾选 ${checked}/${value.checks.length} 项` };
        }
        if (Array.isArray(value.review)) {
          const filled = value.review.filter(cell => String(cell || "").trim()).length;
          if (filled > 0) return { step, label: `任务回顾：已填 ${filled}/${value.review.length} 空` };
        }
        if (typeof value.text === "string" && value.text.trim()) {
          return { step, label: `文字成果：${value.text.trim().slice(0, 30)}${value.text.trim().length > 30 ? "…" : ""}` };
        }
        return { step, label: "" };
      })
      .filter(item => item.label);
  } catch {
    return [];
  }
}
type ChatMessage = { role: string; content: string; createdAt?: string | null };
type ClaimStudent = {
  id: number; name: string; studentNo: string; level: string; levelLabel: string;
  progress: number; completedStages: number; currentStage: string; status: string; lastLoginAt?: string | null;
};
type ClaimSnapshot = {
  teachingRun?: { code?: string; status?: string } | null;
  stats?: Record<string, number>;
  stageDistribution?: { name?: string; stage?: string; reachedCount?: number; activeCount?: number; reachedRate?: number; count?: number }[];
  students?: ClaimStudent[];
};

function authHeaders() {
  const token = window.sessionStorage.getItem("qisi_session") || "";
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

function fmtTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function TeacherWorkOrderModules({ notify, go }: { notify: (text: string) => void; go: (view: TeacherView) => void }) {
  const context = useTeacherContext();
  const className = context?.scope.className || "";
  const [overview, setOverview] = useState<OverviewItem[]>([]);
  const [claim, setClaim] = useState<ClaimSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // 工单下钻
  const [selectedTask, setSelectedTask] = useState<string>("");
  const [selectedClaim, setSelectedClaim] = useState(false);
  const [claimStudentFilter, setClaimStudentFilter] = useState("");
  const [students, setStudents] = useState<ProgressStudent[]>([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  // 单个学生对话
  const [activeStudent, setActiveStudent] = useState<ProgressStudent | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [attachmentDownloading, setAttachmentDownloading] = useState(false);
  // 打回重做：评语 + 提交中状态
  const [returnComment, setReturnComment] = useState("");
  const [returnSubmitting, setReturnSubmitting] = useState(false);

  const load = useCallback(async () => {
    if (!className) { setLoading(false); return; }
    setLoading(true);
    setError("");
    try {
      const [overviewRes, snapshotRes] = await Promise.all([
        teacherFetch("/api/teacher/bidding/overview", { headers: authHeaders() }),
        teacherFetch("/api/teacher/snapshot", { headers: authHeaders() }),
      ]);
      const overviewData = await overviewRes.json();
      const snapshotData = await snapshotRes.json();
      if (!overviewRes.ok) throw new Error(overviewData.message || "学情加载失败");
      setOverview(overviewData.overview || []);
      setClaim(snapshotRes.ok ? snapshotData : null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "学情加载失败");
    } finally {
      setLoading(false);
    }
  }, [className]);

  useEffect(() => { void load(); }, [load]);

  // 进入招投标工单模块 → 加载该工单学生进度
  const openTask = useCallback(async (taskId: string) => {
    setSelectedTask(taskId);
    setActiveStudent(null);
    setMessages([]);
    setStudentsLoading(true);
    try {
      const response = await teacherFetch(`/api/teacher/bidding/progress?taskId=${encodeURIComponent(taskId)}`, { headers: authHeaders() });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "学生进度加载失败");
      setStudents(result.students || []);
    } catch (loadError) {
      notify(loadError instanceof Error ? loadError.message : "学生进度加载失败");
      setStudents([]);
    } finally {
      setStudentsLoading(false);
    }
  }, [notify]);

  // 点开单个学生 → 查看完整辅导对话
  const openStudent = useCallback(async (student: ProgressStudent) => {
    setActiveStudent(student);
    setReturnComment("");
    setMessagesLoading(true);
    try {
      const response = await teacherFetch(`/api/teacher/bidding/student-messages?userId=${student.userId}&taskId=${encodeURIComponent(selectedTask)}`, { headers: authHeaders() });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "对话加载失败");
      setMessages(result.messages || []);
    } catch (loadError) {
      notify(loadError instanceof Error ? loadError.message : "对话加载失败");
      setMessages([]);
    } finally {
      setMessagesLoading(false);
    }
  }, [notify, selectedTask]);

  // 下载学生成果文件：先取签名 URL，再 fetch+blob 下载（跨域 URL 不能用 <a download>）
  const downloadAttachment = useCallback(async (student: ProgressStudent) => {
    setAttachmentDownloading(true);
    try {
      const response = await teacherFetch(`/api/teacher/bidding/attachment-url?taskId=${encodeURIComponent(selectedTask)}&userId=${student.userId}`, { headers: authHeaders() });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "获取下载地址失败");
      const fileResponse = await fetch(result.url);
      if (!fileResponse.ok) throw new Error("文件下载失败");
      const blob = await fileResponse.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = result.name || student.attachmentName || "成果文件";
      link.click();
      window.URL.revokeObjectURL(blobUrl);
    } catch (downloadError) {
      notify(downloadError instanceof Error ? downloadError.message : "文件下载失败");
    } finally {
      setAttachmentDownloading(false);
    }
  }, [notify, selectedTask]);

  // 打回重做：状态回退为进行中，学生端解锁重新编辑（评语必填，作为退回原因展示给学生）
  const returnWork = useCallback(async () => {
    if (!activeStudent || !selectedTask) return;
    const comment = returnComment.trim();
    if (!comment) { notify("请填写退回原因，学生端会按此提示修改"); return; }
    setReturnSubmitting(true);
    try {
      const response = await fetch("/api/teacher/bidding/review", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ className, taskId: selectedTask, userId: activeStudent.userId, action: "return", comment }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "打回失败");
      const patched = { ...activeStudent, status: "in_progress", reviewStatus: "returned", teacherComment: comment, teacherScore: null };
      setActiveStudent(patched);
      setStudents(prev => prev.map(item => (item.userId === activeStudent.userId ? { ...item, status: "in_progress", reviewStatus: "returned" } : item)));
      setReturnComment("");
      notify(`已打回 ${activeStudent.realName} 的成果，学生端已解锁可重新编辑提交`);
    } catch (returnError) {
      notify(returnError instanceof Error ? returnError.message : "打回失败");
    } finally {
      setReturnSubmitting(false);
    }
  }, [activeStudent, className, notify, returnComment, selectedTask]);

  if (!className) return <TeacherDataState loading={false} error="请先在顶部选择班级" retry={load} />;
  if (loading || error) return <TeacherDataState loading={loading} error={error} retry={load} />;

  const overviewMap = new Map(overview.map(item => [item.taskId, item]));
  const selectedModule = BIDDING_MODULES.find(module => module.id === selectedTask);

  // —— 单个学生辅导对话详情 ——
  if (activeStudent && selectedModule) {
    return (
      <div className="page-stack teacher-module-page">
        <div className="page-title">
          <div>
            <span className="section-kicker">{selectedModule.title} · 辅导过程</span>
            <h1>{activeStudent.realName}（{activeStudent.studentNo}）</h1>
            <p>该生在《{selectedModule.title}》工单中与专属智能体的完整对话，共 {activeStudent.messageCount} 轮，最近活跃 {fmtTime(activeStudent.lastActiveAt)}。</p>
          </div>
          <div className="teacher-module-title-actions">
            <span className={`teacher-module-review-tag is-${activeStudent.reviewStatus === "returned" ? "returned" : activeStudent.status === "submitted" ? (activeStudent.reviewStatus || "pending") : "draft"}`}>
              {activeStudent.reviewStatus === "returned"
                ? "已打回重做"
                : activeStudent.status !== "submitted"
                  ? "进行中 · 未提交"
                  : activeStudent.reviewStatus === "reviewed"
                    ? `已评分 ${activeStudent.teacherScore ?? "—"} 分`
                    : "已提交 · 待审核"}
            </span>
            <button className="secondary-button" onClick={() => setActiveStudent(null)}>返回学生列表</button>
          </div>
        </div>

        {activeStudent.status === "submitted" && activeStudent.reviewStatus !== "returned" ? (
          <section className="teacher-module-return">
            <div className="teacher-module-return__head">
              <h3>打回重做</h3>
              <p>认为成果不合格（如内容空白、明显敷衍）时，填写退回原因并打回；学生端会立即解锁，看到退回原因后可重新编辑并再次提交。</p>
            </div>
            <textarea
              className="teacher-module-return__input"
              placeholder="退回原因（必填），例如：各步骤均未填写实质内容，请对照任务书完成计算与决策说明后重新提交…"
              value={returnComment}
              onChange={event => setReturnComment(event.target.value)}
              rows={2}
            />
            <div className="teacher-module-return__foot">
              <button type="button" className="teacher-module-return__button" disabled={returnSubmitting || !returnComment.trim()} onClick={() => void returnWork()}>
                {returnSubmitting ? "打回中…" : "打回该学生成果"}
              </button>
              <span className="teacher-module-return__hint">打回后学生端立即解锁，可修改后重新提交</span>
            </div>
          </section>
        ) : null}
        {activeStudent.reviewStatus === "returned" ? (
          <section className="teacher-module-return is-returned">
            <div className="teacher-module-return__head">
              <h3>已打回重做</h3>
              <p>退回原因：{activeStudent.teacherComment || "—"}。等待学生修改后重新提交，重交后此处恢复"待审核"状态。</p>
            </div>
          </section>
        ) : null}
        {activeStudent.reviewStatus === "reviewed" && activeStudent.teacherComment ? (
          <section className="teacher-module-return is-reviewed">
            <div className="teacher-module-return__head">
              <h3>审核评语 · {activeStudent.teacherScore ?? "—"} 分</h3>
              <p>{activeStudent.teacherComment}</p>
            </div>
          </section>
        ) : null}

        {activeStudent.draft ? (
          <section className="teacher-module-draft">
            <h3>学生作答快照（按步骤自动保存）</h3>
            {renderDraftSummary(activeStudent.draft).length > 0 ? (
              <ul className="teacher-module-draft__steps">
                {renderDraftSummary(activeStudent.draft).map(item => (
                  <li key={item.step}><b>步骤 {item.step}</b><span>{item.label}</span></li>
                ))}
              </ul>
            ) : (
              <p className="teacher-module-empty">该学生尚未填写任何实质作答内容（快照为空）。如已提交，建议直接使用上方"打回重做"退回。</p>
            )}
          </section>
        ) : (
          <section className="teacher-module-draft">
            <h3>学生作答快照（按步骤自动保存）</h3>
            <p className="teacher-module-empty">该学生尚未产生任何作答内容。如已提交，属于空白提交，建议使用上方"打回重做"退回。</p>
          </section>
        )}
        <section className="teacher-module-draft">
          <h3>成果文件</h3>
          {activeStudent.attachmentName ? (
            <div className="bts-attachment">
              <span className="bts-attachment__name">{activeStudent.attachmentName}{activeStudent.attachmentSize ? <small>（{(activeStudent.attachmentSize / 1024).toFixed(0)} KB）</small> : null}</span>
              <button type="button" className="secondary-button" disabled={attachmentDownloading} onClick={() => void downloadAttachment(activeStudent)}>
                {attachmentDownloading ? "下载中…" : "下载成果文件"}
              </button>
            </div>
          ) : (
            <p className="teacher-module-empty">该学生尚未上传成果文件。</p>
          )}
        </section>
        <section className="teacher-module-chat">
          {messagesLoading ? <p className="teacher-module-empty">对话加载中…</p> : null}
          {!messagesLoading && messages.length === 0 ? <p className="teacher-module-empty">暂无对话记录</p> : null}
          {messages.map((message, index) => (
            <div key={index} className={`teacher-module-bubble is-${message.role === "user" ? "student" : "ai"}`}>
              <span className="teacher-module-bubble__role">{message.role === "user" ? activeStudent.realName : "智能体"}</span>
              <p>{message.content}</p>
              <time>{fmtTime(message.createdAt)}</time>
            </div>
          ))}
        </section>
      </div>
    );
  }

  // —— 索赔工单模块：班级学情（复用 snapshot 学生级数据）——
  if (selectedClaim) {
    const claimStats = claim?.stats || {};
    const claimStudents = claim?.students || [];
    const stageDist = claim?.stageDistribution || [];
    const keyword = claimStudentFilter.trim();
    const filtered = keyword
      ? claimStudents.filter(s => s.name.includes(keyword) || s.studentNo.includes(keyword))
      : claimStudents;
    return (
      <div className="page-stack teacher-module-page">
        <div className="page-title">
          <div>
            <span className="section-kicker">工单 04 · 学情</span>
            <h1>工程索赔 · 班级学情</h1>
            <p>{className} · 教学轮次 {claim?.teachingRun?.code || "未激活"} · 完成率 {claimStats.completionRate ?? 0}% · 预警 {claimStats.stuckCount ?? 0} 人。</p>
          </div>
          <button className="secondary-button" onClick={() => setSelectedClaim(false)}>返回工单模块</button>
        </div>

        <div className="teacher-module-claim-stats">
          <div><b>{claimStats.totalStudents ?? claimStudents.length}</b><span>班级学生</span></div>
          <div><b>{claimStats.activeStudents ?? 0}</b><span>近7日活跃</span></div>
          <div><b>{claimStats.completionRate ?? 0}%</b><span>闭环完成率</span></div>
          <div><b>{claimStats.averageCompletedStages ?? 0}</b><span>平均完成阶段</span></div>
          <div><b>{claimStats.stuckCount ?? 0}</b><span>学情预警</span></div>
        </div>

        {stageDist.length > 0 ? (
          <section className="teacher-module-claim-stagewrap">
            <h3>阶段达成分布</h3>
            <div className="teacher-module-claim-stages">
              {stageDist.map((stage, index) => (
                <div key={index} className="teacher-module-claim-stage">
                  <span>{stage.name || `阶段${index + 1}`}</span>
                  <b>{stage.reachedCount ?? 0}人</b>
                  <small>{stage.reachedRate ?? 0}%</small>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <div className="teacher-module-claim-toolbar">
          <input
            className="teacher-module-search"
            placeholder="搜索姓名 / 学号…"
            value={claimStudentFilter}
            onChange={event => setClaimStudentFilter(event.target.value)}
          />
          <button className="secondary-button" onClick={() => go("studentmanagement")}>前往学生管理看跨工单详情 →</button>
        </div>

        {filtered.length === 0 ? <p className="teacher-module-empty">没有匹配的学生。</p> : null}
        <div className="teacher-module-students">
          {filtered.map(student => (
            <div key={student.id} className="teacher-module-student is-claim">
              <span className="teacher-module-student__avatar">{student.name.slice(0, 1)}</span>
              <span className="teacher-module-student__main">
                <b>{student.name}</b>
                <small>{student.studentNo} · {student.levelLabel}</small>
                <span className="teacher-module-claim-progress">
                  <i style={{ width: `${Math.min(100, student.progress)}%` }} />
                </span>
              </span>
              <span className="teacher-module-claim-stage-tag">
                <em>当前阶段</em>
                <b>{student.currentStage}</b>
              </span>
              <span className={`teacher-module-student__status is-${student.status === "stuck" ? "stuck" : "smooth"}`}>
                {student.status === "stuck" ? "预警" : "顺畅"}
              </span>
              <span className="teacher-module-student__time">{student.progress}%</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // —— 单个招投标工单模块：学生进度列表 ——
  if (selectedModule) {
    const summary = overviewMap.get(selectedModule.id);
    return (
      <div className="page-stack teacher-module-page">
        <div className="page-title">
          <div>
            <span className="section-kicker">工单 {selectedModule.code} · 学情</span>
            <h1>{selectedModule.title} · 班级学情</h1>
            <p>{className} · 参与 {summary?.engaged ?? 0} 人 · 提交 {summary?.submitted ?? 0} 人 · 累计对话 {summary?.totalMessages ?? 0} 轮 · 平均步骤完成 {summary?.avgStepsCompleted ?? 0} 步。点开学生可查看完整辅导过程。</p>
          </div>
          <button className="secondary-button" onClick={() => setSelectedTask("")}>返回工单模块</button>
        </div>
        {studentsLoading ? <TeacherDataState loading error="" retry={() => openTask(selectedModule.id)} /> : null}
        {!studentsLoading && students.length === 0 ? (
          <p className="teacher-module-empty">本班还没有学生进入该工单学习。</p>
        ) : null}
        <div className="teacher-module-students">
          {students.map(student => (
            <button key={student.userId} className="teacher-module-student" onClick={() => openStudent(student)}>
              <span className="teacher-module-student__avatar" style={student.avatarColor ? { background: student.avatarColor } : undefined}>{student.realName.slice(0, 1)}</span>
              <span className="teacher-module-student__main">
                <b>{student.realName}</b>
                <small>{student.studentNo} · {student.messageCount} 轮对话{typeof student.stepsCompleted === "number" && student.stepsTotal ? ` · 步骤 ${student.stepsCompleted}/${student.stepsTotal}` : ""}</small>
                {student.lastStudentMessage ? <em>最近：{student.lastStudentMessage.slice(0, 40)}{student.lastStudentMessage.length > 40 ? "…" : ""}</em> : null}
              </span>
              <span className={`teacher-module-student__status is-${student.status}`}>{student.status === "submitted" ? "已提交" : "进行中"}</span>
              <span className="teacher-module-student__time">{fmtTime(student.lastActiveAt)}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // —— 顶层：四个工单模块入口 ——
  return (
    <div className="page-stack teacher-module-page">
      <div className="page-title">
        <div>
          <span className="section-kicker">工单模块 · 学情分析</span>
          <h1>按工单模块查看学情</h1>
          <p>与学生端"任务工单"对称的四个工单模块。进入一个工单，查看本班（{className}）学生在其中的进度、成果与智能体辅导过程。</p>
        </div>
        <button className="secondary-button" onClick={load}>刷新</button>
      </div>

      <div className="teacher-module-grid">
        {BIDDING_MODULES.map(module => {
          const item = overviewMap.get(module.id);
          return (
            <button key={module.id} className="teacher-module-card" onClick={() => openTask(module.id)}>
              <span className="teacher-module-card__code">工单 {module.code}</span>
              <h3>{module.title}</h3>
              <ul className="teacher-module-card__stats">
                <li><b>{item?.engaged ?? 0}</b><span>参与学生</span></li>
                <li><b>{item?.submitted ?? 0}</b><span>提交成果</span></li>
                <li><b>{item?.avgStepsCompleted ?? 0}</b><span>平均步骤</span></li>
              </ul>
              <span className="teacher-module-card__cta">进入工单看学情 →</span>
            </button>
          );
        })}

        <button className="teacher-module-card is-claim" onClick={() => { setSelectedClaim(true); setSelectedTask(""); setActiveStudent(null); }}>
          <span className="teacher-module-card__code">工单 04</span>
          <h3>工程索赔</h3>
          <ul className="teacher-module-card__stats">
            <li><b>{claim?.stats?.totalStudents ?? "—"}</b><span>班级学生</span></li>
            <li><b>{claim?.stats?.completionRate ?? 0}%</b><span>闭环完成率</span></li>
            <li><b>{claim?.stats?.stuckCount ?? 0}</b><span>学情预警</span></li>
          </ul>
          <span className="teacher-module-card__cta">进入工单看学情 →</span>
        </button>
      </div>
    </div>
  );
}
