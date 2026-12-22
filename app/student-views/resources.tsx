"use client";

import { useEffect, useState } from "react";

import { formatCompletedResourceStatus } from "../resource-status.mjs";
import type { DiagnosticLevel, ResourceLearningSession, StudentResource, View } from "../types";

export function TransferTaskDialog({ deliveryId, onClose, onCompleted }: { deliveryId: number; onClose: () => void; onCompleted: () => void }) {
  const [task, setTask] = useState<{ taskId: number; title: string; scenario: string; questions: Array<{ id: string; stem: string; options: string[] }>; passingScore: number; maxAttempts: number; attempts: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [answers, setAnswers] = useState<Array<number | null>>([]);
  const [result, setResult] = useState<{ score: number; correct: number; total: number; passed: boolean; attempts: number; maxAttempts: number; status: string; message: string; details: Array<{ correct: boolean; correctIndex: number; explanation: string }> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const token = window.sessionStorage.getItem("qisi_session");
    fetch(`/api/student/resources/${deliveryId}/transfer`, { headers: { Authorization: `Bearer ${token || ""}` } })
      .then(async res => { const data = await res.json(); if (!res.ok) throw new Error(data.message); setTask(data); setAnswers(new Array(data.questions.length).fill(null)); })
      .catch(e => setError(e instanceof Error ? e.message : "迁移任务加载失败"))
      .finally(() => setLoading(false));
  }, [deliveryId]);
  const submit = async () => {
    setBusy(true); setError("");
    try {
      const token = window.sessionStorage.getItem("qisi_session");
      const res = await fetch(`/api/student/resources/${deliveryId}/transfer`, { method: "POST", headers: { Authorization: `Bearer ${token || ""}`, "Content-Type": "application/json" }, body: JSON.stringify({ answers }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      setResult(data);
      if (data.passed || data.status === "escalated") { window.dispatchEvent(new Event("qisi:progress-updated")); onCompleted(); }
    } catch (e) { setError(e instanceof Error ? e.message : "提交失败"); }
    finally { setBusy(false); }
  };
  if (loading) return <div className="resource-learning-overlay" role="dialog" aria-modal="true"><article className="resource-learning-shell loading"><span>正在加载迁移任务…</span></article></div>;
  if (error || !task) return <div className="resource-learning-overlay" role="dialog" aria-modal="true"><article className="resource-learning-shell loading"><b>{error || "迁移任务不存在"}</b><button onClick={onClose}>返回</button></article></div>;
  return <div className="resource-learning-overlay" role="dialog" aria-modal="true" aria-label={`迁移任务：${task.title}`}>
    <article className="resource-learning-shell">
      <header><div><span className="section-kicker">TRANSFER TASK · 迁移任务</span><h2>{task.title}</h2></div><button className="resource-learning-close" onClick={onClose} aria-label="关闭">×</button></header>
      <div className="resource-learning-status"><span>迁移任务 · 第 {task.attempts + 1} 次（最多 {task.maxAttempts} 次）</span><i><b style={{ width: result ? `${result.score}%` : "0%" }} /></i><span>及格线 {task.passingScore} 分</span></div>
      <div className="practice-heading"><div><span className="section-kicker">SCENARIO</span><p style={{ color: "#475569", fontSize: "13px", lineHeight: 1.7 }}>{task.scenario}</p></div></div>
      {task.questions.map((q, index) => <article key={q.id} className="resource-practice-article"><span>0{index + 1}</span><h4>{q.stem}</h4><div>{q.options.map((opt, oi) => <button key={opt} className={`${answers[index] === oi ? "selected" : ""} ${result && result.details[index]?.correctIndex === oi ? "correct" : ""}`} onClick={() => { if (result) return; const next = [...answers]; next[index] = oi; setAnswers(next); }}><b>{String.fromCharCode(65 + oi)}</b>{opt}</button>)}</div>{result && <p className={result.details[index].correct ? "answer-feedback correct" : "answer-feedback"}>{result.details[index].correct ? "回答正确" : "需要复习"} · {result.details[index].explanation}</p>}</article>)}
      {error && <p className="resource-learning-error">{error}</p>}
      {result ? <div className="practice-result"><strong>{result.message}</strong>{result.passed ? <button className="primary-button" onClick={onClose}>完成并返回</button> : result.status === "escalated" ? <button className="primary-button" onClick={onClose}>已转教师干预，返回</button> : <button className="primary-button" onClick={() => { setResult(null); setAnswers(new Array(task.questions.length).fill(null)); }}>重新尝试</button>}</div> : <button className="primary-button" disabled={busy||answers.some(answer=>answer===null)} onClick={() => void submit()}>{busy ? "正在判分…" : "提交迁移任务"}</button>}
    </article>
  </div>;
}

export function ResourceLearningDialog({deliveryId,onClose,onCompleted}:{deliveryId:number;onClose:()=>void;onCompleted:()=>void}){
  const [session,setSession]=useState<ResourceLearningSession|null>(null);const [loading,setLoading]=useState(true);const [activePoint,setActivePoint]=useState(0);const [mode,setMode]=useState<"knowledge"|"practice">("knowledge");const [answers,setAnswers]=useState<Array<number|null>>([]);const [result,setResult]=useState<{score:number;correct:number;total:number;passed:boolean;message:string;details:Array<{correct:boolean;correctIndex:number;explanation:string}>}|null>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState("");
  const request=async(path:string,init?:RequestInit)=>{const token=window.sessionStorage.getItem("qisi_session");const response=await fetch(path,{...init,headers:{Authorization:`Bearer ${token||""}`,...(init?.body?{"Content-Type":"application/json"}:{})}});const data=await response.json();if(!response.ok)throw new Error(data.message||"学习任务操作失败");return data};
  const load=async()=>{try{const data=await request(`/api/student/resources/${deliveryId}/learning`);setSession(data.session);setAnswers(new Array(data.session.exercises.length).fill(null))}catch(loadError){setError(loadError instanceof Error?loadError.message:"资源加载失败")}finally{setLoading(false)}};
  useEffect(()=>{
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  },[deliveryId]);
  if(loading)return <div className="resource-learning-overlay" role="dialog" aria-modal="true"><article className="resource-learning-shell loading"><span>正在加载知识任务…</span></article></div>;
  if(error||!session)return <div className="resource-learning-overlay" role="dialog" aria-modal="true"><article className="resource-learning-shell loading"><b>{error||"资源不存在"}</b><button onClick={onClose}>返回</button></article></div>;
  const point=session.knowledge[activePoint];const allRead=session.knowledge.every(item=>item.read);const readCount=session.knowledge.filter(item=>item.read).length;
  const markRead=async()=>{setBusy(true);try{await request(`/api/student/resources/${deliveryId}/knowledge/${encodeURIComponent(point.id)}`,{method:"POST"});setSession(value=>value?{...value,knowledge:value.knowledge.map(item=>item.id===point.id?{...item,read:true}:item)}:value);if(activePoint<session.knowledge.length-1)setActivePoint(activePoint+1)}catch(markError){setError(markError instanceof Error?markError.message:"保存失败")}finally{setBusy(false)}};
  const submitPractice=async()=>{setBusy(true);setError("");try{const data=await request(`/api/student/resources/${deliveryId}/practice`,{method:"POST",body:JSON.stringify({answers})});setResult(data);if(data.passed){setSession(value=>value?{...value,status:"completed",progress:{...value.progress,score:data.score}}:value);window.dispatchEvent(new Event("qisi:progress-updated"));onCompleted()}}catch(submitError){setError(submitError instanceof Error?submitError.message:"练习提交失败")}finally{setBusy(false)}};
  return <div className="resource-learning-overlay" role="dialog" aria-modal="true" aria-label={`学习资源包：${session.title}`}><article className="resource-learning-shell"><header><div><span className="section-kicker">LEARNING PACKAGE · 案例化补强</span><h2>{session.title}</h2><p>{session.description}</p></div><button className="resource-learning-close" onClick={onClose} aria-label="关闭资源学习">×</button></header><div className="resource-learning-status"><span>知识学习 <b>{readCount}/{session.knowledge.length}</b></span><i><b style={{width:`${mode==="practice"?100:(readCount/session.knowledge.length)*70}%`}}/></i><span>巩固练习 <b>{session.progress.score===null?"待完成":`${session.progress.score}分`}</b></span></div><nav><button className={mode==="knowledge"?"active":""} onClick={()=>setMode("knowledge")}>01 知识学习</button><button className={mode==="practice"?"active":""} disabled={!allRead} onClick={()=>setMode("practice")}>02 巩固练习 {!allRead&&"· 待解锁"}</button></nav>{mode==="knowledge"?<div className="resource-knowledge-layout"><aside>{session.knowledge.map((item,index)=><button key={item.id} className={`${activePoint===index?"active":""} ${item.read?"read":""}`} onClick={()=>setActivePoint(index)}><span>{item.read?"✓":index+1}</span><div><strong>{item.title}</strong><small>{item.read?"已学习":"约 4 分钟"}</small></div></button>)}</aside><section><span className="knowledge-tag">KNOWLEDGE {activePoint+1}</span><h3>{point.title}</h3><p className="knowledge-summary">{point.summary}</p><div className="knowledge-keypoints"><span>判断要点</span><ul>{point.keyPoints.map(item=><li key={item}>{item}</li>)}</ul></div><div className="knowledge-case"><span>回到当前案例</span><p>{point.caseConnection}</p></div><blockquote><span>表达示例</span>{point.example}</blockquote><button className="primary-button" disabled={busy||point.read} onClick={()=>void markRead()}>{point.read?"✓ 已完成这个知识点":busy?"保存中…":"标记已学并继续"}</button>{allRead&&<button className="secondary-button" onClick={()=>setMode("practice")}>进入巩固练习 →</button>}</section></div>:<div className="resource-practice"><div className="practice-heading"><div><span className="section-kicker">PRACTICE · 后端判分</span><h3>完成 3 道案例巩固题</h3><p>答对 60% 即可完成资源包；未达标可根据解析重新练习。</p></div>{result&&<div className={result.passed?"practice-score passed":"practice-score"}><strong>{result.score}</strong><span>分</span></div>}</div>{session.exercises.map((exercise,index)=><article key={exercise.id}><span>0{index+1}</span><h4>{exercise.stem}</h4><div>{exercise.options.map((option,optionIndex)=><button key={option} className={`${answers[index]===optionIndex?"selected":""} ${result&&result.details[index]?.correctIndex===optionIndex?"correct":""}`} onClick={()=>{if(result)return;const next=[...answers];next[index]=optionIndex;setAnswers(next)}}><b>{String.fromCharCode(65+optionIndex)}</b>{option}</button>)}</div>{result&&<p className={result.details[index].correct?"answer-feedback correct":"answer-feedback"}>{result.details[index].correct?"回答正确":"需要复习"} · {result.details[index].explanation}</p>}</article>)}{error&&<p className="resource-learning-error">{error}</p>}{result?<div className="practice-result"><strong>{result.message}</strong>{result.passed?<button className="primary-button" onClick={onClose}>完成并返回首页</button>:<button className="primary-button" onClick={()=>{setResult(null);setAnswers(new Array(session.exercises.length).fill(null))}}>重新练习</button>}</div>:<button className="primary-button" disabled={busy||answers.some(answer=>answer===null)} onClick={()=>void submitPractice()}>{busy?"正在判分…":"提交巩固练习"}</button>}</div>}</article></div>;
}

function formatResourceStatus(status: string, score: number | null, knowledgeCompleted: number, knowledgeCount: number): string {
  switch (status) {
    case "completed": return formatCompletedResourceStatus(status, score);
    case "escalated": return "已升级 · 教师干预中";
    case "remediation": return "迁移补强中";
    case "transfer_pending": return "待完成迁移任务";
    case "practice_failed": return `练习未达标(${score ?? 0}分)`;
    case "learning": return `学习中 · ${knowledgeCompleted}/${knowledgeCount}`;
    default: return knowledgeCompleted ? `学习中 · ${knowledgeCompleted}/${knowledgeCount}` : "教师已推送";
  }
}

function LegacyStudentResources() {
  const [resources,setResources]=useState<StudentResource[]>([]);
  const [loading,setLoading]=useState(true);
  const [learningDeliveryId,setLearningDeliveryId]=useState<number|null>(null);
  const [transferDeliveryId,setTransferDeliveryId]=useState<number|null>(null);
  const load=async()=>{const token=window.sessionStorage.getItem("qisi_session");const response=await fetch("/api/student/resources",{headers:{Authorization:`Bearer ${token||""}`}});const result=await response.json();if(response.ok)setResources(result.resources||[]);setLoading(false)};
  useEffect(()=>{
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  },[]);
  const labels={foundation:"基础补强",growth:"巩固提升",advanced:"高阶迁移"};
  return <section className="student-resource-zone"><div className="panel-heading"><div><span className="section-kicker">MY LEARNING KIT · 教师分层触达</span><h2>我的专属资源包</h2><p>先学习知识点，再完成案例巩固题；练习达标后才会计入单元进度。</p></div><span>{loading?"同步中":`${resources.length} 个资源包`}</span></div>{!loading&&!resources.length?<div className="resource-empty"><b>等待教师推送</b><span>完成课前诊断后，教师会按你的基础匹配资源。</span></div>:<div className="student-resource-grid">{resources.map(item=><article key={item.deliveryId} className={item.status}><div><span>{labels[item.level as DiagnosticLevel]||item.level} · {item.required?"必修":"推荐"}</span><small>{formatResourceStatus(item.status,item.score,item.knowledgeCompleted,item.knowledgeCount)}</small></div><h3>{item.title}</h3><p>{item.description}</p><ul>{item.contents.map(content=><li key={content}>{content}</li>)}</ul><div className="resource-card-progress"><i><b style={{width:`${item.status==="completed"?100:item.status==="escalated"?100:item.knowledgeCount?item.knowledgeCompleted/item.knowledgeCount*70:0}%`}}/></i><span>{item.status==="completed"?"知识与练习均已完成":item.status==="escalated"?"迁移任务未达标，已转教师干预":item.status==="transfer_pending"||item.status==="remediation"?"练习已达标，请完成迁移任务":`${item.knowledgeCompleted}/${item.knowledgeCount} 个知识点`}</span></div><footer><span>{item.durationMinutes} 分钟 · {item.teacherName}</span><div className="resource-card-btns">{(item.status==="transfer_pending"||item.status==="remediation")&&<button className="secondary-button" onClick={()=>setTransferDeliveryId(item.deliveryId)}>迁移任务</button>}{item.status!=="escalated"&&<button onClick={()=>setLearningDeliveryId(item.deliveryId)}>{item.status==="completed"?"复习知识与解析":"进入学习"}</button>}</div></footer></article>)}</div>}{learningDeliveryId!==null&&<ResourceLearningDialog deliveryId={learningDeliveryId} onClose={()=>setLearningDeliveryId(null)} onCompleted={()=>void load()}/>}{transferDeliveryId!==null&&<TransferTaskDialog deliveryId={transferDeliveryId} onClose={()=>setTransferDeliveryId(null)} onCompleted={()=>void load()}/>}</section>;
}

export function StudentResources() {
  const [resources,setResources]=useState<StudentResource[]>([]);
  const [loading,setLoading]=useState(true);
  const [learningDeliveryId,setLearningDeliveryId]=useState<number|null>(null);
  const [transferDeliveryId,setTransferDeliveryId]=useState<number|null>(null);
  const load=async()=>{const token=window.sessionStorage.getItem("qisi_session");const response=await fetch("/api/student/resources",{headers:{Authorization:`Bearer ${token||""}`}});const result=await response.json();if(response.ok)setResources(result.resources||[]);setLoading(false)};
  useEffect(()=>{const timer=window.setTimeout(()=>{void load()},0);return()=>window.clearTimeout(timer)},[]);
  return <section className="student-resource-zone resource-gap-zone"><div className="panel-heading"><div><span className="section-kicker">LEARNING SUPPORT · 缺口学习支持</span><h2>只补当前任务真正缺少的内容</h2><p>每个任务由一个判断卡、一个案例操作和一个出口题组成，控制在 3—8 分钟。</p></div><span>{loading?"同步中":`${resources.length} 项支持`}</span></div>{!loading&&!resources.length?<div className="resource-empty"><b>当前没有待完成的学习支持</b><span>完成诊断或关卡检查后，系统会说明推荐原因并等待教师确认。</span></div>:<div className="resource-gap-list">{resources.map(item=><article key={item.deliveryId} className={item.status}><header><div><span>{item.required?"本轮必修":"建议学习"}</span><h3>{item.title}</h3></div><small>{formatResourceStatus(item.status,item.score,item.knowledgeCompleted,item.knowledgeCount)}</small></header><div className="resource-reason"><span>为什么推荐给我</span><p>{item.recommendationReason||item.description}</p></div><div className="resource-outcome"><span>完成后解决什么</span><p>{item.outcomeTarget||item.description}</p></div><ol><li><b>1</b>判断卡</li><li><b>2</b>案例操作</li><li><b>3</b>出口题</li></ol><footer><span>{item.durationMinutes} 分钟 · {item.teacherName}</span><div>{(item.status==="transfer_pending"||item.status==="remediation")&&<button className="secondary-button" onClick={()=>setTransferDeliveryId(item.deliveryId)}>完成迁移题</button>}{item.status!=="escalated"&&<button onClick={()=>setLearningDeliveryId(item.deliveryId)}>{item.status==="completed"?"复习证据":"开始任务"}</button>}</div></footer></article>)}</div>}{learningDeliveryId!==null&&<ResourceLearningDialog deliveryId={learningDeliveryId} onClose={()=>setLearningDeliveryId(null)} onCompleted={()=>void load()}/>} {transferDeliveryId!==null&&<TransferTaskDialog deliveryId={transferDeliveryId} onClose={()=>setTransferDeliveryId(null)} onCompleted={()=>void load()}/>}</section>;
}

export function HomeResourceSummary({ go }: { go: (view: View) => void }) {
  const [resources, setResources] = useState<StudentResource[]>([]);
  const [loading, setLoading] = useState(true);
  const [learningDeliveryId, setLearningDeliveryId] = useState<number | null>(null);
  const load = async () => {
    const token = window.sessionStorage.getItem("qisi_session");
    try {
      const response = await fetch("/api/student/resources", { headers: { Authorization: `Bearer ${token || ""}` } });
      const result = await response.json();
      if (response.ok) setResources(result.resources || []);
    } finally { setLoading(false); }
  };
  useEffect(() => {
    void load();
  }, []);
  const priority = resources.find(item => item.status === "assigned" && item.knowledgeCompleted > 0)
    || resources.find(item => item.status === "assigned")
    || resources[0];
  const progress = priority
    ? priority.status === "completed" ? 100 : priority.knowledgeCount ? Math.round(priority.knowledgeCompleted / priority.knowledgeCount * 70) : 0
    : 0;
  return <article className="home-summary-card home-resource-summary">
    <header><div><span>学习支持</span><h2>{loading ? "正在同步资源…" : priority?.title || "暂无待学资源"}</h2></div><button onClick={() => go("kit")}>查看全部 →</button></header>
    {priority ? <><div className="home-resource-meta"><span>{priority.status === "completed" ? formatCompletedResourceStatus(priority.status, priority.score) : priority.knowledgeCompleted ? `学习中 · ${priority.knowledgeCompleted}/${priority.knowledgeCount}` : "教师已推送"}</span><small>约 {priority.durationMinutes} 分钟</small></div><p>{priority.description}</p><div className="home-meter" aria-label={`资源学习进度 ${progress}%`}><i style={{ width: `${progress}%` }} /></div><footer><small>{priority.status === "completed" ? "知识与练习均已完成" : `${priority.knowledgeCompleted}/${priority.knowledgeCount} 个知识点`}</small><button className="secondary-button" onClick={() => setLearningDeliveryId(priority.deliveryId)}>{priority.status === "completed" ? "复习解析" : "继续学习"}</button></footer></> : !loading && <><p>完成课前诊断后，教师会按你的基础匹配资源。</p><button className="secondary-button" onClick={() => go("diagnosis")}>前往能力诊断</button></>}
    {learningDeliveryId !== null && <ResourceLearningDialog deliveryId={learningDeliveryId} onClose={() => setLearningDeliveryId(null)} onCompleted={() => void load()} />}
  </article>;
}

export function StudentResourcesPage() {
  return <div className="page-stack student-resource-page"><div className="page-title"><div><span className="section-kicker">LEARNING SUPPORT · 学习支持</span><h1>只补当前判断真正缺少的知识。</h1><p>先完成知识点学习，再通过案例巩固题；达标后自动计入单元进度。</p></div></div><StudentResources /></div>;
}
