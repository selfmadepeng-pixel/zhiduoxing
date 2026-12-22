"use client";

import { Fragment, useEffect, useState } from "react";

import { MascotAvatar } from "../components/common";
import { readSseStream } from "../hooks";
import type { View } from "../types";

type EvaluationItem = { dimension: string; score: number; tip: string };
type StepStage = "pre" | "during" | "post";
type StepItem = { order: number; title: string; stage?: StepStage; minutes?: number; body: string; bullets?: string[]; checklist?: string[]; table?: { headers: string[]; rows?: number; rowLabels?: string[] } };
type StepInput = { table?: string[]; checks?: boolean[]; blanks?: string[]; text?: string; review?: string[] };
type ScaffoldRow = { level: string; focus: string; action: string };
type SevenDoc = { category: string; point: string };
type CaseItem = { key: string; name: string; listQty: number; actualQty: number; originalPrice: number };

type BiddingTask = {
  id: string; code: string; title: string; workQuestion?: string; duration?: string; groupSize?: string;
  overview: string; prerequisite?: string; deliverableNote?: string;
  objectives: { knowledge: string; ability: string; quality: string; deliverable: string };
  preparation?: {
    readingTitle?: string; reading?: string; questions?: string[]; microReading?: string; resources?: string;
    assumptions?: string; scaffoldTitle?: string; scaffold?: ScaffoldRow[]; sevenDocsTitle?: string; sevenDocs?: SevenDoc[];
  };
  caseData?: { totalBid: number; items: CaseItem[]; migration?: { totalBid: number; items: CaseItem[]; reverse: { actualA: number; actualB: number } } };
  steps: StepItem[];
  evaluation: EvaluationItem[];
  review?: { items?: string[]; afterClass?: string; correctionRecord?: string; integrity?: string; submit?: string };
  agentRole: { persona: string; boundary: string; helpPrompt: string };
  attachmentRequired?: boolean;
  myProgress?: { status: string; messageCount: number; hasDraft: boolean; stepsCompleted?: number; stepsTotal?: number; draft?: string | null; lastActiveAt?: string; attachmentName?: string | null; attachmentSize?: number | null; teacherScore?: number | null; teacherComment?: string | null; reviewStatus?: string; reviewedAt?: string | null } | null;
};

type ChatMessage = { role: "ai" | "user"; text: string };

// 教师推送到本工单的资源包（资源库与工单绑定：按 task_id + task_stage 过滤）
type TaskResource = {
  deliveryId: number; packageId: number; title: string; description: string;
  level: string; durationMinutes: number; taskStage: StepStage | null;
  status: string; required: boolean; teacherName: string;
};
const RESOURCE_STAGE_LABEL: Record<string, string> = { pre: "课前", during: "课中", post: "课后" };

const fmtNumber = (value: number) => value.toLocaleString("zh-CN");

// 工单内三阶段（课前/课中/课后），步骤条的阶段分组依据（与工程索赔工单的教学闭环同构）
const STEP_STAGES: { id: StepStage; label: string; hint: string }[] = [
  { id: "pre", label: "课前", hint: "先读与思考" },
  { id: "during", label: "课中", hint: "任务实操" },
  { id: "post", label: "课后", hint: "反思与完善" },
];
const stageOf = (step: StepItem): StepStage => step.stage || "during";

