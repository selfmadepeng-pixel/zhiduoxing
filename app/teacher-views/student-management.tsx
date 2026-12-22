"use client";

import { useCallback, useEffect, useState } from "react";

import { TeacherDataState } from "../components/common";
import { teacherFetch, useTeacherContext } from "../teacher-context";

type StudentRow = {
  id: number;
  username: string;
  student_no: string;
  real_name: string;
  class_name: string;
  avatar_color?: string | null;
  level?: string | null;
  membership_status?: string;
  bidding_engaged: number;
  bidding_submitted: number;
  work_order_submissions: number;
};

type BiddingProgress = { task_id: string; status: string; message_count: number; draft?: string | null; last_student_message?: string | null; last_active_at?: string | null };
type WorkOrderSubmission = { id: number; status: string; score?: number | null; warmup_score?: number | null; submitted_at?: string | null };
type CapabilityScore = { code: string; name: string; category?: string | null; score: number; target_score?: number | null };
type WrongStat = { total: number; pending: number; resolved: number };
type WrongItem = { source_title: string; wrong_count: number; resolution_status: string; last_wrong_at?: string | null };
type DiagnosticInfo = { score?: number | null; status: string; completed_at?: string | null; paper_title?: string | null };
type ProgressInfo = { diagnostic_level?: string | null; progress_percent?: number | null; thinking_score?: number | null; completed_stages?: number | null; wrong_count?: number | null; updated_at?: string | null };

type StudentDetail = {
  student: { id: number; username: string; student_no: string; real_name: string; class_name: string; avatar_color?: string | null; created_at?: string };
  className?: string;
  progress?: ProgressInfo | null;
  diagnostic?: DiagnosticInfo | null;
  capability: CapabilityScore[];
  wrongStat?: WrongStat | null;
  wrongRecent: WrongItem[];
  workOrders: WorkOrderSubmission[];
  bidding: BiddingProgress[];
  tutorStat?: { conversations: number; messages: number } | null;
  tutorTopics: string[];
};

const DIAGNOSTIC_LEVEL_LABEL: Record<string, string> = { growth: "成长型", standard: "标准型", advanced: "进阶型" };
const WORK_ORDER_STATUS_LABEL: Record<string, string> = { submitted: "待审核", reviewed: "已审核", approved: "已通过", rejected: "已退回", draft: "草稿" };

const BIDDING_TASK_LABEL: Record<string, string> = {
  "bid-decision": "投标决策",
  "unbalanced-pricing": "不平衡报价",
  "commercial-bid": "商务标编制",
};

