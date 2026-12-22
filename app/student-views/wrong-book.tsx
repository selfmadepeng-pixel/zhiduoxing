"use client";

import { useEffect, useState } from "react";

import { TeacherDataState } from "../components/common";
import { useStudentCapabilities } from "../hooks";
import type { QuestionPresentationType, StudentView } from "../types";

type PracticeQuestion = {
  id: number; position: number; stem: string; options: string[]; knowledgePoint: string;
  presentationType: QuestionPresentationType; presentationTypeLabel: string; answerUnit: string;
  correctIndex?: number; correctAnswers: number[]; numericAnswer?: number | null; explanation: string;
  studentAnswer?: unknown; correct?: boolean;
};
type LearningSummary = { score: number; overview: string; strengths: string[]; reviewPoints: string[]; nextAction: string; source: "ai" | "rule" };
type SmartSupport = { recommendationId: number; status: string; title: string; reason: string; currentScore: number; targetScore: number; wrongPoints: string[]; durationMinutes: number; deliveryId: number | null; completedAt: string | null };
type Exercise = { id: number; title: string; caseTitle?: string; status: string; completed: boolean; score: number | null; completedAt: string | null; questions: PracticeQuestion[]; learningSummary?: LearningSummary | null; support?: SmartSupport | null };

function practiceAnswerIndexes(answer: unknown) {
  const values = Array.isArray(answer)
    ? answer
    : answer === null || answer === undefined || String(answer).trim() === ""
      ? []
      : [answer];
  return values.map(Number).filter(Number.isInteger);
}

function formatPracticeAnswer(question: PracticeQuestion, answer: unknown) {
  if (question.presentationType === "calculation") {
    if (answer === null || answer === undefined || String(answer).trim() === "") return "未作答";
    return `${answer}${question.answerUnit ? ` ${question.answerUnit}` : ""}`;
  }
  const indexes = practiceAnswerIndexes(answer);
  if (!indexes.length) return "未作答";
  if (question.presentationType === "evidence_order") {
    return indexes.map((index, position) => `${position + 1}. ${question.options[index] || `选项 ${index + 1}`}`).join(" → ");
  }
  return indexes.map(index => `${String.fromCharCode(65 + index)}. ${question.options[index] || `选项 ${index + 1}`}`).join("；");
}

function correctPracticeAnswer(question: PracticeQuestion) {
  if (question.presentationType === "calculation") return question.numericAnswer;
  if (question.presentationType === "multiple_choice") return question.correctAnswers;
  if (question.presentationType === "evidence_order") return question.correctAnswers.length ? question.correctAnswers : question.options.map((_, index) => index);
  return question.correctIndex;
}

function hasPracticeAnswer(question: PracticeQuestion, answer: unknown) {
  if (question.presentationType === "calculation") return answer !== null && answer !== undefined && String(answer).trim() !== "";
  if (question.presentationType === "evidence_order") return Array.isArray(answer) && answer.length === question.options.length;
  return practiceAnswerIndexes(answer).length > 0;
}

function isPracticeAnswerComplete(question: PracticeQuestion, answer: unknown, confirmed = false) {
  return confirmed && hasPracticeAnswer(question, answer);
}

function emptyPracticeAnswer(question: PracticeQuestion) {
  if (question.presentationType === "multiple_choice") return [];
  if (question.presentationType === "evidence_order") {
    const correct = question.correctAnswers && question.correctAnswers.length ? question.correctAnswers : question.options.map((_, index) => index);
    const indices = [...correct];
    for (let i = indices.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [indices[i], indices[j]] = [indices[j], indices[i]]; }
    if (indices.join(",") === correct.join(",") && indices.length > 1) { [indices[0], indices[1]] = [indices[1], indices[0]]; }
    return indices;
  }
  if (question.presentationType === "calculation") return "";
  return null;
}

