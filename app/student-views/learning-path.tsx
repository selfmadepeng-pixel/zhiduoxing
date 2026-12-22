"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { MascotAvatar, TeacherDataState } from "../components/common";
import { useSessionContext, useStudentBusinessCase, useStudentWorkOrder } from "../hooks";
import { studentLearningStageLabel } from "../student-stage-labels";
import type { View, WorkOrderEventAnswer } from "../types";

const gates = [
  { id: "responsibility", number: "01", title: "责任与程序", subtitle: "先判断能不能索赔", evidence: "责任与程序研判表", minutes: 25 },
  { id: "calculation", number: "02", title: "工期与费用", subtitle: "再算清可以索赔多少", evidence: "工期费用计算表", minutes: 35 },
  { id: "deliverable", number: "03", title: "成果形成", subtitle: "把前序证据装配成成果", evidence: "申请书草稿与证据目录", minutes: 30 },
  { id: "final_check", number: "04", title: "核对与提交", subtitle: "检查一致性后正式提交", evidence: "核对记录与最终成果", minutes: 10 },
] as const;

const revisionSectionLabels: Record<string, string> = Object.fromEntries(gates.map(gate => [gate.id, gate.title]));

const responsibilityLabels: Record<string, string> = {
  owner: "业主或监理责任",
  contractor: "承包人责任",
  third_party: "第三方或客观风险",
  shared: "共同责任",
};

const noticeLabels: Record<string, string> = {
  on_time: "已在时限内通知",
  late: "通知可能逾期",
  not_required: "本项无需单独通知",
};

function startingGate(grading: NonNullable<ReturnType<typeof useStudentWorkOrder>["data"]>["grading"], status: string) {
  if (status === "submitted" || status === "reviewed" || grading.claimComplete) return 3;
  if (grading.eventsComplete) return 2;
  if (grading.responsibilityComplete) return 1;
  return 0;
}

export function LearningPath({ notify, go }: { notify: (text: string) => void; go: (view: View) => void }) {
  const workspace = useStudentWorkOrder(notify);
  if (workspace.loading) return <TeacherDataState loading error="" retry={workspace.refresh} />;
  if (workspace.error === "CASE_WORK_ORDER_NOT_FOUND") return <div className="page-stack"><div className="case-unreleased-state"><span className="section-kicker">CURRENT RUN · 当前教学实例</span><h2>当前任务尚未发布</h2><p>教师发布后，四关任务路线会自动出现。</p></div></div>;
  if (workspace.error || !workspace.data) return <TeacherDataState loading={false} error={workspace.error || "任务路线加载失败"} retry={workspace.refresh} />;
  return <LearningPathWorkspace workspace={workspace} notify={notify} go={go} />;
}

