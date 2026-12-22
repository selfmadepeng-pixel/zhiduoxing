"use client";

import { useEffect, useState } from "react";
import { TeacherDataState } from "../components/common";
import { teacherFetch } from "../teacher-context";
import { useSessionContext, useStudentCapabilities } from "../hooks";
import type { CapabilityEvidence, CapabilityNode } from "../types";

interface BiddingMyTask { id: string; code: string; title: string; stageName: string; myProgress?: { status: string; messageCount: number; hasDraft: boolean; stepsCompleted?: number; stepsTotal?: number } | null }

function capabilityState(items: CapabilityNode[], nextStep: string) {
  const score = items.length ? Math.round(items.reduce((sum, item) => sum + item.score, 0) / items.length) : 0;
  if (score >= 80) return { label: "我能独立完成", tone: "achieved", judgement: `这项能力已在本轮形成证据。换一个案例时，${nextStep}` };
  if (score >= 60) return { label: "我正在掌握", tone: "developing", judgement: `基本方法已经掌握。下一次，${nextStep}` };
  if (score > 0) return { label: "我还要练习", tone: "starting", judgement: `已经留下初步记录。接下来，${nextStep}` };
  return { label: "等我来解锁", tone: "not-started", judgement: `完成对应任务后，这里会自动记录进展；开始时，${nextStep}` };
}

function formatProfileDate(value: string | null) {
  if (!value) return "尚未评价";
  return new Date(value).toLocaleDateString("zh-CN", { year: "numeric", month: "numeric", day: "numeric" });
}

