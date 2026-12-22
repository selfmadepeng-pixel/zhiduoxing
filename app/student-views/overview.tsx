"use client";

import { useState } from "react";

import { useSessionContext, useStudentBusinessCase } from "../hooks";
import { HomeResourceSummary } from "./resources";
import type { AuthUser, View } from "../types";

export function Overview({ go, user }: { go: (view: View) => void; user: AuthUser }) {
  const { caseInfo, caseLoading } = useStudentBusinessCase();
  const { ctx, error: contextError, refresh } = useSessionContext();
  const [showDemoBanner, setShowDemoBanner] = useState(true);

  const taskMap = ctx?.progress.taskMap;
  const stageProgress = ctx?.progress.stageProgress;
  const totalStages = stageProgress?.total ?? 4;
  const currentStageName = stageProgress?.currentStageName ?? "责任与程序";
  const currentActivity = stageProgress?.currentActivity ?? 1;
  const totalActivities = stageProgress?.totalActivities ?? 4;
  const currentActivityName = stageProgress?.currentActivityName ?? taskMap?.currentNodeName ?? "任务接单";
  const progressPercent = ctx?.closure.requiredTasks?.percent ?? ctx?.progress.workOrderCompletion?.percent ?? 0;
  const nextAction = ctx?.nextAction;
  const isDemo = ctx?.student.isDemoAccount ?? false;
  const closure = ctx?.closure;
  const primaryRoute: View = nextAction?.targetRoute.includes("awakening") ? "awakening"
    : nextAction?.targetRoute.includes("diagnosis") ? "diagnosis"
    : nextAction?.targetRoute.includes("resources") ? "kit"
    : nextAction?.targetRoute.includes("postclass") ? "wrong"
    : nextAction?.targetRoute.includes("overview") ? "overview"
    : nextAction?.targetRoute.includes("profile") ? "profile"
    : "path";
  const primaryButtonLabel = nextAction?.actionType === "complete" ? "查看本轮成果" : nextAction?.nodeName || "继续当前任务";

  const completedStages = stageProgress?.completed ?? 0;
  const currentStage = Math.max(1, stageProgress?.currentStage ?? completedStages + 1);
  const studentGates = ["责任与程序", "工期与费用", "成果形成", "核对与提交"];
  const runStatus = closure?.isComplete ? closure.label : ({
    published: "等待课前开始",
    preclass_active: "课前学习进行中",
    inclass_active: "课堂任务进行中",
    reviewing: "等待教师评价",
    postclass_active: "课后学习进行中",
    paused: "本轮已暂停",
    completed: "本轮已结束",
    archived: "本轮已归档",
    cancelled: "本轮已取消",
  }[ctx?.teachingRun?.status || ""] || "本轮学习进行中");

  if (!ctx) return <div className="teacher-data-state" role={contextError ? "alert" : "status"}>{contextError || "正在同步本轮学习…"}{contextError && <button onClick={() => void refresh()}>重新同步</button>}</div>;
  if (!ctx.teachingRun) return <div className="page-stack student-home-v2"><header className="home-welcome-v2"><div><span>{user.className} · 当前学习</span><h1>等待教师发布任务</h1><p>本轮任务发布后，会在这里显示案例、学习要求和继续学习入口。</p></div></header><button className="primary-button" onClick={() => go("profile")}>查看已有成果与成长记录</button></div>;
  return <div className="page-stack student-home-v2">
    {isDemo && showDemoBanner && <div className="demo-banner"><span>当前登录为【体验账号 ({user.realName})】页面中的诊断成绩、历史提交与教师评价为演示快照数据。体验过程中可自由操作，部分数据重置不影响生产教务。</span><button onClick={() => setShowDemoBanner(false)}>×</button></div>}
    {ctx?.notices?.map(notice => <div className="run-change-notice" key={notice.id}><i>↻</i><div><strong>{notice.title}</strong><span>{notice.message}</span></div><button onClick={() => go(notice.type === "work_order_revision" ? "path" : "diagnosis")}>{notice.type === "work_order_revision" ? "前往修改" : "查看补充诊断"} →</button></div>)}

    <header className="home-welcome-v2"><div><span>{ctx?.teachingRun?.className || user.className} · {caseInfo.code} · {runStatus}</span><h1>{user.realName}，先完成眼前这一关</h1><p>案例材料、过程提示和成长记录都围绕当前任务展开。</p></div></header>

    <section className="home-primary-grid">
      <article className="current-task-card">
        <div className="current-task-orbit" />
        <header><span><i />当前专业任务 · {caseLoading ? "同步中" : ctx?.activeCase?.title || "当前案例"}</span><div><small>{closure?.requiredTasks ? "本轮必做进度" : "工单完成度"}</small><strong>{progressPercent}%</strong></div></header>
        <h2>{caseInfo.project}<br /><em>{caseInfo.disputeTitle}</em></h2>
        <div className="current-task-meta">
          <div><span>你的岗位</span><strong>{caseInfo.role}</strong></div>
          <div><span>当前阶段</span><strong>第 {stageProgress?.currentStage ?? 1}/{totalStages} 关 · {currentStageName}</strong></div>
          <div><span>当前活动</span><strong>{currentActivity}/{totalActivities} · {currentActivityName}</strong></div>
        </div>
        <ol className="student-gate-progress" aria-label={`当前为第 ${currentStage} 关，共 ${totalStages} 关`}>
          {studentGates.map((gate, index) => {
            const number = index + 1;
            const status = number <= completedStages ? "done" : number === currentStage ? "active" : "pending";
            return <li key={gate} className={status}><i>{status === "done" ? "✓" : number}</i><span>{gate}</span></li>;
          })}
        </ol>
        <footer>
          <button className="primary-button hero-action" disabled={primaryRoute === "overview" && nextAction?.actionType === "wait"} onClick={() => go(primaryRoute)}>
            <b>▶</b> {primaryButtonLabel}
          </button>
          <button title="当前主案例由教师发布的教学实例锁定，学生只能查看，不能切换" onClick={() => go("casehub")}>查看案情材料</button>
          <button onClick={() => go("tutor")}>卡住了？问 AI</button>
        </footer>
      </article>
    </section>

    <section className="home-summary-grid student-support-grid">
      <HomeResourceSummary go={go} />
      <article className="home-summary-card home-growth-summary">
        <header><div><span>成长画像</span><h2>能力达成 {ctx?.progress.capabilityMastery.achieved ?? 0}/{ctx?.progress.capabilityMastery.total ?? 8} 项</h2></div><button onClick={() => go("profile")}>查看画像 →</button></header>
        <p>能力状态来自诊断作答、岗位成果和教师评价；AI 只提供帮助，不参与能力评分。</p>
        <div className="growth-evidence-tags"><span>事实核验</span><span>条款适用</span><span>证据推理</span></div>
        <footer><small>完成当前节点后自动更新</small><button className="secondary-button" onClick={() => go("profile")}>核验学习证据</button></footer>
      </article>
    </section>
  </div>;
}
