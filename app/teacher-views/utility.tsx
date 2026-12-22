"use client";

import { TeacherDataState } from "../components/common";
import { useTeacherWorkspace } from "../hooks";
import type { DiagnosticLevel, TeacherView } from "../types";

export function TeacherUtility({ view, notify }: { view: TeacherView; notify: (text: string) => void }) {
  const titles = { alerts: ["学情干预", "基于过程预警与动态分层，为不同起点的学生配置不同支架。"] } as const;
  const [title, subtitle] = titles[view as keyof typeof titles];
  const workspace = useTeacherWorkspace(notify);
  if (workspace.loading || workspace.error || !workspace.data) return <TeacherDataState loading={workspace.loading} error={workspace.error} retry={workspace.refresh} />;
  const { businessCase, levelGroups, alerts } = workspace.data;
  const groupObjectives: Record<DiagnosticLevel, string> = {
    foundation: "先区分事实、立场与合同约定，完成 E01 条款定位。",
    growth: "完成事实—条款—条件—结论四段证据链。",
    advanced: "站在承包人立场提出反证，并设计协商底线。",
  };
  return (
    <div className="page-stack teacher-utility-page">
      <div className="page-title"><div><span className="section-kicker">TEACHER TOOLKIT · {businessCase?.code || "UNIT-04"}</span><h1>{title}</h1><p>{subtitle}</p></div><button className="secondary-button" onClick={workspace.refresh}>刷新数据库数据</button></div>
      {businessCase && <section className="utility-case-context"><span>共同业务目标</span><strong>提交《{businessCase.deliverableName}》</strong><small>{businessCase.projectName} / 共同证据：{businessCase.evidence.map(item => item.code).join("—")} / 分层差异只体现在支架深度</small></section>}

      <section className="utility-block-title"><h2>过程预警</h2><p>把卡在哪份证据、哪段推理说清楚，及时介入给支架。</p></section>
      <section className="teacher-alert-center">
        {alerts.map(alert => <article className={alert.severity} key={alert.id}><div className="alert-person"><span>{alert.studentName.slice(-1)}</span><div><strong>{alert.studentName}</strong><small>{alert.studentNo} · 已停留 {alert.minutesOpen} 分钟</small></div></div><div className="alert-copy"><b>{alert.evidenceCode || "过程预警"} · {alert.stageName}</b><p>{alert.message}</p><small>{alert.detail}</small></div><button disabled={workspace.mutating === `alert-${alert.id}`} onClick={() => void workspace.handleAlert(alert.id, `教师已查看${alert.evidenceCode || "当前任务"}过程预警`)}>{workspace.mutating === `alert-${alert.id}` ? "处理中…" : "标记已查看"}</button></article>)}
        {!alerts.length && <div className="empty-state panel"><b>✓</b><span>当前没有未读预警</span><small>课堂总览将继续监测任务进度与成果提交状态。</small></div>}
      </section>

      <section className="utility-block-title"><h2>动态分层</h2><p>围绕同一审查成果，为不同起点配置不同支架。</p></section>
      <section className="utility-grid level-editor">{levelGroups.map((group, index) => <article key={group.level} className={`level-group-card level-group-${group.level}`}>
        <header className="level-group-header">
          <div className={`group-mark g${index + 1}`}>{index + 1}</div>
          <div><span>{group.label}</span><strong>{group.students.length} 名学生</strong></div>
        </header>
        <p className="level-group-objective">{groupObjectives[group.level]}</p>
        <div className="student-level-list">
          {group.students.map(student => <div className="student-level-row" key={student.id}>
            <i aria-hidden="true">{student.name.slice(-1)}</i>
            <span><b>{student.name}</b><small>{student.currentStage}</small></span>
            <div><strong>{student.progress}%</strong><span><i style={{ width: `${student.progress}%` }} /></span></div>
          </div>)}
          {!group.students.length && <div className="student-level-empty"><i aria-hidden="true">○</i><strong>当前没有学生</strong><span>学生达到本层条件后会自动出现在这里。</span></div>}
        </div>
      </article>)}</section>

    </div>
  );
}
