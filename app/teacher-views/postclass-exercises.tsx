"use client";

import { teacherFetch } from "../teacher-context";

import { useEffect, useState } from "react";

import type { BankQuestion } from "../types";

export function TeacherPostclassExercises({ notify }: { notify: (text: string) => void }) {
  const [questions, setQuestions] = useState<BankQuestion[]>([]);
  const [teachingCase, setTeachingCase] = useState<{ id: number; title: string } | null>(null);
  const [typeFilter, setTypeFilter] = useState("all");
  const [difficultyFilter, setDifficultyFilter] = useState("all");
  const [questionSearch, setQuestionSearch] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [title, setTitle] = useState("本轮案例 · 课后巩固练习");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const token = typeof window !== "undefined" ? window.sessionStorage.getItem("qisi_session") : "";

  const load = async () => {
    setLoading(true);
    try {
      const response = await teacherFetch("/api/teacher/questions", { headers: { Authorization: `Bearer ${token || ""}` } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "课后题库加载失败");
      const teachingCase = data.teachingCase || null;
      const available = teachingCase
        ? (data.questions || []).filter((question: BankQuestion) => question.status === "approved" && question.caseId === teachingCase.id)
        : [];
      setTeachingCase(teachingCase);
      setQuestions(available);
      setSelected(current => current.filter(id => available.some((question: BankQuestion) => question.id === id)));
    } catch (error) { notify(error instanceof Error ? error.message : "课后题库加载失败"); }
    finally { setLoading(false); }
  };

  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, []);

  const toggle = (id: number) => setSelected(current => {
    if (current.includes(id)) return current.filter(value => value !== id);
    if (current.length >= 10) { notify("一套课后练习最多选择 10 题"); return current; }
    return [...current, id];
  });

  const publish = async () => {
    if (selected.length < 3) return notify("请至少选择 3 道课后题");
    setBusy(true);
    try {
      const response = await teacherFetch("/api/teacher/postclass/publish", {
        method: "POST", headers: { Authorization: `Bearer ${token || ""}`, "Content-Type": "application/json" },
        body: JSON.stringify({ title, questionIds: selected }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "发布失败");
      notify(data.message); setSelected([]);
    } catch (error) { notify(error instanceof Error ? error.message : "发布失败"); }
    finally { setBusy(false); }
  };

  const typeCounts = selected.map(id => questions.find(question => question.id === id)?.presentationType).reduce<Record<string, number>>((counts, type) => {
    if (type) counts[type] = (counts[type] || 0) + 1;
    return counts;
  }, {});
  const filteredQuestions = questions.filter(question => {
    if (typeFilter !== "all" && question.presentationType !== typeFilter) return false;
    if (difficultyFilter !== "all" && question.difficulty !== difficultyFilter) return false;
    const keyword = questionSearch.trim().toLowerCase();
    return !keyword || question.stem.toLowerCase().includes(keyword) || question.knowledgePoint.toLowerCase().includes(keyword);
  });
  const questionTypes = [
    ["all", "全部"], ["single_choice", "单选"], ["multiple_choice", "多选"], ["judgment", "判断"], ["calculation", "计算"], ["evidence_order", "证据排序"],
  ];

  return (
    <div className="page-stack pcp-page">
      <header className="pcp-header">
        <div><span className="section-kicker">AFTER-CLASS PRACTICE · 课后习题</span><h1>把课后题组成一套练习，再同步给本轮学生。</h1><p>可混合单选、计算、多选、判断和证据排序题；学生提交后由系统直接判分。</p></div>
        <div className="pcp-current-case"><small>当前教学案例</small><strong>{teachingCase?.title || "尚未创建教学实例"}</strong></div>
      </header>

      <section className="pcp-builder">
          <div className="pcp-bank">
            <header><div><strong>选择当前案例的已审核题目</strong><small>{loading ? "加载中…" : `筛选后 ${filteredQuestions.length}/${questions.length} 题`}</small></div><span>已选 {selected.length}/10</span></header>
            <div className="pcp-question-filters">
              <div>{questionTypes.map(([value,label])=><button key={value} className={typeFilter===value?"active":""} onClick={()=>setTypeFilter(value)}>{label}<b>{value==="all"?questions.length:questions.filter(question=>question.presentationType===value).length}</b></button>)}</div>
              <select aria-label="按难度筛选" value={difficultyFilter} onChange={event=>setDifficultyFilter(event.target.value)}><option value="all">全部难度</option><option value="foundation">基础</option><option value="growth">应用</option><option value="advanced">高阶迁移</option></select>
              <input aria-label="搜索题目" value={questionSearch} onChange={event=>setQuestionSearch(event.target.value)} placeholder="搜索题干或知识点" />
            </div>
            {questions.length === 0 && !loading ? <div className="rc-empty"><span>◇</span><h2>{teachingCase ? "当前案例暂无已审核题目" : "当前没有可组卷教学实例"}</h2><p>{teachingCase ? "请先到“题目生成”为该案例创建并审核题目。" : "请先创建并发布教学实例，再为主案例准备题目。"}</p></div> : (
              <div className="pcp-question-list">
                {filteredQuestions.map((question, index) => (
                  <button key={question.id} className={selected.includes(question.id) ? "selected" : ""} onClick={() => toggle(question.id)}>
                    <i>{selected.includes(question.id) ? "✓" : String(index + 1).padStart(2, "0")}</i>
                    <span><small>{question.presentationTypeLabel} · {question.knowledgePoint} · {question.difficultyLabel}</small><strong>{question.stem}</strong><em>{question.caseTitle}</em></span>
                  </button>
                ))}
                {filteredQuestions.length===0&&<div className="pcp-filter-empty">当前筛选条件下没有题目，请调整题型、难度或关键词。</div>}
              </div>
            )}
          </div>
          <aside className="pcp-summary">
            <span className="section-kicker">PUBLISH · 发布设置</span>
            <h2>本轮课后练习</h2>
            <label><span>练习名称</span><input value={title} onChange={event => setTitle(event.target.value)} /></label>
            <dl><div><dt>题量</dt><dd>{selected.length} 题</dd></div><div><dt>预计用时</dt><dd>{Math.max(3, selected.length * 2)} 分钟</dd></div></dl>
            <div className="pcp-type-summary">
              {Object.entries({ single_choice: "单选题", calculation: "计算题", multiple_choice: "多选题", judgment: "判断题", evidence_order: "证据排序题" }).map(([key, label]) => <span key={key}>{label}<b>{typeCounts[key] || 0}</b></span>)}
            </div>
            <p>发布对象为当前教学实例下的全部学生，学生端无需再次选择案例。</p>
            <button className="primary-button" disabled={busy || selected.length < 3} onClick={() => void publish()}>{busy ? "发布中…" : "发布到学生课后提升 →"}</button>
          </aside>
      </section>
    </div>
  );
}
