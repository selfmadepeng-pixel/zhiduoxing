"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { teacherFetch } from "../teacher-context";
import type { BankQuestion, DiagnosticLevel } from "../types";

type PackageStep = { id: string; label: string; complete: boolean; detail: string; blocker: string };
type PackageReadiness = { ready: boolean; scheduleReady: boolean; steps: PackageStep[]; blockers: string[] };
type BuilderRun = {
  id: number; status: string; caseId: number; caseVersionId: number; caseCode: string;
  projectName: string; disputeTitle: string; plannedStartAt: string | null; deadlineAt: string | null;
  packageReadiness: PackageReadiness | null;
};
type Briefing = {
  id: number; caseVersionId: number; script: string; voiceId: string; speechRate: number;
  status: "draft" | "generating" | "ready" | "approved" | "failed" | "stale";
  deliveryMode: "audio" | "text" | null; versionNo: number; audioUrl: string; lastError: string;
};
type RoutingPackage = { id: number; title: string; level: DiagnosticLevel; durationMinutes: number };
type RoutingChoice = { packageId: number; required: boolean };

const steps = [
  { id: "case", index: "01", label: "选择案例", hint: "确认本轮案例与时间" },
  { id: "briefing", index: "02", label: "任务说明", hint: "音频或文字预告" },
  { id: "diagnosis", index: "03", label: "课前诊断", hint: "选择 3—5 题" },
  { id: "resources", index: "04", label: "分层支持", hint: "配置三档资源" },
  { id: "tasks", index: "05", label: "任务路线", hint: "确认固定四关" },
  { id: "postclass", index: "06", label: "课后检测", hint: "选择 3—10 题" },
  { id: "review", index: "07", label: "检查发布", hint: "检查并一次发布" },
] as const;

const fixedTasks = [
  ["01", "识别事实", "从项目资料中提取争议事实、主体和时间节点。"],
  ["02", "匹配规则", "把合同条款、计价规则与争议事实逐项对应。"],
  ["03", "组织证据", "建立事实、规则、证据和结论之间的证据链。"],
  ["04", "形成意见", "按岗位量规完成审查结论与专业建议。"],
] as const;

const routingLevels: Array<{ level: DiagnosticLevel; title: string; hint: string }> = [
  { level: "foundation", title: "基础补强", hint: "概念与事实识别需要先补齐" },
  { level: "growth", title: "巩固提升", hint: "通过案例操作强化应用" },
  { level: "advanced", title: "迁移挑战", hint: "进入条件变化与反方检验" },
];