function authHeaders() {
  const token = window.sessionStorage.getItem("qisi_session") || "";
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

export function TeacherStudentManagement({ notify }: { notify: (text: string) => void }) {
  const context = useTeacherContext();
  const scopeClass = context?.scope.className || "";
  const classOptions = (context?.classes || []).map(item => item.name);
  const ALL_CLASSES = "__all__";
  const [viewClass, setViewClass] = useState(ALL_CLASSES);
  const [keyword, setKeyword] = useState("");
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [showClassForm, setShowClassForm] = useState(false);
  const [classForm, setClassForm] = useState({ name: "", schoolYear: "2026" });
  const [editing, setEditing] = useState<StudentRow | null>(null);
  const [form, setForm] = useState({ studentNo: "", name: "", password: "", className: "" });
  const [detailId, setDetailId] = useState<number | null>(null);
  const [detail, setDetail] = useState<StudentDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [showBatchClass, setShowBatchClass] = useState(false);
  const [batchTargetClass, setBatchTargetClass] = useState("");

  const load = useCallback(async () => {
    if (!viewClass) { setLoading(false); return; }
    setLoading(true);
    setError("");
    try {
      const query = viewClass === ALL_CLASSES ? "" : `?class=${encodeURIComponent(viewClass)}`;
      const response = await teacherFetch(`/api/teacher/students/list${query}`, { headers: authHeaders() });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "学生列表加载失败");
      setStudents(result.students || []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "学生列表加载失败");
    } finally {
      setLoading(false);
    }
  }, [viewClass]);

  useEffect(() => { void load(); }, [load]);

  const visibleStudents = students.filter(student => {
    const key = keyword.trim().toLowerCase();
    if (!key) return true;
    return student.real_name.toLowerCase().includes(key)
      || student.student_no.toLowerCase().includes(key)
      || student.username.toLowerCase().includes(key);
  });

  const openCreate = () => {
    setEditing(null);
    setForm({ studentNo: "", name: "", password: "", className: viewClass === ALL_CLASSES ? (scopeClass || classOptions[0] || "") : viewClass });
    setShowForm(true);
    setShowClassForm(false);
    setShowImport(false);
  };
  const openEdit = (student: StudentRow) => {
    setEditing(student);
    setForm({ studentNo: student.student_no, name: student.real_name, password: "", className: student.class_name });
    setShowForm(true);
    setShowClassForm(false);
    setShowImport(false);
  };

  const submitForm = async () => {
    if (!form.studentNo.trim() || !form.name.trim()) { notify("请填写学号和姓名"); return; }
    if (!form.className.trim()) { notify("请选择学生所属班级"); return; }
    setBusy(true);
    try {
      const response = editing
        ? await teacherFetch(`/api/teacher/students/${editing.id}`, { method: "PUT", headers: authHeaders(), body: JSON.stringify({ studentNo: form.studentNo, name: form.name, className: form.className }) })
        : await teacherFetch("/api/teacher/students/create", { method: "POST", headers: authHeaders(), body: JSON.stringify({ className: form.className, studentNo: form.studentNo, name: form.name, password: form.password || "student123" }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "操作失败");
      notify(result.message || (editing ? "学生信息已更新" : "学生创建成功"));
      setShowForm(false);
      await load();
    } catch (submitError) {
      notify(submitError instanceof Error ? submitError.message : "操作失败");
    } finally {
      setBusy(false);
    }
  };

  const submitClass = async () => {
    if (!classForm.name.trim()) { notify("请填写班级名称"); return; }
    setBusy(true);
    try {
      const response = await teacherFetch("/api/teacher/classes/create", { method: "POST", headers: authHeaders(), body: JSON.stringify({ name: classForm.name, schoolYear: classForm.schoolYear }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "创建失败");
      notify(result.message || "班级已创建");
      setShowClassForm(false);
      setClassForm({ name: "", schoolYear: "2026" });
      window.dispatchEvent(new Event("qisi:progress-updated"));
    } catch (classError) {
      notify(classError instanceof Error ? classError.message : "创建失败");
    } finally {
      setBusy(false);
    }
  };

  const doReset = async (student: StudentRow) => {
    if (!window.confirm(`确定将「${student.real_name}」的密码重置为 student123 吗？`)) return;
    setBusy(true);
    try {
      const response = await teacherFetch(`/api/teacher/students/${student.id}/reset-password`, { method: "POST", headers: authHeaders(), body: JSON.stringify({}) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "重置失败");
      notify(result.message || "密码已重置");
    } catch (resetError) {
      notify(resetError instanceof Error ? resetError.message : "重置失败");
    } finally {
      setBusy(false);
    }
  };

  const doRemove = async (student: StudentRow) => {
    if (!window.confirm(`确定移除学生「${student.real_name}（${student.student_no}）」吗？该操作会删除账号，历史学习数据保留。`)) return;
    setBusy(true);
    try {
      const response = await teacherFetch(`/api/teacher/students/${student.id}`, { method: "DELETE", headers: authHeaders() });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "移除失败");
      notify(result.message || "学生已移除");
      if (detailId === student.id) { setDetailId(null); setDetail(null); }
      await load();
    } catch (removeError) {
      notify(removeError instanceof Error ? removeError.message : "移除失败");
    } finally {
      setBusy(false);
    }
  };

  const toggleSelect = (id: number) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedIds(prev => (visibleStudents.length > 0 && prev.size === visibleStudents.length ? new Set() : new Set(visibleStudents.map(item => item.id))));
  };

  const [showImport, setShowImport] = useState(false);
  const [importClass, setImportClass] = useState("");
  const [importNewClass, setImportNewClass] = useState("");
  const [importText, setImportText] = useState("");
  const [importResult, setImportResult] = useState<{ insertedCount: number; transferredCount?: number; skippedCount: number; transferred?: { studentNo: string; name: string; fromClass: string }[]; skipped: { studentNo: string; name: string; reason: string }[] } | null>(null);

  const openImport = () => {
    setImportClass(viewClass === ALL_CLASSES ? (scopeClass || classOptions[0] || "") : viewClass);
    setImportNewClass("");
    setImportText("");
    setImportResult(null);
    setShowImport(true);
    setShowForm(false);
    setShowClassForm(false);
  };

  const parseRoster = (text: string) => text.split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const parts = line.split(/[\t,，、]+|\s+/).filter(Boolean);
      // 两个字段：学号 + 姓名；单个字段按形态识别（字母数字组合视为学号，否则视为姓名，由后端检索定位）
      if (parts.length >= 2) return { studentNo: parts[0] || "", name: parts.slice(1).join("") };
      const single = parts[0] || "";
      return /^[A-Za-z0-9_-]{2,30}$/.test(single) ? { studentNo: single, name: "" } : { studentNo: "", name: single };
    });

  const submitImport = async () => {
    const rows = parseRoster(importText);
    if (!rows.length) { notify("请粘贴学生名单，每行一条：学号 姓名"); return; }
    if (!importClass) { notify("请选择目标班级"); return; }
    setBusy(true);
    setImportResult(null);
    try {
      let targetClass = importClass;
      if (importClass === "__new__") {
        const name = importNewClass.trim();
        if (!name) { notify("请填写新班级名称"); setBusy(false); return; }
        const createResponse = await teacherFetch("/api/teacher/classes/create", { method: "POST", headers: authHeaders(), body: JSON.stringify({ name, schoolYear: String(new Date().getFullYear()) }) });
        const createResult = await createResponse.json();
        if (!createResponse.ok) throw new Error(createResult.message || "班级创建失败");
        targetClass = name;
        window.dispatchEvent(new Event("qisi:progress-updated"));
      }
      const response = await teacherFetch("/api/teacher/students/import", { method: "POST", headers: authHeaders(), body: JSON.stringify({ students: rows.map(row => ({ ...row, className: targetClass })) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "导入失败");
      setImportResult(result);
      notify(result.message || "导入完成");
      await load();
    } catch (importError) {
      notify(importError instanceof Error ? importError.message : "导入失败");
    } finally {
      setBusy(false);
    }
  };

  const doBatchClass = async () => {
    if (!selectedIds.size) { notify("请先勾选学生"); return; }
    if (!batchTargetClass) { notify("请选择目标班级"); return; }
    setBusy(true);
    try {
      const response = await teacherFetch("/api/teacher/students/batch-update-class", { method: "POST", headers: authHeaders(), body: JSON.stringify({ className: viewClass === ALL_CLASSES ? "" : viewClass, userIds: Array.from(selectedIds), targetClass: batchTargetClass }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "调整失败");
      notify(result.message || "已调整班级");
      setSelectedIds(new Set());
      setShowBatchClass(false);
      setBatchTargetClass("");
      window.dispatchEvent(new Event("qisi:progress-updated"));
      await load();
    } catch (batchError) {
      notify(batchError instanceof Error ? batchError.message : "调整失败");
    } finally {
      setBusy(false);
    }
  };

  const doBatchRemove = async () => {
    if (!selectedIds.size) { notify("请先勾选学生"); return; }
    const names = visibleStudents.filter(student => selectedIds.has(student.id)).map(student => `${student.real_name}（${student.student_no}）`);
    if (!window.confirm(`确定移除选中的 ${selectedIds.size} 名学生吗？\n${names.slice(0, 5).join("、")}${names.length > 5 ? " 等" : ""}\n该操作会删除账号与班级关系，历史学习数据保留。`)) return;
    setBusy(true);
    try {
      const response = await teacherFetch("/api/teacher/students/batch-delete", { method: "POST", headers: authHeaders(), body: JSON.stringify({ className: viewClass === ALL_CLASSES ? "" : viewClass, userIds: Array.from(selectedIds) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "批量移除失败");
      notify(result.message || "已移除所选学生");
      setSelectedIds(new Set());
      setDetailId(null);
      setDetail(null);
      window.dispatchEvent(new Event("qisi:progress-updated"));
      await load();
    } catch (batchError) {
      notify(batchError instanceof Error ? batchError.message : "批量移除失败");
    } finally {
      setBusy(false);
    }
  };

  const toggleDetail = async (student: StudentRow) => {
    if (detailId === student.id) { setDetailId(null); setDetail(null); return; }
    setDetailId(student.id);
    setDetail(null);
    setDetailLoading(true);
    try {
      const response = await teacherFetch(`/api/teacher/students/${student.id}/detail`, { headers: authHeaders() });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "学情加载失败");
      setDetail(result);
    } catch (detailError) {
      notify(detailError instanceof Error ? detailError.message : "学情加载失败");
      setDetailId(null);
    } finally {
      setDetailLoading(false);
    }
  };

  // 打开任意面板（新增/编辑/新建班级/批量导入）时滚动到面板，避免在列表深处点"编辑"看不到顶部表单
  useEffect(() => {
    if (!showForm && !showClassForm && !showImport) return;
    const timer = window.setTimeout(() => {
      document.querySelector(".student-mgmt-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [showForm, showClassForm, showImport]);

  // 全部班级模式：按班级分组分层展示（后端已按 class_name, student_no 排序，分组保持该顺序）
  const groupedByClass: Array<[string, StudentRow[]]> = [];
  for (const student of visibleStudents) {
    const group = groupedByClass.find(([name]) => name === student.class_name);
    if (group) group[1].push(student); else groupedByClass.push([student.class_name, [student]]);
  }
  const displayGroups: Array<[string, StudentRow[]]> = viewClass === ALL_CLASSES ? groupedByClass : [[viewClass, visibleStudents]];

  return (
    <div className="student-mgmt">
      <header className="student-mgmt-head">
        <div>
          <h2>学生管理</h2>
          <p>{viewClass === ALL_CLASSES ? `全部班级 · 共 ${students.length} 名学生` : `本班学生账号与学情 · ${viewClass}`}</p>
        </div>
        <div className="student-mgmt-head-actions">
          <select
            className="student-mgmt-filter"
            value={viewClass}
            onChange={event => { setViewClass(event.target.value); setSelectedIds(new Set()); }}
          >
            <option value={ALL_CLASSES}>全部班级</option>
            {classOptions.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
          <input
            className="student-mgmt-search"
            value={keyword}
            onChange={event => setKeyword(event.target.value)}
            placeholder="搜索学号 / 姓名"
          />
          <button type="button" className="student-mgmt-ghost" onClick={() => { setShowClassForm(true); setShowForm(false); setShowImport(false); }}>+ 新建班级</button>
          <button type="button" className="student-mgmt-ghost" onClick={openImport}>批量导入</button>
          <button type="button" className="student-mgmt-primary" onClick={openCreate}>+ 新增学生</button>
        </div>
      </header>

      {selectedIds.size > 0 && (
        <div className="student-mgmt-batchbar">
          <span className="student-mgmt-batchcount">已选 {selectedIds.size} 名学生</span>
          <button type="button" className="student-mgmt-ghost" onClick={() => { setShowBatchClass(value => !value); setBatchTargetClass(""); }}>批量调班</button>
          <button type="button" className="student-mgmt-batchbar-danger" disabled={busy} onClick={() => void doBatchRemove()}>批量删除</button>
          <button type="button" className="student-mgmt-ghost" onClick={() => setSelectedIds(new Set())}>清除选择</button>
          {showBatchClass && (
            <>
              <select className="student-mgmt-batchselect" value={batchTargetClass} onChange={event => setBatchTargetClass(event.target.value)}>
                <option value="">选择目标班级</option>
                {(context?.classes || []).filter(item => viewClass === ALL_CLASSES || item.name !== viewClass).map(item => <option key={item.id} value={item.name}>{item.name}</option>)}
              </select>
              <button type="button" className="student-mgmt-primary" disabled={busy || !batchTargetClass} onClick={() => void doBatchClass()}>确认调班</button>
            </>
          )}
        </div>
      )}

      {showClassForm && (
        <div className="student-mgmt-form">
          <h3>新建班级</h3>
          <div className="student-mgmt-form-grid">
            <label>
              <span>班级名称</span>
              <input value={classForm.name} onChange={event => setClassForm({ ...classForm, name: event.target.value })} placeholder="如 工程管理2402班" />
            </label>
            <label>
              <span>学年</span>
              <input value={classForm.schoolYear} onChange={event => setClassForm({ ...classForm, schoolYear: event.target.value })} placeholder="如 2026" />
            </label>
          </div>
          <div className="student-mgmt-form-actions">
            <button type="button" className="student-mgmt-primary" disabled={busy} onClick={() => void submitClass()}>{busy ? "创建中…" : "创建班级"}</button>
            <button type="button" className="student-mgmt-ghost" onClick={() => setShowClassForm(false)}>取消</button>
          </div>
          <p className="student-mgmt-tip">班级创建后自动归入你的名下，即可在本页筛选器中选择该班级并添加学生。</p>
        </div>
      )}

      {showImport && (
        <div className="student-mgmt-form">
          <h3>批量导入学生名单</h3>
          <div className="student-mgmt-form-grid">
            <label>
              <span>目标班级</span>
              <select value={importClass} onChange={event => setImportClass(event.target.value)}>
                <option value="">选择班级</option>
                {classOptions.map(name => <option key={name} value={name}>{name}</option>)}
                <option value="__new__">＋ 新建班级…</option>
              </select>
            </label>
            {importClass === "__new__" && (
              <label>
                <span>新班级名称</span>
                <input value={importNewClass} onChange={event => setImportNewClass(event.target.value)} placeholder="如 工程管理2403班" />
              </label>
            )}
          </div>
          <label className="student-mgmt-import-roster">
            <span>学生名单（每行一条：学号 姓名。新学生两项必填；已在册学生可只填学号或只填姓名，系统自动检索定位，重名时会提示补学号）</span>
            <textarea
              value={importText}
              onChange={event => setImportText(event.target.value)}
              placeholder={"20264010 张三\n20264011 李四\n20264012 王五"}
              rows={7}
            />
          </label>
          <div className="student-mgmt-form-actions">
            <button type="button" className="student-mgmt-primary" disabled={busy} onClick={() => void submitImport()}>{busy ? "导入中…" : `导入 ${parseRoster(importText).length} 名学生`}</button>
            <button type="button" className="student-mgmt-ghost" onClick={() => setShowImport(false)}>关闭</button>
          </div>
          <p className="student-mgmt-tip">导入的学生初始密码统一为 <strong>123456</strong>，学生登录后可自行修改；学号已存在的学生会自动转入所选班级（已在本班的跳过）。</p>
          {importResult && (
            <div className="student-mgmt-import-result">
              <p><strong>导入完成：</strong>成功 {importResult.insertedCount} 名{(importResult.transferredCount ?? 0) > 0 ? `，转入 ${importResult.transferredCount} 名` : ""}{importResult.skippedCount > 0 ? `，跳过 ${importResult.skippedCount} 名` : ""}</p>
              {(importResult.transferred?.length ?? 0) > 0 && (
                <ul>
                  {importResult.transferred!.slice(0, 20).map((item, index) => (
                    <li key={`t-${item.studentNo}-${index}`}>{item.studentNo} {item.name} — 已从「{item.fromClass}」转入本班</li>
                  ))}
                  {(importResult.transferred!.length ?? 0) > 20 ? <li>… 其余 {importResult.transferred!.length - 20} 条省略</li> : null}
                </ul>
              )}
              {importResult.skipped.length > 0 && (
                <ul>
                  {importResult.skipped.slice(0, 20).map((item, index) => (
                    <li key={`${item.studentNo}-${index}`}>{item.studentNo} {item.name} — {item.reason}</li>
                  ))}
                  {importResult.skipped.length > 20 ? <li>… 其余 {importResult.skipped.length - 20} 条省略</li> : null}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {showForm && (
        <div className="student-mgmt-form">
          <h3>{editing ? `编辑学生 · ${editing.real_name}` : "新增学生"}</h3>
          <div className="student-mgmt-form-grid">
            <label>
              <span>学号</span>
              <input value={form.studentNo} onChange={event => setForm({ ...form, studentNo: event.target.value })} placeholder="如 20264002" />
            </label>
            <label>
              <span>姓名</span>
              <input value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} placeholder="学生姓名" />
            </label>
            <label>
              <span>所属班级</span>
              <select value={form.className} onChange={event => setForm({ ...form, className: event.target.value })}>
                <option value="">选择班级</option>
                {classOptions.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
            {!editing && (
              <label>
                <span>初始密码</span>
                <input value={form.password} onChange={event => setForm({ ...form, password: event.target.value })} placeholder="默认 student123" />
              </label>
            )}
          </div>
          <div className="student-mgmt-form-actions">
            <button type="button" className="student-mgmt-primary" disabled={busy} onClick={() => void submitForm()}>{busy ? "提交中…" : editing ? "保存修改" : "创建学生"}</button>
            <button type="button" className="student-mgmt-ghost" onClick={() => setShowForm(false)}>取消</button>
          </div>
          {!editing && <p className="student-mgmt-tip">创建后学生即可用学号 + 密码登录，自动加入所选班级并接收该班已发布任务。</p>}
        </div>
      )}

      {loading || error ? (
        <TeacherDataState loading={loading} error={error} retry={load} />
      ) : students.length === 0 ? (
          <p className="student-mgmt-empty">{viewClass === ALL_CLASSES ? "名下班级暂无学生，点击右上角「批量导入」或「新增学生」创建。" : "本班暂无学生，点击右上角「批量导入」或「新增学生」创建。"}</p>
        ) : (
          <div className="student-mgmt-list">
            <div className="student-mgmt-selectall">
              <label><input type="checkbox" checked={visibleStudents.length > 0 && selectedIds.size === visibleStudents.length} onChange={toggleSelectAll} /> 全选（{selectedIds.size}/{visibleStudents.length}）</label>
              {keyword.trim() && <span className="student-mgmt-tip">搜索「{keyword.trim()}」匹配 {visibleStudents.length} / {students.length} 名学生</span>}
            </div>
            {displayGroups.map(([groupName, groupStudents]) => (
              <section key={groupName || "all"} className={viewClass === ALL_CLASSES ? "student-mgmt-classgroup" : undefined}>
                {viewClass === ALL_CLASSES && (
                  <header className="student-mgmt-classgroup-head">
                    <strong>{groupName}</strong>
                    <span>
                      {groupStudents.length} 名学生
                    </span>
                  </header>
                )}
                {groupStudents.map(student => (
              <div key={student.id} className="student-mgmt-item">
                <div className="student-mgmt-row">
                  <input type="checkbox" className="student-mgmt-check" checked={selectedIds.has(student.id)} onChange={() => toggleSelect(student.id)} />
                  <span className="student-mgmt-avatar" style={{ background: student.avatar_color || "#2C5CFF" }}>{student.real_name.slice(0, 1)}</span>
                  <div className="student-mgmt-main">
                    <strong>{student.real_name}</strong>
                    <span className="student-mgmt-no">{student.student_no}</span>
                    {viewClass === ALL_CLASSES && <span className="student-mgmt-class">{student.class_name}</span>}
                  </div>
                  <div className="student-mgmt-stats">
                    <span>招投标 {student.bidding_submitted}/{student.bidding_engaged} 提交</span>
                    <span>工单 {student.work_order_submissions} 次</span>
                  </div>
                  <div className="student-mgmt-ops">
                    <button type="button" onClick={() => void toggleDetail(student)}>{detailId === student.id ? "收起" : "学情"}</button>
                    <button type="button" onClick={() => openEdit(student)}>编辑</button>
                    <button type="button" onClick={() => void doReset(student)}>重置密码</button>
                    <button type="button" className="student-mgmt-danger" onClick={() => void doRemove(student)}>移除</button>
                  </div>
                </div>

                {detailId === student.id && (
                  <div className="student-mgmt-detail">
                    {detailLoading || !detail ? (
                      <p className="student-mgmt-tip">学情加载中…</p>
                    ) : (
                      <>
                        <div className="smd-overview">
                          <div className="smd-ov-item"><em>{detail.progress?.progress_percent ?? 0}%</em><span>学习进度</span></div>
                          <div className="smd-ov-item"><em>{detail.diagnostic?.score != null ? detail.diagnostic.score : "—"}</em><span>诊断成绩</span></div>
                          <div className="smd-ov-item"><em>{detail.progress?.thinking_score ?? 0}</em><span>思维分</span></div>
                          <div className="smd-ov-item"><em>{detail.wrongStat?.total ?? 0}</em><span>错题数</span></div>
                          <div className="smd-ov-item"><em>{detail.tutorStat?.messages ?? 0}</em><span>导师对话</span></div>
                          <div className="smd-ov-item"><em>{DIAGNOSTIC_LEVEL_LABEL[detail.progress?.diagnostic_level || ""] || "未分层"}</em><span>诊断分层</span></div>
                        </div>
                        {(() => {
                          const hasClaim = detail.workOrders.length > 0 || (detail.progress?.completed_stages ?? 0) > 0;
                          const hasBidding = detail.bidding.length > 0;
                          const hasCapability = detail.capability.length > 0;
                          const hasWrong = detail.wrongRecent.length > 0;
                          const hasTutor = (detail.tutorStat?.messages ?? 0) > 0;
                          const hasDiagnostic = Boolean(detail.diagnostic);
                          if (!(hasClaim || hasBidding || hasCapability || hasWrong || hasTutor || hasDiagnostic)) {
                            return <p className="student-mgmt-tip">该生还没有开始任何模块的学习，练过的模块会在这里横向排列展示。</p>;
                          }
                          return (
                            <div className="smd-grid">
                              {hasClaim || hasDiagnostic ? (
                                <section className="smd-card">
                                  <h4>学习进度{detail.diagnostic ? <small>诊断 {detail.diagnostic.score ?? "—"} 分</small> : null}</h4>
                                  <ul>
                                    <li><span>当前进度</span><span>{detail.progress?.progress_percent ?? 0}%</span></li>
                                    <li><span>已完成阶段</span><span>{detail.progress?.completed_stages ?? 0} 个</span></li>
                                    <li><span>思维质量分</span><span>{detail.progress?.thinking_score ?? 0} 分</span></li>
                                    {detail.diagnostic?.paper_title ? <li><span>诊断卷</span><span>{detail.diagnostic.paper_title}</span></li> : null}
                                  </ul>
                                </section>
                              ) : null}
                              {hasCapability ? (
                                <section className="smd-card">
                                  <h4>能力评分</h4>
                                  <ul className="smd-capability">
                                    {detail.capability.map(item => (
                                      <li key={item.code}>
                                        <span className="smd-cap-name">{item.name}</span>
                                        <span className="smd-cap-bar"><i style={{ width: `${Math.max(0, Math.min(100, item.score))}%` }} /></span>
                                        <em>{item.score}{item.target_score != null ? ` / ${item.target_score}` : ""}</em>
                                      </li>
                                    ))}
                                  </ul>
                                </section>
                              ) : null}
                              {hasClaim ? (
                                <section className="smd-card">
                                  <h4>索赔工单</h4>
                                  {detail.workOrders.length === 0 ? <p className="student-mgmt-tip">学习路径进行中，尚未提交工单</p> : (
                                    <ul>
                                      {detail.workOrders.map(item => (
                                        <li key={item.id}>
                                          <span>提交 #{item.id}</span>
                                          <em>{WORK_ORDER_STATUS_LABEL[item.status] || item.status}</em>
                                          <span>{item.score != null ? `${item.score} 分` : "未评分"}</span>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </section>
                              ) : null}
                              {hasBidding ? (
                                <section className="smd-card">
                                  <h4>招投标工单</h4>
                                  <ul>
                                    {detail.bidding.map(item => (
                                      <li key={item.task_id}>
                                        <span>{BIDDING_TASK_LABEL[item.task_id] || item.task_id}</span>
                                        <em className={item.status === "submitted" ? "is-done" : ""}>{item.status === "submitted" ? "已提交" : "进行中"}</em>
                                        <span>{item.message_count} 轮对话</span>
                                      </li>
                                    ))}
                                  </ul>
                                </section>
                              ) : null}
                              {hasWrong ? (
                                <section className="smd-card">
                                  <h4>错题本{detail.wrongStat ? <small>共 {detail.wrongStat.total} 道 · 待攻克 {detail.wrongStat.pending}</small> : null}</h4>
                                  <ul>
                                    {detail.wrongRecent.map((item, index) => (
                                      <li key={index}>
                                        <span>{item.source_title}</span>
                                        <em className={item.resolution_status === "resolved" ? "is-done" : ""}>{item.resolution_status === "resolved" ? "已掌握" : `错 ${item.wrong_count} 次`}</em>
                                      </li>
                                    ))}
                                  </ul>
                                </section>
                              ) : null}
                              {hasTutor ? (
                                <section className="smd-card">
                                  <h4>AI 导师伴学</h4>
                                  <p className="smd-tutor-stat">{detail.tutorStat?.conversations ?? 0} 个会话 · {detail.tutorStat?.messages ?? 0} 条对话</p>
                                  {detail.tutorTopics.length > 0 ? <div className="smd-topics">{detail.tutorTopics.map(topic => <span key={topic}>{topic}</span>)}</div> : null}
                                </section>
                              ) : null}
                            </div>
                          );
                        })()}
                      </>
                    )}
                  </div>
                )}
              </div>
                ))}
              </section>
            ))}
            {visibleStudents.length === 0 && <p className="student-mgmt-empty">没有匹配「{keyword.trim()}」的学生，换个关键词试试。</p>}
          </div>
        )}
    </div>
  );
}
