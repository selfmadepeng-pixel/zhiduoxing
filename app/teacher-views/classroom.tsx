"use client";

import { useEffect, useState } from "react";

import { TeacherDataState } from "../components/common";
import { useTeacherWorkspace } from "../hooks";
import { teacherFetch } from "../teacher-context";
import type { AuthUser, TeacherView } from "../types";

// 课堂总览·招投标实训进度（本轮教学）：三个独立工单的发布/参与/提交/审核统计
type BiddingClassStat = { taskId: string; published: boolean; engaged: number; inProgress: number; submitted: number; reviewed: number; returned: number; avgScore: number | null };
const BIDDING_STAT_LABELS: Record<string, { code: string; title: string }> = {
  "bid-decision": { code: "01", title: "投标决策" },
  "unbalanced-pricing": { code: "02", title: "不平衡报价" },
  "commercial-bid": { code: "03", title: "商务标编制" },
};

function ClassroomBiddingStats({ go }: { go: (view: TeacherView) => void }) {
  const [stats, setStats] = useState<BiddingClassStat[] | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await teacherFetch("/api/teacher/bidding/class-stats", { headers: { Authorization: `Bearer ${window.sessionStorage.getItem("qisi_session") || ""}` } });
        const data = await res.json();
        if (alive && res.ok) setStats(data.stats || []);
      } catch { /* 课堂总览主流程不受影响 */ }
    })();
    return () => { alive = false; };
  }, []);
  if (!stats || stats.every(s => !s.published && !s.engaged)) return null;
  return (
    <section className="tc-console-bidding" aria-label="招投标实训工单进度">
      <header className="tc-console-bidding__head">
        <div>
          <span className="tc-cr-kicker">招投标实训 · 三个独立工单</span>
          <h3>投标决策 / 不平衡报价 / 商务标编制</h3>
        </div>
        <button type="button" onClick={() => go("workordermodules")}>工单学情明细 →</button>
      </header>
      <div className="tc-console-bidding__grid">
        {stats.map(item => {
          const meta = BIDDING_STAT_LABELS[item.taskId] || { code: "?", title: item.taskId };
          return (
            <article key={item.taskId} className={item.published ? "" : "is-off"}>
              <header><i>{item.published ? meta.code : "—"}</i><div><strong>{meta.title}</strong><small>{item.published ? "已发布本班" : "未发布"}</small></div></header>
              <p><span>进行中 <b>{item.inProgress}</b></span><span>已提交 <b>{item.submitted}</b></span><span>已审核 <b>{item.reviewed}</b></span>{item.returned > 0 ? <span className="warn">退回 <b>{item.returned}</b></span> : null}</p>
              <footer><span>参与 {item.engaged} 人</span><em>{item.avgScore !== null ? `审核均分 ${item.avgScore}` : "暂无评分"}</em></footer>
            </article>
          );
        })}
      </div>
    </section>
  );
}

const classroomGates = [
  { step: "01", label: "责任与依据", detail: "事实、责任、条款", threshold: 25 },
  { step: "02", label: "工期与费用", detail: "线路、延误、计算", threshold: 50 },
  { step: "03", label: "成果形成", detail: "申请书与证据目录", threshold: 75 },
  { step: "04", label: "提交审核", detail: "完善并提交最终成果", threshold: 100 },
] as const;

interface ArchiveMessage { role: string; content: string; thinkingScore: number | null; createdAt: string; }
interface ArchiveConversation { id: number; caseId: number; startedAt: string; updatedAt: string; messages: ArchiveMessage[]; }
interface ArchiveStudent {
  id: number; name: string; studentNo: string; level: string; levelLabel: string;
  submissionStatus: string; submissionUpdatedAt: string | null;
  workOrder: { warmupAnswers: unknown; eventAnalysis: unknown; claimForm: Record<string, unknown>; reflection: string };
  challengeReply: string; adversaryNote: string;
  conversations: ArchiveConversation[];
  chatStats: { conversationCount: number; messageCount: number; userTurns: number };
}
interface LearningArchive { className: string; runCode: string; exportedAt: string; students: ArchiveStudent[]; }

const ARCHIVE_STATUS_TEXT: Record<string, string> = {
  not_started: "未开始", draft: "进行中（草稿）", submitted: "已提交待审核", reviewed: "已审核通过",
};

