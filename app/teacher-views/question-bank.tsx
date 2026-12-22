"use client";

import { teacherFetch } from "../teacher-context";

import { useEffect, useState } from "react";

import { TeacherDataState } from "../components/common";
import type { BankQuestion, DiagnosticLevel, QuestionPresentationType } from "../types";

export function TeacherQuestionBank({notify}:{notify:(text:string)=>void}){
  const [questions,setQuestions]=useState<BankQuestion[]>([]);const [currentCase,setCurrentCase]=useState<{id:number;title:string}|null>(null);const [cases,setCases]=useState<Array<{id:number;title:string}>>([]);const [selectedCaseId,setSelectedCaseId]=useState<number|"">("");const [aiCaseId,setAiCaseId]=useState<number|"">("");const [aiConfigured,setAiConfigured]=useState(false);const [loading,setLoading]=useState(true);const [busy,setBusy]=useState("");const [selected,setSelected]=useState<number[]>([]);
  const [form,setForm]=useState({stem:"",options:["","","",""],correctIndex:"" as number|"",correctAnswers:[] as number[],numericAnswer:"",answerUnit:"天",answerTolerance:"0.01",presentationType:"single_choice" as QuestionPresentationType,difficulty:"growth" as DiagnosticLevel,explanation:"",knowledgePoint:"索赔资格",questionKind:"concept" as "concept"|"transfer"});
  const [aiOptions,setAiOptions]=useState({purpose:"transfer",questionType:"single_choice",count:5,knowledgePoint:"索赔程序与证据",difficulty:"mixed"});
  const [showCreatePanel,setShowCreatePanel]=useState(true);
  const [qFilter,setQFilter]=useState<"all"|"draft"|"approved">("all");
  const [scopeFilter,setScopeFilter]=useState<"current"|"common"|"all">("current");
  const [typeFilter,setTypeFilter]=useState<"all"|QuestionPresentationType>("all");
  const [difficultyFilter,setDifficultyFilter]=useState<"all"|DiagnosticLevel>("all");
  const [questionSearch,setQuestionSearch]=useState("");
  const [qPage,setQPage]=useState(0);
  const [expandedQ,setExpandedQ]=useState<number|null>(null);
  const Q_PAGE_SIZE=8;
  const questionTypes:Array<{value:"all"|QuestionPresentationType;label:string}>=[{value:"all",label:"全部题型"},{value:"single_choice",label:"单选题"},{value:"multiple_choice",label:"多选题"},{value:"judgment",label:"判断题"},{value:"calculation",label:"计算题"},{value:"evidence_order",label:"证据排序题"}];
  const request=async(path:string,body?:unknown)=>{const token=window.sessionStorage.getItem("qisi_session");const response=await teacherFetch(path,{method:body===undefined?"GET":"POST",headers:{Authorization:`Bearer ${token||""}`,...(body===undefined?{}:{"Content-Type":"application/json"})},body:body===undefined?undefined:JSON.stringify(body)});const result=await response.json();if(!response.ok)throw new Error(result.message||"操作失败");return result};
  const load=async(preserveScope=false)=>{try{const data=await request("/api/teacher/questions");setQuestions(data.questions);setCurrentCase(data.currentCase);setCases(data.cases||[]);if(!preserveScope){setSelectedCaseId(data.currentCase?.id||"");setAiCaseId(data.currentCase?.id||"")}setAiConfigured(data.aiConfigured)}catch(e){notify(e instanceof Error?e.message:"题库加载失败")}finally{setLoading(false)}};
  useEffect(()=>{
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  },[]);
  useEffect(()=>{const timer=window.setTimeout(()=>setQPage(0),0);return()=>window.clearTimeout(timer)},[qFilter,scopeFilter,typeFilter,difficultyFilter,questionSearch]);
  const mutate=async(key:string,path:string,body?:unknown)=>{setBusy(key);try{const data=await request(path,body??{});notify(data.message);await load(true)}catch(e){notify(e instanceof Error?e.message:"操作失败")}finally{setBusy("")}};
  const toggle=(id:number)=>setSelected(value=>value.includes(id)?value.filter(item=>item!==id):[...value,id]);
  const batchApprove=async()=>{const draftIds=filteredQuestions.filter(q=>q.status==="draft"&&selected.includes(q.id)).map(q=>q.id);if(!draftIds.length){notify("请先勾选待审核题目");return}setBusy("batch");try{for(const id of draftIds){await request(`/api/teacher/questions/${id}/approve`,{})}notify(`已批量通过 ${draftIds.length} 道题目`);setSelected([]);await load()}catch(e){notify(e instanceof Error?e.message:"批量审核失败")}finally{setBusy("")}};
  const scopedQuestions=questions.filter(q=>scopeFilter==="all"||(scopeFilter==="common"?q.caseId===null:q.caseId===currentCase?.id));
  const filteredQuestions=scopedQuestions.filter(q=>{
    if(qFilter!=="all"&&q.status!==qFilter)return false;
    if(typeFilter!=="all"&&q.presentationType!==typeFilter)return false;
    if(difficultyFilter!=="all"&&q.difficulty!==difficultyFilter)return false;
    const keyword=questionSearch.trim().toLowerCase();
    return !keyword||q.stem.toLowerCase().includes(keyword)||q.knowledgePoint.toLowerCase().includes(keyword)||q.tags.some(tag=>tag.toLowerCase().includes(keyword));
  });
  const totalQPages=Math.ceil(filteredQuestions.length/Q_PAGE_SIZE);
  const pagedQuestions=filteredQuestions.slice(qPage*Q_PAGE_SIZE,qPage*Q_PAGE_SIZE+Q_PAGE_SIZE);
  const draftCount=scopedQuestions.filter(q=>q.status==="draft").length;
  const approvedCount=scopedQuestions.filter(q=>q.status==="approved").length;
  if(loading)return <TeacherDataState loading error="" retry={()=>void load()}/>;
  return <div className="page-stack question-bank">
    <div className="qb-header"><div><span className="section-kicker">QUESTION ASSETS · 题目资产</span><h1>题库</h1><p>案例题服务具体情境，通用题沉淀可复用知识；教学包组卷时再按当前案例、知识点和用途选择。</p></div><button className={`tc-toggle-btn ${showCreatePanel?"active":""}`} onClick={()=>setShowCreatePanel(v=>!v)}>{showCreatePanel?"− 收起出题工坊":"+ 展开出题工坊"}</button></div>
      {showCreatePanel&&<section className="qb-create-panel">
        <div className="qb-create-left">
          <h3 className="qb-create-title">MANUAL QUESTION · 手动添加题目</h3>
          <div className="qb-create-grid2">
            <label><span>适用范围</span><select value={selectedCaseId} onChange={e=>setSelectedCaseId(e.target.value?Number(e.target.value):"")}><option value="">通用题（不绑定案例）</option>{cases.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
            <label><span>作答题型</span><select value={form.presentationType} onChange={e=>{const presentationType=e.target.value as QuestionPresentationType;setForm({...form,presentationType,options:presentationType==="judgment"?["正确","错误"]:presentationType==="calculation"?[]:["","","",""],correctIndex:"",correctAnswers:[]})}}><option value="single_choice">单选题</option><option value="judgment">判断题</option><option value="multiple_choice">多选题</option><option value="calculation">计算题</option><option value="evidence_order">证据排序题</option></select></label>
          </div>
          <label className="qb-create-stem"><span>题干</span><textarea value={form.stem} onChange={e=>setForm({...form,stem:e.target.value})} placeholder="输入与当前案例证据链相关的问题…" /></label>
          <div className="qb-create-grid2">
            <label><span>认知层次</span><select value={form.questionKind} onChange={e=>setForm({...form,questionKind:e.target.value as "concept"|"transfer"})}><option value="concept">概念理解</option><option value="transfer">情景与迁移应用</option></select></label>
            <label><span>难度</span><select value={form.difficulty} onChange={e=>setForm({...form,difficulty:e.target.value as DiagnosticLevel})}><option value="foundation">基础</option><option value="growth">应用</option><option value="advanced">高阶迁移</option></select></label>
          </div>
          <label><span>先修知识点</span><input value={form.knowledgePoint} onChange={e=>setForm({...form,knowledgePoint:e.target.value})} placeholder="例如：工期索赔计算" /></label>
          {form.presentationType==="calculation"?<><div className="qb-create-grid2"><label><span>数值答案</span><input type="number" step="any" value={form.numericAnswer} onChange={e=>setForm({...form,numericAnswer:e.target.value})} placeholder="例如：9" /></label><label><span>答案单位</span><input value={form.answerUnit} onChange={e=>setForm({...form,answerUnit:e.target.value})} placeholder="天、元、月…" /></label></div><div className="qb-create-grid2"><label><span>允许误差 ±</span><input type="number" min="0" step="any" value={form.answerTolerance} onChange={e=>setForm({...form,answerTolerance:e.target.value})} /></label>
            <label><span>答案解析</span><input value={form.explanation} onChange={e=>setForm({...form,explanation:e.target.value})} placeholder="说明事实、条款或证据依据" /></label>
          </div></>:<><div className="qb-options-grid">{form.options.map((option,index)=><label key={index}><span>{form.presentationType==="evidence_order"?index+1:String.fromCharCode(65+index)}</span><input value={option} onChange={e=>{const options=[...form.options];options[index]=e.target.value;setForm({...form,options})}} placeholder={form.presentationType==="evidence_order"?`第 ${index+1} 项证据`:`选项 ${String.fromCharCode(65+index)}`} /></label>)}</div><div className="qb-create-grid2">{form.presentationType!=="evidence_order"&&<label><span>{form.presentationType==="multiple_choice"?"正确答案（可多选）":"正确答案"}</span>{form.presentationType==="multiple_choice"?<div className="qb-answer-checks">{form.options.map((_,i)=><button type="button" key={i} className={form.correctAnswers.includes(i)?"active":""} onClick={()=>setForm({...form,correctAnswers:form.correctAnswers.includes(i)?form.correctAnswers.filter(item=>item!==i):[...form.correctAnswers,i]})}>{String.fromCharCode(65+i)}</button>)}</div>:<select value={form.correctIndex} onChange={e=>setForm({...form,correctIndex:e.target.value===""?"":Number(e.target.value)})}><option value="">请选择</option>{form.options.map((_,i)=><option key={i} value={i}>{String.fromCharCode(65+i)}</option>)}</select>}</label>}<label><span>答案解析</span><input value={form.explanation} onChange={e=>setForm({...form,explanation:e.target.value})} placeholder="说明事实、条款或证据依据" /></label></div></>}
          <button className="primary-button qb-create-btn" disabled={busy==="manual"} onClick={()=>void mutate("manual","/api/teacher/questions/manual",{...form,answerType:form.presentationType==="calculation"?"calculation":"single_choice",caseScope:selectedCaseId?"case":"common",caseId:selectedCaseId||null})}>{busy==="manual"?"保存中…":"加入题库"}</button>
        </div>
        <div className="qb-create-right">
          <div><span className="section-kicker">AI QUESTION GENERATION</span><h3>AI 智能出题</h3><p>可生成当前案例题或通用题。所有结果先进入待审区，经教师确认后才能用于组卷。</p>
            <label className="qb-ai-case-select"><span>适用范围</span><select value={aiCaseId} onChange={e=>setAiCaseId(e.target.value?Number(e.target.value):"")}><option value="">通用题（不绑定案例）</option>{cases.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
            <div className="qb-ai-parameter-grid">
              <label><span>题型</span><select value={aiOptions.questionType} onChange={e=>setAiOptions({...aiOptions,questionType:e.target.value})}><option value="judgment">判断题</option><option value="single_choice">单选题</option><option value="multiple_choice">多选题</option><option value="calculation">计算题</option><option value="evidence_order">证据排序题</option></select></label>
              <label><span>题目数量</span><input type="number" min={1} max={10} value={aiOptions.count} onChange={e=>setAiOptions({...aiOptions,count:Math.min(10,Math.max(1,Number(e.target.value)||1))})}/></label>
              <label><span>难度组合</span><select value={aiOptions.difficulty} onChange={e=>setAiOptions({...aiOptions,difficulty:e.target.value})}><option value="foundation">基础</option><option value="growth">应用</option><option value="mixed">混合难度</option><option value="advanced">迁移</option></select></label>
              <label className="wide"><span>核心知识点</span><input value={aiOptions.knowledgePoint} onChange={e=>setAiOptions({...aiOptions,knowledgePoint:e.target.value})} placeholder="例如：通知时限、共同延误"/></label>
            </div>
          </div>
          <button className="primary-button qb-ai-btn" disabled={!aiConfigured||busy==="ai"} onClick={()=>{setScopeFilter(aiCaseId?(aiCaseId===currentCase?.id?"current":"all"):"common");setQFilter("draft");void mutate("ai","/api/teacher/questions/generate",{caseScope:aiCaseId?"case":"common",caseId:aiCaseId||null,...aiOptions})}}>{busy==="ai"?"AI 正在出题…":aiConfigured?`生成 ${aiOptions.count} 道${aiCaseId?"案例":"通用"}题草稿`:"AI 服务未配置"}</button>
        </div>
      </section>}
      <section className="qb-list-panel">
        <div className="qb-list-head">
          <div className="qb-filter-tabs">
            <button className={qFilter==="all"?"active":""} onClick={()=>setQFilter("all")}>全部 ({scopedQuestions.length})</button>
            <button className={qFilter==="draft"?"active hot":""} onClick={()=>setQFilter("draft")}>🔥 待审核 ({draftCount})</button>
            <button className={qFilter==="approved"?"active":""} onClick={()=>setQFilter("approved")}>已通过 ({approvedCount})</button>
          </div>
          <button className="qb-batch-btn" disabled={busy==="batch"||!selected.length} onClick={()=>void batchApprove()}>✓ 批量通过选中项</button>
        </div>
        <div className="qb-smart-filters">
          <div className="qb-type-filter">{questionTypes.map(item=><button key={item.value} className={typeFilter===item.value?"active":""} onClick={()=>setTypeFilter(item.value)}>{item.label}<b>{item.value==="all"?scopedQuestions.length:scopedQuestions.filter(q=>q.presentationType===item.value).length}</b></button>)}</div>
          <div className="qb-filter-fields">
            <select aria-label="按适用范围筛选" value={scopeFilter} onChange={event=>setScopeFilter(event.target.value as "current"|"common"|"all")}><option value="current">当前案例题</option><option value="common">通用题</option><option value="all">全部题目</option></select>
            <select aria-label="按难度筛选" value={difficultyFilter} onChange={event=>setDifficultyFilter(event.target.value as "all"|DiagnosticLevel)}><option value="all">全部难度</option><option value="foundation">基础</option><option value="growth">应用</option><option value="advanced">高阶迁移</option></select>
            <input aria-label="搜索题目或知识点" value={questionSearch} onChange={event=>setQuestionSearch(event.target.value)} placeholder="搜索题干、知识点或标签" />
            <span>筛选后 {filteredQuestions.length} 题 · 每页 8 题</span>
          </div>
        </div>
        <div className="qb-question-list">
          {pagedQuestions.map((q,index)=>{const globalIdx=qPage*Q_PAGE_SIZE+index;return <article key={q.id} className={`qb-question-card ${q.status}`}>
            <div className="qb-q-top">
              <div className="qb-q-meta">
                <input type="checkbox" className="qb-checkbox" checked={selected.includes(q.id)} onChange={()=>toggle(q.id)} />
                <span className="qb-q-num">#{String(globalIdx+1).padStart(2,"0")}</span>
                <span className={`qb-q-badge ${q.status==="draft"?"draft":"approved"}`}>{q.status==="draft"?"待审核":"已通过"}</span>
                <span className="qb-q-source">{q.source==="ai"?"AI 生成":"教师自建"}</span>
                <span className="qb-q-diff">{q.difficultyLabel}</span>
                <span className="qb-q-diff">{q.answerTypeLabel}</span>
                <span className="qb-q-case">{q.caseTitle}</span>
              </div>
              {q.status==="draft"&&<button className="qb-approve-btn" disabled={busy===`approve-${q.id}`} onClick={()=>void mutate(`approve-${q.id}`,`/api/teacher/questions/${q.id}/approve`)}>审核通过</button>}
            </div>
            <p className="qb-q-stem">{globalIdx+1}. {q.stem}</p>
            {q.presentationType==="calculation"?<div className="qb-calculation-answer"><span>标准答案</span><strong>{q.numericAnswer} {q.answerUnit}</strong><small>允许误差 ±{q.answerTolerance}</small></div>:q.presentationType==="evidence_order"?<div style={{display:"flex",alignItems:"center",gap:"6px",flexWrap:"wrap",padding:"6px 0"}}><span style={{fontSize:"13px",color:"#888",flexShrink:0}}>正确排列</span>{q.options.map((option,i)=><span key={i} style={{display:"inline-flex",alignItems:"center",gap:"4px"}}><span style={{display:"inline-flex",alignItems:"center",gap:"6px",background:"#f0fdf4",border:"1px solid #86efac",borderRadius:"8px",padding:"5px 12px",fontSize:"14px"}}><b style={{color:"#16a34a"}}>{i+1}</b>{option}</span>{i<q.options.length-1?<em style={{color:"#16a34a",fontStyle:"normal",fontSize:"16px"}}>→</em>:null}</span>)}</div>:<div className="qb-options-grid">{q.options.map((option,i)=>{const correct=q.presentationType==="multiple_choice"?q.correctAnswers.includes(i):i===q.correctIndex;return <div key={i} className={`qb-option ${correct?"correct":""}`}><b>{String.fromCharCode(65+i)}</b>{option}{correct&&<em>✓ 正确答案</em>}</div>})}</div>}
            <div className="qb-q-bottom">
              <button className="qb-toggle-ref" onClick={()=>setExpandedQ(v=>v===q.id?null:q.id)}>💬 {expandedQ===q.id?"收起解析":"查看解析与知识点"} <i>{expandedQ===q.id?"▲":"▼"}</i></button>
              <span className="qb-q-tags">{q.knowledgePoint} · {q.questionKindLabel}</span>
            </div>
            {expandedQ===q.id&&<div className="qb-ref-box"><strong>解析：</strong>{q.explanation}</div>}
          </article>})}
        </div>
        {totalQPages>1&&<div className="tc-pagination"><button disabled={qPage===0} onClick={()=>setQPage(p=>p-1)}>‹ 上一页</button><span>第 {qPage+1} / {totalQPages} 页</span><button disabled={qPage>=totalQPages-1} onClick={()=>setQPage(p=>p+1)}>下一页 ›</button></div>}
      </section>
  </div>;
}