async function request(path: string, options: RequestInit = {}) {
  const token = window.sessionStorage.getItem("qisi_session");
  const response = await teacherFetch(path, {
    ...options,
    headers: { Authorization: `Bearer ${token || ""}`, "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "教学包操作失败");
  return data;
}

function QuestionComposer({ usage, run, editable, notify, onSaved }: {
  usage: "diagnosis" | "postclass"; run: BuilderRun; editable: boolean;
  notify: (text: string) => void; onSaved: () => Promise<void>;
}) {
  const [questions, setQuestions] = useState<BankQuestion[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [teachingKnowledgePoints, setTeachingKnowledgePoints] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState<"all" | "current" | "same_knowledge" | "common">(usage === "diagnosis" ? "common" : "current");
  const [busy, setBusy] = useState(false);
  const isDiagnosis = usage === "diagnosis";
  const max = isDiagnosis ? 5 : 10;
  const recommended = isDiagnosis ? 3 : 5;
  useEffect(() => { void request("/api/teacher/questions").then(data => {
    const teachingPoints = new Set<string>(data.teachingKnowledgePoints || []);
    const eligible = (data.questions || []).filter((question: BankQuestion) => question.status === "approved"
      && (!isDiagnosis || ["judgment", "single_choice"].includes(question.presentationType))
      && (isDiagnosis ? question.caseId === null : question.caseId === run.caseId || question.caseId === null));
    const configured = data.configuredQuestionIds?.[usage] || [];
    setQuestions(eligible);
    setTeachingKnowledgePoints([...teachingPoints]);
    setSelected(configured.filter((id: number) => eligible.some((question: BankQuestion) => question.id === id)));
  }).catch(error => notify(error instanceof Error ? error.message : "题目加载失败")); }, [isDiagnosis, notify, run.caseId, usage]);
  const currentPoints = useMemo(() => new Set(teachingKnowledgePoints), [teachingKnowledgePoints]);
  const sourceOf = useCallback((question: BankQuestion) => question.caseId === run.caseId ? "current" : question.caseId === null ? "common" : currentPoints.has(question.knowledgePoint) && question.questionKind === "concept" ? "same_knowledge" : "unavailable", [currentPoints, run.caseId]);
  const sourceLabels = { current: "当前案例", same_knowledge: "同知识点", common: "通用题", unavailable: "不可用" } as const;
  const counts = useMemo(() => questions.reduce((result, question) => {
    const source = sourceOf(question);
    if (source !== "unavailable") result[source] += 1;
    return result;
  }, { current: 0, same_knowledge: 0, common: 0 }), [questions, sourceOf]);
  const visible = useMemo(() => questions.filter(question => {
    const keyword = search.trim().toLowerCase();
    const source = sourceOf(question);
    return (sourceFilter === "all" || source === sourceFilter)
      && (!keyword || question.stem.toLowerCase().includes(keyword) || question.knowledgePoint.toLowerCase().includes(keyword));
  }), [questions, search, sourceFilter, sourceOf]);
  const selectedQuestions = selected.map(id => questions.find(question => question.id === id)).filter((question): question is BankQuestion => Boolean(question));
  const selectedStructure = useMemo(() => ({
    concepts: selectedQuestions.filter(question => question.questionKind === "concept").length,
    transfers: selectedQuestions.filter(question => question.questionKind === "transfer").length,
    knowledgePoints: new Set(selectedQuestions.map(question => question.knowledgePoint)).size,
  }), [selectedQuestions]);
  const toggle = (id: number) => setSelected(current => current.includes(id)
    ? current.filter(item => item !== id)
    : current.length >= max ? (notify(`最多选择 ${max} 题`), current) : [...current, id]);
  const smartFill = () => {
    const target = Math.min(recommended, max);
    const candidates = [...questions].sort((left, right) => {
      const rank = { current: 0, common: 1, same_knowledge: 2, unavailable: 3 };
      return rank[sourceOf(left)] - rank[sourceOf(right)] || Number(left.questionUsage !== usage) - Number(right.questionUsage !== usage);
    });
    setSelected(current => {
      const next = [...current];
      if (!isDiagnosis) {
        for (const kind of ["concept", "transfer"] as const) {
          const match = candidates.find(question => question.questionKind === kind && !next.includes(question.id));
          if (match && !next.some(id => questions.find(question => question.id === id)?.questionKind === kind)) next.push(match.id);
        }
      }
      for (const question of candidates) {
        if (next.length >= target) break;
        if (!next.includes(question.id)) next.push(question.id);
      }
      if (next.length === current.length) notify(next.length >= target ? `已达到建议的 ${target} 题` : "可用题目不足，请先到题库补题");
      return next;
    });
  };
  const moveSelected = (id: number, offset: -1 | 1) => setSelected(current => {
    const index = current.indexOf(id);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= current.length) return current;
    const next = [...current];
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  });
  const save = async () => {
    if (selected.length < 3) return notify("请至少选择 3 道题");
    setBusy(true);
    try {
      const data = await request(isDiagnosis ? "/api/teacher/diagnostics/publish" : "/api/teacher/postclass/publish", {
        method: "POST",
        body: JSON.stringify({
          title: `${run.disputeTitle} · ${isDiagnosis ? "课前诊断" : "课后检测"}`,
          questionIds: selected,
        }),
      });
      notify(data.message); await onSaved();
    } catch (error) { notify(error instanceof Error ? error.message : "组卷保存失败"); }
    finally { setBusy(false); }
  };
  const filterButtons: Array<["all" | "current" | "same_knowledge" | "common", string, number]> = isDiagnosis
    ? [["common", "通用题", counts.common], ["all", "全部可用", questions.length]]
    : [["current", "当前案例", counts.current], ["common", "通用题", counts.common], ["all", "全部可用", questions.length]];
  return <section className="tp-step-panel tp-question-composer">
    <header><div><span className="section-kicker">{isDiagnosis ? "PRE-CLASS CHECK" : "AFTER-CLASS CHECK"}</span><h2>{isDiagnosis ? "用少量题目判断学生从哪里开始" : "用同一案例检验学生是否真正迁移"}</h2><p>{isDiagnosis ? "只保留判断题和单选题，控制在 3—5 题。" : "课后检测提前装入教学包，教师成果审核发布后才向该学生开放。"}</p></div><strong>已选 {selected.length}/{max}</strong></header>
    {!editable && <div className="tp-frozen-note">教学包已提交检查，当前内容只读。</div>}
    <div className="tp-question-toolbar">
      <nav aria-label="题目来源筛选">{filterButtons.map(([id, label, count]) => <button type="button" key={id} className={sourceFilter === id ? "active" : ""} onClick={() => setSourceFilter(id)}>{label}<b>{count}</b></button>)}</nav>
      <label><span>搜索</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder="题干或知识点" /></label>
      {editable && <button type="button" className="tp-smart-fill" onClick={smartFill}>✦ 自动选题到 {recommended} 题</button>}
    </div>
    {!isDiagnosis && <div className="tp-paper-structure"><span className={selectedStructure.concepts ? "ready" : ""}><i>{selectedStructure.concepts ? "✓" : "○"}</i><b>概念锚点</b><small>{selectedStructure.concepts} 题</small></span><span className={selectedStructure.transfers ? "ready" : ""}><i>{selectedStructure.transfers ? "✓" : "○"}</i><b>情境迁移</b><small>{selectedStructure.transfers} 题</small></span><span className={selectedStructure.knowledgePoints >= 2 ? "ready" : ""}><i>{selectedStructure.knowledgePoints >= 2 ? "✓" : "○"}</i><b>知识点覆盖</b><small>{selectedStructure.knowledgePoints} 个</small></span><p>建议至少包含 1 道概念题、1 道迁移题，并覆盖 2 个知识点。</p></div>}
    <div className="tp-question-workspace">
      <section className="tp-question-candidates"><header><div><b>候选题</b><span>{isDiagnosis ? "使用通用题判断学生基础，不绑定具体案例。" : "以本案例题为主，题量不足时补充通用题。"}</span></div><strong>{visible.length} 题</strong></header><div className="tp-question-list">{visible.map(question => { const source = sourceOf(question); return <button type="button" disabled={!editable} key={question.id} className={selected.includes(question.id) ? "selected" : ""} onClick={() => toggle(question.id)}><i>{selected.includes(question.id) ? "✓" : "+"}</i><span><b>{question.knowledgePoint}<em>{sourceLabels[source]}</em></b><small>{question.presentationTypeLabel} · {question.difficultyLabel} · {question.questionKindLabel}</small><p>{question.stem}</p></span></button>; })}</div>{!visible.length && <div className="tp-empty">此来源暂无可用题目，可切换来源或前往题库补题。</div>}</section>
      <aside className="tp-selected-basket"><header><div><b>本卷题目</b><span>按此顺序发给学生</span></div><strong>{selected.length}/{max}</strong></header>{selectedQuestions.length ? <ol>{selectedQuestions.map((question, index) => <li key={question.id}><i>{String(index + 1).padStart(2, "0")}</i><div><b>{question.knowledgePoint}<em>{sourceLabels[sourceOf(question)]}</em></b><p>{question.stem}</p></div>{editable && <span><button type="button" disabled={index === 0} onClick={() => moveSelected(question.id, -1)} aria-label="上移">↑</button><button type="button" disabled={index === selectedQuestions.length - 1} onClick={() => moveSelected(question.id, 1)} aria-label="下移">↓</button><button type="button" onClick={() => toggle(question.id)} aria-label="移除">×</button></span>}</li>)}</ol> : <div className="tp-basket-empty"><i>＋</i><b>尚未选题</b><span>从左侧选择，或使用自动选题。</span></div>}<footer><span>{selected.length < 3 ? `还需 ${3 - selected.length} 题才能保存` : `题量已满足，可继续调整顺序`}</span></footer></aside>
    </div>
    <footer><span>{run.packageReadiness?.steps.find(step => step.id === usage)?.detail || "尚未配置"}</span>{editable && <button className="primary-button" disabled={busy || selected.length < 3} onClick={() => void save()}>{busy ? "保存中…" : `保存${isDiagnosis ? "课前诊断" : "课后检测"}`}</button>}</footer>
  </section>;
}

function ResourceComposer({ run, selectedClass, editable, notify, onSaved }: {
  run: BuilderRun; selectedClass: string; editable: boolean; notify: (text: string) => void; onSaved: () => Promise<void>;
}) {
  const [packages, setPackages] = useState<RoutingPackage[]>([]);
  const [choices, setChoices] = useState<Record<DiagnosticLevel, RoutingChoice>>({ foundation: { packageId: 0, required: true }, growth: { packageId: 0, required: true }, advanced: { packageId: 0, required: true } });
  const [busy, setBusy] = useState(false);
  useEffect(() => { void request(`/api/teacher/resource-rules?class=${encodeURIComponent(selectedClass)}`).then(data => {
    const available = data.packages || [];
    setPackages(available);
    setChoices(Object.fromEntries(routingLevels.map(({ level }) => {
      const prior = (data.rules || []).find((rule: { level: DiagnosticLevel }) => rule.level === level);
      const fallback = available.find((item: RoutingPackage) => item.level === level);
      return [level, { packageId: prior?.packageId || fallback?.id || 0, required: prior?.required ?? true }];
    })) as Record<DiagnosticLevel, RoutingChoice>);
  }).catch(error => notify(error instanceof Error ? error.message : "资源规则加载失败")); }, [notify, run.id, selectedClass]);
  const save = async () => {
    if (routingLevels.some(item => !choices[item.level].packageId)) return notify("请为三档学生各选择一个资源包");
    setBusy(true);
    try {
      const data = await request(`/api/teacher/resource-rules?class=${encodeURIComponent(selectedClass)}`, { method: "POST", body: JSON.stringify({ rules: routingLevels.map(({ level }) => ({ level, ...choices[level] })) }) });
      notify(data.message); await onSaved();
    } catch (error) { notify(error instanceof Error ? error.message : "资源规则保存失败"); }
    finally { setBusy(false); }
  };
  return <section className="tp-step-panel">
    <header><div><span className="section-kicker">LEARNING SUPPORT · 补充资源</span><h2>先配齐三档，诊断后自动分流</h2><p>学生不能自行选择层级；系统按课前诊断结果只推送对应的一档。</p></div><strong>{run.packageReadiness?.steps.find(step => step.id === "resources")?.detail}</strong></header>
    <div className="tp-resource-grid">{routingLevels.map(({ level, title, hint }, index) => <article key={level}><i>0{index + 1}</i><div><b>{title}</b><p>{hint}</p></div><label><span>学习资源包</span><select disabled={!editable} value={choices[level].packageId} onChange={event => setChoices(current => ({ ...current, [level]: { ...current[level], packageId: Number(event.target.value) } }))}><option value={0}>请选择</option>{packages.filter(item => item.level === level).map(item => <option key={item.id} value={item.id}>{item.title} · {item.durationMinutes} 分钟</option>)}</select></label></article>)}</div>
    <footer><span>三档资源都必须包含可学习内容。</span>{editable && <button className="primary-button" disabled={busy} onClick={() => void save()}>{busy ? "保存中…" : "保存三档资源"}</button>}</footer>
  </section>;
}

export function TeachingPackageBuilder({ run, selectedClass, notify, onChanged, onTransition, transitionBusy }: {
  run: BuilderRun; selectedClass: string; notify: (text: string) => void; onChanged: () => Promise<void>;
  onTransition: (action: "publish_package" | "publish") => Promise<void>; transitionBusy: string;
}) {
  const editable = run.status === "draft";
  const [activeStep, setActiveStep] = useState<(typeof steps)[number]["id"]>("case");
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [briefingForm, setBriefingForm] = useState({ script: "", voiceId: "zh_female_xiaohe_uranus_bigtts", speechRate: 0 });
  const [briefingBusy, setBriefingBusy] = useState("");
  const readinessById = new Map((run.packageReadiness?.steps || []).map(step => [step.id, step]));
  useEffect(() => { void request(`/api/teacher/teaching-runs/${run.id}/briefing`).then(data => {
    setBriefing(data.briefing);
    setBriefingForm({ script: data.briefing.script, voiceId: data.briefing.voiceId, speechRate: data.briefing.speechRate });
  }).catch(error => notify(error instanceof Error ? error.message : "任务预告加载失败")); }, [notify, run.id]);
  const briefingAction = async (action: "save" | "generate" | "approve" | "text") => {
    setBriefingBusy(action);
    try {
      let data;
      if (action === "approve") data = await request(`/api/teacher/teaching-runs/${run.id}/briefing/approve`, { method: "POST" });
      else if (action === "text") {
        await request(`/api/teacher/teaching-runs/${run.id}/briefing`, { method: "POST", body: JSON.stringify(briefingForm) });
        data = await request(`/api/teacher/teaching-runs/${run.id}/briefing/approve-text`, { method: "POST" });
      } else {
        data = await request(`/api/teacher/teaching-runs/${run.id}/briefing`, { method: "POST", body: JSON.stringify(briefingForm) });
        if (action === "generate") data = await request(`/api/teacher/teaching-runs/${run.id}/briefing/generate`, { method: "POST" });
      }
      setBriefing(data.briefing); setBriefingForm(current => ({ ...current, script: data.briefing.script, voiceId: data.briefing.voiceId, speechRate: data.briefing.speechRate }));
      notify(data.message); await onChanged();
    } catch (error) { notify(error instanceof Error ? error.message : "任务预告操作失败"); }
    finally { setBriefingBusy(""); }
  };
  return <section className="tp-builder">
    <header className="tp-builder-heading"><div><span className="section-kicker">COMPLETE TEACHING PACKAGE · 完整教学包</span><h2>围绕一个案例，按顺序准备并一次发布</h2><p>前六步是内容准备，第七步统一检查；学生收到的是同一个案例、同一条任务路线。</p></div><strong>{run.packageReadiness?.ready ? "整包已就绪" : `还差 ${run.packageReadiness?.blockers.length || 0} 项`}</strong></header>
    <div className="tp-builder-body">
    <nav className="tp-step-nav" aria-label="教学包七步流程">{steps.map(step => { const state = readinessById.get(step.id); const complete = step.id === "review" ? Boolean(run.packageReadiness?.ready) : Boolean(state?.complete); return <button type="button" key={step.id} className={`${activeStep === step.id ? "active" : ""} ${complete ? "complete" : ""}`} aria-current={activeStep === step.id ? "step" : undefined} onClick={() => setActiveStep(step.id)}><i>{complete ? "✓" : step.index}</i><span><b>{step.label}</b><small>{state?.detail || step.hint}</small></span></button>; })}</nav>
    <div className="tp-step-content">
    {activeStep === "case" && <section className="tp-step-panel tp-case-panel"><header><div><span className="section-kicker">CASE · 选择案例</span><h2>{run.disputeTitle}</h2><p>{run.projectName}</p></div><strong>案例版本已锁定</strong></header><div className="tp-case-facts"><span>主案例<strong>已冻结到本轮实例</strong></span><span>开放时间<strong>{run.plannedStartAt ? new Date(run.plannedStartAt).toLocaleString("zh-CN") : "未设置"}</strong></span><span>截止时间<strong>{run.deadlineAt ? new Date(run.deadlineAt).toLocaleString("zh-CN") : "未设置"}</strong></span></div><footer><span>案例库后续修改不会影响本轮学生。</span><button className="primary-button" onClick={() => setActiveStep("briefing")}>下一步：任务说明 →</button></footer></section>}
    {activeStep === "briefing" && <section className="tp-step-panel tp-briefing-panel"><header><div><span className="section-kicker">MISSION BRIEFING · 任务说明</span><h2>先确定任务文案，再选择音频或文字</h2><p>音频服务不可用时可直接发布同版本文字，整包流程不会被阻塞。</p></div><strong>{briefing?.status === "approved" ? briefing.deliveryMode === "text" ? "文字已确认" : "音频已确认" : "待确认"}</strong></header>{!briefing ? <div className="tp-empty">正在读取任务说明…</div> : <><div className="tp-briefing-grid"><label><span>任务说明文案</span><textarea disabled={!editable || Boolean(briefingBusy)} maxLength={500} value={briefingForm.script} onChange={event => setBriefingForm({ ...briefingForm, script: event.target.value })}/><small>{briefingForm.script.length}/500 字</small></label><aside><label><span>音色</span><select disabled={!editable || Boolean(briefingBusy)} value={briefingForm.voiceId} onChange={event => setBriefingForm({ ...briefingForm, voiceId: event.target.value })}><option value="zh_female_xiaohe_uranus_bigtts">温和女声 · 小何</option><option value="zh_female_vv_uranus_bigtts">中英女声 · Vivi</option><option value="zh_male_m191_uranus_bigtts">沉稳男声 · 云舟</option><option value="zh_male_taocheng_uranus_bigtts">明朗男声 · 小天</option></select></label><label><span>语速</span><select disabled={!editable || Boolean(briefingBusy)} value={briefingForm.speechRate} onChange={event => setBriefingForm({ ...briefingForm, speechRate: Number(event.target.value) })}><option value={-1}>稍慢</option><option value={0}>标准</option><option value={1}>稍快</option></select></label>{briefing.audioUrl ? <audio controls src={briefing.audioUrl}/> : <div className="tp-audio-empty">尚无音频，可使用文字说明</div>}{briefing.lastError && <p>{briefing.lastError}</p>}</aside></div><footer><span>确认后，文案会和案例版本一起进入教学包。</span>{editable && <div><button disabled={Boolean(briefingBusy)} onClick={() => void briefingAction("save")}>保存文案</button><button disabled={Boolean(briefingBusy)} onClick={() => void briefingAction("text")}>确认使用文字</button><button className="primary-button" disabled={Boolean(briefingBusy)} onClick={() => void briefingAction("generate")}>生成音频</button>{briefing.status === "ready" && <button className="primary-button" disabled={Boolean(briefingBusy)} onClick={() => void briefingAction("approve")}>试听无误，确认音频</button>}</div>}</footer></>}</section>}
    {activeStep === "diagnosis" && <QuestionComposer usage="diagnosis" run={run} editable={editable} notify={notify} onSaved={onChanged} />}
    {activeStep === "resources" && <ResourceComposer run={run} selectedClass={selectedClass} editable={editable} notify={notify} onSaved={onChanged} />}
    {activeStep === "tasks" && <section className="tp-step-panel"><header><div><span className="section-kicker">FIXED MISSION ROUTE · 固定四关</span><h2>学生沿同一条专业任务路线完成成果</h2><p>四关由课程模板锁定，教师在本轮只核对，不调整顺序。</p></div><strong>路线已锁定</strong></header><div className="tp-task-route">{fixedTasks.map(([index, title, hint]) => <article key={index}><i>{index}</i><div><b>{title}</b><p>{hint}</p></div><span>固定</span></article>)}</div><footer><span>评价量规与四关成果使用同一个任务工单版本。</span><button className="primary-button" onClick={() => setActiveStep("postclass")}>下一步：课后检测 →</button></footer></section>}
    {activeStep === "postclass" && <QuestionComposer usage="postclass" run={run} editable={editable} notify={notify} onSaved={onChanged} />}
    {activeStep === "review" && <section className="tp-step-panel tp-review-panel"><header><div><span className="section-kicker">PACKAGE REVIEW · 发布检查</span><h2>一次确认，发布完整案例学习任务</h2><p>发布后全班学生同时获得课前诊断、分层支持、固定四关和待解锁的课后检测。</p></div><strong>{run.packageReadiness?.ready ? "可以发布" : "仍有缺项"}</strong></header><div className="tp-review-list">{steps.slice(0, 6).map(step => { const state = readinessById.get(step.id); return <article key={step.id} className={state?.complete ? "complete" : "blocked"}><i>{state?.complete ? "✓" : "!"}</i><span><b>{step.label}</b><small>{state?.detail || step.hint}</small></span></article>; })}</div>{!run.packageReadiness?.ready && <div className="tp-blocker-box"><b>发布前还需完成</b><p>{run.packageReadiness?.blockers.join("；") || "正在计算教学包完整性"}</p></div>}<footer><span>{run.status === "draft" ? "确认后教学包将冻结，并立即分配给本班学生。" : "旧版待确认教学包可在此继续发布。"}</span>{run.status === "draft" && <button className="primary-button" disabled={!run.packageReadiness?.ready || Boolean(transitionBusy)} onClick={() => void onTransition("publish_package")}>{transitionBusy ? "发布中…" : "确认并发布教学包 →"}</button>}{run.status === "pending_review" && <button className="primary-button" disabled={!run.packageReadiness?.ready || Boolean(transitionBusy)} onClick={() => void onTransition("publish")}>{transitionBusy ? "发布中…" : "确认并发布给学生 →"}</button>}</footer></section>}
    </div>
    </div>
  </section>;
}