function LearningPathWorkspace({ workspace, notify, go }: {
  workspace: ReturnType<typeof useStudentWorkOrder>;
  notify: (text: string) => void;
  go: (view: View) => void;
}) {
  const data = workspace.data!;
  const { workOrder, submission, grading } = data;
  const { ctx } = useSessionContext();
  const { caseInfo } = useStudentBusinessCase();
  const revision = submission.revision;
  const revisionGateIndexes = revision?.requiredSections.map(section => gates.findIndex(gate => gate.id === section)).filter(index => index >= 0) || [];
  const firstRevisionGate = revisionGateIndexes.length ? Math.min(...revisionGateIndexes) : -1;
  const initialGate = firstRevisionGate >= 0 ? firstRevisionGate : startingGate(grading, submission.status);
  const [activeGate, setActiveGate] = useState(initialGate);
  const [selectedGate, setSelectedGate] = useState(initialGate);
  const [pageMode, setPageMode] = useState<"map" | "workbench">(() => typeof window !== "undefined" && window.location.pathname.endsWith("/workbench") ? "workbench" : "map");
  const [eventAnalysis, setEventAnalysis] = useState<WorkOrderEventAnswer[]>(submission.eventAnalysis || []);
  const [claimForm, setClaimForm] = useState<Record<string, string>>(submission.claimForm || {});
  const [challenge, setChallenge] = useState<{ gate: number; stage: "asking" | "awaiting" | "reviewing" | "done"; question: string; reply: string; verdict: string } | null>(null);
  const [adversary, setAdversary] = useState<{ stage: "attacking" | "defending" | "assessing" | "done"; attack: string; defense: string; verdict: string; passed: boolean } | null>(null);

  useEffect(() => {
    const syncMode = () => setPageMode(window.location.pathname.endsWith("/workbench") ? "workbench" : "map");
    window.addEventListener("popstate", syncMode);
    return () => window.removeEventListener("popstate", syncMode);
  }, []);

  const lockedSubmission = submission.status === "submitted" || submission.status === "reviewed";
  const gateNeedsRevision = (index: number) => Boolean(revision?.requiredSections.includes(gates[index].id));
  const gateRevisionCompleted = (index: number) => Boolean(revision?.completedSections.includes(gates[index].id));
  const readOnly = lockedSubmission || Boolean(revision && !gateNeedsRevision(activeGate));
  const answers = useMemo(() => new Map(eventAnalysis.map(item => [item.id, item])), [eventAnalysis]);
  const evidenceOptions = caseInfo.evidence.length ? caseInfo.evidence : [
    { code: "E01", name: "合同文件" },
    { code: "E02", name: "现场记录" },
    { code: "E03", name: "通知与往来函件" },
  ];
  const updateEvent = (id: string, patch: Partial<WorkOrderEventAnswer>) => setEventAnalysis(current => {
    const existing = current.find(item => item.id === id) || { id, claimable: false, claimabilityChosen: false, days: 0, cost: 0, reason: "" };
    const next = { ...existing, ...patch };
    next.reason = [responsibilityLabels[next.responsibility || ""], noticeLabels[next.noticeStatus || ""], next.evidenceId ? `证据 ${next.evidenceId}` : ""].filter(Boolean).join("；");
    return [...current.filter(item => item.id !== id), next];
  });

  const responsibilityComplete = workOrder.eventTasks.length > 0 && workOrder.eventTasks.every(task => {
    const answer = answers.get(task.id);
    const claimabilityChosen = answer?.claimabilityChosen === true || Boolean(answer?.reason && typeof answer.claimable === "boolean");
    return claimabilityChosen && Boolean(answer?.responsibility) && Boolean(answer?.noticeStatus) && Boolean(answer?.evidenceId);
  });
  const calculationComplete = responsibilityComplete && workOrder.eventTasks.every(task => {
    const answer = answers.get(task.id);
    if (!answer?.claimable) return true;
    return typeof answer.criticalImpact === "boolean" && (Number(answer.days || 0) > 0 || Number(answer.cost || 0) > 0);
  });
  const claimableAnswers = eventAnalysis.filter(item => item.claimable);
  const studentDays = claimableAnswers.reduce((sum, item) => sum + Number(item.days || 0), 0);
  const studentCost = claimableAnswers.reduce((sum, item) => sum + Number(item.cost || 0), 0);
  const selectedEvidence = [...new Set(eventAnalysis.map(item => item.evidenceId).filter(Boolean))] as string[];
  const assembledFields = {
    eventOverview: workOrder.eventTasks.map(task => `${task.title}：${task.fact}`).join("；"),
    timeCalculation: claimableAnswers.length ? claimableAnswers.map(item => `${workOrder.eventTasks.find(task => task.id === item.id)?.title || item.id}净工期 ${Number(item.days || 0)} 天`).join("；") + `；合计 ${studentDays} 天` : "本轮研判暂无可索赔工期。",
    costCalculation: claimableAnswers.length ? claimableAnswers.map(item => `${workOrder.eventTasks.find(task => task.id === item.id)?.title || item.id}费用 ${Number(item.cost || 0)} 元`).join("；") + `；合计 ${studentCost} 元` : "本轮研判暂无可索赔费用。",
  };
  const editableFields = [
    ["claimBasis", "索赔依据", "用简洁语言说明合同依据与适用条件。"],
    ["evidenceList", "证据目录说明", "说明关键证据如何支持事实与计算。"],
    ["claimRequest", "正式请求", "明确请求确认的工期、费用或其他处理。"],
    ["professionalNote", "专业责任说明（选填）", "说明诚信申报、公平分担或证据边界。"],
  ] as const;
  const assembledClaimForm: Record<string, string> = {
    ...claimForm,
    ...assembledFields,
    evidenceList: claimForm.evidenceList || selectedEvidence.join("、"),
  };
  const claimComplete = ["claimBasis", "evidenceList", "claimRequest"].every(key => String(assembledClaimForm[key] || "").trim()) && calculationComplete;
  const typedCharacters = editableFields.reduce((sum, [key]) => sum + String(claimForm[key] || "").replace(/\s/g, "").length, 0);
  const unlockedGate = lockedSubmission || revision ? 3 : claimComplete ? 3 : calculationComplete ? 2 : responsibilityComplete ? 1 : 0;
  const completion = lockedSubmission ? 4 : revision ? 4 - revision.requiredSections.length + revision.completedSections.length : [responsibilityComplete, calculationComplete, claimComplete, false].filter(Boolean).length;

  // 进度保护：本地草稿暂存，防止保存失败/断网/刷新导致已填内容丢失
  const draftKey = `qisi-wo-draft-${workOrder.id}`;
  const restoredDraftRef = useRef(false);
  const skipFirstDraftSave = useRef(true);

  // 挂载时恢复未提交草稿（草稿版本不旧于 DB 才恢复，避免覆盖他处已更新的成果）
  useEffect(() => {
    if (restoredDraftRef.current) return;
    restoredDraftRef.current = true;
    if (lockedSubmission) return;
    try {
      const raw = window.localStorage.getItem(draftKey);
      if (!raw) return;
      const draft = JSON.parse(raw) as { eventAnalysis?: WorkOrderEventAnswer[]; claimForm?: Record<string, string>; lockVersion?: number };
      if (typeof draft.lockVersion === "number" && draft.lockVersion < (submission.lockVersion || 0)) return;
      const hasEvent = Array.isArray(draft.eventAnalysis) && draft.eventAnalysis.length > 0;
      const hasForm = Boolean(draft.claimForm && Object.keys(draft.claimForm).length > 0);
      if (hasEvent) setEventAnalysis(draft.eventAnalysis as WorkOrderEventAnswer[]);
      if (hasForm) setClaimForm(draft.claimForm as Record<string, string>);
      if (hasEvent || hasForm) notify("已恢复你上次未提交的内容，可继续编辑");
    } catch { /* 忽略损坏的草稿 */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  // 内容变化时暂存草稿（跳过挂载首次，避免用 DB 初始值覆盖待恢复草稿）
  useEffect(() => {
    if (skipFirstDraftSave.current) { skipFirstDraftSave.current = false; return; }
    if (lockedSubmission) return;
    try {
      window.localStorage.setItem(draftKey, JSON.stringify({ eventAnalysis, claimForm, lockVersion: submission.lockVersion || 0, savedAt: Date.now() }));
    } catch { /* 存储满等异常忽略 */ }
  }, [eventAnalysis, claimForm, draftKey, lockedSubmission, submission.lockVersion]);

  const enterGate = (index: number) => {
    if (index > unlockedGate) {
      notify(`请先完成“${gates[index - 1].title}”形成前序证据`);
      return;
    }
    setSelectedGate(index);
    setActiveGate(index);
    window.history.pushState({}, "", "/student/learning-path/workbench");
    setPageMode("workbench");
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  const returnToMap = () => {
    window.history.pushState({}, "", "/student/learning-path");
    setPageMode("map");
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  const buildDraftSummary = (gate: number): string => {
    if (gate === 0 || gate === 1) {
      return workOrder.eventTasks.map(task => {
        const a = answers.get(task.id);
        if (!a) return `${task.title}（${task.fact}）：尚未填写`;
        const parts = [
          `责任主体=${responsibilityLabels[a.responsibility || ""] || "未选"}`,
          a.claimabilityChosen ? (a.claimable ? "具备索赔入口" : "不具备索赔入口") : "索赔条件未判断",
          `通知程序=${noticeLabels[a.noticeStatus || ""] || "未选"}`,
          `关键证据=${a.evidenceId || "未关联"}`,
        ];
        if (gate === 1 && a.claimable) {
          parts.push(`关键线路=${typeof a.criticalImpact === "boolean" ? (a.criticalImpact ? "影响" : "不影响") : "未判断"}`, `重叠=${Number(a.overlapDays || 0)}天`, `净工期=${Number(a.days || 0)}天`, `可索赔费用=${Number(a.cost || 0)}元`);
        }
        return `${task.title}（${task.fact}）：${parts.join("，")}`;
      }).join("\n");
    }
    return [
      `索赔依据：${claimForm.claimBasis || "未填写"}`,
      `证据目录说明：${claimForm.evidenceList || "未填写"}`,
      `正式请求：${claimForm.claimRequest || "未填写"}`,
      `专业责任说明：${claimForm.professionalNote || "未填写"}`,
      `（系统装配）工期主张=${studentDays}天，费用主张=${studentCost}元，关联证据=${selectedEvidence.join("、") || "无"}`,
    ].join("\n");
  };

  const proceedSave = async (gate: number, challengeReply = "") => {
    let saved = false;
    if (gate === 0) saved = await workspace.save("responsibility", { eventAnalysis, challengeReply });
    else if (gate === 1) saved = await workspace.save("calculation", { eventAnalysis, challengeReply });
    else if (gate === 2) { setClaimForm(assembledClaimForm); saved = await workspace.save("deliverable", { claimForm: assembledClaimForm, challengeReply }); }
    if (saved) { setActiveGate(gate + 1); setSelectedGate(gate + 1); }
    return saved;
  };

  const saveAndAdvance = async (gate: number) => {
    if (gate === 0 && !responsibilityComplete) { notify("请补齐每项事件的责任、索赔条件、通知程序和证据编号"); return; }
    if (gate === 1 && !calculationComplete) { notify("请补齐可索赔事件的关键线路判断，以及净工期或费用"); return; }
    if (gate === 2 && !claimComplete) { notify("请补齐索赔依据、证据目录说明和正式请求"); return; }
    setChallenge({ gate, stage: "asking", question: "", reply: "", verdict: "" });
    try {
      const res = await fetch("/api/student/tutor/challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ gate: gates[gate].id, draftSummary: buildDraftSummary(gate) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "质询生成失败");
      setChallenge(current => current ? { ...current, stage: "awaiting", question: data.reply } : null);
    } catch {
      setChallenge(null);
      const saved = await proceedSave(gate);
      if (saved) notify("AI 质询暂时不可用，已直接保存本关成果");
    }
  };

  const submitChallengeReply = async () => {
    if (!challenge) return;
    const replyText = challenge.reply.trim();
    if (!replyText) { notify("请先写下你的答辩，再继续"); return; }
    const { gate, question } = challenge;
    setChallenge(current => current ? { ...current, stage: "reviewing" } : null);
    try {
      const res = await fetch("/api/student/tutor/challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ gate: gates[gate].id, draftSummary: buildDraftSummary(gate), question, studentReply: replyText }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "点评失败");
      setChallenge(current => current ? { ...current, stage: "done", verdict: data.reply } : null);
    } catch {
      setChallenge(current => current ? { ...current, stage: "done", verdict: "" } : null);
    }
  };

  const finishChallenge = async () => {
    if (!challenge) return;
    const { gate, reply } = challenge;
    setChallenge(null);
    await proceedSave(gate, reply.trim());
  };

  const reviseFromChallenge = () => setChallenge(null);
  const finalChecks = [
    { ok: responsibilityComplete, label: "责任、成立条件、通知程序与证据编号完整", gate: 0 },
    { ok: calculationComplete, label: "关键线路、重叠区间、净工期与费用口径完整", gate: 1 },
    { ok: claimComplete, label: "申请书主张与前序计算、证据目录一致", gate: 2 },
    { ok: selectedEvidence.length > 0, label: "每项判断均已关联至少一项案例证据", gate: 0 },
  ];
  const buildClaimSummary = (): string => [
    `索赔依据：${assembledClaimForm.claimBasis || "未填写"}`,
    `证据目录说明：${assembledClaimForm.evidenceList || "未填写"}`,
    `正式请求：${assembledClaimForm.claimRequest || "未填写"}`,
    `专业责任说明：${assembledClaimForm.professionalNote || "未填写"}`,
    `（系统装配）工期主张=${studentDays}天，费用主张=${studentCost}元，关联证据=${selectedEvidence.join("、") || "无"}`,
  ].join("\n");

  const proceedFinalSubmit = async (adversaryNote = "") => {
    const finalForm = { ...assembledClaimForm, finalCheck: "confirmed", adversaryNote };
    const saved = await workspace.save("final-check", { eventAnalysis, claimForm: finalForm });
    if (saved) {
      const submitted = await workspace.submit();
      if (submitted) { try { window.localStorage.removeItem(draftKey); } catch { /* 忽略 */ } }
    }
  };

  const submitFinal = async () => {
    const issue = finalChecks.find(item => !item.ok);
    if (issue) { notify(`提交前核对未通过：${issue.label}`); setActiveGate(issue.gate); setSelectedGate(issue.gate); return; }
    setAdversary({ stage: "attacking", attack: "", defense: "", verdict: "", passed: false });
    try {
      const res = await fetch("/api/student/tutor/adversary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ claimSummary: buildClaimSummary() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "对抗演练生成失败");
      setAdversary(current => current ? { ...current, stage: "defending", attack: data.reply } : null);
    } catch {
      setAdversary(null);
      await proceedFinalSubmit();
      notify("AI 对抗演练暂时不可用，已直接提交教师审核");
    }
  };

  const submitDefense = async () => {
    if (!adversary) return;
    const defenseText = adversary.defense.trim();
    if (!defenseText) { notify("请先写下你的应对，再继续"); return; }
    const { attack } = adversary;
    setAdversary(current => current ? { ...current, stage: "assessing" } : null);
    try {
      const res = await fetch("/api/student/tutor/adversary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ claimSummary: buildClaimSummary(), attack, studentDefense: defenseText }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "评估失败");
      setAdversary(current => current ? { ...current, stage: "done", verdict: data.reply, passed: Boolean(data.passed) } : null);
    } catch {
      setAdversary(current => current ? { ...current, stage: "done", verdict: "", passed: true } : null);
    }
  };

  const finishAdversary = async () => {
    if (!adversary) return;
    const note = adversary.defense.trim() ? `发包方发难：${adversary.attack}\n学生应对：${adversary.defense.trim()}\n发包方评估：${adversary.verdict || "（评估不可用）"}` : "";
    setAdversary(null);
    await proceedFinalSubmit(note);
  };

  const reviseFromAdversary = () => setAdversary(null);

  return <div className="page-stack outcome-route-page">
    {revision && <section className="revision-guidance" role="status">
      <div><span>教师退回第 {revision.baseSubmissionVersion} 版 · 修改单 {revision.requestNo}</span><h2>请按意见修改后重新提交</h2><p>{revision.reason}</p></div>
      <dl><div><dt>教师指定</dt><dd>{revision.requestedSections.map(section => revisionSectionLabels[section] || section).join("、")}</dd></div><div><dt>需要完成</dt><dd>{revision.requiredSections.map(section => revisionSectionLabels[section] || section).join("、")}</dd></div><div><dt>修改进度</dt><dd>{revision.completedSections.length} / {revision.requiredSections.length} 个部分已保存</dd></div></dl>
    </section>}
    {pageMode === "map" ? <>
      <header className="outcome-route-hero">
        <div><span className="section-kicker">OUTCOME ROUTE · {workOrder.code}</span><h1>围绕一份成果，完成四个关卡。</h1><p>{workOrder.case.disputeTitle}</p></div>
        <aside><span>路线进度</span><strong>{completion}<small>/4</small></strong><i><b style={{ width: `${completion / 4 * 100}%` }} /></i><p>{revision ? `待修改：${revision.requiredSections.length} 个部分` : submission.status === "reviewed" ? "教师已完成审核" : submission.status === "submitted" ? "成果已提交，等待审核" : `当前：${gates[unlockedGate].title}`}</p></aside>
      </header>
      <section className="outcome-route-board">
        <header><div><span className="section-kicker">FOUR-GATE FLIGHTLINE · 四关任务航线</span><h2>每个专业判断只填写一次，后续自动复用。</h2></div><span>{workOrder.case.role}</span></header>
        <div className="outcome-gate-line">{gates.map((gate, index) => {
          const done = lockedSubmission || Boolean(revision && (!gateNeedsRevision(index) || gateRevisionCompleted(index))) || (!revision && index < unlockedGate);
          const current = Boolean(revision ? gateNeedsRevision(index) && !gateRevisionCompleted(index) : !lockedSubmission && index === unlockedGate);
          return <button type="button" key={gate.id} className={`${done ? "done" : current ? "current" : "locked"} ${selectedGate === index ? "selected" : ""}`} onClick={() => setSelectedGate(index)}><i>{done ? "✓" : gate.number}</i><span>{gate.subtitle}</span><strong>{gate.title}</strong><small>{gate.evidence}</small>{index < gates.length - 1 && <b>→</b>}</button>;
        })}</div>
        <article className="outcome-gate-preview"><div><span>GATE {gates[selectedGate].number}</span><h3>{gates[selectedGate].title}</h3><p>{gates[selectedGate].subtitle}，形成“{gates[selectedGate].evidence}”。</p></div><dl><div><dt>建议用时</dt><dd>{gates[selectedGate].minutes} 分钟</dd></div><div><dt>当前状态</dt><dd>{revision ? gateRevisionCompleted(selectedGate) ? "本次修改已保存" : gateNeedsRevision(selectedGate) ? "需修改或复核" : "原成果已保留" : lockedSubmission || selectedGate < unlockedGate ? "已完成" : selectedGate === unlockedGate ? "可进入" : "待解锁"}</dd></div></dl><button type="button" disabled={selectedGate > unlockedGate} onClick={() => enterGate(selectedGate)}>{revision && gateNeedsRevision(selectedGate) ? gateRevisionCompleted(selectedGate) ? `再次检查${gates[selectedGate].title} →` : `修改${gates[selectedGate].title} →` : lockedSubmission && selectedGate === 3 ? "查看提交结果" : selectedGate <= unlockedGate ? `进入${gates[selectedGate].title} →` : "完成前一关后解锁"}</button></article>
      </section>
    </> : <>
      <header className="outcome-workbench-heading"><button type="button" onClick={returnToMap}>← 返回四关航线</button><div><span className="section-kicker">CURRENT GATE · {gates[activeGate].number}</span><h1>{gates[activeGate].title}</h1><p>{revision ? gateNeedsRevision(activeGate) ? "按教师意见修改或重新核对本部分" : "该部分未被退回，保留原提交内容" : gates[activeGate].subtitle}</p></div><span>{readOnly ? "只读成果" : revision ? "待修改" : `${gates[activeGate].minutes} MIN`}</span></header>
      <div className="outcome-workbench-shell">
        <nav className="outcome-gate-rail" aria-label="四关任务路线">{gates.map((gate, index) => { const needsRevision = gateNeedsRevision(index); const completed = gateRevisionCompleted(index); const done = lockedSubmission || Boolean(revision && (!needsRevision || completed)) || (!revision && index < unlockedGate); return <button type="button" key={gate.id} disabled={index > unlockedGate} className={`${index === activeGate ? "active" : ""} ${done ? "done" : index > unlockedGate ? "locked" : "current"}`} onClick={() => setActiveGate(index)}><i>{done ? "✓" : gate.number}</i><span><strong>{gate.title}</strong><small>{revision ? completed ? "本次修改已保存" : needsRevision ? "需修改或复核" : "原成果已保留" : gate.evidence}</small></span></button>; })}</nav>
        <main className="outcome-workbench-main">
          {activeGate === 0 && <section className="outcome-gate-panel responsibility-gate">
            <header><div><span className="section-kicker">EVIDENCE 01 · 责任与程序研判表</span><h2>逐项确认责任、程序和证据。</h2><p>只做结构化判断，不需要为每个事件重复写分析长文。</p></div><strong>{workOrder.eventTasks.filter(task => { const answer = answers.get(task.id); return answer?.responsibility && answer?.noticeStatus && answer?.evidenceId; }).length}<small>/{workOrder.eventTasks.length} 项</small></strong></header>
            <div className="responsibility-table">{workOrder.eventTasks.map((task, index) => { const answer = answers.get(task.id); const decisionChosen = answer?.claimabilityChosen === true || Boolean(answer?.reason); return <article key={task.id}><span>{String(index + 1).padStart(2, "0")}</span><div><h3>{task.title}</h3><p>{task.fact}</p></div><div className="responsibility-fields"><label><small>责任主体</small><select disabled={readOnly} value={answer?.responsibility || ""} onChange={event => updateEvent(task.id, { responsibility: event.target.value })}><option value="">请选择</option>{Object.entries(responsibilityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label><small>索赔条件</small><select disabled={readOnly} value={decisionChosen ? String(answer?.claimable) : ""} onChange={event => updateEvent(task.id, { claimable: event.target.value === "true", claimabilityChosen: true })}><option value="">请选择</option><option value="true">具备索赔入口</option><option value="false">不具备索赔入口</option></select></label><label><small>通知程序</small><select disabled={readOnly} value={answer?.noticeStatus || ""} onChange={event => updateEvent(task.id, { noticeStatus: event.target.value })}><option value="">请选择</option>{Object.entries(noticeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label><small>关键证据</small><select disabled={readOnly} value={answer?.evidenceId || ""} onChange={event => updateEvent(task.id, { evidenceId: event.target.value })}><option value="">请选择</option>{evidenceOptions.map(item => <option key={item.code} value={item.code}>{item.code} · {item.name}</option>)}</select></label></div></article>; })}</div>
            {!readOnly && <footer><span>专业责任提示：如实记录不利事实，不为形成索赔结论而省略证据缺口。</span><button type="button" disabled={workspace.busy === "responsibility"} onClick={() => void saveAndAdvance(0)}>{workspace.busy === "responsibility" ? "保存中…" : "保存研判表并进入工期费用 →"}</button></footer>}
          </section>}

          {activeGate === 1 && <section className="outcome-gate-panel calculation-gate">
            <header><div><span className="section-kicker">EVIDENCE 02 · 工期费用计算表</span><h2>只计算第一关确认可索赔的事件。</h2><p>责任结论和证据编号已自动带入，本关不再重复填写。</p></div><div><span><small>净工期</small><strong>{studentDays} 天</strong></span><span><small>费用合计</small><strong>¥ {studentCost.toLocaleString("zh-CN")}</strong></span></div></header>
            <div className="calculation-sheet">{workOrder.eventTasks.map(task => { const answer = answers.get(task.id); return <article key={task.id} className={!answer?.claimable ? "excluded" : ""}><div><span>{answer?.evidenceId || "—"}</span><h3>{task.title}</h3><p>{responsibilityLabels[answer?.responsibility || ""] || "待完成责任判断"}</p></div>{answer?.claimable ? <><label><small>关键线路</small><select disabled={readOnly} value={typeof answer.criticalImpact === "boolean" ? String(answer.criticalImpact) : ""} onChange={event => updateEvent(task.id, { criticalImpact: event.target.value === "true" })}><option value="">请选择</option><option value="true">影响关键线路</option><option value="false">不影响关键线路</option></select></label><label><small>重叠天数</small><input type="number" min="0" disabled={readOnly} value={answer.overlapDays || 0} onChange={event => updateEvent(task.id, { overlapDays: Number(event.target.value) })} /></label><label><small>净工期 / 天</small><input type="number" min="0" disabled={readOnly} value={answer.days || 0} onChange={event => updateEvent(task.id, { days: Number(event.target.value) })} /></label><label><small>可索赔费用 / 元</small><input type="number" min="0" disabled={readOnly} value={answer.cost || 0} onChange={event => updateEvent(task.id, { cost: Number(event.target.value) })} /></label></> : <span className="calculation-excluded">第一关结论：不进入索赔计算</span>}</article>; })}</div>
            {!readOnly && <footer><span>系统自动汇总净工期与费用，不要求再次抄写计算结果。</span><button type="button" disabled={workspace.busy === "calculation"} onClick={() => void saveAndAdvance(1)}>{workspace.busy === "calculation" ? "保存中…" : "保存计算表并生成成果 →"}</button></footer>}
          </section>}

          {activeGate === 2 && <section className="outcome-gate-panel deliverable-gate">
            <header><div><span className="section-kicker">EVIDENCE 03 · {workOrder.case.deliverable}</span><h2>前序数据已装配，只补充专业表达。</h2><p>项目、事件、工期、费用和证据均来自前两关，不重复录入。</p></div><span>主动填写约 {typedCharacters} 字<small>建议总量不超过 350 字，不设最低字数</small></span></header>
            <div className="assembled-evidence"><article><span>事件事实</span><p>{assembledFields.eventOverview}</p></article><article><span>工期结论</span><p>{assembledFields.timeCalculation}</p></article><article><span>费用结论</span><p>{assembledFields.costCalculation}</p></article><article><span>已关联证据</span><p>{selectedEvidence.join("、") || "请返回第一关关联证据"}</p></article></div>
            <div className="deliverable-fields">{editableFields.map(([key, label, placeholder]) => <label key={key}><span>{label}</span><textarea disabled={readOnly} value={claimForm[key] || ""} onChange={event => setClaimForm(current => ({ ...current, [key]: event.target.value }))} placeholder={placeholder} /></label>)}</div>
            {!readOnly && <footer><span>系统按专业完整性检查，不以字数判定完成。</span><button type="button" disabled={workspace.busy === "deliverable"} onClick={() => void saveAndAdvance(2)}>{workspace.busy === "deliverable" ? "保存中…" : "保存申请书并进入核对 →"}</button></footer>}
          </section>}

          {activeGate === 3 && <section className="outcome-gate-panel submit-gate">
            <header><div><span className="section-kicker">EVIDENCE 04 · 提交前一致性核对</span><h2>{readOnly ? "成果已经进入审核流程。" : "只处理冲突，不再填写回顾。"}</h2><p>AI 助手可按需使用，但不是提交条件。</p></div><span className={finalChecks.every(item => item.ok) ? "ready" : "issues"}>{finalChecks.filter(item => item.ok).length}/{finalChecks.length}<small> 项通过</small></span></header>
            <div className="submission-consistency-list">{finalChecks.map(item => <article key={item.label} className={item.ok ? "done" : "issue"}><i>{item.ok ? "✓" : "!"}</i><div><strong>{item.label}</strong><span>{item.ok ? "已通过自动核对" : `返回“${gates[item.gate].title}”补充`}</span></div>{!item.ok && !readOnly && <button type="button" onClick={() => setActiveGate(item.gate)}>去修改 →</button>}</article>)}</div>
            <div className="final-artifact-preview"><span>最终成果</span><h3>{workOrder.case.deliverable}</h3><dl><div><dt>申请岗位</dt><dd>{workOrder.case.role}</dd></div><div><dt>工期主张</dt><dd>{studentDays} 天</dd></div><div><dt>费用主张</dt><dd>{studentCost.toLocaleString("zh-CN")} 元</dd></div><div><dt>证据目录</dt><dd>{selectedEvidence.join("、") || "—"}</dd></div></dl></div>
            {submission.review && <div className="teacher-review-result"><span>教师评价 · {submission.review.totalScore} 分</span><strong>知识 {submission.review.knowledgeScore} / 能力 {submission.review.abilityScore} / 素质 {submission.review.qualityScore}</strong><p>{submission.review.comment}</p></div>}
            {!readOnly && <footer><span>提交后形成不可变版本；如有问题，系统会定位到原关卡。</span><button type="button" disabled={workspace.busy === "final-check" || workspace.busy === "submit"} onClick={() => void submitFinal()}>{workspace.busy ? "处理中…" : "核对通过并提交教师审核 →"}</button></footer>}
            {readOnly && <div className="submitted-state"><i>✓</i><div><strong>{submission.status === "reviewed" ? "教师已完成审核" : "已提交，等待教师审核"}</strong><span>提交后的岗位成果保持只读，不会被后续案例覆盖。</span></div></div>}
          </section>}
        </main>
        <details className="outcome-support-rail"><summary><span>需要帮助？</span><strong>查看本关证据、案例材料或询问 AI</strong></summary><div><article><i>▤</i><span>当前产物<strong>{gates[activeGate].evidence}</strong></span></article><button type="button" onClick={() => go("casehub")}><i>◆</i><span>案例档案<small>事实、参与方、证据目录</small></span></button><button type="button" onClick={() => go("tutor")}><i>✦</i><span>按需询问 AI<small>解释当前案例，不影响通关</small></span></button><p>{ctx?.studentLearningRun?.currentStageCode ? `学习实例阶段：${studentLearningStageLabel(ctx.studentLearningRun.currentStageCode)}` : "所有成果均绑定当前学习实例。"}</p></div></details>
        {challenge ? <div className="challenge-overlay" role="dialog" aria-modal="true" aria-label="答辩式质询">
          <section className="challenge-panel">
            <header><div className="mentor-orb"><MascotAvatar size={40} /></div><div><span className="section-kicker">答辩式质询 · {gates[challenge.gate].title}</span><h3>祁思经理想听你为一个判断负责</h3></div></header>
            {challenge.stage === "asking" && <div className="challenge-loading"><i /><i /><i /><span>祁思正在核对你的{gates[challenge.gate].title}草稿…</span></div>}
            {challenge.question ? <blockquote className="challenge-question">{challenge.question}</blockquote> : null}
            {challenge.stage === "awaiting" && <>
              <textarea value={challenge.reply} rows={3} onChange={event => setChallenge(current => current ? { ...current, reply: event.target.value } : null)} placeholder="用一两句话回应：你的判断依据案例材料中的哪一条证据或事实？" />
              <footer><button type="button" onClick={reviseFromChallenge}>我重新考虑一下</button><button type="button" disabled={!challenge.reply.trim()} onClick={() => void submitChallengeReply()}>提交答辩 →</button></footer>
            </>}
            {challenge.stage === "reviewing" && <div className="challenge-loading"><i /><i /><i /><span>祁思正在看你的答辩…</span></div>}
            {challenge.stage === "done" && <>
              {challenge.verdict ? <p className="challenge-verdict">{challenge.verdict}</p> : <p className="challenge-verdict muted">你的答辩已随本关成果一并记录。</p>}
              <footer><button type="button" onClick={reviseFromChallenge}>再改改</button><button type="button" onClick={() => void finishChallenge()}>保存并进入下一关 →</button></footer>
            </>}
          </section>
        </div> : null}
        {adversary ? <div className="adversary-overlay" role="dialog" aria-modal="true" aria-label="发包方对抗演练">
          <section className="adversary-panel">
            <header><div className="adversary-orb">⚖</div><div><span className="section-kicker">提交前对抗 · 发包方压力测试</span><h3>发包方合约经理要驳回你的索赔</h3></div></header>
            {adversary.stage === "attacking" && <div className="challenge-loading"><i /><i /><i /><span>发包方经理正在审阅你的索赔申请书…</span></div>}
            {adversary.attack ? <blockquote className="adversary-attack">{adversary.attack}</blockquote> : null}
            {adversary.stage === "defending" && <>
              <textarea value={adversary.defense} rows={3} onChange={event => setAdversary(current => current ? { ...current, defense: event.target.value } : null)} placeholder="用一两句话顶住：你的主张站得住，依据案例材料中的哪一条证据或合同条款？" />
              <footer><button type="button" onClick={reviseFromAdversary}>我回去再补强</button><button type="button" disabled={!adversary.defense.trim()} onClick={() => void submitDefense()}>提交应对 →</button></footer>
            </>}
            {adversary.stage === "assessing" && <div className="challenge-loading"><i /><i /><i /><span>发包方正在掂量你的应对…</span></div>}
            {adversary.stage === "done" && <>
              {adversary.verdict ? <p className={`adversary-verdict${adversary.passed ? " passed" : ""}`}>{adversary.verdict}</p> : <p className="adversary-verdict passed">评估暂时不可用，你的成果已可提交。</p>}
              <footer><button type="button" onClick={reviseFromAdversary}>返回补强</button><button type="button" onClick={() => void finishAdversary()}>{adversary.passed ? "顶住压力，正式提交 →" : "仍要提交（需承担风险）→"}</button></footer>
            </>}
          </section>
        </div> : null}
      </div>
    </>}
  </div>;
}