function practiceHint(question: PracticeQuestion) {
  if (question.presentationType === "calculation") return `先核对“${question.knowledgePoint}”对应的计算口径、数据来源和单位。`;
  if (question.presentationType === "evidence_order") return `先按事实发生、程序履行和证明关系梳理“${question.knowledgePoint}”。`;
  return `先核对“${question.knowledgePoint}”涉及的合同依据、案例事实与责任边界。`;
}

export function WrongBook({ notify, go }: { notify: (text: string) => void; go: (view: StudentView) => void }) {
  const capability = useStudentCapabilities();
  const [exercise, setExercise] = useState<Exercise | null>(null);
  const [exercises, setExercises] = useState<Array<{ id: number; title: string; completed: boolean }>>([]);
  const [exerciseError, setExerciseError] = useState("");
  const [answers, setAnswers] = useState<unknown[]>([]);
  const [exerciseLoading, setExerciseLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [postclassLocked, setPostclassLocked] = useState(false);
  const [unlockReason, setUnlockReason] = useState("");
  const [activeReviewId, setActiveReviewId] = useState<number | null>(null);
  const [activeAnswerId, setActiveAnswerId] = useState<number | null>(null);
  const [confirmedAnswers, setConfirmedAnswers] = useState<boolean[]>([]);

  const loadExercise = async (paperId?: number) => {
    setExerciseLoading(true);
    setExerciseError("");
    try {
      const token = window.sessionStorage.getItem("qisi_session");
      const response = await fetch(`/api/student/postclass-exercise${paperId ? `?paperId=${paperId}` : ""}`, { headers: { Authorization: `Bearer ${token || ""}` } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "课后练习加载失败");
      const next = data.exercise || null;
      setExercises(data.exercises || []);
      setExercise(next);
      setPostclassLocked(Boolean(data.locked && (data.exercises || []).length));
      setUnlockReason(data.reason || "");
      if (next?.completed) {
        const firstReview = next.questions.find((question: PracticeQuestion) => !question.correct) || next.questions[0];
        setActiveReviewId(firstReview?.id || null);
      }
      if (next && !next.completed) {
        setActiveAnswerId(next.questions[0]?.id || null);
        setConfirmedAnswers(next.questions.map(() => false));
        setAnswers(next.questions.map((question: PracticeQuestion) => emptyPracticeAnswer(question)));
      }
    } catch (error) { setExerciseError(error instanceof Error ? error.message : "课后练习加载失败"); }
    finally { setExerciseLoading(false); }
  };

  useEffect(() => { const timer = window.setTimeout(() => void loadExercise(), 0); return () => window.clearTimeout(timer); }, []);

  const setAnswer = (index: number, value: unknown) => {
    setAnswers(current => current.map((item, itemIndex) => itemIndex === index ? value : item));
    setConfirmedAnswers(current => current.map((item, itemIndex) => itemIndex === index ? false : item));
  };
  const toggleMultiple = (questionIndex: number, optionIndex: number) => {
    const current = Array.isArray(answers[questionIndex]) ? answers[questionIndex] as number[] : [];
    setAnswer(questionIndex, current.includes(optionIndex) ? current.filter(value => value !== optionIndex) : [...current, optionIndex]);
  };
  const moveEvidence = (questionIndex: number, position: number, direction: -1 | 1) => {
    const current = [...(answers[questionIndex] as number[])];
    const target = position + direction;
    if (target < 0 || target >= current.length) return;
    [current[position], current[target]] = [current[target], current[position]];
    setAnswer(questionIndex, current);
  };
  const confirmActiveAnswer = () => {
    if (!activeAnswerQuestion || activeAnswerIndex < 0 || !hasPracticeAnswer(activeAnswerQuestion, activeAnswer)) {
      notify("请先完成本题作答");
      return;
    }
    setConfirmedAnswers(current => current.map((item, index) => index === activeAnswerIndex ? true : item));
  };
  const resetActiveAnswer = () => {
    if (!activeAnswerQuestion || activeAnswerIndex < 0) return;
    setAnswers(current => current.map((item, index) => index === activeAnswerIndex ? emptyPracticeAnswer(activeAnswerQuestion) : item));
    setConfirmedAnswers(current => current.map((item, index) => index === activeAnswerIndex ? false : item));
  };

  const submit = async () => {
    if (!exercise) return;
    setBusy(true);
    try {
      const token = window.sessionStorage.getItem("qisi_session");
      const response = await fetch(`/api/student/postclass-exercise/${exercise.id}/submit`, {
        method: "POST", headers: { Authorization: `Bearer ${token || ""}`, "Content-Type": "application/json" }, body: JSON.stringify({ answers }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "课后练习提交失败");
      notify(data.message); window.dispatchEvent(new Event("qisi:progress-updated")); await loadExercise(exercise.id);
    } catch (error) { notify(error instanceof Error ? error.message : "课后练习提交失败"); }
    finally { setBusy(false); }
  };

  if (capability.loading || exerciseLoading) return <TeacherDataState loading error="" retry={() => { capability.refresh(); void loadExercise(); }} />;
  if (capability.error || !capability.data) return <TeacherDataState loading={false} error={capability.error || "课后反馈加载失败"} retry={capability.refresh} />;
  if (exerciseError) return <TeacherDataState loading={false} error={exerciseError} retry={() => void loadExercise(exercise?.id)} />;
  const feedback = capability.data.postclass;
  const reviewQuestions = exercise?.completed ? exercise.questions.filter(question => !question.correct) : [];
  const activeReviewQuestion = exercise?.completed ? exercise.questions.find(question => question.id === activeReviewId) || reviewQuestions[0] || exercise.questions[0] : null;
  const activeReviewIndex = activeReviewQuestion && exercise ? exercise.questions.findIndex(question => question.id === activeReviewQuestion.id) : -1;
  const activeAnswerQuestion = exercise && !exercise.completed ? exercise.questions.find(question => question.id === activeAnswerId) || exercise.questions[0] : null;
  const activeAnswerIndex = activeAnswerQuestion && exercise ? exercise.questions.findIndex(question => question.id === activeAnswerQuestion.id) : -1;
  const activeAnswer = activeAnswerIndex >= 0 ? answers[activeAnswerIndex] : null;
  const activeAnswerIndexes = practiceAnswerIndexes(activeAnswer);
  const answeredCount = exercise && !exercise.completed
    ? exercise.questions.filter((question, index) => isPracticeAnswerComplete(question, answers[index], confirmedAnswers[index])).length
    : 0;
  const activeAnswerConfirmed = activeAnswerIndex >= 0 && Boolean(confirmedAnswers[activeAnswerIndex]);

  return (
    <div className={`page-stack postclass-feedback-page${exercise && !exercise.completed ? " is-immersive" : ""}`}>
      {exercises.length > 0 && <label className="panel">本轮课后任务 · 已完成 {exercises.filter(item => item.completed).length}/{exercises.length}
        <select aria-label="选择本轮课后练习" value={exercise?.id || exercises[0]?.id || ""} disabled={busy || postclassLocked} onChange={event => {
          if (exercise && !exercise.completed && answers.some(answer => Array.isArray(answer) ? answer.length > 0 : answer !== null && answer !== "") && !window.confirm("当前作答尚未提交，切换练习会清除本页输入。是否继续？")) return;
          void loadExercise(Number(event.target.value));
        }}>{exercises.map(item => <option key={item.id} value={item.id}>{item.completed ? "已完成" : "待完成"} · {item.title}</option>)}</select>
      </label>}
      {(!exercise || exercise.completed) && <header className="postclass-feedback-hero">
        <div><span className="section-kicker">AFTER CLASS · 课后检测</span><h1>{exercise?.completed ? "练习完成，核对结果。" : postclassLocked ? "成果审核后，再完成课后检测。" : "逐题完成本轮练习。"}</h1><p>{exercise?.completed ? "查看本人答案、正确答案和 AI 学习小结。" : postclassLocked ? "先完成四关任务；教师发布成果评价后，这里会自动开放。" : "一次只处理一道题，完成全部题目后统一提交。"}</p></div>
        <span className={exercise?.completed ? "postclass-status is-ready" : "postclass-status"}>{exercise ? exercise.completed ? `${exercise.score} 分` : `${answeredCount}/${exercise.questions.length} 已完成` : postclassLocked ? "等待成果审核" : "等待教师发布"}</span>
      </header>}

      {postclassLocked ? (
        <section className="postclass-feedback-card postclass-empty postclass-locked"><span className="section-kicker">解锁条件</span><h2>等待教师发布成果审核</h2><p>{unlockReason || "完成四关任务并等待教师发布成果审核后开放"}。课后检测已经随本轮教学包准备好，无需重复选择案例或题目。</p><button className="primary-button" onClick={() => go("path")}>返回任务路线 →</button></section>
      ) : !exercise ? (
        <section className="postclass-feedback-card postclass-empty"><h2>当前还没有课后练习</h2><p>教师发布后会自动出现在这里，无需你选择案例。</p><button className="primary-button" onClick={() => go("profile")}>先查看成长画像 →</button></section>
      ) : exercise.completed && activeReviewQuestion ? (
        <div className="postclass-completed-layout">
          <section className="postclass-practice-card postclass-review-workspace">
            <header><div><span>本轮复盘</span><h2>{exercise.title}</h2></div><strong>{exercise.score} 分</strong></header>
            <div className="postclass-review-summary">
              <div><span>共 {exercise.questions.length} 题</span><strong>{exercise.questions.filter(question => question.correct).length} 题已掌握</strong></div>
              <div className={reviewQuestions.length ? "needs-review" : "all-clear"}><span>复盘重点</span><strong>需回顾 {reviewQuestions.length} 题</strong></div>
            </div>
            <nav className="postclass-review-index" aria-label="课后练习题目索引">
              <span>选择一道题查看答案</span>
              <div>{exercise.questions.map(question => <button key={question.id} className={`${question.id === activeReviewQuestion.id ? "active" : ""} ${question.correct ? "correct" : "wrong"}`} onClick={() => setActiveReviewId(question.id)} aria-label={`第 ${question.position} 题，${question.correct ? "正确" : "需回顾"}`}>{String(question.position).padStart(2, "0")}</button>)}</div>
            </nav>
            <article className={`postclass-review-detail ${activeReviewQuestion.correct ? "is-correct" : "is-wrong"}`}>
              <div className="postclass-question-head"><b>{String(activeReviewQuestion.position).padStart(2, "0")}</b><div><span>{activeReviewQuestion.presentationTypeLabel} · {activeReviewQuestion.knowledgePoint}</span><h3>{activeReviewQuestion.stem}</h3></div><em>{activeReviewQuestion.correct ? "回答正确" : "需要回顾"}</em></div>
              {activeReviewQuestion.presentationType !== "calculation" && activeReviewQuestion.presentationType !== "evidence_order" && <div className="postclass-options review-options">{activeReviewQuestion.options.map((option, optionIndex) => {
                const studentIndexes = practiceAnswerIndexes(activeReviewQuestion.studentAnswer);
                const correctAnswer = correctPracticeAnswer(activeReviewQuestion);
                const correctIndexes = practiceAnswerIndexes(correctAnswer);
                return <button key={option} disabled className={`${studentIndexes.includes(optionIndex) ? "selected" : ""} ${correctIndexes.includes(optionIndex) ? "is-answer" : ""}`}><i>{String.fromCharCode(65 + optionIndex)}</i><span>{option}</span></button>;
              })}</div>}
              <div className="postclass-answer-review" aria-label="本人答案与正确答案对照"><div><span>本人答案</span><strong>{formatPracticeAnswer(activeReviewQuestion, activeReviewQuestion.studentAnswer)}</strong></div><div className="is-reference"><span>正确答案</span><strong>{formatPracticeAnswer(activeReviewQuestion, correctPracticeAnswer(activeReviewQuestion))}</strong></div></div>
              <div className="postclass-explanation"><strong>为什么</strong><p>{activeReviewQuestion.explanation || "暂无解析，请结合案例材料和课堂量规复核。"}</p></div>
              <footer><button disabled={activeReviewIndex <= 0} onClick={() => setActiveReviewId(exercise.questions[activeReviewIndex - 1]?.id || null)}>← 上一题</button><span>{activeReviewIndex + 1} / {exercise.questions.length}</span><button disabled={activeReviewIndex >= exercise.questions.length - 1} onClick={() => setActiveReviewId(exercise.questions[activeReviewIndex + 1]?.id || null)}>下一题 →</button></footer>
            </article>
            <footer><p>一次只复盘一道题，题号颜色帮助你快速找到薄弱点。</p><button className="primary-button" onClick={() => go("profile")}>查看我的成长 →</button></footer>
          </section>
          {(exercise.learningSummary || exercise.support) && <aside className="postclass-completed-aside">
            {exercise.learningSummary && <section className="postclass-ai-summary postclass-ai-summary-compact">
              <header><div><span>AI 学习小结</span><h2>这轮你学会了什么</h2></div><strong>AI</strong></header>
              <p>{exercise.learningSummary.overview}</p>
              <div><article><span>已经掌握</span><ul>{exercise.learningSummary.strengths.map(item=><li key={item}>{item}</li>)}</ul></article><article><span>需要回顾</span>{exercise.learningSummary.reviewPoints.length?<ul>{exercise.learningSummary.reviewPoints.map(item=><li key={item}>{item}</li>)}</ul>:<p>本轮暂无明显薄弱点</p>}</article></div>
              <footer><span>下一步</span><p>{exercise.learningSummary.nextAction}</p></footer>
            </section>}
            {exercise.support && <section className={`postclass-smart-support is-${exercise.support.status}`}>
              <header><div><span>SMART SUPPORT · 智帮扶</span><h2>本轮只补这一项</h2></div><strong>{exercise.support.currentScore}<small>/ {exercise.support.targetScore}</small></strong></header>
              <h3>{exercise.support.title}</h3>
              <p>{exercise.support.reason}</p>
              {exercise.support.wrongPoints.length > 0 && <ul>{exercise.support.wrongPoints.slice(0, 3).map(point => <li key={point}>{point}</li>)}</ul>}
              <footer>{exercise.support.status === "pending" ? <><span>等待老师确认后推送</span><small>预计 {exercise.support.durationMinutes} 分钟</small></> : exercise.support.status === "completed" ? <><span>补强已完成，成长画像已更新</span><button onClick={() => go("profile")}>查看成长 →</button></> : <><span>老师已确认 · 预计 {exercise.support.durationMinutes} 分钟</span><button onClick={() => go("kit")}>开始本轮补强 →</button></>}</footer>
            </section>}
          </aside>}
        </div>
      ) : activeAnswerQuestion ? (
        <section className="postclass-immersive-workspace">
          <header className="postclass-immersive-case">
            <div><span>当前研判案例</span><h1>{exercise.caseTitle || exercise.title}</h1><small>{exercise.title}</small></div>
            <strong>第 {activeAnswerQuestion.position} 题</strong>
          </header>
          <aside className="postclass-immersive-hint"><strong>审查提示：</strong><span>{practiceHint(activeAnswerQuestion)}</span></aside>
          <article className={`postclass-immersive-question${activeAnswerConfirmed ? " is-confirmed" : ""}`}>
            <header><div><span>{activeAnswerQuestion.presentationTypeLabel}</span><small>{activeAnswerQuestion.knowledgePoint} · {String(activeAnswerQuestion.position).padStart(2, "0")}/{String(exercise.questions.length).padStart(2, "0")}</small></div><em>{activeAnswerConfirmed ? "已确认" : "待确认"}</em></header>
            <h2>{activeAnswerQuestion.stem}</h2>
            {activeAnswerQuestion.presentationType === "calculation" ? <label className="postclass-calc"><span>计算结果</span><input type="number" value={String(activeAnswer ?? "")} disabled={activeAnswerConfirmed} onChange={event => setAnswer(activeAnswerIndex, event.target.value)} /><i>{activeAnswerQuestion.answerUnit}</i></label> : activeAnswerQuestion.presentationType === "evidence_order" ? <div className="postclass-order" aria-label="证据排序题">{activeAnswerIndexes.map((optionIndex, position) => <div key={`${activeAnswerQuestion.id}-${optionIndex}`}><b>{position + 1}</b><span>{activeAnswerQuestion.options[optionIndex]}</span><aside><button onClick={() => moveEvidence(activeAnswerIndex, position, -1)} disabled={activeAnswerConfirmed || position === 0}>↑</button><button onClick={() => moveEvidence(activeAnswerIndex, position, 1)} disabled={activeAnswerConfirmed || position === activeAnswerIndexes.length - 1}>↓</button></aside></div>)}</div> : <div className="postclass-options postclass-immersive-options">{activeAnswerQuestion.options.map((option, optionIndex) => { const checked = activeAnswerIndexes.includes(optionIndex); return <button key={option} className={checked ? "selected" : ""} disabled={activeAnswerConfirmed} onClick={() => activeAnswerQuestion.presentationType === "multiple_choice" ? toggleMultiple(activeAnswerIndex, optionIndex) : setAnswer(activeAnswerIndex, optionIndex)}><i>{activeAnswerQuestion.presentationType === "multiple_choice" ? checked ? "✓" : "□" : String.fromCharCode(65 + optionIndex)}</i><span>{option}</span></button>; })}</div>}
          </article>
          <footer className="postclass-immersive-actions">
            <div><button disabled={activeAnswerIndex <= 0} onClick={() => setActiveAnswerId(exercise.questions[activeAnswerIndex - 1]?.id || null)}>← 上一题</button><button onClick={resetActiveAnswer}>↺ 重选</button></div>
            <div><button className="confirm-answer" disabled={!hasPracticeAnswer(activeAnswerQuestion, activeAnswer) || activeAnswerConfirmed} onClick={confirmActiveAnswer}>{activeAnswerConfirmed ? "已确认作答" : "确认作答"}</button>{activeAnswerIndex < exercise.questions.length - 1 ? <button className="next-answer" disabled={!activeAnswerConfirmed} onClick={() => setActiveAnswerId(exercise.questions[activeAnswerIndex + 1]?.id || null)}>下一题 →</button> : <button className="next-answer" disabled={busy || answeredCount !== exercise.questions.length} onClick={() => void submit()}>{busy ? "提交中…" : "提交练习 →"}</button>}</div>
          </footer>
          <nav className="postclass-immersive-progress" aria-label="课后练习进度">{exercise.questions.map((question, index) => { const confirmed = isPracticeAnswerComplete(question, answers[index], confirmedAnswers[index]); return <button key={question.id} className={`${question.id === activeAnswerQuestion.id ? "current" : ""}${confirmed ? " complete" : ""}`} onClick={() => setActiveAnswerId(question.id)} aria-label={`第 ${question.position} 题，${confirmed ? "已确认" : "未确认"}`}><span>{confirmed ? "✓" : question.position}</span></button>; })}<p><strong>{answeredCount}</strong> / {exercise.questions.length} 题已确认</p></nav>
        </section>
      ) : null}

      {feedback.reviewed && <section className="postclass-teacher-note"><span>教师评价</span><p>{feedback.teacherComment}</p><small>下个案例留意：{feedback.nextFocus}</small></section>}
    </div>
  );
}