export function Profile({ notify: _notify }: { notify: (text: string) => void }) {
  void _notify;
  const { data, loading, error, refresh } = useStudentCapabilities();
  const { ctx: sessionCtx } = useSessionContext();
  const [biddingTasks, setBiddingTasks] = useState<BiddingMyTask[]>([]);
  useEffect(() => {
    const token = window.sessionStorage.getItem("qisi_session");
    teacherFetch("/api/student/bidding/tasks", { headers: { Authorization: `Bearer ${token || ""}` } })
      .then(r => r.json())
      .then(d => setBiddingTasks(Array.isArray(d.tasks) ? d.tasks : []))
      .catch(() => {});
  }, []);
  if (loading) return <TeacherDataState loading error="" retry={refresh} />;
  if (error || !data) return <TeacherDataState loading={false} error={error || "成长画像加载失败"} retry={refresh} />;

  const byCode = new Map(data.capabilities.map(item => [item.code, item]));
  const groups = [
    { title: "规则与程序", detail: "识别索赔入口、责任边界与通知时限", nextStep: "先从合同依据、责任边界和程序时限逐项核对。", codes: ["CLM-RULES"] },
    { title: "责任研判", detail: "把事实、条款和责任主体连成判断链", nextStep: "用“事实—条款—责任主体—结论”写完整判断链。", codes: ["CLM-ANALYZE"] },
    { title: "工期与费用", detail: "选对分析方法，形成可复核的工期、费用计算依据", nextStep: "先写计算口径和依据，再核对天数、金额与单位。", codes: ["CLM-METHODS", "CLM-TIME", "CLM-COST"] },
    { title: "成果表达", detail: "把判断组织成专业岗位成果", nextStep: "把结论、依据和回应意见组织成可复核的岗位成果。", codes: ["CLM-REPORT", "CLM-NEGOTIATE"] },
    { title: "职业规范", detail: "如实申报、保全证据并承担专业责任", nextStep: "明确证据来源、诚信边界和自己承担的专业责任。", codes: ["CLM-ETHICS"] },
  ].map(group => {
    const items = group.codes.map(code => byCode.get(code)).filter((item): item is CapabilityNode => Boolean(item));
    const evidence = items.flatMap(item => item.evidence).sort((a, b) => b.score - a.score);
    const score = items.length ? Math.round(items.reduce((sum, item) => sum + item.score, 0) / items.length) : 0;
    const target = items.length ? Math.round(items.reduce((sum, item) => sum + item.targetScore, 0) / items.length) : 80;
    return { ...group, items, evidence, score, target, state: capabilityState(items, group.nextStep) };
  });
  const currentCase = data.currentCase;
  const completedLoopCount = data.loop.filter(item => item.status === "completed").length;
  const loopPercent = data.loop.length ? Math.round(completedLoopCount / data.loop.length * 100) : 0;
  const strongestGroup = groups.reduce((best, group) => group.score > best.score ? group : best, groups[0]);
  const focusGroup = groups.reduce((focus, group) => group.score < focus.score ? group : focus, groups[0]);
  const hasCapabilityProgress = groups.some(group => group.score > 0);

  return (
    <div className="page-stack growth-profile-page growth-student-profile">
      <header className="growth-student-hero">
        <div className="growth-profile-avatar">{data.student.name.slice(-1)}</div>
        <div className="growth-student-identity">
          <span className="section-kicker">GROWTH PROFILE · 我的成长记录</span>
          <h1>{data.student.name}，看看这一轮的进步。</h1>
          <p>{data.student.studentNo} · {data.student.className} · 每完成一项真实任务，这里就会多一条成长记录</p>
        </div>
        <div className="growth-student-progress" aria-label={`本轮学习进度${loopPercent}%`}>
          <span>本轮学习进度</span><strong>{completedLoopCount}<small> / {data.loop.length} 环节</small></strong>
          <i><b style={{ width: `${loopPercent}%` }} /></i><p>{currentCase ? currentCase.disputeTitle : "等待本轮案例"}</p>
        </div>
      </header>

      <section className="growth-student-overview">
        <article className="growth-student-highlight is-strong"><span>{hasCapabilityProgress ? "我目前最稳" : "能力形成中"}</span><h2>{hasCapabilityProgress ? strongestGroup.title : "先完成本轮真实任务"}</h2><p>{hasCapabilityProgress ? strongestGroup.detail : "诊断、学习支持、四关任务和教师评价都会成为能力证据。"}</p><strong>{hasCapabilityProgress ? strongestGroup.score : "—"}<small>{hasCapabilityProgress ? " / 100" : ""}</small></strong></article>
        <article className="growth-student-highlight is-focus"><span>{hasCapabilityProgress ? "我最该练" : "第一步"}</span><h2>{hasCapabilityProgress ? focusGroup.title : "完成能力诊断"}</h2><p>{hasCapabilityProgress ? focusGroup.state.judgement : "先确认自己的学习起点，系统再推送适合本轮的学习支持。"}</p><strong>{hasCapabilityProgress ? focusGroup.score : "—"}<small>{hasCapabilityProgress ? " / 100" : ""}</small></strong></article>
        <aside className="growth-student-next"><span>接下来先做</span><h2>{data.nextAction?.title || (hasCapabilityProgress ? `建议练习：${focusGroup.title}` : "完成当前学习环节")}</h2><p>{data.nextAction?.detail || `在下一案例中继续练习“${data.postclass.nextFocus}”。`}</p><small>保存任务、提交成果或收到教师评价后，这里会自动更新。</small></aside>
      </section>

      <section className="growth-student-capability-map">
        <div className="growth-student-section-heading"><div><span>MY CAPABILITIES · 我的能力地图</span><h2>我正在把五项岗位能力一步步练出来。</h2></div><small>{data.evidenceCount} 条学习记录正在支持这些变化</small></div>
        <div className="growth-student-capability-list">
          {groups.map((group, index) => <article key={group.title}>
            <header><i>{String(index + 1).padStart(2, "0")}</i><div><h3>{group.title}</h3><p>{group.detail}</p></div><strong className={group.state.tone}>{group.state.label}</strong></header>
            <div className="growth-student-meter" aria-label={`${group.title}当前进度${group.score}`}><i><b style={{ width: `${Math.min(group.score, 100)}%` }} /></i><span>{group.score}</span></div>
            <p className="growth-student-judgement">{group.state.judgement}</p>
            <details className="growth-student-evidence"><summary aria-label={`展开${group.title}学习证据`}>看看我的学习证据 <b>{group.evidence.length}</b></summary>{group.evidence.length ? <ul>{group.evidence.slice(0, 3).map((evidence: CapabilityEvidence, evidenceIndex) => <li key={`${evidence.type}-${evidenceIndex}`}><span>{evidence.label}</span><small>{evidence.source} · {evidence.score}分</small></li>)}</ul> : <p>完成对应任务后，系统会自动把证据放到这里。</p>}</details>
          </article>)}
        </div>
      </section>

      <section className="profile-workorders">
        <div className="growth-student-section-heading"><div><span>MY WORK ORDERS · 我的工单训练</span><h2>任务工单训练进展，一单一卡。</h2></div><small>{biddingTasks.filter(task => task.myProgress).length + (sessionCtx?.progress?.workOrderCompletion?.percent ? 1 : 0)}/4 有训练记录</small></div>
        <div className="profile-workorder-grid">
          {biddingTasks.map(task => (
            <article key={task.id} className={task.myProgress ? "has-progress" : ""}>
              <header><i>{task.code}</i><div><h3>{task.title}</h3><p>招投标实训 · {task.stageName}</p></div></header>
              <div className="profile-workorder-stats">
                <div><small>对话训练</small><strong>{task.myProgress?.messageCount ?? 0} 轮</strong></div>
                <div><small>训练状态</small><strong>{task.myProgress?.status === "submitted" ? "已提交成果" : task.myProgress ? "进行中" : "未开始"}</strong></div>
                <div><small>步骤进度</small><strong>{task.myProgress?.stepsTotal ? `${task.myProgress.stepsCompleted ?? 0}/${task.myProgress.stepsTotal}` : "—"}</strong></div>
              </div>
              {task.myProgress?.hasDraft && <p className="profile-workorder-draft">已留存成果草稿</p>}
            </article>
          ))}
          {biddingTasks.length === 0 && [1, 2, 3].map(n => (
            <article key={`empty-${n}`}><header><i>0{n}</i><div><h3>{["投标决策", "不平衡报价", "商务标编制"][n - 1]}</h3><p>招投标实训</p></div></header><p className="profile-workorder-wait">等待教师发布</p></article>
          ))}
          <article className={sessionCtx?.progress?.workOrderCompletion?.percent ? "has-progress" : ""}>
            <header><i>04</i><div><h3>工程索赔</h3><p>案例工单 · 完整流程</p></div></header>
            <div className="profile-workorder-stats">
              <div><small>工单完成度</small><strong>{sessionCtx?.progress?.workOrderCompletion?.percent ?? 0}%</strong></div>
              <div><small>当前阶段</small><strong>{sessionCtx?.progress?.stageProgress?.currentStageName ?? "未开始"}</strong></div>
            </div>
          </article>
        </div>
      </section>

      <section className="growth-student-footprint">
        <div className="growth-student-section-heading"><div><span>MY JOURNEY · 我的学习足迹</span><h2>这六个环节共同形成本轮成长记录。</h2></div><small>{completedLoopCount}/{data.loop.length} 已完成</small></div>
        <div className="growth-student-loop">{data.loop.map(item => <article key={item.id} className={item.status}><i>{item.status === "completed" ? "✓" : ""}</i><div><span>{item.phase}</span><strong>{item.title}</strong><small>{item.evidence}</small></div></article>)}</div>
      </section>

      <section className="growth-student-teacher-note">
        <div><span>老师给我的建议</span><strong className={data.postclass.reviewed ? "is-reviewed" : ""}>{data.postclass.reviewed ? "已评价" : "等待评价"}</strong></div>
        <blockquote>{data.postclass.teacherComment}</blockquote>
        <footer><span>{data.postclass.keyResult}</span><time>{formatProfileDate(data.postclass.reviewedAt)}</time></footer>
      </section>

      <section className="growth-trajectory-section growth-student-cases">
        <div className="growth-student-section-heading"><div><span>CASE HISTORY · 我的案例足迹（已完成）</span><h2>本轮案例单独记录，完成后才会进入这里。</h2></div><small>{data.recentCases.length} 个已完成案例</small></div>
        <div className="growth-case-timeline">{data.recentCases.length ? data.recentCases.map((item, index) => <article key={item.learningRunId}><i>{index + 1}</i><div><span>第 {index + 1} 次案例学习</span><h3>{item.disputeTitle}</h3><p>{item.projectName}</p></div><div className="growth-case-result"><small>案例已完成</small><strong>{item.overallScore === null ? "能力形成中" : `能力记录 ${item.overallScore}`}</strong></div></article>) : <div className="growth-empty-trajectory"><strong>还没有已完成案例</strong><p>当前案例完成后，会作为第一条历史记录保存在这里。</p></div>}</div>
      </section>
    </div>
  );
}
