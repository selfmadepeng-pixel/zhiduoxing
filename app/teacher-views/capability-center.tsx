"use client";

import { teacherFetch } from "../teacher-context";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { TeacherDataState } from "../components/common";
import type { AuthUser, TeacherCapabilityOverview, View } from "../types";

type CapabilityBand = "all" | "attention" | "achieved";

const CAP_ORDERS = [
  { id: "bid-decision", code: "01", title: "投标决策" },
  { id: "unbalanced-pricing", code: "02", title: "不平衡报价" },
  { id: "commercial-bid", code: "03", title: "商务标编制" },
  { id: "claim", code: "04", title: "工程索赔" },
];

type CapabilityProps = { notify: (text: string) => void; user: AuthUser; selectedClass: string; setSelectedClass: (value: string) => void; go: (view: View) => void };

// 招投标工单能力板：步骤完成 40% + 提交 20% + 教师评分 40%（未审核按 50 分制折算）
type BiddingCapStudent = { userId: number; realName: string; studentNo: string; dimensions: Record<string, { score: number; status: string; reviewStatus: string } | undefined> };
function BiddingCapabilityBoard({ taskId, taskTitle, go }: { taskId: string; taskTitle: string; go: (view: View) => void }) {
  const alive = useRef(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [students, setStudents] = useState<BiddingCapStudent[]>([]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      (async () => {
        setLoading(true); setError("");
        try {
          const token = window.sessionStorage.getItem("qisi_session");
          const response = await teacherFetch("/api/teacher/bidding/capabilities", { headers: { Authorization: `Bearer ${token || ""}` } });
          const payload = await response.json();
          if (!response.ok) throw new Error(payload.message || "招投标能力数据加载失败");
          if (!alive.current) return;
          setStudents(payload.students || []);
        } catch (cause) { if (alive.current) setError(cause instanceof Error ? cause.message : "加载失败"); }
        finally { if (alive.current) setLoading(false); }
      })();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [taskId]);

  if (loading) return <TeacherDataState loading error="" retry={() => {}} />;
  if (error) return <TeacherDataState loading={false} error={error} retry={() => {}} />;

  const rows = students
    .map(s => ({ ...s, dim: s.dimensions[taskId] }))
    .sort((a, b) => (b.dim?.score ?? -1) - (a.dim?.score ?? -1));
  const scored = rows.filter(r => r.dim);
  const average = scored.length ? Math.round(scored.reduce((sum, r) => sum + (r.dim?.score || 0), 0) / scored.length) : 0;
  const achieved = scored.filter(r => (r.dim?.score || 0) >= 60).length;
  const submittedCount = rows.filter(r => r.dim?.status === "submitted").length;
  const reviewedCount = rows.filter(r => r.dim?.reviewStatus === "reviewed").length;

  return (
    <>
      <section className="cap-analysis-kpis">
        <article className="primary"><span>{taskTitle} · 班级平均能力分</span><strong>{average}<small> 分</small></strong><p>步骤完成40% + 提交20% + 教师评分40%</p></article>
        <article><span>达标（≥60）</span><strong>{achieved}<small> / {scored.length} 人</small></strong><p>已产生学习行为的学生</p></article>
        <article><span>成果提交</span><strong>{submittedCount}<small> 人</small></strong><p>已进入审核队列</p></article>
        <article><span>教师已审核</span><strong>{reviewedCount}<small> 人</small></strong><p>审核后计入完整口径</p></article>
      </section>

      <section className="cap-analysis-students">
        <header>
          <div><span>STUDENT EVIDENCE</span><h2>学生能力结果</h2></div>
          <div className="cap-analysis-controls"><button type="button" onClick={() => go("workordermodules")}>工单学情明细 →</button></div>
        </header>
        <div className="cap-analysis-table">
          <div className="head"><span>学生</span><span>能力分</span><span>工单状态</span><span>审核状态</span></div>
          {rows.map(student => (
            <article key={student.userId}>
              <span><b>{student.realName}</b><small>{student.studentNo}</small></span>
              <strong className={(student.dim?.score ?? 0) >= 80 ? "good" : (student.dim?.score ?? 0) >= 60 ? "medium" : "low"}>{student.dim ? `${student.dim.score} 分` : "—"}</strong>
              <span>{!student.dim ? "未开始" : student.dim.status === "submitted" ? "已提交" : "进行中"}</span>
              <span>{!student.dim ? "—" : student.dim.reviewStatus === "reviewed" ? "已审核" : student.dim.reviewStatus === "returned" ? "已退回" : student.dim.status === "submitted" ? "待审核" : "—"}</span>
            </article>
          ))}
          {!rows.length && <p className="tw-empty-list">本班暂无学生产生该工单数据</p>}
        </div>
      </section>
    </>
  );
}

export function TeacherCapabilityCenter(props: CapabilityProps) {
  return <ClassCapabilityCenter key={props.selectedClass} {...props} />;
}

function ClassCapabilityCenter({ notify, user, selectedClass, setSelectedClass, go }: CapabilityProps) {
  const managed = user.managedClasses ?? (user.className ? [user.className] : []);
  const alive = useRef(true);
  const loadVersion = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; loadVersion.current += 1; }; }, []);
  const [data, setData] = useState<TeacherCapabilityOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<CapabilityBand>("all");
  const [activeOrder, setActiveOrder] = useState("claim");
  const [query, setQuery] = useState("");
  const classParam = selectedClass ? `?class=${encodeURIComponent(selectedClass)}` : "";

  const load = useCallback(async () => {
    if (!alive.current) return;
    const version = ++loadVersion.current;
    setLoading(true);
    try {
      const token = window.sessionStorage.getItem("qisi_session");
      const response = await teacherFetch(`/api/teacher/capabilities${classParam}`, { headers: { Authorization: `Bearer ${token || ""}` } });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "班级能力分析加载失败");
      if (!alive.current || version !== loadVersion.current) return;
      setData(payload);
      setError("");
    } catch (loadError) {
      if (alive.current && version === loadVersion.current) setError(loadError instanceof Error ? loadError.message : "班级能力分析加载失败");
    } finally {
      if (alive.current && version === loadVersion.current) setLoading(false);
    }
  }, [classParam]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const students = useMemo(() => {
    if (!data) return [];
    return data.students.filter(student => {
      if (filter === "attention" && !student.gaps.length) return false;
      if (filter === "achieved" && student.gaps.length) return false;
      if (query && !student.name.includes(query) && !student.studentNo.includes(query)) return false;
      return true;
    });
  }, [data, filter, query]);

  if (activeOrder !== "claim") {
    const meta = CAP_ORDERS.find(o => o.id === activeOrder);
    return (
      <div className="page-stack capability-analysis-page">
        <div className="tr-order-picker">{CAP_ORDERS.map(o => <button key={o.id} type="button" className={"tr-order-tab" + (activeOrder === o.id ? " is-active" : "")} onClick={() => setActiveOrder(o.id)}><b>{o.code}</b><span>{o.title}</span></button>)}</div>
        <BiddingCapabilityBoard key={`${selectedClass}-${activeOrder}`} taskId={activeOrder} taskTitle={meta?.title || ""} go={go} />
      </div>
    );
  }

  if (loading) return <TeacherDataState loading error="" retry={load} />;
  if (error || !data) return <TeacherDataState loading={false} error={error || "班级能力分析加载失败"} retry={load} />;

  const sortedCapabilities = [...data.capabilitySummary].sort((a, b) => a.average - b.average);
  const weakest = sortedCapabilities[0] || null;
  const achievedRate = data.stats.studentCount ? Math.round((data.stats.achievedStudents / data.stats.studentCount) * 100) : 0;
  const attentionCount = data.students.filter(student => student.gaps.length > 0).length;

  return (
    <div className="page-stack capability-analysis-page">
      <div className="tr-order-picker">{CAP_ORDERS.map(o => <button key={o.id} type="button" className={"tr-order-tab" + (activeOrder === o.id ? " is-active" : "")} onClick={() => setActiveOrder(o.id)}><b>{o.code}</b><span>{o.title}</span></button>)}</div>
      <header className="cap-analysis-header">
        <div>
          <span>CAPABILITY EVIDENCE · 能力分析</span>
          <h1>看清本轮形成了什么能力证据。</h1>
          <p>这里只汇总诊断、课堂关卡和最终成果评价，不创建补救任务，也不要求教师再次审核。</p>
        </div>
        <label><span>班级</span><select value={selectedClass} onChange={event => setSelectedClass(event.target.value)}>{managed.map(className => <option key={className}>{className}</option>)}</select></label>
      </header>

      <section className="cap-analysis-kpis">
        <article className="primary"><span>班级平均</span><strong>{data.stats.averageScore}<small> 分</small></strong><p>本轮综合能力结果</p></article>
        <article><span>完整达成</span><strong>{data.stats.achievedStudents}<small> / {data.stats.studentCount} 人</small></strong><p>{achievedRate}% 学生无能力缺口</p></article>
        <article className={attentionCount ? "warning" : ""}><span>仍需关注</span><strong>{attentionCount}<small> 人</small></strong><p>用于教师调整下一轮教学</p></article>
        <article><span>相对薄弱项</span><strong>{weakest?.name || "暂无"}</strong><p>{weakest ? `班级均值 ${weakest.average} / 目标 ${weakest.targetScore}` : "等待形成能力证据"}</p></article>
      </section>

      <section className="cap-analysis-nodes">
        <header><div><span>CLASS PROFILE</span><h2>本轮能力结构</h2></div><small>由低到高排列，便于备下一轮课</small></header>
        <div>
          {sortedCapabilities.map(capability => {
            const ratio = capability.targetScore ? Math.min(100, Math.round((capability.average / capability.targetScore) * 100)) : 0;
            const state = ratio >= 100 ? "achieved" : ratio >= 75 ? "developing" : "attention";
            return (
              <article key={capability.code} className={state} onClick={() => notify(`${capability.name}：平均 ${capability.average}，${capability.gapCount} 人低于目标`)}>
                <header><span>{capability.code}</span><b>{state === "achieved" ? "达成" : state === "developing" ? "发展中" : "需关注"}</b></header>
                <h3>{capability.name}</h3>
                <div><i style={{ width: `${ratio}%` }} /></div>
                <footer><strong>{capability.average}<small> / {capability.targetScore}</small></strong><span>{capability.achievedCount} 人达成 · {capability.gapCount} 人有缺口</span></footer>
              </article>
            );
          })}
        </div>
      </section>

      <section className="cap-analysis-students">
        <header>
          <div><span>STUDENT EVIDENCE</span><h2>学生能力结果</h2></div>
          <div className="cap-analysis-controls">
            <input value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索姓名或学号" />
            {(["all", "attention", "achieved"] as const).map(item => <button key={item} className={filter === item ? "active" : ""} onClick={() => setFilter(item)}>{item === "all" ? "全部" : item === "attention" ? "有缺口" : "已达成"}</button>)}
          </div>
        </header>
        <div className="cap-analysis-table">
          <div className="head"><span>学生</span><span>综合结果</span><span>达成能力</span><span>本轮证据结论</span></div>
          {students.map(student => (
            <article key={student.id}>
              <span><b>{student.name}</b><small>{student.studentNo}</small></span>
              <strong className={student.overallScore >= 80 ? "good" : student.overallScore >= 60 ? "medium" : "low"}>{student.overallScore} 分</strong>
              <span><b>{student.achievedCount} / {student.totalCapabilities}</b><small>能力节点</small></span>
              <span className="evidence-summary">{student.gaps.length ? student.gaps.slice(0, 3).map(gap => <i key={gap.code}>{gap.name} {gap.score}</i>) : <i className="ok">本轮能力均已达成</i>}</span>
            </article>
          ))}
          {!students.length && <p>当前筛选下没有学生。</p>}
        </div>
        <footer>能力缺口只用于备课参考；学生可在成长画像中自行查看证据和回顾原学习过程。</footer>
      </section>
    </div>
  );
}
