"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";

import { TeacherDataState } from "../components/common";
import { useTeacherContext } from "../teacher-context";
import type { View } from "../types";

// 招投标任务完整内容（教师端含 teacherOnly 备课参考；结构各任务略有差异，用宽松类型 + 递归渲染）。
type BiddingTaskFull = {
  id: string; code: string; title: string;
  stage?: { id: string; label: string };
  workQuestion?: string; duration?: string; groupSize?: string; overview?: string;
  preparation?: { readingTitle?: string; reading?: string; questions?: string[]; microReading?: string; resources?: string; scaffoldTitle?: string; scaffold?: { level: string; focus: string; action: string }[] };
  steps?: { order?: number; title?: string; minutes?: number; body?: string; bullets?: string[] }[];
  evaluation?: { dimension: string; score: number; tip: string }[];
  review?: { items?: string[]; afterClass?: string };
  agentRole?: { persona?: string; boundary?: string; helpPrompt?: string };
  teacherOnly?: Record<string, unknown>;
};

function authHeaders() {
  const token = window.sessionStorage.getItem("qisi_session") || "";
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

function renderNested(value: unknown, key = 0): ReactNode {
  if (value == null) return null;
  if (typeof value === "string" || typeof value === "number") return <p key={key} className="tc-task-text">{value}</p>;
  if (Array.isArray(value)) return <div key={key} className="tc-task-nest">{value.map((item, index) => renderNested(item, index))}</div>;
  if (typeof value === "object") {
    return (
      <div key={key} className="tc-task-nest">
        {Object.entries(value as Record<string, unknown>).map(([k, v]) => (
          <div key={k} className="tc-task-kv">
            <span className="tc-task-key">{k}</span>
            <div className="tc-task-val">{renderNested(v)}</div>
          </div>
        ))}
      </div>
    );
  }
  return null;
}

// 任务书内容（概述/课前/课中/评价/复盘/智能体边界/教师备课参考）
function TaskBookView({ task }: { task: BiddingTaskFull }) {
  return (
    <div className="tc-task">
      <header className="tc-task-head">
        <span className="section-kicker">工单 {task.code} · 课前/课中/课后 · 任务书</span>
        <h1>{task.title}</h1>
        {task.overview ? <p className="tc-task-overview">{task.overview}</p> : null}
        <div className="tc-task-meta">
          {task.workQuestion ? <span>核心问题：{task.workQuestion}</span> : null}
          {task.duration ? <span>{task.duration}</span> : null}
          {task.groupSize ? <span>{task.groupSize}</span> : null}
        </div>
      </header>

      {task.preparation ? (
        <section className="tc-task-section">
          <h2>课前准备</h2>
          {task.preparation.readingTitle ? <h3>{task.preparation.readingTitle}</h3> : null}
          {task.preparation.reading ? <p className="tc-task-text">{task.preparation.reading}</p> : null}
          {task.preparation.questions?.length ? <ul>{task.preparation.questions.map((q, i) => <li key={i}>{q}</li>)}</ul> : null}
          {task.preparation.scaffoldTitle ? <h3>{task.preparation.scaffoldTitle}</h3> : null}
          {task.preparation.scaffold?.length ? (
            <ul>{task.preparation.scaffold.map((s, i) => <li key={i}><b>{s.level}</b>　{s.focus}　<small>{s.action}</small></li>)}</ul>
          ) : null}
          {task.preparation.microReading ? <p className="tc-task-note">{task.preparation.microReading}</p> : null}
          {task.preparation.resources ? <p className="tc-task-note">{task.preparation.resources}</p> : null}
        </section>
      ) : null}

      {task.steps?.length ? (
        <section className="tc-task-section">
          <h2>课中步骤</h2>
          {task.steps.map((step, i) => (
            <div key={i} className="tc-task-step">
              <div className="tc-task-step-head"><b>{step.order != null ? `${step.order}. ` : ""}{step.title}</b>{step.minutes != null ? <span className="tc-task-min">{step.minutes} 分钟</span> : null}</div>
              {step.body ? <p className="tc-task-text">{step.body}</p> : null}
              {step.bullets?.length ? <ul>{step.bullets.map((b, j) => <li key={j}>{b}</li>)}</ul> : null}
            </div>
          ))}
        </section>
      ) : null}

      {task.evaluation?.length ? (
        <section className="tc-task-section">
          <h2>评价量规</h2>
          <ul className="tc-task-eval">
            {task.evaluation.map((e, i) => <li key={i}><b>{e.dimension}</b><span>{e.score} 分</span><small>{e.tip}</small></li>)}
          </ul>
        </section>
      ) : null}

      {task.review ? (
        <section className="tc-task-section">
          <h2>课后复盘</h2>
          {task.review.items?.length ? <ul>{task.review.items.map((r, i) => <li key={i}>{r}</li>)}</ul> : null}
          {task.review.afterClass ? <p className="tc-task-note">{task.review.afterClass}</p> : null}
        </section>
      ) : null}

      {task.agentRole ? (
        <section className="tc-task-section">
          <h2>智能体边界</h2>
          <p className="tc-task-text"><b>{task.agentRole.persona}</b></p>
          {task.agentRole.boundary ? <p className="tc-task-text">{task.agentRole.boundary}</p> : null}
          {task.agentRole.helpPrompt ? <p className="tc-task-note">学生提问引导：{task.agentRole.helpPrompt}</p> : null}
        </section>
      ) : null}

      {task.teacherOnly ? (
        <section className="tc-task-section tc-task-teacheronly">
          <h2>教师备课参考<span className="tc-task-only-tag">仅教师可见 · 不对学生发布</span></h2>
          {renderNested(task.teacherOnly)}
        </section>
      ) : null}
    </div>
  );
}

// 单任务本班学情统计（对齐索赔轮次复盘的信息密度）
type BiddingTaskStats = {
  taskId: string; className: string; stepsTotal: number;
  totalStudents: number; engaged: number; submitted: number; inProgress: number; notStarted: number; pendingTotal: number;
  engagedRate: number; submitRate: number; totalMessages: number; avgMessages: number; avgStepsCompleted: number;
  lastActiveAt: string | null;
  assignment: { status: string; assignedAt: string; scope?: "class" | "students"; assignedStudentCount?: number | null } | null;
  stepStats: { index: number; order: number; title: string; filledCount: number }[];
  stuckStep: { index: number; order: number; title: string; filledCount: number } | null;
  students: { userId: number; realName: string; studentNo: string; avatarColor?: string; status: string; messageCount: number; stepsCompleted: number; lastActiveAt: string | null; attachmentName?: string | null; attachmentSize?: number | null }[];
};

function fmtTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

// 规则化教学建议（与索赔复盘建议同构：基于真实统计数据生成）。
// 结构化输出：tone 决定卡片色（action=待办蓝 / warn=预警橙 / good=达成绿），label 是维度标签。
type TaskAdvice = { tone: "action" | "warn" | "good"; label: string; text: string };
function buildTaskAdvice(stats: BiddingTaskStats, taskTitle: string): TaskAdvice[] {
  const items: TaskAdvice[] = [];
  if (!stats.assignment) {
    items.push({ tone: "action", label: "待发布", text: `《${taskTitle}》尚未发布到该班，发布后学生端「招投标实训」才会出现本工单。` });
    return items;
  }
  if (!stats.engaged) {
    items.push({ tone: "action", label: "参与启动", text: "已发布但还没有学生进入本工单，建议在课堂上明确入口位置与完成时限。" });
    return items;
  }
  if (stats.engagedRate < 50) items.push({ tone: "warn", label: "参与率", text: `参与率 ${stats.engagedRate}%（${stats.engaged}/${stats.totalStudents} 人）偏低，建议课内再次明确任务入口，并提醒未开始的 ${stats.notStarted} 名学生。` });
  else items.push({ tone: "good", label: "参与率", text: `参与率 ${stats.engagedRate}%（${stats.engaged}/${stats.totalStudents} 人），多数学生已进入任务。` });
  if (stats.engaged > 0 && stats.submitRate < 50) {
    items.push({ tone: "warn", label: "提交率", text: `提交率 ${stats.submitRate}%（${stats.submitted}/${stats.totalStudents} 人），仍有 ${stats.pendingTotal} 人未提交成果，建议在下一次课安排集中推进。` });
  } else if (stats.submitRate >= 80) {
    items.push({ tone: "good", label: "提交率", text: `提交率 ${stats.submitRate}%，整体推进良好，可进入「工单学情」抽查学生与智能体的对话质量。` });
  }
  if (stats.stuckStep && stats.stuckStep.filledCount < stats.engaged) {
    items.push({ tone: "warn", label: "卡点定位", text: `主要卡点是「${stats.stuckStep.title}」（仅 ${stats.stuckStep.filledCount}/${stats.engaged} 名已参与学生完成），建议课内针对该步骤做一次示范讲解。` });
  }
  if (stats.avgMessages < 1) items.push({ tone: "warn", label: "智能体互动", text: `使用率偏低（人均 ${stats.avgMessages} 轮对话），建议引导学生把每一步思路发给智能体做检查，而不是直接填结论。` });
  else items.push({ tone: "good", label: "智能体互动", text: `人均对话 ${stats.avgMessages} 轮，学生与专属智能体互动正常。` });
  return items;
}

// 招投标任务「备课与发布」面板：发布操作 + 本班学情统计体系 + 任务书（嵌入教学工作台的备课与发布）。
// 支持选择名下任意班级发布：targetClassId=0 时跟随顶部作用域班级（顶部切班会导致子树重建，state 自动重置）。
export function BiddingTaskPublishPanel({ notify, taskId, go }: { notify: (text: string) => void; taskId: string; go?: (view: View) => void }) {
  const context = useTeacherContext();
  const [targetClassId, setTargetClassId] = useState(0);
  const targetClass = context?.classes.find(item => item.id === (targetClassId || context.scope.classId));
  const className = targetClass?.name || "";
  const [task, setTask] = useState<BiddingTaskFull | null>(null);
  const [stats, setStats] = useState<BiddingTaskStats | null>(null);
  const [assigned, setAssigned] = useState(false);
  const [assignedStudents, setAssignedStudents] = useState<{ id: number; realName: string; studentNo: string }[]>([]);
  const [scopeType, setScopeType] = useState<"class" | "students">("class");
  const [roster, setRoster] = useState<{ id: number; realName: string; studentNo: string }[] | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [mutating, setMutating] = useState(false);
  const [downloadingId, setDownloadingId] = useState(0);

  // 下载学生成果文件：取签名 URL 后 fetch+blob 下载（跨域 URL 不能用 <a download>）。
  // 原生 fetch + 显式 class 参数（teacherFetch 会注入顶部作用域 class，覆盖本面板所选班级）。
  const downloadAttachment = async (student: { userId: number; attachmentName?: string | null }) => {
    setDownloadingId(student.userId);
    try {
      const headers = authHeaders();
      const response = await fetch(`/api/teacher/bidding/attachment-url?class=${encodeURIComponent(className)}&taskId=${encodeURIComponent(taskId)}&userId=${student.userId}`, { headers });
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
      setDownloadingId(0);
    }
  };

  const load = useCallback(async () => {
    if (!className) { setLoading(false); return; }
    setLoading(true);
    setError("");
    try {
      const headers = authHeaders();
      // 用原生 fetch 而非 teacherFetch：后者会对 /api/teacher/* GET 注入顶部作用域 class 参数，
      // 静默覆盖本面板选择的发布班级
      const [detailRes, listRes, statsRes] = await Promise.all([
        fetch(`/api/teacher/bidding/tasks/${taskId}`, { headers }),
        fetch(`/api/teacher/bidding/tasks?class=${encodeURIComponent(className)}`, { headers }),
        fetch(`/api/teacher/bidding/task-stats?class=${encodeURIComponent(className)}&taskId=${encodeURIComponent(taskId)}`, { headers }),
      ]);
      const detail = await detailRes.json();
      if (!detailRes.ok) throw new Error(detail.message || "任务内容加载失败");
      setTask(detail.task || null);
      if (listRes.ok) {
        const list = await listRes.json();
        const mine = (list.tasks || []).find((item: { id: string }) => item.id === taskId);
        setAssigned(Boolean(mine?.assigned));
        setAssignedStudents(Array.isArray(mine?.assignedStudents) ? mine.assignedStudents : []);
      }
      if (statsRes.ok) {
        const statsData = await statsRes.json();
        setStats(statsData.stats || null);
      } else {
        setStats(null);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "任务内容加载失败");
    } finally {
      setLoading(false);
    }
  }, [className, taskId]);

  useEffect(() => { void load(); }, [load]);

  // 定向发布模式下加载本班学生名单（原生 fetch 显式传 class，避免 teacherFetch 注入覆盖）
  useEffect(() => {
    if (scopeType !== "students" || roster !== null || !className) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/teacher/students/list?class=${encodeURIComponent(className)}`, { headers: authHeaders() });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || "学生名单加载失败");
        if (!cancelled) {
          setRoster((result.students || []).map((s: { id: number | string; real_name?: string; student_no?: string }) => ({
            id: Number(s.id), realName: s.real_name || "", studentNo: s.student_no || "",
          })));
        }
      } catch (rosterError) {
        if (!cancelled) notify(rosterError instanceof Error ? rosterError.message : "学生名单加载失败");
      }
    })();
    return () => { cancelled = true; };
  }, [scopeType, roster, className, notify]);

  const act = async (action: "assign" | "revoke", userIds: number[] = []) => {
    if (action === "assign" && scopeType === "students" && userIds.length === 0 && selectedIds.size === 0) {
      notify("请先勾选要定向发布的学生");
      return;
    }
    setMutating(true);
    try {
      const ids = userIds.length > 0 ? userIds : (action === "assign" && scopeType === "students" ? [...selectedIds] : []);
      const response = await fetch(`/api/teacher/bidding/${action}`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ className, taskId, userIds: ids }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "操作失败");
      const targeted = ids.length > 0;
      if (action === "assign") {
        setSelectedIds(new Set());
        notify(targeted ? `已将《${task?.title || "任务"}》定向发布给 ${ids.length} 名学生` : `已发布《${task?.title || "任务"}》到「${className}」全班`);
      } else {
        notify(targeted ? "已撤销该学生的定向发布" : `已撤销「${className}」的全班发布`);
      }
      void load();
    } catch (actionError) {
      notify(actionError instanceof Error ? actionError.message : "操作失败");
    } finally {
      setMutating(false);
    }
  };

  const toggleStudent = (id: number) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  if (!className) return <TeacherDataState loading={false} error="请先在顶部选择班级" retry={load} />;
  if (loading || error) return <TeacherDataState loading={loading} error={error} retry={load} />;
  if (!task) return <TeacherDataState loading={false} error="任务内容加载失败" retry={load} />;

  const advice = stats ? buildTaskAdvice(stats, task.title) : [];
  return (
    <div className="btp-panel">
      <section className="btp-publish">
        <div className="btp-publish-info">
          <span className="section-kicker">任务发布 · {className}</span>
          <p>选择目标班级发布后，该班学生端「招投标实训」即可看到本任务；也可只定向发布给部分学生（如分层补强），撤销后学生端同步隐藏。</p>
        </div>
        <div className="btp-publish-action">
          <label className="btp-class-picker">
            <span>发布班级</span>
            <select value={targetClassId || context?.scope.classId || 0} disabled={mutating} onChange={event => setTargetClassId(Number(event.target.value))}>
              {(context?.classes || []).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label className="btp-class-picker">
            <span>发布范围</span>
            <select value={scopeType} disabled={mutating} onChange={event => setScopeType(event.target.value === "students" ? "students" : "class")}>
              <option value="class">全班发布</option>
              <option value="students">指定学生</option>
            </select>
          </label>
          <span className={`btp-status${assigned || assignedStudents.length ? " on" : ""}`}>
            {assigned ? "● 已发布到该班（全班可见）" : assignedStudents.length ? `● 已定向发布给 ${assignedStudents.length} 名学生` : "○ 未发布"}
          </span>
          {assigned ? (
            <button className="secondary-button" disabled={mutating} onClick={() => void act("revoke")}>{mutating ? "处理中…" : "撤销全班发布"}</button>
          ) : scopeType === "class" ? (
            <button className="primary-button" disabled={mutating} onClick={() => void act("assign")}>{mutating ? "发布中…" : "发布到该班"}</button>
          ) : (
            <button className="primary-button" disabled={mutating || selectedIds.size === 0} onClick={() => void act("assign")}>
              {mutating ? "发布中…" : `定向发布（已选 ${selectedIds.size} 人）`}
            </button>
          )}
        </div>
        {scopeType === "students" ? (
          <div className="btp-scope-students">
            {roster === null ? (
              <p className="bts-note">正在加载学生名单…</p>
            ) : roster.length === 0 ? (
              <p className="bts-note">该班暂无学生。</p>
            ) : (
              <div className="btp-scope-students__grid">
                {roster.map(student => (
                  <label key={student.id} className={`btp-scope-student${selectedIds.has(student.id) ? " on" : ""}`}>
                    <input type="checkbox" checked={selectedIds.has(student.id)} disabled={mutating} onChange={() => toggleStudent(student.id)} />
                    <b>{student.realName || "未命名"}</b>
                    <small>{student.studentNo || "—"}</small>
                  </label>
                ))}
              </div>
            )}
          </div>
        ) : null}
        {assignedStudents.length ? (
          <div className="btp-assigned-students">
            <span className="bts-note">已定向发布给：</span>
            {assignedStudents.map(student => (
              <span key={student.id} className="btp-assigned-chip">
                {student.realName || student.studentNo || `#${student.id}`}
                <button type="button" aria-label={`撤销 ${student.realName || "该学生"}`} disabled={mutating} onClick={() => void act("revoke", [student.id])}>×</button>
              </span>
            ))}
          </div>
        ) : null}
      </section>

      {/* 学情统计体系：与索赔轮次复盘同构（统计卡 + 步骤分布/卡点 + 教学建议 + 学生明细） */}
      {stats ? (
        <section className="tr-review bts-stats" aria-label="班级学情统计">
          <header className="tr-review__head">
            <div>
              <span className="section-kicker">TASK LEARNING STATS · {className} 学情统计</span>
              <h2>《{task.title}》学习进展</h2>
              <p>数据来自该班学生的真实作答、提交与智能体对话记录{stats.assignment ? `，发布于 ${fmtTime(stats.assignment.assignedAt)}` : ""}{stats.lastActiveAt ? `，最近活跃 ${fmtTime(stats.lastActiveAt)}` : ""}。</p>
            </div>
            {go ? <button type="button" className="primary-button" onClick={() => go("workordermodules")}>查看工单学情 →</button> : null}
          </header>

          <div className="tr-review-stats">
            <article><span>{stats.assignment?.scope === "students" ? "定向学生" : "班级学生"}</span><strong>{stats.totalStudents}</strong><small>{stats.assignment?.scope === "students" ? `仅定向发布的学生计入` : "该班学生总数"}</small></article>
            <article><span>已参与学生</span><strong>{stats.engaged}</strong><small>进入任务并有记录 · {stats.engagedRate}%</small></article>
            <article><span>已提交成果</span><strong>{stats.submitted}</strong><small>完成本关提交 · {stats.submitRate}%</small></article>
            <article className={stats.pendingTotal ? "attention" : ""}><span>待跟进学生</span><strong>{stats.pendingTotal}</strong><small>未提交（未开始 {stats.notStarted} · 进行中 {stats.inProgress}）</small></article>
          </div>

          <div className="tr-review-grid">
            <div className="tr-review-panel">
              <h3>步骤完成分布</h3>
              {stats.engaged ? (
                <div className="bts-steps">
                  {stats.stepStats.map(item => {
                    const rate = stats.engaged ? Math.round((item.filledCount / stats.engaged) * 100) : 0;
                    return (
                      <div key={item.index} className={`bts-step${stats.stuckStep?.index === item.index && item.filledCount < stats.engaged ? " stuck" : ""}`}>
                        <span className="bts-step__title"><b>{item.order}. {item.title}</b><small>{item.filledCount}/{stats.engaged} 人完成</small></span>
                        <div className="bts-step__bar"><i style={{ width: `${rate}%` }} /></div>
                        <em>{rate}%</em>
                      </div>
                    );
                  })}
                </div>
              ) : <p className="bts-empty">还没有学生进入本关，发布后此处展示各步骤的完成分布。</p>}
              {stats.stuckStep && stats.engaged > 0 && stats.stuckStep.filledCount < stats.engaged ? (
                <p className="tr-review-stage-note">主要卡点步骤：<b>{stats.stuckStep.title}</b>（{stats.stuckStep.filledCount}/{stats.engaged} 名已参与学生完成），是课内重点补强位置。</p>
              ) : null}
              <div className="bts-agent-stat">
                <span>智能体对话 <b>{stats.totalMessages}</b> 轮 · 人均 <b>{stats.avgMessages}</b> 轮</span>
                <span>平均步骤进度 <b>{stats.avgStepsCompleted}</b> / {stats.stepsTotal} 步</span>
              </div>
            </div>

            <aside className="tr-review-panel tr-review-advice">
              <h3>教学建议<span className="bts-advice-count">{advice.filter(a => a.tone === "warn").length} 项需关注</span></h3>
              <div className="bts-advice-list">
                {advice.map((item, index) => (
                  <article key={index} className={`bts-advice-card bts-advice-card--${item.tone}`}>
                    <span className="bts-advice-card__label">{item.label}</span>
                    <p>{item.text}</p>
                  </article>
                ))}
              </div>
            </aside>
          </div>

          {stats.students.length ? (
            <div className="tr-review-panel">
              <h3>学生进度明细<span className="bts-note">按最近活跃排序 · 对话详情见「工单学情」</span></h3>
              <div className="bts-student-tablewrap">
                <table className="bts-student-table">
                  <thead><tr><th>学生</th><th>状态</th><th>步骤进度</th><th>智能体对话</th><th>成果文件</th><th>最近活跃</th></tr></thead>
                  <tbody>
                    {stats.students.slice(0, 10).map(student => (
                      <tr key={student.userId}>
                        <td><b>{student.realName}</b><small>{student.studentNo}</small></td>
                        <td><span className={`bts-status ${student.status === "submitted" ? "done" : ""}`}>{student.status === "submitted" ? "已提交" : "进行中"}</span></td>
                        <td>{student.stepsCompleted}/{stats.stepsTotal} 步</td>
                        <td>{student.messageCount} 轮</td>
                        <td>
                          {student.attachmentName ? (
                            <button type="button" className="bts-attachment__link" disabled={downloadingId === student.userId} onClick={() => void downloadAttachment(student)} title={student.attachmentName}>
                              {downloadingId === student.userId ? "下载中…" : student.attachmentName}
                            </button>
                          ) : "—"}
                        </td>
                        <td>{fmtTime(student.lastActiveAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {stats.students.length > 10 ? <p className="tr-review-more">其余 {stats.students.length - 10} 人请进入工单学情查看完整名单。</p> : null}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      <details className="bts-taskbook">
        <summary><span>任务书全文</span><strong>概述 · 步骤 · 评价量规 · 教师备课参考</strong></summary>
        <TaskBookView task={task} />
      </details>

    </div>
  );
}
