"use client";

import { useEffect, useState } from "react";

import { TeacherDataState } from "../components/common";

type KnowledgeStatus={knowledgePoint:string;total:number;correct:number;status:"mastered"|"reinforce"|"attention";statusLabel:string;errorLocations:string[];resourceTarget:string};
type Question={id:number;stem:string;options:string[];difficultyLabel:string;tags:string[];answerType:"single_choice"|"calculation";answerTypeLabel:string;answerUnit:string};
type Result={score:number;correct:number;total:number;knowledgeStatuses:KnowledgeStatus[]};
type Paper={id:number;title:string;questions:Question[];isCompleted?:boolean;answers?:Array<number|string>;questionCount?:number;score?:number|null;knowledgeStatuses?:KnowledgeStatus[]};

function KnowledgeMap({ items }: { items: KnowledgeStatus[] }) {
  return <div className="diagnosis-knowledge-map">{items.map(item => <article key={item.knowledgePoint} className={item.status}><header><span>{item.status === "mastered" ? "✓" : item.status === "reinforce" ? "→" : "!"}</span><div><h3>{item.knowledgePoint}</h3><small>{item.correct} / {item.total} 个判断已掌握</small></div><b>{item.statusLabel}</b></header>{item.status !== "mastered" && <><p>{item.resourceTarget}</p><footer><span>错因位置</span>{item.errorLocations.map(location => <em key={location}>{location}</em>)}</footer></>}</article>)}</div>;
}

export function Diagnosis({ notify }: { notify: (text: string) => void }) {
  const [paper,setPaper]=useState<Paper|null>(null);
  const [loading,setLoading]=useState(true);
  const [index,setIndex]=useState(0);
  const [answers,setAnswers]=useState<Array<number|string>>([]);
  const [selected,setSelected]=useState<number|string|null>(null);
  const [result,setResult]=useState<Result|null>(null);
  const [submitting,setSubmitting]=useState(false);
  useEffect(()=>{const token=window.sessionStorage.getItem("qisi_session");fetch("/api/student/diagnosis",{headers:{Authorization:`Bearer ${token||""}`}}).then(r=>r.json()).then(data=>setPaper(data.paper)).catch(()=>notify("诊断卷加载失败")).finally(()=>setLoading(false))},[notify]);
  const answer=async()=>{if(selected===null||String(selected).trim()==="")return;const next=[...answers,selected];setAnswers(next);setSelected(null);if(paper&&index===paper.questions.length-1){setSubmitting(true);try{const token=window.sessionStorage.getItem("qisi_session");const response=await fetch(`/api/student/diagnosis/${paper.id}/submit`,{method:"POST",headers:{Authorization:`Bearer ${token||""}`,"Content-Type":"application/json"},body:JSON.stringify({answers:next})});const data=await response.json();if(!response.ok)throw new Error(data.message);setResult(data);window.dispatchEvent(new Event("qisi:progress-updated"));notify("诊断完成，已生成个人通关地图")}catch(error){notify(error instanceof Error?error.message:"提交失败")}finally{setSubmitting(false)}}else setIndex(current=>current+1)};
  if(loading)return <TeacherDataState loading error="" retry={()=>location.reload()}/>;
  if(!paper)return <div className="teacher-data-state"><span>◇</span><h2>暂未收到诊断卷</h2><p>教师发布本轮 3—5 道诊断题后会自动出现在这里。</p></div>;
  const statuses=result?.knowledgeStatuses||paper.knowledgeStatuses||[];
  if(paper.isCompleted||result)return <div className="page-stack diagnosis-result-page"><header><div><span className="section-kicker">DIAGNOSIS MAP · 本轮知识点状态</span><h1>从“哪里需要补”出发。</h1><p>诊断只确定本轮学习起点，不给你贴固定层级标签，也不会被重新作答覆盖。</p></div><strong>{result?.correct??"—"}<small>/{result?.total??paper.questionCount??0}</small></strong></header><KnowledgeMap items={statuses}/><section className="diagnosis-next-action"><div><span>下一步</span><h2>进入个人通关地图</h2><p>系统已按“先补这个”和“需要关注”预配置课中支架。</p></div><button className="primary-button" onClick={()=>{window.history.pushState({},"","/student/learning-path");window.dispatchEvent(new PopStateEvent("popstate"));}}>查看通关地图 →</button></section></div>;
  const q=paper.questions[index];
  return <div className="diagnosis-layout"><section className="diagnosis-main"><div className="diagnosis-head"><div><span className="section-kicker">快速诊断 · {paper.title}</span><h1>3—5 道题，找到本轮起点。</h1></div><span>{index+1} / {paper.questions.length}</span></div><div className="question-progress"><i style={{width:`${((index+1)/paper.questions.length)*100}%`}}/></div><div className="question-card"><span>{q.tags[0]||"专业判断"} · {q.answerTypeLabel}</span><h2>{q.stem}</h2>{q.answerType==="calculation"?<label className="diagnosis-calculation-answer"><span>计算结果</span><div><input type="number" step="any" value={typeof selected==="string"?selected:""} onChange={event=>setSelected(event.target.value)} placeholder="请输入数值答案"/><b>{q.answerUnit}</b></div></label>:<div className="answer-list">{q.options.map((option,i)=><button key={option} className={selected===i?"selected":""} onClick={()=>setSelected(i)}><b>{String.fromCharCode(65+i)}</b><span>{option}</span><i>{selected===i?"●":"○"}</i></button>)}</div>}<button className="primary-button" disabled={selected===null||String(selected).trim()===""||submitting} onClick={()=>void answer()}>{submitting?"正在判分…":index===paper.questions.length-1?"提交诊断":"确认并继续"} <b>→</b></button></div></section><aside className="diagnosis-aside"><div className="aside-mark">◇</div><h3>诊断只做一次</h3><p>首次结果保留为本轮起点证据；后续复测会形成新证据，不覆盖本次记录。</p><small>结果按知识点显示“已掌握、先补这个、需要关注”。</small></aside></div>;
}
