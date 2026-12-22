"use client";

import { useEffect, useState } from "react";

import { useSessionContext, useStudentBusinessCase } from "../hooks";
import type { AuthUser, View } from "../types";

type TaskHubProps = {
  user: AuthUser;
  go: (view: View) => void;
  openBiddingTask: (taskId: string) => void;
};

type BiddingTaskMeta = { id: string; code: string; title: string; overview: string; duration?: string; groupSize?: string };

type WorkOrderCard = {
  key: string;
  code: string;
  title: string;
  summary: string;
  meta: string;
  stages: string[];
  available: boolean;
  hint: string;
  onEnter: () => void;
};

function authHeaders() {
  const token = window.sessionStorage.getItem("qisi_session") || "";
  return { Authorization: `Bearer ${token}` };
}

function truncate(text: string, max = 58) {
  if (!text) return "";
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export function TaskHub({ user, go, openBiddingTask }: TaskHubProps) {
  const { ctx } = useSessionContext();
  const { caseInfo } = useStudentBusinessCase();
  const [biddingTasks, setBiddingTasks] = useState<BiddingTaskMeta[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/student/bidding/tasks", { headers: authHeaders() })
      .then(async response => { const result = await response.json(); return response.ok ? result : { tasks: [] }; })
      .then(data => { if (active) setBiddingTasks(Array.isArray(data.tasks) ? data.tasks : []); })
      .catch(() => undefined)
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const biddingMeta = [
    { id: "bid-decision", code: "01", title: "投标决策" },
    { id: "unbalanced-pricing", code: "02", title: "不平衡报价" },
    { id: "commercial-bid", code: "03", title: "商务标编制" },
  ];

  const cards: WorkOrderCard[] = biddingMeta.map(meta => {
    const task = biddingTasks.find(item => item.id === meta.id);
    return {
      key: meta.id,
      code: meta.code,
      title: meta.title,
      summary: task ? truncate(task.overview) : "本任务工单待教师发布后开放。",
      meta: task?.duration || "招投标实训",
      stages: ["课前", "课中", "课后"],
      available: Boolean(task),
      hint: task ? "进入工单" : "待发布",
      onEnter: () => openBiddingTask(meta.id),
    };
  });

  const claimActive = Boolean(ctx?.teachingRun);
  cards.push({
    key: "claim",
    code: "04",
    title: "工程索赔",
    summary: claimActive ? truncate(`${caseInfo.project} · ${caseInfo.disputeTitle}`) : "本轮索赔任务待教师发布后开放。",
    meta: "案例工单",
    stages: ["课前", "课中", "课后"],
    available: claimActive,
    hint: claimActive ? "进入工单" : "待发布",
    onEnter: () => go("path"),
  });

  return (
    <div className="page-stack taskhub">
      <header className="taskhub-hero">
        <span className="section-kicker">任务工单 · WORK ORDER</span>
        <h1>{user.realName}，选择一个任务工单开始学习</h1>
        <p>每个工单都是完整的学习闭环：进入工单后，按“课前准备 → 课中实施 → 课后成果”逐步推进，该工单的专属智能体全程伴学。</p>
      </header>

      <div className="taskhub-grid">
        {cards.map(card => (
          <button
            key={card.key}
            type="button"
            className={`taskhub-card${card.available ? "" : " is-disabled"}`}
            onClick={() => { if (card.available) card.onEnter(); }}
            disabled={!card.available}
          >
            <div className="taskhub-card__top">
              <span className="taskhub-card__code">工单 {card.code}</span>
              <span className="taskhub-card__meta">{card.meta}</span>
            </div>
            <h3>{card.title}</h3>
            <p>{card.summary}</p>
            <ol className="taskhub-card__stages">
              {card.stages.map((stage, index) => (
                <li key={stage}>
                  <span>{stage}</span>
                  {index < card.stages.length - 1 ? <i aria-hidden>→</i> : null}
                </li>
              ))}
            </ol>
            <span className="taskhub-card__cta">{card.hint} →</span>
          </button>
        ))}
      </div>

      {loading ? <p className="taskhub-loading">正在确认任务工单发布状态…</p> : null}
    </div>
  );
}
