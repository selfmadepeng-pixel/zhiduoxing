"use client";

import { useState } from "react";

import { useStudentBusinessCase } from "../hooks";
import type { View } from "../types";

export function CaseHub({ go }: { go: (view: View) => void }) {
  const { caseInfo, cases, caseLoading } = useStudentBusinessCase();
  const [showDossier, setShowDossier] = useState(false);

  return <div className="page-stack case-command-page">
    <section className="case-command-visual">
      <div className="case-command-topline"><span><i />{caseLoading ? "任务同步中" : "当前实训任务"}</span><b>{caseInfo.code}</b><button onClick={() => setShowDossier(true)}>打开案卷&nbsp; ↗</button></div>
      <div className="case-command-copy"><span>{caseInfo.project}</span><h1>{caseInfo.disputeTitle}</h1><div><b>{caseInfo.role}</b><small>你的岗位</small></div></div>
      <aside className="case-command-ticket">
        <span>最终成果</span><h2>{caseInfo.deliverable.name}</h2><div><span><small>截止</small><b>{caseInfo.deadline}</b></span><span><small>证据</small><b>{caseInfo.evidence.length} 份</b></span></div><button onClick={() => go("awakening")}>接受任务 <i>→</i></button>
      </aside>
    </section>

    <section className="case-command-route" aria-label="任务完成路线">
      {[{icon:"◆",title:"接单",note:"确认岗位",active:true},{icon:"◎",title:"诊断",note:"3—5 题"},{icon:"▦",title:"实操",note:`${caseInfo.tasks.length} 个任务`},{icon:"✓",title:"交付",note:"提交成果"}].map((step,index)=><article key={step.title} className={step.active?"active":""}><span>{step.icon}</span><div><small>0{index+1}</small><strong>{step.title}</strong><p>{step.note}</p></div>{index<3&&<i>→</i>}</article>)}
    </section>

    <section className="case-command-tools">
      <button className="case-command-dossier" onClick={() => setShowDossier(true)}><span>▤</span><div><strong>案卷材料</strong><small>背景、时间线、证据目录</small></div><i>按需查看 →</i></button>
      <div className="case-command-switch"><span>案例范围</span><strong>由当前教学实例锁定</strong><small>{cases.length > 1 ? `另有 ${cases.length - 1} 个案例可在历史与迁移任务中查看` : "教师切换后会自动同步新任务"}</small></div>
    </section>

    {showDossier && <div className="case-dossier-overlay" role="dialog" aria-modal="true" aria-label="案例材料" onClick={event => { if (event.target === event.currentTarget) setShowDossier(false); }}>
      <article className="case-dossier-sheet">
        <header><div><span className="section-kicker">CASE DOSSIER · 按需查阅</span><h2>{caseInfo.disputeTitle}</h2><p>{caseInfo.background}</p></div><button onClick={() => setShowDossier(false)} aria-label="关闭案例材料">×</button></header>
        <div className="case-dossier-facts"><span><small>合同类型</small><strong>{caseInfo.contract}</strong></span><span><small>合同总价</small><strong>{caseInfo.contractAmount}</strong></span><span><small>争议金额</small><strong>{caseInfo.claimAmount}</strong></span></div>
        <details open><summary>任务要求 <small>{caseInfo.tasks.length} 项</small></summary><ol>{caseInfo.tasks.map((task, index) => <li key={task}><b>{index + 1}</b>{task}</li>)}</ol></details>
        <details><summary>事件时间线 <small>{caseInfo.events.length} 个节点</small></summary><div className="case-dossier-timeline">{caseInfo.events.map(event => <p key={`${event.date}-${event.title}`}><b>{event.date}</b><span><strong>{event.title}</strong><small>{event.detail}</small></span></p>)}</div></details>
        <details><summary>证据目录 <small>{caseInfo.evidence.length} 份材料</small></summary><div className="case-dossier-evidence">{caseInfo.evidence.map(item => <p key={item.code}><b>{item.code}</b><span><strong>{item.name}</strong><small>{item.purpose}</small></span><i>{item.status}</i></p>)}</div></details>
        <footer><button className="secondary-button" onClick={() => setShowDossier(false)}>关闭材料</button><button className="primary-button" onClick={() => go("awakening")}>进入任务接单</button></footer>
      </article>
    </div>}

  </div>;
}
