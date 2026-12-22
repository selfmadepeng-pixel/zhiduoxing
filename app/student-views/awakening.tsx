"use client";

import { useEffect, useRef, useState } from "react";

import { TeacherDataState } from "../components/common";
import { useStudentBusinessCase, useStudentWorkOrder } from "../hooks";
import type { View } from "../types";

export function Awakening({ notify, go }: { notify: (text: string) => void; go: (view: View) => void }) {
  const workspace = useStudentWorkOrder(notify);
  const { caseInfo } = useStudentBusinessCase();
  const audioRef = useRef<HTMLAudioElement>(null);
  const speechRef = useRef<SpeechSynthesisUtterance | null>(null);
  const [activeScene, setActiveScene] = useState(0);
  const [viewedScenes, setViewedScenes] = useState(() => new Set<string>());
  const [caseOpen, setCaseOpen] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [runAccepted, setRunAccepted] = useState(false);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioAvailable, setAudioAvailable] = useState(false);
  const [audioProgress, setAudioProgress] = useState(0);
  const [audioDuration, setAudioDuration] = useState(18);

  useEffect(() => {
    const token = window.sessionStorage.getItem("qisi_session");
    fetch("/api/student/current-run", { headers: { Authorization: `Bearer ${token || ""}` } })
      .then(response => response.ok ? response.json() : null)
      .then(payload => setRunAccepted(Boolean(payload?.studentLearningRun?.status && payload.studentLearningRun.status !== "assigned")))
      .catch(() => {});
    return () => {
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      speechRef.current = null;
    };
  }, []);
  const briefingAudioUrl = workspace.data?.workOrder.briefing.audioUrl || "";
  const [prevBriefingUrl, setPrevBriefingUrl] = useState(briefingAudioUrl);
  if (prevBriefingUrl !== briefingAudioUrl) {
    setPrevBriefingUrl(briefingAudioUrl);
    setAudioAvailable(Boolean(briefingAudioUrl));
    setAudioProgress(0);
    setAudioPlaying(false);
  }

  if (workspace.loading) return <TeacherDataState loading error="" retry={workspace.refresh} />;
  if (workspace.error === "CASE_WORK_ORDER_NOT_FOUND" || !workspace.data) return <div className="page-stack"><div className="case-unreleased-state"><span className="section-kicker">CURRENT RUN · 当前教学实例</span><h2>教师尚未发布本轮任务</h2><p>任务发布后，岗位、案例和课前包会在这里同步出现。</p></div></div>;
  if (workspace.error) return <TeacherDataState loading={false} error={workspace.error} retry={workspace.refresh} />;

  const { workOrder } = workspace.data;
  const briefing = workOrder.briefing;
  const accepted = runAccepted || workspace.data.submission.status !== "draft";
  const firstProcedure = workOrder.procedure[0];
  const sceneCards = [
    { id: "case-focus", symbol: "↗", signal: "争议焦点", title: "现场发生了什么", detail: workOrder.case.disputeTitle, consequence: "先识别事实变化及其来源，再判断本轮任务需要解决的核心问题。" },
    { id: "role", symbol: "◎", signal: "岗位边界", title: "你代表谁判断", detail: `你将以“${workOrder.case.role}”身份参与本案。`, consequence: "判断应符合岗位职责，区分事实、合同依据与立场表达。" },
    { id: "procedure", symbol: "◷", signal: firstProcedure?.day || "程序要求", title: firstProcedure?.title || "先看程序要求", detail: firstProcedure?.detail || briefing.script, consequence: "程序与实体理由同样重要，关键动作需要留下可核对的时间和过程记录。" },
    { id: "deliverable", symbol: "▤", signal: "成果证据", title: "最终要交付什么", detail: workOrder.case.deliverable, consequence: "后续每项判断和计算都要成为最终成果中可复核的一条证据。" },
  ];
  const scene = sceneCards[activeScene];

  const speakBriefing = () => {
    if (!("speechSynthesis" in window) || !briefing?.script) {
      notify("当前任务还没有可播放的语音，请阅读同版本文字预告");
      return;
    }
    if (audioPlaying) {
      window.speechSynthesis.cancel();
      speechRef.current = null;
      setAudioPlaying(false);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(briefing.script);
    const voices = window.speechSynthesis.getVoices();
    utterance.voice = voices.find(voice => voice.lang.toLowerCase() === "zh-cn" && /huihui|xiaoxiao|yaoyao|female/i.test(voice.name))
      || voices.find(voice => voice.lang.toLowerCase().startsWith("zh"))
      || null;
    utterance.lang = "zh-CN";
    utterance.rate = .92;
    utterance.onstart = () => setAudioPlaying(true);
    utterance.onend = () => { setAudioPlaying(false); setAudioProgress(100); speechRef.current = null; };
    utterance.onerror = () => { setAudioPlaying(false); speechRef.current = null; notify("任务语音播放失败，请阅读文字预告"); };
    speechRef.current = utterance;
    window.speechSynthesis.speak(utterance);
  };

  const toggleAudio = async () => {
    const audio = audioRef.current;
    if (!audioAvailable || !audio) { speakBriefing(); return; }
    if (!audio.paused) { audio.pause(); setAudioPlaying(false); return; }
    try { await audio.play(); setAudioPlaying(true); }
    catch { setAudioAvailable(false); speakBriefing(); }
  };

  const revealScene = (index: number) => {
    setActiveScene(index);
    setViewedScenes(current => new Set(current).add(sceneCards[index].id));
  };

  const acceptMission = async () => {
    if (accepted) { go("diagnosis"); return; }
    setAccepting(true);
    try {
      const token = window.sessionStorage.getItem("qisi_session");
      const response = await fetch("/api/student/challenge/accept", {
        method: "POST",
        headers: { Authorization: `Bearer ${token || ""}`, "Content-Type": "application/json" },
        body: JSON.stringify({ sceneIds: [...viewedScenes], briefingPlayed: audioProgress > 0 }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "接单失败");
      setRunAccepted(true);
      notify("任务已接受，接下来用快速诊断确定本轮学习起点");
      window.dispatchEvent(new Event("qisi:progress-updated"));
      go("diagnosis");
    } catch (error) { notify(error instanceof Error ? error.message : "接单失败"); }
    finally { setAccepting(false); }
  };

  return <div className="page-stack mission-intake-page">
    <section className="mission-intake-hero">
      <div className="mission-intake-copy">
        <span className="section-kicker">MISSION BRIEFING · 60 秒任务唤醒</span>
        <h1>先看清任务，再决定从哪里开始。</h1>
        <p>{workOrder.case.disputeTitle}</p>
        <dl><div><dt>你的岗位</dt><dd>{workOrder.case.role}</dd></div><div><dt>最终成果</dt><dd>{workOrder.case.deliverable}</dd></div><div><dt>任务编号</dt><dd>{workOrder.code}</dd></div></dl>
      </div>
      <div className={`mission-voice-card ${audioPlaying ? "playing" : ""}`}>
        {briefing.audioUrl && <audio ref={audioRef} src={briefing.audioUrl} preload="metadata" onLoadedMetadata={event => { setAudioAvailable(true); setAudioDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 18); }} onError={() => setAudioAvailable(false)} onTimeUpdate={event => setAudioProgress(event.currentTarget.duration ? event.currentTarget.currentTime / event.currentTarget.duration * 100 : 0)} onEnded={() => { setAudioPlaying(false); setAudioProgress(100); }} />}
        <button type="button" onClick={() => void toggleAudio()} aria-label={audioPlaying ? "暂停任务语音" : "播放任务语音"}>{audioPlaying ? "Ⅱ" : "▶"}</button>
        <div><span>项目经理任务预告</span><strong>{audioPlaying ? "正在播放" : audioAvailable ? "点击听取任务背景" : "同版本文字 · 点击系统朗读"}</strong><em><i style={{ width: `${audioProgress}%` }} /></em></div>
        <time>{audioAvailable ? `${Math.round(audioDuration)}s` : "文字"}</time>
      </div>
    </section>

    <section className="mission-clue-section">
      <header><div><span className="section-kicker">FIELD SIGNALS · 现场线索</span><h2>四个信号，帮你快速进入角色。</h2><p>点击线索查看它会影响什么；不判对错，也不影响接单。</p></div><span>{viewedScenes.size}<small>/4 已查看</small></span></header>
      <div className="mission-clue-grid">{sceneCards.map((item, index) => <button type="button" key={item.id} className={`${activeScene === index ? "active" : ""} ${viewedScenes.has(item.id) ? "viewed" : ""}`} onClick={() => revealScene(index)}><i>{item.symbol}</i><span>{item.title}</span><strong>{item.signal}</strong><b>{viewedScenes.has(item.id) ? "已查看" : "查看线索"}</b></button>)}</div>
      <article className="mission-clue-detail"><div><span>{scene.symbol}</span><small>当前线索</small></div><section><h3>{scene.title}</h3><p>{scene.detail}</p></section><aside><span>这意味着</span><p>{scene.consequence}</p></aside></article>
    </section>

    <section className="mission-contract-card">
      <div><span className="section-kicker">ROLE CONFIRMATION · 岗位确认</span><h2>你将以“{workOrder.case.role}”身份完成本轮任务。</h2><p>接单只表示你理解岗位、成果和任务要求；下一步诊断才会确定知识点状态和学习支架。</p></div>
      <dl><div><dt>成果</dt><dd>{workOrder.case.deliverable}</dd></div><div><dt>案例</dt><dd>{workOrder.case.disputeTitle}</dd></div><div><dt>截止</dt><dd>{caseInfo.deadline}</dd></div></dl>
      <footer><button type="button" className="secondary-button" onClick={() => setCaseOpen(true)}>查看案卷材料</button><button type="button" className="primary-button" disabled={accepting} onClick={() => void acceptMission()}>{accepting ? "正在接单…" : accepted ? "已接单，进入能力诊断 →" : "接受任务，开始诊断 →"}</button></footer>
    </section>

    {caseOpen && <div className="challenge-case-overlay" role="dialog" aria-modal="true" aria-label="案例档案" onClick={event => { if (event.currentTarget === event.target) setCaseOpen(false); }}><article><header><div><span className="section-kicker">CASE DOSSIER · 案例档案</span><h2>{workOrder.case.disputeTitle}</h2></div><button type="button" onClick={() => setCaseOpen(false)} aria-label="关闭">×</button></header><p>{workOrder.case.background}</p><h3>参与方</h3><div className="challenge-case-parties">{caseInfo.parties.map(item => <section key={`${item.role}-${item.name}`}><span>{item.role}</span><strong>{item.name}</strong><p>{item.stance}</p></section>)}</div><h3>证据目录</h3><ul>{caseInfo.evidence.map(item => <li key={item.code}><b>{item.code}</b><span>{item.name}<small>{item.purpose}</small></span><em>{item.status}</em></li>)}</ul></article></div>}
  </div>;
}