function authHeaders() {
  const token = window.sessionStorage.getItem("qisi_session") || "";
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

// 步骤是否已填写（表格任一格 / 清单任一项 / 填空任一空 / 文本非空）
function isStepFilled(step: StepItem, value: StepInput | undefined): boolean {
  if (!value) return false;
  if (step.table) return (value.table || []).some(cell => typeof cell === "string" && cell.trim());
  if (step.checklist?.length) return (value.checks || []).some(Boolean);
  if (step.body.includes("____")) return (value.blanks || []).some(cell => cell && cell.trim());
  return Boolean(value.text && value.text.trim());
}

export function Bidding({ notify, initialTaskId, onInitialTaskConsumed, go }: { notify: (text: string) => void; initialTaskId?: string; onInitialTaskConsumed?: () => void; go?: (view: View) => void }) {
  const [tasks, setTasks] = useState<BiddingTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [task, setTask] = useState<BiddingTask | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [chatError, setChatError] = useState("");
  // 步骤工作台：当前步骤序号 + 每步作答（表格填写/清单勾选/计算填空/结论文本）
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [stepInputs, setStepInputs] = useState<Record<number, StepInput>>({});
  // 自动保存状态：最近一次保存时间（作答实时同步两端统计）
  const [savedAt, setSavedAt] = useState("");
  // 招投标工单列表：当前预览的工单索引（0=投标决策, 1=不平衡报价, 2=商务标编制）
  const [selectedGate, setSelectedGate] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  // 成果附件（01 投标决策书 / 03 商务标文件必传）：已上传文件回显 + 上传中状态
  const [attachment, setAttachment] = useState<{ name: string; size: number } | null>(null);
  const [uploading, setUploading] = useState(false);
  // 教师推送到本工单的资源包（进入工单时拉取，静默失败）
  const [taskResources, setTaskResources] = useState<TaskResource[]>([]);

  useEffect(() => {
    let active = true;
    fetch("/api/student/bidding/tasks", { headers: authHeaders() })
      .then(async response => { const result = await response.json(); if (!response.ok) throw new Error(result.message); return result; })
      .then(data => { if (active) setTasks(data.tasks || []); })
      .catch(error => { if (active) setLoadError(error instanceof Error ? error.message : "任务加载失败"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  // 打开任务：初始化工作台，恢复已保存的步骤作答 + 拉取完整对话历史（刷新/重进不丢上下文）
  const openTask = async (next: BiddingTask) => {
    setTask(next);
    const welcome = {
      role: "ai" as const,
      text: `你好，我是本任务的${next.agentRole.persona}。请按任务工单逐步完成《${next.title}》。遇到困惑时，把你的思路或当前成果发给我，我会按任务规则为你检查与提示，但不会替你直接给出最终答案。`,
    };
    setMessages([welcome]);
    setInput("");
    setChatError("");
    setCurrentStepIndex(0);
    setStepInputs({});
    setSavedAt("");
    setAttachment(null);
    try {
      const response = await fetch(`/api/student/bidding/tasks/${next.id}`, { headers: authHeaders() });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "作答恢复失败");
      const draftText = result.task?.myProgress?.draft;
      // 回显已上传的成果附件（01 投标决策书 / 03 商务标文件）
      const progress = result.task?.myProgress;
      if (progress?.attachmentName) setAttachment({ name: progress.attachmentName, size: Number(progress.attachmentSize || 0) });
      if (typeof draftText === "string" && draftText.trim()) {
        const restored = JSON.parse(draftText) as Record<number, StepInput>;
        if (restored && typeof restored === "object" && Object.keys(restored).length) {
          setStepInputs(restored);
          // 定位到第一个未完成的步骤（全部完成则停在最后一步）
          const firstUnfilled = next.steps.findIndex((item, index) => !isStepFilled(item, restored[index]));
          setCurrentStepIndex(firstUnfilled === -1 ? Math.max(0, next.steps.length - 1) : firstUnfilled);
        }
      }
    } catch {
      // 恢复失败不影响进入工作台（本地从空开始）
    }
    // 拉取与专属智能体的历史对话（独立请求，失败只影响历史回放）
    try {
      const res = await fetch(`/api/student/bidding/messages?taskId=${encodeURIComponent(next.id)}`, { headers: authHeaders() });
      const data = await res.json();
      if (res.ok && Array.isArray(data.messages) && data.messages.length) {
        setMessages([
          welcome,
          ...data.messages
            .filter((item: { role?: string }) => item.role === "user" || item.role === "assistant")
            .map((item: { role: string; content: string }) => ({ role: item.role === "assistant" ? "ai" as const : "user" as const, text: item.content })),
        ]);
      }
    } catch {
      // 静默：历史拉取失败不影响继续对话
    }
    // 拉取教师推送到本工单的资源包（资源库 → 工单绑定，失败不阻断工作台）
    setTaskResources([]);
    try {
      const res = await fetch(`/api/student/bidding/tasks/${encodeURIComponent(next.id)}/resources`, { headers: authHeaders() });
      const data = await res.json();
      if (res.ok && Array.isArray(data.resources)) setTaskResources(data.resources);
    } catch {
      // 静默：资源区拉取失败不阻断工单
    }
  };

  useEffect(() => {
    if (!initialTaskId || loading || !tasks.length) return;
    const target = tasks.find(item => item.id === initialTaskId);
    if (target) void openTask(target);
    onInitialTaskConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTaskId, loading, tasks]);

  const readOnly = task?.myProgress?.status === "submitted";

  // 作答自动保存：防抖 1.5s 落库（不改提交状态），步骤完成度实时同步教师端/学生端统计
  useEffect(() => {
    if (!task || readOnly) return;
    if (!Object.keys(stepInputs).length) return;
    const timer = setTimeout(() => {
      const stepsCompleted = task.steps.reduce((count, item, index) => count + (isStepFilled(item, stepInputs[index]) ? 1 : 0), 0);
      fetch("/api/student/bidding/save-draft", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ taskId: task.id, draft: JSON.stringify(stepInputs), stepsCompleted }),
      })
        .then(response => { if (response.ok) setSavedAt(new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })); })
        .catch(() => { /* 静默失败：提交时兜底保存 */ });
    }, 1500);
    return () => clearTimeout(timer);
  }, [stepInputs, task, readOnly]);

  // 闯关式推进：仅当前序步骤全部已填写时才可进入本步（已提交只读回看时不受限）
  const canEnterStep = (index: number): boolean => {
    if (!task) return false;
    if (readOnly) return true;
    for (let i = 0; i < index; i += 1) {
      if (!isStepFilled(task.steps[i], stepInputs[i])) return false;
    }
    return true;
  };

  // 步骤跳转（顶部步骤条 / 底部下一步共用）：拦截未解锁步骤并提示卡点
  const goToStep = (index: number) => {
    if (!task || index < 0 || index >= task.steps.length) return;
    if (!canEnterStep(index)) {
      const blockerIndex = task.steps.findIndex((item, i) => i < index && !isStepFilled(item, stepInputs[i]));
      const blocker = task.steps[blockerIndex === -1 ? index - 1 : blockerIndex];
      notify(`请先完成第 ${(blockerIndex === -1 ? index - 1 : blockerIndex) + 1} 步「${blocker.title}」，再进入本步`);
      if (blockerIndex >= 0) setCurrentStepIndex(blockerIndex);
      return;
    }
    setCurrentStepIndex(index);
  };

  // 上传成果附件（Word/PDF ≤20MB → 对象存储；上传成功后回显文件名）
  const uploadAttachment = async (file: File) => {
    if (!task || uploading) return;
    const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
    if (!["doc", "docx", "pdf"].includes(ext)) { notify("仅支持 Word（doc/docx）或 PDF 文件"); return; }
    if (file.size > 20 * 1024 * 1024) { notify("文件过大，最大支持 20MB"); return; }
    setUploading(true);
    try {
      const token = window.sessionStorage.getItem("qisi_session") || "";
      const response = await fetch(`/api/student/bidding/upload?taskId=${encodeURIComponent(task.id)}&fileName=${encodeURIComponent(file.name)}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
        body: file,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message ? `${result.message}（HTTP ${response.status}）` : `上传失败，请稍后重试（HTTP ${response.status}）`);
      setAttachment({ name: result.attachmentName || file.name, size: Number(result.attachmentSize || file.size) });
      notify("成果文件已上传");
    } catch (error) {
      notify(error instanceof Error ? error.message : "附件上传失败，请稍后重试");
    } finally {
      setUploading(false);
    }
  };

  // 提交本工单成果：闯关校验（所有步骤已填写 + 必传附件已上传）→ 标记完成
  const submitTask = async () => {
    if (!task || submitting) return;
    // 前端前置校验：任一环节未填写则拦截并跳转到第一个缺失环节（后端同规则兜底）
    const missingIndex = task.steps.findIndex((item, index) => !isStepFilled(item, stepInputs[index]));
    if (missingIndex >= 0) {
      notify(`「${task.steps[missingIndex].title}」还未填写，请先完成再提交`);
      setCurrentStepIndex(missingIndex);
      return;
    }
    if (task.attachmentRequired && !attachment) {
      notify(`成果文件未上传，请在第 ${uploadStepIndex + 1} 步「${task.steps[uploadStepIndex].title}」上传后再提交`);
      setCurrentStepIndex(uploadStepIndex);
      return;
    }
    setSubmitting(true);
    try {
      const stepsCompleted = task.steps.reduce((count, item, index) => count + (isStepFilled(item, stepInputs[index]) ? 1 : 0), 0);
      const response = await fetch("/api/student/bidding/submit", { method: "POST", headers: authHeaders(), body: JSON.stringify({ taskId: task.id, draft: JSON.stringify(stepInputs), stepsCompleted }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "提交失败");
      notify(`「${task.title}」成果已提交`);
      setTask(prev => prev ? { ...prev, myProgress: { status: "submitted", messageCount: prev.myProgress?.messageCount || 0, hasDraft: true, stepsCompleted, stepsTotal: prev.steps.length, reviewStatus: "pending" } } : prev);
      // 刷新航线板任务状态
      const tasksResp = await fetch("/api/student/bidding/tasks", { headers: authHeaders() });
      const tasksData = await tasksResp.json();
      setTasks(tasksData.tasks || []);
    } catch (error) {
      notify(error instanceof Error ? error.message : "提交失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  // 发送消息：SSE 流式接收 AI 增量回复（打字机渲染），空占位气泡在失败时移除
  const send = async (preset?: string) => {
    if (!task) return;
    const text = (preset ?? input).trim();
    if (!text || thinking) return;
    const history = [...messages, { role: "user" as const, text }];
    setMessages(history);
    setInput("");
    setThinking(true);
    setChatError("");
    let aiText = "";
    try {
      const response = await fetch("/api/student/bidding/chat", {
        method: "POST",
        headers: { ...authHeaders(), Accept: "text/event-stream" },
        body: JSON.stringify({
          taskId: task.id,
          message: text,
          draft: JSON.stringify(stepInputs),
          history: history.map(item => ({ role: item.role === "ai" ? "assistant" : "user", content: item.text })),
        }),
      });
      // 先追加空 AI 气泡，delta 逐块填充
      setMessages(current => [...current, { role: "ai" as const, text: "" }]);
      await readSseStream(response, (delta) => {
        aiText += delta;
        const snapshot = aiText;
        setMessages(current => current.map((item, index) => (index === current.length - 1 && item.role === "ai" ? { ...item, text: snapshot } : item)));
      });
      if (!aiText.trim()) throw new Error("智能体没有返回有效内容");
    } catch (error) {
      if (!aiText.trim()) {
        // 未收到任何内容：移除占位气泡，避免留下空气泡
        setMessages(current => current.filter((item, index) => !(index === current.length - 1 && item.role === "ai" && !item.text)));
      }
      setChatError(error instanceof Error ? error.message : "智能体响应失败，请稍后重试");
    } finally {
      setThinking(false);
    }
  };

  if (loading) return <div className="bidding-loading">正在载入招投标任务…</div>;
  if (loadError) return <div className="bidding-loading"><span>任务加载失败：{loadError}</span></div>;

  if (!task) {
    // 招投标工单列表：三个工单各自独立完整（与工程索赔工单同构），
    // 每个工单内部按 课前→课中→课后 三阶段推进；工单之间无递进解锁关系。
    const gates = tasks.map((item, index) => {
      const submitted = item.myProgress?.status === "submitted";
      return { item, index, submitted, status: submitted ? "done" : "current" };
    });
    const gate = gates[Math.min(selectedGate, gates.length - 1)];
    return (
      <div className="bidding-home outcome-route-page">
        {go ? <button type="button" className="bidding-back bidding-back--home" onClick={() => go("taskhub")}>← 返回任务工单</button> : null}
        <header className="outcome-route-hero">
          <div><span className="section-kicker">BIDDING WORK ORDERS · 招投标实训</span><h1>三个工单，各自是一次完整任务。</h1><p>每个工单独立完整：课前先读思考 → 课中任务实操 → 课后反思完善，按阶段逐步填写并提交成果。任务规则与评价标准以工单为准。</p></div>
        </header>
        <section className="outcome-route-board">
          <header><div><span className="section-kicker">INDEPENDENT WORK ORDERS · 招投标实训工单</span><h2>选择任一已发布工单，按课前/课中/课后逐阶段完成。</h2></div><span>招投标工作小组</span></header>
          {gates.length === 0 ? <p className="bidding-empty-hint">等待教师发布招投标工单后，这里会出现任务列表。</p> : null}
          <div className="outcome-gate-line bidding-gateline">{gates.map(g => (
            <button type="button" key={g.item.id} className={`${g.status} ${selectedGate === g.index ? "selected" : ""}`} onClick={() => setSelectedGate(g.index)}>
              <i>{g.status === "done" ? "✓" : g.item.code}</i>
              <span>课前 · 课中 · 课后</span>
              <strong>{g.item.title}</strong>
              <small>{g.item.workQuestion}</small>
            </button>
          ))}</div>
          {gate && <article className="outcome-gate-preview">
            <div><span>工单 {gate.item.code}</span><h3>{gate.item.title}</h3><p>{gate.item.overview}</p></div>
            <dl>
              <div><dt>工单结构</dt><dd>课前 · 课中 · 课后 三阶段</dd></div>
              <div><dt>建议用时</dt><dd>{gate.item.duration || "按工单"}</dd></div>
              <div><dt>步骤进度</dt><dd>{gate.item.myProgress?.stepsTotal ? `${gate.item.myProgress.stepsCompleted ?? 0}/${gate.item.myProgress.stepsTotal} 步` : "未开始"}</dd></div>
              <div><dt>当前状态</dt><dd>{gate.status === "done" ? "成果已提交" : gate.item.myProgress?.messageCount || gate.item.myProgress?.stepsCompleted ? "进行中" : "可进入"}</dd></div>
            </dl>
            <button type="button" onClick={() => void openTask(gate.item)}>
              {gate.status === "done" ? `查看${gate.item.title}成果 →` : `进入${gate.item.title} →`}
            </button>
          </article>}
        </section>
      </div>
    );
  }

  // 步骤工作台：当前步骤与作答读写
  const step = task.steps[Math.min(currentStepIndex, task.steps.length - 1)];
  const isLast = currentStepIndex === task.steps.length - 1;
  const answer = stepInputs[currentStepIndex] || {};
  const blanks = step.body.includes("____") ? step.body.split("____").length - 1 : 0;
  const tableCols = step.table ? (step.table.rowLabels ? step.table.headers.length - 1 : step.table.headers.length) : 0;
  const tableRows = step.table ? (step.table.rowLabels ? step.table.rowLabels.length : step.table.rows || 1) : 0;
  const filledCount = task.steps.reduce((count, item, index) => count + (isStepFilled(item, stepInputs[index]) ? 1 : 0), 0);
  // 成果文件上传定位在"课中最后一步"（最后一个 during 步：01 第6步"小组互查并提交"/03 第7步"智能体辅助审查与成果提交"），
  // 与工单原文"课中交付"语义一致；无 during 步的任务回退到最后一步。最后一步（课后总结）只显示附件状态回显。
  const duringLastIndex = task.steps.reduce((found, item, index) => (item.stage === "during" ? index : found), -1);
  const uploadStepIndex = duringLastIndex >= 0 ? duringLastIndex : task.steps.length - 1;

  const updateStep = (index: number, patch: Partial<StepInput>) => setStepInputs(prev => ({ ...prev, [index]: { ...prev[index], ...patch } }));

  const setTableValue = (row: number, col: number, value: string) => {
    const cells = [...(stepInputs[currentStepIndex]?.table || Array<string>(tableRows * tableCols).fill(""))];
    cells[row * tableCols + col] = value;
    updateStep(currentStepIndex, { table: cells });
  };

  return (
    <div className="bidding-workspace">
      {/* 顶栏：与索赔工单同构的关卡标题条 */}
      <header className="outcome-workbench-heading bidding-heading">
        <div className="bidding-heading__back">
          <button type="button" onClick={() => setTask(null)}>← 工单列表</button>
          {go ? <button type="button" className="bidding-heading__hub" onClick={() => go("taskhub")}>任务工单</button> : null}
        </div>
        <div>
          <span className="section-kicker">WORK ORDER {task.code} · {task.title} · 课前/课中/课后</span>
          <h1>{task.title}</h1>
          <p>{task.workQuestion || task.overview}</p>
        </div>
        <span>{readOnly ? "成果已提交 · 只读" : task.duration || "按工单用时"}</span>
      </header>

      {/* 教师退回提示：被退回的成果可修改后重新提交 */}
      {!readOnly && task.myProgress?.reviewStatus === "returned" ? (
        <div className="bidding-returned-banner">
          <b>教师已退回本工单成果，请修改后重新提交。</b>
          {task.myProgress.teacherComment ? <span>退回原因：{task.myProgress.teacherComment}</span> : null}
          {typeof task.myProgress.teacherScore === "number" ? <span>上次评分：{task.myProgress.teacherScore} 分</span> : null}
        </div>
      ) : null}

      <div className="outcome-workbench-shell bidding-shell">
        {/* 阶段步骤条：课前→课中→课后 三段分组，已填写打 ✓（复用索赔工单航线样式） */}
        <nav className="outcome-gate-rail bidding-steprail" aria-label="阶段步骤导航">
          {STEP_STAGES.map(stageDef => {
            const stageSteps = task.steps
              .map((item, index) => ({ item, index }))
              .filter(({ item }) => stageOf(item) === stageDef.id);
            if (!stageSteps.length) return null;
            return (
              <Fragment key={stageDef.id}>
                <span className="bidding-steprail__stage"><b>{stageDef.label}</b><small>{stageDef.hint}</small></span>
                {stageSteps.map(({ item, index }) => {
                  const done = isStepFilled(item, stepInputs[index]);
                  const locked = !canEnterStep(index);
                  return (
                    <button type="button" key={item.order} className={`${index === currentStepIndex ? "active" : ""} ${done ? "done" : ""} ${locked ? "locked" : ""}`} onClick={() => goToStep(index)}>
                      <i>{done ? "✓" : locked ? "🔒" : item.order}</i>
                      <span><strong>{item.title}</strong><small>{typeof item.minutes === "number" ? `${item.minutes} 分钟` : done ? "已填写" : locked ? "先完成前置步骤" : "待填写"}</small></span>
                    </button>
                  );
                })}
              </Fragment>
            );
          })}

          {/* 教师推送资料：资源库绑定本工单（按阶段），点击前往资源包学习 */}
          {taskResources.length ? (
            <div className="bidding-rail-resources">
              <span className="bidding-steprail__stage"><b>教师推送资料</b><small>资源库 · 本工单专属</small></span>
              {taskResources.map(item => (
                <button type="button" key={item.deliveryId} className="bidding-rail-resource" onClick={() => go?.("resources")} title={`${item.description}（${item.teacherName} 老师推送）`}>
                  <i>{item.status === "completed" ? "✓" : "◈"}</i>
                  <span>
                    <strong>{item.title}</strong>
                    <small>{item.taskStage ? `${RESOURCE_STAGE_LABEL[item.taskStage]} · ` : ""}{item.durationMinutes} 分钟{item.required ? " · 必修" : ""}{item.status === "completed" ? " · 已完成" : ""}</small>
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </nav>

        {/* 主工作区：全宽放大，不与 AI 助教挤压 */}
        <main className="bidding-workmain">
          <details className="bidding-fold bidding-brief">
            <summary><span>任务简报</span><strong>目标 · 前置材料 · 成果要求</strong></summary>
            <div className="bidding-fold__body">
              <p>{task.overview}</p>
              <dl className="bidding-brief__goals">
                <div><dt>知识</dt><dd>{task.objectives.knowledge}</dd></div>
                <div><dt>能力</dt><dd>{task.objectives.ability}</dd></div>
                <div><dt>素质</dt><dd>{task.objectives.quality}</dd></div>
                <div><dt>成果</dt><dd>{task.objectives.deliverable}</dd></div>
              </dl>
              {task.prerequisite ? <p className="bidding-note"><b>前置材料：</b>{task.prerequisite}</p> : null}
              {task.deliverableNote ? <p className="bidding-note"><b>任务成果：</b>{task.deliverableNote}</p> : null}
            </div>
          </details>

          {/* 课前准备：建工先读/课前思考/课堂假设/知识支架/文件索引——课前训练模块对学生可见 */}
          {task.preparation ? (
            <details className="bidding-fold bidding-prep">
              <summary><span>课前准备</span><strong>{task.preparation.readingTitle || "先读 · 思考 · 知识准备"}</strong></summary>
              <div className="bidding-fold__body">
                {task.preparation.reading ? (
                  <div className="bidding-prep__reading">
                    {task.preparation.readingTitle ? <h4>{task.preparation.readingTitle}</h4> : null}
                    <p>{task.preparation.reading}</p>
                  </div>
                ) : null}
                {task.preparation.questions?.length ? (
                  <div className="bidding-prep__block">
                    <h4>课前思考</h4>
                    <ul className="bidding-prep__questions">{task.preparation.questions.map((question, index) => <li key={index}>{question}</li>)}</ul>
                  </div>
                ) : null}
                {task.preparation.microReading ? <p className="bidding-note"><b>课前核心阅读：</b>{task.preparation.microReading}</p> : null}
                {task.preparation.assumptions ? <p className="bidding-note"><b>课堂假设（本题教学约束）：</b>{task.preparation.assumptions}</p> : null}
                {task.preparation.resources ? <p className="bidding-note"><b>资源：</b>{task.preparation.resources}</p> : null}
                {task.preparation.scaffold?.length ? (
                  <div className="bidding-prep__block">
                    <h4>{task.preparation.scaffoldTitle || "知识支架"}</h4>
                    <div className="bidding-tablewrap">
                      <table className="bidding-table">
                        <thead><tr><th>关卡</th><th>名称</th><th>自查要点</th></tr></thead>
                        <tbody>{task.preparation.scaffold.map(row => <tr key={row.level}><td><b>{row.level}</b></td><td>{row.focus}</td><td>{row.action}</td></tr>)}</tbody>
                      </table>
                    </div>
                  </div>
                ) : null}
                {task.preparation.sevenDocs?.length ? (
                  <div className="bidding-prep__block">
                    <h4>{task.preparation.sevenDocsTitle || "文件索引"}</h4>
                    <div className="bidding-docindex">
                      {task.preparation.sevenDocs.map(doc => (
                        <div key={doc.category} className="bidding-docindex__item"><b>{doc.category}</b><span>{doc.point}</span></div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </details>
          ) : null}

          {task.caseData ? (
            <details className="bidding-fold bidding-casecard">
              <summary><span>案例数据</span><strong>总价 {fmtNumber(task.caseData.totalBid)} 元 · 计算依据</strong></summary>
              <div className="bidding-fold__body">
                <p className="bidding-note">投标总价固定为 <b>{fmtNumber(task.caseData.totalBid)}</b> 元；分项单价相对原测算价调整幅度不超过 ±10%（本题教学约束）。</p>
                <div className="bidding-tablewrap">
                  <table className="bidding-table">
                    <thead><tr><th>分项</th><th>清单工程量（m³）</th><th>预计实际工程量（m³）</th><th>原单价（元/m³）</th></tr></thead>
                    <tbody>
                      {task.caseData.items.map(item => (
                        <tr key={item.key}><td>{item.key} {item.name}</td><td>{fmtNumber(item.listQty)}</td><td>{fmtNumber(item.actualQty)}</td><td>{item.originalPrice}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {task.caseData.migration ? (
                  <details className="bidding-details">
                    <summary>迁移练习数据（总价固定 {fmtNumber(task.caseData.migration.totalBid)} 元）· 反向情境 A={fmtNumber(task.caseData.migration.reverse.actualA)}、B={fmtNumber(task.caseData.migration.reverse.actualB)}</summary>
                    <div className="bidding-tablewrap">
                      <table className="bidding-table">
                        <thead><tr><th>分项</th><th>清单量（m³）</th><th>预计实际量（m³）</th><th>原单价（元/m³）</th></tr></thead>
                        <tbody>
                          {task.caseData.migration.items.map(item => (
                            <tr key={item.key}><td>{item.key} {item.name}</td><td>{fmtNumber(item.listQty)}</td><td>{fmtNumber(item.actualQty)}</td><td>{item.originalPrice}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                ) : null}
              </div>
            </details>
          ) : null}

          {/* 当前步骤面板：工单内容 + 作答区（复用索赔关卡面板样式，全宽） */}
          <section className="outcome-gate-panel bidding-steppanel">
            <header>
              <div>
                <span className="section-kicker">STEP {step.order} / {task.steps.length}{typeof step.minutes === "number" ? ` · 建议 ${step.minutes} 分钟` : ""}{readOnly ? " · 成果已提交" : isStepFilled(step, answer) ? " · 本步已填写" : ""}</span>
                <h2>{step.title}</h2>
              </div>
              <strong className={filledCount === task.steps.length ? "ready" : ""}>{filledCount}<small>/{task.steps.length} 步</small></strong>
            </header>

            {readOnly ? (
              <div className="bidding-readonly-banner">
                <b>✓ 本关成果已提交，内容已锁定为只读</b>
                <span>下方是你提交的作答内容，可回顾核对；可返回工单列表继续其他工单。</span>
                <button type="button" onClick={() => setTask(null)}>返回工单列表 →</button>
              </div>
            ) : null}

            <div className="bidding-steppanel__content">
              {blanks > 0 ? (
                <div className="bidding-blankflow">
                  {step.body.split("____").map((fragment, fragmentIndex) => (
                    <span key={fragmentIndex}>
                      {fragment}
                      {fragmentIndex < blanks ? (
                        <input className="bidding-blank-input" disabled={readOnly} value={(answer.blanks || [])[fragmentIndex] || ""} placeholder="填入计算结果"
                          onChange={event => { const arr = [...(answer.blanks || Array<string>(blanks).fill(""))]; arr[fragmentIndex] = event.target.value; updateStep(currentStepIndex, { blanks: arr }); }} />
                      ) : null}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="bidding-steppanel__body">{step.body}</p>
              )}

              {step.bullets?.length ? <ul className="bidding-list">{step.bullets.map(item => <li key={item}>{item}</li>)}</ul> : null}

              <div className="bidding-answer">
                <label className="bidding-answer__label">{step.table ? "作答区 · 逐格填写" : step.checklist?.length ? "作答区 · 逐项勾选" : blanks ? "作答区 · 补全计算结果" : "作答区 · 填写成果要点"}</label>

                {step.table ? (
                  <div className="bidding-tablewrap">
                    <table className="bidding-fill-table">
                      <thead><tr>{step.table.headers.map(header => <th key={header}>{header}</th>)}</tr></thead>
                      <tbody>
                        {Array.from({ length: tableRows }).map((_, row) => (
                          <tr key={row}>
                            {step.table?.rowLabels ? <th scope="row">{step.table.rowLabels[row] ?? ""}</th> : null}
                            {Array.from({ length: tableCols }).map((_, col) => (
                              <td key={col}><input disabled={readOnly} value={(answer.table || [])[row * tableCols + col] || ""} placeholder="填写" onChange={event => setTableValue(row, col, event.target.value)} /></td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}

                {step.checklist?.length ? (
                  <ul className="bidding-checkrows">
                    {step.checklist.map((item, checkIndex) => (
                      <li key={item}>
                        <label>
                          <input type="checkbox" disabled={readOnly} checked={(answer.checks || [])[checkIndex] || false}
                            onChange={event => { const arr = [...(answer.checks || Array<boolean>(step.checklist!.length).fill(false))]; arr[checkIndex] = event.target.checked; updateStep(currentStepIndex, { checks: arr }); }} />
                          <span>{item}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : null}

                {!step.table && !step.checklist?.length && blanks === 0 ? (
                  <textarea className="bidding-answer__textarea" disabled={readOnly} value={answer.text || ""} rows={4} placeholder="填写你的结论、算式或成果要点（提交后作为本关成果记录）…"
                    onChange={event => updateStep(currentStepIndex, { text: event.target.value })} />
                ) : null}
              </div>

              {/* 成果文件上传：定位在课中最后一步（交付步，如"小组互查并提交"），与工单"课中交付"语义一致；最后一步（课后总结）只回显附件状态 */}
              {task.attachmentRequired && currentStepIndex === uploadStepIndex ? (
                <div className="bidding-attachment">
                  <div className="bidding-attachment__head">
                    <b>成果文件{readOnly ? "" : "（本步上传 · 提交前必传）"}</b>
                    <span>支持 Word（doc/docx）/ PDF，最大 20MB</span>
                  </div>
                  {attachment ? (
                    <div className="bidding-attachment__file">
                      <span className="bidding-attachment__name">{attachment.name}</span>
                      <small>{attachment.size >= 1024 * 1024 ? `${(attachment.size / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(attachment.size / 1024))}KB`}</small>
                      {!readOnly ? (
                        <label className="bidding-attachment__action">
                          <input type="file" accept=".doc,.docx,.pdf" hidden disabled={uploading}
                            onChange={event => { const file = event.target.files?.[0]; if (file) void uploadAttachment(file); event.target.value = ""; }} />
                          {uploading ? "上传中…" : "重新上传"}
                        </label>
                      ) : null}
                    </div>
                  ) : readOnly ? (
                    <p className="bidding-attachment__empty">未上传成果文件</p>
                  ) : (
                    <label className="bidding-attachment__drop">
                      <input type="file" accept=".doc,.docx,.pdf" hidden disabled={uploading}
                        onChange={event => { const file = event.target.files?.[0]; if (file) void uploadAttachment(file); event.target.value = ""; }} />
                      <b>{uploading ? "上传中…" : "＋ 选择并上传成果文件"}</b>
                      <span>{task.id === "bid-decision" ? "《投标决策书》（Word/PDF），附信息摘录、决策天平" : "《投标商务文件》（Word/PDF），附小组分工、自查清单"}</span>
                    </label>
                  )}
                </div>
              ) : null}

              {isLast ? (
                <div className="bidding-steppanel__final">
                  <h4>评价参考（合计 {task.evaluation.reduce((sum, item) => sum + item.score, 0)} 分）</h4>
                  <div className="bidding-tablewrap">
                    <table className="bidding-table">
                      <thead><tr><th>评价维度</th><th>分值</th><th>达标提示</th></tr></thead>
                      <tbody>
                        {task.evaluation.map(item => <tr key={item.dimension}><td>{item.dimension}</td><td>{item.score}</td><td>{item.tip}</td></tr>)}
                        <tr className="bidding-table__total"><td>合计</td><td>{task.evaluation.reduce((sum, item) => sum + item.score, 0)}</td><td>—</td></tr>
                      </tbody>
                    </table>
                  </div>

                  {task.review ? (
                    <div className="bidding-review">
                      <h4>任务回顾与建工心语</h4>
                      {task.review.items?.length ? (
                        <ul className="bidding-review__items">
                          {task.review.items.map((item, reviewIndex) => (
                            <li key={reviewIndex}>
                              {item.split("____").map((fragment, fragmentIndex, parts) => (
                                <span key={fragmentIndex}>
                                  {fragment}
                                  {fragmentIndex < parts.length - 1 ? (
                                    <input className="bidding-blank-input" disabled={readOnly} value={(answer.review || [])[reviewIndex] || ""} placeholder="填写"
                                      onChange={event => { const arr = [...(answer.review || Array<string>(task.review!.items!.length).fill(""))]; arr[reviewIndex] = event.target.value; updateStep(currentStepIndex, { review: arr }); }} />
                                  ) : null}
                                </span>
                              ))}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {task.review.correctionRecord ? <p className="bidding-note">{task.review.correctionRecord}</p> : null}
                      {task.review.integrity ? <p className="bidding-assumption">{task.review.integrity}</p> : null}
                      {task.review.submit ? <p className="bidding-note">{task.review.submit}</p> : null}
                      {task.review.afterClass ? <p className="bidding-note">{task.review.afterClass}</p> : null}
                    </div>
                  ) : null}

                  {/* 成果文件状态回显：上传操作在课中交付步（第 uploadStepIndex+1 步），本步只显示状态；未传时提供快捷返回 */}
                  {task.attachmentRequired ? (
                    <div className="bidding-attachment bidding-attachment--summary">
                      <div className="bidding-attachment__head">
                        <b>成果文件</b>
                        <span>上传入口在第 {uploadStepIndex + 1} 步「{task.steps[uploadStepIndex].title}」</span>
                      </div>
                      {attachment ? (
                        <div className="bidding-attachment__file">
                          <span className="bidding-attachment__name">{attachment.name}</span>
                          <small>{attachment.size >= 1024 * 1024 ? `${(attachment.size / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(attachment.size / 1024))} KB`}</small>
                          {!readOnly ? (
                            <button type="button" className="bidding-attachment__action bidding-attachment__back" onClick={() => goToStep(uploadStepIndex)}>返回第 {uploadStepIndex + 1} 步更换</button>
                          ) : null}
                        </div>
                      ) : (
                        <div className="bidding-attachment__missing">
                          <span>{readOnly ? "未上传成果文件。" : "尚未上传成果文件（提交前必传）。"}</span>
                          {!readOnly ? (
                            <button type="button" className="bidding-attachment__goback" onClick={() => goToStep(uploadStepIndex)}>← 返回第 {uploadStepIndex + 1} 步上传</button>
                          ) : null}
                        </div>
                      )}
                    </div>
                  ) : null}

                  <div className="bidding-submit-block">
                    {readOnly
                      ? (task.myProgress?.reviewStatus === "reviewed"
                        ? (
                          <div className="bidding-reviewed-tag">
                            <div className="bidding-submitted-tag">✓ 成果已审核 · 教师评分 <b>{task.myProgress.teacherScore ?? "—"}</b> 分</div>
                            {task.myProgress.teacherComment ? <p className="bidding-review-comment">教师评语：{task.myProgress.teacherComment}</p> : null}
                          </div>
                        )
                        : <div className="bidding-submitted-tag">✓ 本工单成果已提交 · 等待教师审核</div>)
                      : <button type="button" className="bidding-submit-btn" disabled={submitting} onClick={() => void submitTask()}>{submitting ? "提交中…" : task.myProgress?.reviewStatus === "returned" ? "修改完成，重新提交成果" : `提交「${task.title}」成果`}</button>}
                  </div>
                </div>
              ) : null}
            </div>

            <footer>
              <span>{readOnly ? "提交后的成果保持只读。" : savedAt ? `作答已自动保存 ${savedAt}（步骤进度实时同步教师端）` : "作答会自动保存，步骤进度实时同步两端统计。"}</span>
              <div className="bidding-stepnav">
                <button type="button" disabled={currentStepIndex === 0} onClick={() => goToStep(currentStepIndex - 1)}>← 上一步</button>
                <button type="button" className={`bidding-stepnav__next ${!isLast && !isStepFilled(step, answer) && !readOnly ? "pending" : ""}`} disabled={isLast} onClick={() => goToStep(currentStepIndex + 1)}>{isLast ? "最后一步 · 完成后提交成果" : isStepFilled(step, answer) ? "下一步 →" : "填写本步后可进入下一步 →"}</button>
              </div>
            </footer>
          </section>
        </main>

        {/* AI 助教：收纳到底部折叠栏（需要时展开，不与任务工作区挤压） */}
        <details className="outcome-support-rail bidding-agent-rail">
          <summary><span>需要帮助？</span><strong>询问本任务{task.agentRole.persona} · 作答自动同步</strong></summary>
          <div className="bidding-agent-rail__body">
            <p className="bidding-agent__boundary"><b>智能体边界：</b>{task.agentRole.boundary}</p>
            <div className="messages bidding-messages">
              {messages.map((message, index) => (
                <div key={index} className={`message ${message.role}`}>
                  <div className={`message-avatar ${message.role}`}>{message.role === "ai" ? <MascotAvatar size={30} /> : "学"}</div>
                  <div>{message.role === "ai" && !message.text ? <div className="typing"><i /><i /><i /></div> : <p>{message.text}</p>}</div>
                </div>
              ))}
              {thinking && messages[messages.length - 1]?.role !== "ai" ? (
                <div className="message ai"><div className="message-avatar ai"><MascotAvatar size={30} /></div><div className="typing"><i /><i /><i /></div></div>
              ) : null}
              {chatError ? <div className="chat-error"><b>连接未完成</b><span>{chatError}</span><button onClick={() => setChatError("")}>知道了</button></div> : null}
            </div>
            <div className="prompt-chips">
              <button disabled={thinking} onClick={() => void send(task.agentRole.helpPrompt)}>按工单方式求助</button>
              <button disabled={thinking} onClick={() => setInput("请检查我这一步有没有遗漏的地方")}>请检查我的遗漏</button>
            </div>
            <div className="chat-input">
              <textarea
                value={input}
                disabled={thinking}
                onChange={event => setInput(event.target.value)}
                onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); } }}
                placeholder="向智能体描述你的思路、疑问或已完成的部分…"
              />
              <button disabled={thinking || !input.trim()} onClick={() => void send()}>{thinking ? "分析中…" : "发送 ↑"}</button>
            </div>
            <small className="guardrail-note">智能体只按任务规则检查与提示，不替你完成成果或下最终结论；最终判断与计算需由你独立完成。</small>
          </div>
        </details>
      </div>
    </div>
  );
}
