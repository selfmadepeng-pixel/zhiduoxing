"use client";

import { useEffect, useState } from "react";

import { MascotAvatar } from "../components/common";
import { readSseStream } from "../hooks";
import { studentLearningStageLabel } from "../student-stage-labels";

export function Tutor({ notify }: { notify: (text: string) => void }) {
  type TutorMessage = { id?: number; role: "ai" | "user"; text: string; topic?: string };
  type TutorContext = {
    studentName: string; caseCode: string; caseVersionId: number | null; currentStage: string; project: string; disputeTitle: string; hotTopic: string; background: string;
    role: string; contract: string; contractAmount: string; claimAmount: string;
    deliverable: { name: string; format: string }; learningObjectives: string[]; tasks: string[];
    evidence: Array<{ code: string; name: string; source: string; purpose: string; status: string }>;
  };
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [context, setContext] = useState<TutorContext | null>(null);
  const [turnCount, setTurnCount] = useState(0);
  const [memoryTurns, setMemoryTurns] = useState(0);
  const [topics, setTopics] = useState<Array<{ label: string; count: number }>>([]);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [chatError, setChatError] = useState("");
  useEffect(() => {
    let active = true;
    const token = window.sessionStorage.getItem("qisi_session");
    fetch("/api/student/tutor/session", { headers: { Authorization: `Bearer ${token || ""}` } })
      .then(async response => { const result = await response.json(); if (!response.ok) throw new Error(result.message); return result; })
      .then(({ session }) => {
        if (!active) return;
        setMessages(session.messages || []);
        setContext(session.context);
        setTurnCount(Number(session.turnCount || 0));
        setMemoryTurns(Number(session.memoryTurns || 0));
        setTopics(session.topics || []);
      })
      .catch(error => { if (active) setChatError(error instanceof Error ? error.message : "伴学会话加载失败"); })
      .finally(() => { if (active) setSessionLoading(false); });
    return () => { active = false; };
  }, []);
  const send = async () => {
    const text = input.trim(); if (!text || thinking) return;
    const nextMessages = [...messages, { role: "user" as const, text }];
    setMessages(nextMessages); setInput(""); setThinking(true); setChatError("");
    let aiText = "";
    try {
      const token = window.sessionStorage.getItem("qisi_session");
      const response = await fetch("/api/student/tutor/chat", {
        method: "POST",
        headers: { Authorization: `Bearer ${token || ""}`, "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ message: text }),
      });
      // 先追加空 AI 气泡，SSE delta 逐块填充（打字机渲染）
      setMessages(current => [...current, { role: "ai" as const, text: "" }]);
      const donePayload = await readSseStream(response, (delta) => {
        aiText += delta;
        const snapshot = aiText;
        setMessages(current => current.map((item, index) => (index === current.length - 1 && item.role === "ai" ? { ...item, text: snapshot } : item)));
      });
      if (!aiText.trim()) throw new Error("祁思没有返回有效内容");
      // 流结束后回填消息 id 与元数据（done 事件携带）
      const messageId = Number(donePayload.messageId || 0) || undefined;
      setMessages(current => current.map((item, index) => (index === current.length - 1 && item.role === "ai" ? { ...item, id: messageId } : item)));
      setTurnCount(current => Math.max(current + 1, Number(donePayload.turnCount || 0)));
      setMemoryTurns(current => Math.max(current, Number(donePayload.memoryTurns || 0)));
      const topic = typeof donePayload.topic === "string" ? donePayload.topic : "";
      if (topic) setTopics(current => {
        const existing = current.find(item => item.label === topic);
        return existing ? current.map(item => item.label === topic ? { ...item, count: item.count + 1 } : item) : [...current, { label: topic, count: 1 }];
      });
      if (donePayload.guardrailTriggered) notify("学习护栏已生效：祁思会引导你完成推理，而不是直接代答");
    } catch (error) {
      if (!aiText.trim()) {
        // 未收到任何内容：移除用户消息与占位气泡，还原输入供重试
        setMessages(current => current.slice(0, -2));
        setInput(text);
      }
      setChatError(error instanceof Error ? error.message : "AI 伴学服务暂时不可用");
    } finally {
      setThinking(false);
    }
  };
  const statusNames: Record<string, string> = { verified: "已核验", review: "待复核", missing: "缺失" };
  return (
    <div className="tutor-layout"><section className="chat-panel"><div className="chat-header"><div className="mentor-orb"><MascotAvatar size={42} /></div><div><span className="live-dot">当前案例学习助手 · 按需使用</span><h2>合约经理 · 祁思</h2></div><div className="tutor-rounds"><small>本案例使用</small><strong>{turnCount} 次</strong></div><div className="thinking-score"><small>当前关卡</small><strong>{studentLearningStageLabel(context?.currentStage)}</strong></div></div>
      {context && <section className="tutor-brief"><div className="tutor-brief__label"><span>案例简报</span><b>当前案例</b></div><div className="tutor-brief__main"><span>背景介绍 · {context.hotTopic}</span><h3>{context.project}</h3><strong>{context.disputeTitle}</strong><p>{context.background}</p></div><div className="tutor-brief__facts"><span><small>你的岗位</small><b>{context.role}</b></span><span><small>争议金额</small><b>{context.claimAmount}</b></span><span><small>交付成果</small><b>{context.deliverable.name}</b></span></div></section>}
      <div className="chat-context"><span>当前任务</span><strong>{context?.tasks?.[0] || "正在读取教师发布的案例任务"}</strong><button onClick={() => notify("右侧已展示本案例可引用材料")}>查看材料</button></div><div className="messages">{sessionLoading && <div className="tutor-loading">正在恢复当前案例的对话记录…</div>}{messages.map((m, i) => <div key={m.id ? `m-${m.id}` : `i-${i}`} className={`message ${m.role}`}><div className={`message-avatar ${m.role}`}>{m.role === "ai" ? <MascotAvatar size={30} /> : (context?.studentName?.slice(-1) || "学")}</div><div>{m.role === "ai" && !m.text ? <div className="typing"><i /><i /><i /></div> : <p>{m.text}</p>}{m.role === "user" && m.topic ? <small>问题主题 · {m.topic}</small> : null}</div></div>)}{thinking && messages[messages.length - 1]?.role !== "ai" && <div className="message ai"><div className="message-avatar ai"><MascotAvatar size={30} /></div><div className="typing"><i /><i /><i /></div></div>}{chatError && <div className="chat-error"><b>连接未完成</b><span>{chatError}</span><button onClick={() => setChatError("")}>知道了</button></div>}</div><div className="prompt-chips">{["解释一下当前材料", "我的证据还缺什么？", "帮我检查这个计算思路"].map(p => <button key={p} disabled={thinking || sessionLoading} onClick={() => setInput(p)}>{p}</button>)}</div><div className="chat-input"><textarea value={input} disabled={thinking || sessionLoading || !context} onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }} placeholder="询问当前案例中不理解的事实、程序、计算或证据…" /><button disabled={thinking || sessionLoading || !context || !input.trim()} onClick={() => void send()}>{thinking ? "正在分析…" : "发送 ↑"}</button></div><small className="guardrail-note">AI 只服务当前学习实例，不是通关或提交条件；系统仅保留对话记录、问题主题和使用次数，不生成能力分。</small></section>
      <aside className="material-panel"><div className="panel-heading"><div><span className="section-kicker">当前案例材料</span><h2>证据卡片</h2></div><span className="match">{context?.evidence?.length || 0} 项材料</span></div>{context?.evidence?.slice(0, 4).map(item => <article key={item.code}><div className="evidence-card-title"><span>{item.code} · {item.name}</span><em className={`evidence-state ${item.status}`}>{statusNames[item.status] || item.status}</em></div><p>{item.purpose}</p><small>来源：{item.source}</small></article>)}{context?.learningObjectives?.length ? <div className="tutor-objectives"><span>本轮学习目标</span><ul>{context.learningObjectives.slice(0, 3).map(item => <li key={item}>{item}</li>)}</ul></div> : null}<div className="memory-card"><span>本案例使用记录</span><strong>{turnCount} 次提问 · 最近关联 {memoryTurns} 轮上下文</strong><div className="tutor-topic-list">{topics.length ? topics.map(item => <i key={item.label}>{item.label} × {item.count}</i>) : <small>提出第一个问题后，这里会汇总问题主题。</small>}</div><small>案例版本 {context?.caseVersionId || "当前发布版"}；切换案例后会建立新的独立会话。</small></div></aside>
    </div>
  );
}