function formatArchiveValue(value: unknown, indent: string): string[] {
  if (value == null || value === "") return [`${indent}（未填写）`];
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return [`${indent}${String(value)}`];
  if (Array.isArray(value)) {
    if (!value.length) return [`${indent}（无）`];
    return value.flatMap((item, index) => {
      if (typeof item === "object" && item !== null) return [`${indent}- 条目 ${index + 1}`, ...formatArchiveValue(item, `${indent}  `)];
      return [`${indent}- ${String(item)}`];
    });
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (!entries.length) return [`${indent}（无）`];
    return entries.flatMap(([key, item]) => {
      if (typeof item === "object" && item !== null) return [`${indent}- **${key}**：`, ...formatArchiveValue(item, `${indent}  `)];
      return [`${indent}- **${key}**：${String(item)}`];
    });
  }
  return [`${indent}${String(value)}`];
}

function buildArchiveMarkdown(data: LearningArchive): string {
  const lines: string[] = [
    `# ${data.className} 学习档案`,
    "",
    `导出时间：${new Date(data.exportedAt).toLocaleString("zh-CN")} ｜ 教学轮次：${data.runCode || "—"} ｜ 学生数：${data.students.length}`,
    "",
  ];
  const EXCLUDED_CLAIM_KEYS = new Set(["challengeReply", "adversaryNote", "finalCheck"]);
  for (const student of data.students) {
    const claimFormRest = Object.fromEntries(Object.entries(student.workOrder.claimForm || {}).filter(([key]) => !EXCLUDED_CLAIM_KEYS.has(key)));
    lines.push("---", "", `## ${student.name}（${student.studentNo}）`, "");
    lines.push(`- 诊断层级：${student.levelLabel}`);
    lines.push(`- 提交状态：${ARCHIVE_STATUS_TEXT[student.submissionStatus] || student.submissionStatus}`);
    lines.push(`- AI 伴学：${student.chatStats.conversationCount} 段会话 · ${student.chatStats.messageCount} 条消息 · 学生提问 ${student.chatStats.userTurns} 次`);
    lines.push("", "### 工单成果", "", "#### 课前唤醒", ...formatArchiveValue(student.workOrder.warmupAnswers, ""));
    lines.push("", "#### 事件分析", ...formatArchiveValue(student.workOrder.eventAnalysis, ""));
    lines.push("", "#### 索赔表单", ...formatArchiveValue(claimFormRest, ""));
    lines.push("", "#### 总结反思", ...formatArchiveValue(student.workOrder.reflection, ""));
    if (student.challengeReply) lines.push("", "### 关卡质询答辩", "", `> ${student.challengeReply}`);
    if (student.adversaryNote) lines.push("", "### 对手对抗记录", "", `> ${student.adversaryNote}`);
    lines.push("", `### AI 伴学对话（${student.chatStats.messageCount} 条）`);
    if (!student.chatStats.messageCount) {
      lines.push("", "（该学生暂无伴学对话记录）");
    } else {
      for (const conv of student.conversations) {
        if (!conv.messages.length) continue;
        lines.push("", `**会话 #${conv.id}**（${new Date(conv.startedAt).toLocaleString("zh-CN")}）`, "");
        for (const message of conv.messages) {
          const score = message.thinkingScore != null ? `（思维质量 ${message.thinkingScore}）` : "";
          lines.push(`**[${message.role}]**${score} ${message.content}`, "");
        }
      }
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function TeacherClassroom({ notify, go, selectedClass }: { notify: (text: string) => void; user: AuthUser; go: (view: TeacherView) => void; selectedClass: string; setSelectedClass: (className: string) => void }) {
  const workspace = useTeacherWorkspace(notify, selectedClass || undefined);

  if (workspace.loading) return <TeacherDataState loading={workspace.loading} error="" retry={workspace.refresh} />;
  if (workspace.error || !workspace.data) return <TeacherDataState loading={false} error={workspace.error} retry={workspace.refresh} />;
  const { stats, businessCase, alerts, students } = workspace.data;
  const isEmpty = stats.totalStudents === 0;
  const missingEvidence = businessCase?.evidence.find(item => item.status === "missing");
  const pendingReviews = workspace.data.todos?.workOrders || 0;
  const riskCount = alerts.length + (missingEvidence ? 1 : 0);
  const visibleStudents = students.slice(0, 10);
  const gateStats = classroomGates.map((gate, index) => {
    const previousThreshold = index === 0 ? 0 : classroomGates[index - 1].threshold;
    const reached = students.filter(student => student.progress >= gate.threshold).length;
    const active = students.filter(student => student.progress >= previousThreshold && student.progress < gate.threshold).length;
    return { ...gate, reached, active, rate: stats.totalStudents ? Math.round((reached / stats.totalStudents) * 100) : 0 };
  });

  const exportSnapshot = () => {
    const rows = [
      ["学号", "姓名", "诊断层级", "当前任务", "四关进度", "本轮必做进度", "本轮状态"],
      ...students.map(student => [student.studentNo, student.name, student.levelLabel, student.currentStage, `${student.progress}%`, student.closure?.requiredTasks ? `${student.closure.requiredTasks.percent}%` : "—", student.progress >= 100 ? (student.closure?.label || "本轮已完成") : student.status === "stuck" ? "需要课堂支持" : `${student.currentStage}进行中`]),
    ];
    const csv = `\uFEFF${rows.map(row => row.map(cell => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `课堂快照-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    notify("课堂快照已导出");
  };

  const exportLearningArchive = async () => {
    try {
      const token = window.sessionStorage.getItem("qisi_session");
      const params = new URLSearchParams();
      if (selectedClass) params.set("class", selectedClass);
      const response = await fetch(`/api/teacher/learning-archive?${params.toString()}`, { headers: { Authorization: `Bearer ${token || ""}` } });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload) {
        notify((payload && payload.message) || "学习档案导出失败");
        return;
      }
      const archive = payload as LearningArchive;
      const markdown = buildArchiveMarkdown(archive);
      const url = URL.createObjectURL(new Blob([`﻿${markdown}`], { type: "text/markdown;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `学习档案-${archive.className}-${new Date().toISOString().slice(0, 10)}.md`;
      anchor.click();
      URL.revokeObjectURL(url);
      notify(`学习档案已导出（${archive.students.length} 名学生）`);
    } catch {
      notify("学习档案导出失败，请稍后重试");
    }
  };

  return (
    <div className="page-stack tc-classroom tc-classroom-console">
      <header className="tc-cr-header tc-console-header">
        <div>
          <span className="tc-cr-kicker">LIVE CLASS · 课堂运行</span>
          <h1>{businessCase?.disputeTitle || "当前课堂任务"}</h1>
          <p>{businessCase?.projectName || "当前教学实例"} · 本节成果：{businessCase?.deliverableName || "岗位成果"}</p>
        </div>
        <div className="tc-console-tools">
          <button type="button" onClick={exportSnapshot}>导出快照</button>
          <button type="button" onClick={exportLearningArchive} disabled={isEmpty}>导出学习档案</button>
        </div>
      </header>

      {isEmpty ? (
        <div className="teacher-data-state">
          <span>◇</span>
          <h2>{selectedClass} 暂无学习数据</h2>
          <p>请先在“实例与发布”中发布本轮任务；班级名单统一由管理员在 /admin 维护。</p>
        </div>
      ) : (
        <>
          <section className="tc-console-summary" aria-label="课堂关键数据">
            <div className="primary"><span>本轮已完成人数占比</span><strong>{stats.completionRate}<small>%</small></strong><i><b style={{ width: `${stats.completionRate}%` }} /></i></div>
            <div><span>参与学生</span><strong>{stats.activeStudents}<small> / {stats.totalStudents} 人</small></strong><em>近 7 日有学习记录</em></div>
            <div className={riskCount ? "warning" : ""}><span>课堂风险</span><strong>{riskCount}<small> 项</small></strong><em>{riskCount ? "需要当前课堂处理" : "暂无待处理风险"}</em></div>
            <button type="button" className={pendingReviews ? "active" : ""} onClick={() => go("workorders")}><span>待审核成果</span><strong>{pendingReviews}<small> 份</small></strong><em>进入成果审核 →</em></button>
          </section>

          <ClassroomBiddingStats go={go} />

          <section className="tc-console-gates" aria-label="四关课堂进度">
            {gateStats.map((gate, index) => (
              <article key={gate.step} className={gate.active ? "active" : gate.reached === stats.totalStudents ? "done" : ""}>
                <header><i>{gate.reached === stats.totalStudents ? "✓" : gate.step}</i><div><strong>{gate.label}</strong><small>{gate.detail}</small></div></header>
                <div><b style={{ width: `${gate.rate}%` }} /></div>
                <footer><span>{gate.reached}/{stats.totalStudents} 人完成</span><em>{gate.active ? `${gate.active} 人进行中` : index === 3 && gate.reached ? "成果已提交" : "等待进入"}</em></footer>
              </article>
            ))}
          </section>

          <div className="tc-console-grid">
            <section className="tc-console-students">
              <header><div><span>STUDENT MATRIX</span><h2>学生进度</h2></div><small>点击学生可查看当前停留位置</small></header>
              <div className="tc-console-matrix" role="table" aria-label="学生四关进度矩阵">
                <div className="tc-console-matrix-head" role="row"><span role="columnheader">学生</span>{classroomGates.map(gate => <span role="columnheader" key={gate.step}>{gate.step}</span>)}<span role="columnheader">当前</span></div>
                {visibleStudents.map(student => {
                  const currentStatus = student.progress >= 100 ? (student.closure?.label || "本轮已完成") : student.status === "stuck" ? "需要课堂支持" : `${student.currentStage}进行中`;
                  return <button type="button" role="row" key={student.id} className={student.status === "stuck" ? "stuck" : ""} onClick={() => notify(`${student.name}：${student.currentStage}，当前完成 ${student.progress}%`)}>
                    <span role="cell"><b>{student.name}</b><small>{student.studentNo}</small></span>
                    {classroomGates.map((gate, index) => {
                      const previousThreshold = index === 0 ? 0 : classroomGates[index - 1].threshold;
                      const state = student.progress >= gate.threshold ? "done" : student.progress >= previousThreshold ? "current" : "pending";
                      return <i role="cell" key={gate.step} className={state}>{state === "done" ? "✓" : state === "current" ? "●" : "·"}</i>;
                    })}
                    <span role="cell"><b>{student.progress}% · 四关</b><small>{currentStatus}</small>{student.closure?.requiredTasks && <small>必做 {student.closure.requiredTasks.completed}/{student.closure.requiredTasks.total}（{student.closure.requiredTasks.percent}%）</small>}</span>
                  </button>;
                })}
              </div>
              {students.length > visibleStudents.length && <p className="tc-console-more">页面显示前 {visibleStudents.length} 人，完整名单请导出课堂快照。</p>}
            </section>

            <aside className="tc-console-risks">
              <header><div><span>LIVE ALERTS</span><h2>课堂风险</h2></div><strong>{riskCount}</strong></header>
              <div className="tc-console-risk-list">
                {missingEvidence && (
                  <article className="evidence"><i>!</i><div><strong>{missingEvidence.code} 证据缺失</strong><p>{missingEvidence.name}：{missingEvidence.purpose}</p></div><button type="button" onClick={() => go("cases")}>查看内容</button></article>
                )}
                {alerts.slice(0, 4).map(alert => (
                  <article key={alert.id} className={alert.severity === "urgent" ? "urgent" : ""}>
                    <i>{alert.studentName.slice(-1)}</i>
                    <div><strong>{alert.studentName} · {alert.stageName}</strong><p>{alert.detail}</p><small>{alert.minutesOpen} 分钟未推进</small></div>
                    <button type="button" disabled={workspace.mutating === `alert-${alert.id}`} onClick={() => void workspace.handleAlert(alert.id, `推送${alert.evidenceCode || "当前任务"}学习支架并标记跟进`)}>{workspace.mutating === `alert-${alert.id}` ? "处理中" : "给支架"}</button>
                  </article>
                ))}
                {!riskCount && <div className="tc-console-clear"><i>✓</i><strong>当前课堂推进正常</strong><span>暂无学生卡关或案例证据风险。</span></div>}
              </div>
              <footer><span>课堂只呈现需要立即处理的异常。</span><button type="button" onClick={() => go("workorders")}>进入成果审核 →</button></footer>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
