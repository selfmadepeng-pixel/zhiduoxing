"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";

import { TeacherDataState } from "../components/common";
import { teacherFetch } from "../teacher-context";
import type { AuthUser } from "../types";

type TeacherRow = {
  id: number;
  username: string;
  name: string;
  managedClasses: string[];
  managedClassIds?: number[];
  lastLoginAt?: string | null;
  createdAt?: string | null;
};

type ClassRow = {
  id: number;
  code?: string;
  name: string;
  schoolYear: string;
  status: string;
  studentCount: number;
  teacherCount: number;
};

type ClassDirectoryItem = { id: number; name: string; schoolYear: string; status: string };

type StudentRow = {
  id: number;
  username: string;
  name: string;
  studentNo?: string | null;
  className?: string | null;
  lastLoginAt?: string | null;
  createdAt?: string | null;
};

type Summary = { teacherCount: number; studentCount: number; classCount: number };

function authHeaders() {
  const token = window.sessionStorage.getItem("qisi_session") || "";
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

function formatTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function TeacherAccountAdmin({ notify, user }: { notify: (text: string) => void; user: AuthUser }) {
  const [tab, setTab] = useState<"teachers" | "students" | "classes">("teachers");
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [classDirectory, setClassDirectory] = useState<ClassDirectoryItem[]>([]);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [studentKeyword, setStudentKeyword] = useState("");
  const [studentClassFilter, setStudentClassFilter] = useState("");

  // 新增教师表单
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({ teacherNo: "", name: "", initialPassword: "teacher123", managedClasses: [] as string[] });
  const createRef = useRef<HTMLDivElement | null>(null);

  // 教师 Excel 批量导入
  type TeacherImportRow = { teacherNo: string; name: string; managedClasses: string[]; initialPassword: string };
  const [teacherImportRows, setTeacherImportRows] = useState<TeacherImportRow[]>([]);
  const [teacherImportName, setTeacherImportName] = useState("");
  const [teacherImportResult, setTeacherImportResult] = useState<{ insertedCount: number; skippedCount: number; skipped: Array<{ teacherNo?: string; name?: string; reason: string }> } | null>(null);
  const teacherImportRef = useRef<HTMLInputElement | null>(null);

  // 编辑教师班级
  const [editingTeacher, setEditingTeacher] = useState<TeacherRow | null>(null);
  const [editClasses, setEditClasses] = useState<string[]>([]);
  const editRef = useRef<HTMLDivElement | null>(null);

  // 新建班级表单
  const [showClassForm, setShowClassForm] = useState(false);
  const [classForm, setClassForm] = useState({ name: "", schoolYear: "2026" });
  const classFormRef = useRef<HTMLDivElement | null>(null);

  // 批量管理选择
  const [selectedTeacherIds, setSelectedTeacherIds] = useState<Set<number>>(new Set());
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<number>>(new Set());
  const [selectedClassIds, setSelectedClassIds] = useState<Set<number>>(new Set());

  const switchTab = (next: "teachers" | "students" | "classes") => {
    setTab(next);
    setSelectedTeacherIds(new Set());
    setSelectedStudentIds(new Set());
    setSelectedClassIds(new Set());
  };

  const toggleId = (setter: typeof setSelectedTeacherIds, id: number) => {
    setter(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = (setter: typeof setSelectedTeacherIds, ids: number[]) => {
    setter(current => (ids.length > 0 && ids.every(id => current.has(id)) ? new Set() : new Set(ids)));
  };

  const loadTeachers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await teacherFetch("/api/teacher/admin/teachers", { headers: authHeaders() });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "账号数据加载失败");
      setTeachers(result.teachers || []);
      setStudents(result.students || []);
      setClassDirectory(result.classDirectory || []);
      setSummary(result.summary || null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "教师账号加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadClasses = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await teacherFetch("/api/teacher/admin/classes", { headers: authHeaders() });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "班级目录加载失败");
      setClasses(result.classes || []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "班级目录加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "classes") void loadClasses();
    else void loadTeachers();
  }, [tab, loadTeachers, loadClasses]);

  const activeClassNames = useMemo(
    () => [...new Set(classDirectory.filter(item => item.status === "active").map(item => item.name))],
    [classDirectory],
  );

  const visibleTeachers = teachers.filter(teacher => {
    const key = keyword.trim().toLowerCase();
    if (!key) return true;
    return teacher.name.toLowerCase().includes(key)
      || teacher.username.toLowerCase().includes(key)
      || teacher.managedClasses.some(name => name.toLowerCase().includes(key));
  });

  const studentClassNames = useMemo(
    () => [...new Set(students.map(item => item.className || "未分配班级"))].sort(),
    [students],
  );

  const visibleStudents = students.filter(student => {
    const className = student.className || "未分配班级";
    if (studentClassFilter && className !== studentClassFilter) return false;
    const key = studentKeyword.trim().toLowerCase();
    if (!key) return true;
    return (student.name || "").toLowerCase().includes(key)
      || (student.studentNo || student.username || "").toLowerCase().includes(key)
      || className.toLowerCase().includes(key);
  });

  // 批量删除教师（跳过自己与 admin 主账号，由后端兜底）
  const doBatchRemoveTeachers = async () => {
    const ids = [...selectedTeacherIds].filter(id => id !== user.id);
    if (!ids.length) { notify("请先勾选要删除的教师（不能删除自己）"); return; }
    const names = teachers.filter(item => selectedTeacherIds.has(item.id)).map(item => item.name).slice(0, 5).join("、");
    if (!window.confirm(`确认删除 ${ids.length} 名教师账号（${names}${ids.length > 5 ? "…" : ""}）？删除后将同时移除其任课关系与登录会话。`)) return;
    setBusy(true);
    try {
      const response = await teacherFetch("/api/teacher/admin/teachers/batch-delete", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ teacherIds: ids }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "批量删除失败");
      notify(result.message || `已删除 ${ids.length} 名教师`);
      setSelectedTeacherIds(new Set());
      await loadTeachers();
    } catch (removeError) {
      notify(removeError instanceof Error ? removeError.message : "批量删除失败");
    } finally {
      setBusy(false);
    }
  };

  // 批量删除学生（超管全校视野）
  const doBatchRemoveStudents = async () => {
    const ids = [...selectedStudentIds];
    if (!ids.length) { notify("请先勾选要删除的学生"); return; }
    const names = students.filter(item => selectedStudentIds.has(item.id)).map(item => item.name).slice(0, 5).join("、");
    if (!window.confirm(`确认删除 ${ids.length} 名学生账号（${names}${ids.length > 5 ? "…" : ""}）？删除后将同时移除其班级关系与登录会话。`)) return;
    setBusy(true);
    try {
      const response = await teacherFetch("/api/teacher/admin/students/batch-delete", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ studentIds: ids }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "批量删除失败");
      notify(result.message || `已移除 ${ids.length} 名学生`);
      setSelectedStudentIds(new Set());
      await loadTeachers();
    } catch (removeError) {
      notify(removeError instanceof Error ? removeError.message : "批量删除失败");
    } finally {
      setBusy(false);
    }
  };

  // 批量启用/停用班级
  const doBatchClassStatus = async (status: "active" | "archived") => {
    const ids = [...selectedClassIds];
    if (!ids.length) { notify("请先勾选要操作的班级"); return; }
    const label = status === "active" ? "启用" : "停用";
    const names = classes.filter(item => selectedClassIds.has(item.id)).map(item => item.name).slice(0, 5).join("、");
    if (!window.confirm(`确认${label} ${ids.length} 个班级（${names}${ids.length > 5 ? "…" : ""}）？`)) return;
    setBusy(true);
    try {
      const response = await teacherFetch("/api/teacher/admin/classes/batch-status", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ classIds: ids, status }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "批量操作失败");
      notify(result.message || `已${label} ${ids.length} 个班级`);
      setSelectedClassIds(new Set());
      await loadClasses();
    } catch (statusError) {
      notify(statusError instanceof Error ? statusError.message : "批量操作失败");
    } finally {
      setBusy(false);
    }
  };

  const toggleCreateClass = (name: string) => {
    setCreateForm(form => ({
      ...form,
      managedClasses: form.managedClasses.includes(name)
        ? form.managedClasses.filter(item => item !== name)
        : [...form.managedClasses, name],
    }));
  };

  const toggleEditClass = (name: string) => {
    setEditClasses(current => current.includes(name) ? current.filter(item => item !== name) : [...current, name]);
  };

  const submitCreate = async () => {
    if (!createForm.teacherNo.trim() || !createForm.name.trim()) { notify("请填写工号与姓名"); return; }
    setBusy(true);
    try {
      const response = await teacherFetch("/api/teacher/admin/teachers", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          teacherNo: createForm.teacherNo.trim(),
          name: createForm.name.trim(),
          initialPassword: createForm.initialPassword.trim() || "teacher123",
          managedClasses: createForm.managedClasses,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "教师创建失败");
      notify(result.message || "教师账号已创建");
      setShowCreate(false);
      setCreateForm({ teacherNo: "", name: "", initialPassword: "teacher123", managedClasses: [] });
      await loadTeachers();
    } catch (submitError) {
      notify(submitError instanceof Error ? submitError.message : "教师创建失败");
    } finally {
      setBusy(false);
    }
  };

  // 教师批量导入：解析 Excel（表头：工号、姓名、负责班级、初始密码）
  const handleTeacherImportFile = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer);
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
      const parsed: TeacherImportRow[] = data.map(row => ({
        teacherNo: String(row["工号"] ?? row["teacherNo"] ?? "").trim(),
        name: String(row["姓名"] ?? row["name"] ?? "").trim(),
        managedClasses: String(row["负责班级"] ?? row["班级"] ?? row["managedClasses"] ?? "")
          .split(/[、,，;；]/).map(item => item.trim()).filter(Boolean),
        initialPassword: String(row["初始密码"] ?? row["initialPassword"] ?? "teacher123").trim() || "teacher123",
      })).filter(item => item.teacherNo || item.name);
      if (!parsed.length) { notify("未从文件中识别到「工号 / 姓名」列，请检查表头"); return; }
      setTeacherImportRows(parsed);
      setTeacherImportName(file.name);
      setTeacherImportResult(null);
      notify(`已从「${file.name}」解析 ${parsed.length} 名教师，确认后点击批量导入`);
    } catch {
      notify("文件解析失败，请使用 .xlsx / .xls / .csv 格式");
    }
  };

  const submitTeacherImport = async () => {
    if (!teacherImportRows.length) { notify("请先选择教师名单文件"); return; }
    setBusy(true);
    try {
      const response = await teacherFetch("/api/teacher/admin/teachers", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ teachers: teacherImportRows }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "批量导入失败");
      setTeacherImportResult(result);
      notify(result.message || `成功导入 ${result.insertedCount} 名教师`);
      setTeacherImportRows([]);
      setTeacherImportName("");
      await loadTeachers();
    } catch (importError) {
      notify(importError instanceof Error ? importError.message : "批量导入失败");
    } finally {
      setBusy(false);
    }
  };

  const submitEditClasses = async () => {
    if (!editingTeacher) return;
    setBusy(true);
    try {
      const response = await teacherFetch(`/api/teacher/admin/teachers/${editingTeacher.id}/classes`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ managedClasses: editClasses }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "班级权限更新失败");
      notify(result.message || "教师负责班级已更新");
      setEditingTeacher(null);
      await loadTeachers();
    } catch (submitError) {
      notify(submitError instanceof Error ? submitError.message : "班级权限更新失败");
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async (teacher: TeacherRow) => {
    if (!window.confirm(`确认将「${teacher.name}」的密码重置为 teacher123？`)) return;
    setBusy(true);
    try {
      const response = await teacherFetch(`/api/teacher/admin/teachers/${teacher.id}/reset-password`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({}),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "密码重置失败");
      notify(result.message || "密码已重置为 teacher123");
    } catch (resetError) {
      notify(resetError instanceof Error ? resetError.message : "密码重置失败");
    } finally {
      setBusy(false);
    }
  };

  const submitCreateClass = async () => {
    if (!classForm.name.trim() || !classForm.schoolYear.trim()) { notify("请填写班级名称与学年"); return; }
    setBusy(true);
    try {
      const response = await teacherFetch("/api/teacher/admin/classes", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ name: classForm.name.trim(), schoolYear: classForm.schoolYear.trim() }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "班级创建失败");
      notify(result.message || "班级已创建");
      setShowClassForm(false);
      setClassForm({ name: "", schoolYear: "2026" });
      await loadClasses();
    } catch (submitError) {
      notify(submitError instanceof Error ? submitError.message : "班级创建失败");
    } finally {
      setBusy(false);
    }
  };

  const toggleClassStatus = async (row: ClassRow) => {
    const next = row.status === "active" ? "archived" : "active";
    if (!window.confirm(`确认${next === "active" ? "启用" : "停用"}班级「${row.name}（${row.schoolYear}）」？`)) return;
    setBusy(true);
    try {
      const response = await teacherFetch(`/api/teacher/admin/classes/${row.id}/status`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ status: next }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "班级状态更新失败");
      notify(result.message || "班级状态已更新");
      await loadClasses();
    } catch (toggleError) {
      notify(toggleError instanceof Error ? toggleError.message : "班级状态更新失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="account-admin">
      <header className="account-admin__head">
        <div>
          <span className="section-kicker">ADMIN · 总管理</span>
          <h1>账号与班级</h1>
          <p>以总管理身份统一维护教师账号、全校学生名录、班级目录与任课范围。当前账号：{user.realName}（{user.username}）</p>
        </div>
        <div className="account-admin__tabs" role="tablist">
          <button role="tab" aria-selected={tab === "teachers"} className={tab === "teachers" ? "active" : ""} onClick={() => switchTab("teachers")}>教师账号</button>
          <button role="tab" aria-selected={tab === "students"} className={tab === "students" ? "active" : ""} onClick={() => switchTab("students")}>学生账号</button>
          <button role="tab" aria-selected={tab === "classes"} className={tab === "classes" ? "active" : ""} onClick={() => switchTab("classes")}>班级目录</button>
        </div>
      </header>

      {summary && tab !== "classes" && (
        <div className="account-admin__stats">
          <div><strong>{summary.teacherCount}</strong><span>教师账号</span></div>
          <div><strong>{summary.studentCount}</strong><span>学生账号</span></div>
          <div><strong>{summary.classCount}</strong><span>班级目录</span></div>
        </div>
      )}

      {tab === "teachers" && (
        <>
          <div className="account-admin__toolbar">
            <input
              className="student-mgmt-search"
              placeholder="搜索工号 / 姓名 / 班级"
              value={keyword}
              onChange={event => setKeyword(event.target.value)}
            />
            <button className="primary-button" onClick={() => { setShowCreate(true); setEditingTeacher(null); setTimeout(() => createRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50); }}>＋ 新增教师</button>
          </div>

          {showCreate && (
            <div className="account-admin__panel" ref={createRef}>
              <h3>新增教师账号</h3>
              <div className="account-admin__form-grid">
                <label>工号<input value={createForm.teacherNo} onChange={event => setCreateForm(form => ({ ...form, teacherNo: event.target.value }))} placeholder="如 T002 / 0187" /></label>
                <label>姓名<input value={createForm.name} onChange={event => setCreateForm(form => ({ ...form, name: event.target.value }))} placeholder="教师姓名" /></label>
                <label>初始密码<input value={createForm.initialPassword} onChange={event => setCreateForm(form => ({ ...form, initialPassword: event.target.value }))} placeholder="默认 teacher123" /></label>
              </div>
              <div className="account-admin__chip-block">
                <span className="account-admin__chip-label">负责班级（可多选）</span>
                <div className="account-admin__chips">
                  {activeClassNames.map(name => (
                    <button key={name} type="button" className={`account-admin__chip${createForm.managedClasses.includes(name) ? " active" : ""}`} onClick={() => toggleCreateClass(name)}>{name}</button>
                  ))}
                  {!activeClassNames.length && <span className="account-admin__empty-hint">暂无可用班级，请先在「班级目录」中创建</span>}
                </div>
              </div>
              <div className="account-admin__actions">
                <button className="primary-button" disabled={busy} onClick={() => void submitCreate()}>{busy ? "提交中…" : "创建账号"}</button>
                <button className="secondary-button" onClick={() => setShowCreate(false)}>取消</button>
              </div>

              <div className="account-admin__import">
                <span className="account-admin__chip-label">或从 Excel 批量导入（表头：工号、姓名、负责班级、初始密码；负责班级多个用顿号/逗号分隔，初始密码默认 teacher123）</span>
                <div className="account-admin__import-row">
                  <input
                    ref={teacherImportRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    style={{ display: "none" }}
                    onChange={event => { const file = event.target.files?.[0]; if (file) void handleTeacherImportFile(file); event.target.value = ""; }}
                  />
                  <button type="button" className="secondary-button" onClick={() => teacherImportRef.current?.click()}>选择教师名单文件</button>
                  {teacherImportName && <span className="account-admin__hint">{teacherImportName} · {teacherImportRows.length} 行</span>}
                  {teacherImportRows.length > 0 && (
                    <button type="button" className="primary-button" disabled={busy} onClick={() => void submitTeacherImport()}>
                      {busy ? "导入中…" : `确认导入 ${teacherImportRows.length} 名教师`}
                    </button>
                  )}
                </div>
                {teacherImportRows.length > 0 && (
                  <div className="account-admin__preview">
                    {teacherImportRows.slice(0, 5).map((row, index) => (
                      <span key={`${row.teacherNo}-${index}`}>{row.teacherNo} {row.name}{row.managedClasses.length ? `（${row.managedClasses.join("、")}）` : ""}</span>
                    ))}
                    {teacherImportRows.length > 5 && <span>… 共 {teacherImportRows.length} 行</span>}
                  </div>
                )}
                {teacherImportResult && (
                  <div className="account-admin__hint">
                    导入完成：成功 {teacherImportResult.insertedCount} 名，跳过 {teacherImportResult.skippedCount} 名
                    {teacherImportResult.skipped.slice(0, 5).map((item, index) => (
                      <div key={index}>跳过：{item.teacherNo || item.name} — {item.reason}</div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {editingTeacher && (
            <div className="account-admin__panel" ref={editRef}>
              <h3>编辑「{editingTeacher.name}」的负责班级</h3>
              <div className="account-admin__chip-block">
                <span className="account-admin__chip-label">负责班级（勾选即拥有该班管理权）</span>
                <div className="account-admin__chips">
                  {activeClassNames.map(name => (
                    <button key={name} type="button" className={`account-admin__chip${editClasses.includes(name) ? " active" : ""}`} onClick={() => toggleEditClass(name)}>{name}</button>
                  ))}
                </div>
              </div>
              <div className="account-admin__actions">
                <button className="primary-button" disabled={busy} onClick={() => void submitEditClasses()}>{busy ? "保存中…" : "保存班级权限"}</button>
                <button className="secondary-button" onClick={() => setEditingTeacher(null)}>取消</button>
              </div>
            </div>
          )}

          {selectedTeacherIds.size > 0 && (
            <div className="account-admin__batchbar">
              <span className="account-admin__batchcount">已选 {selectedTeacherIds.size} 名教师</span>
              <button className="student-mgmt-danger" disabled={busy} onClick={() => void doBatchRemoveTeachers()}>批量删除</button>
              <button className="secondary-button" disabled={busy} onClick={() => setSelectedTeacherIds(new Set())}>清除选择</button>
            </div>
          )}

          {loading || error ? (
            <TeacherDataState loading={loading} error={error} retry={loadTeachers} />
          ) : !visibleTeachers.length ? (
            <p className="student-mgmt-empty">暂无匹配的教师账号。</p>
          ) : (
            <table className="account-admin__table">
              <thead>
                <tr>
                  <th className="account-admin__check">
                    <input
                      type="checkbox"
                      aria-label="全选教师"
                      checked={visibleTeachers.filter(item => item.id !== user.id).length > 0 && visibleTeachers.filter(item => item.id !== user.id).every(item => selectedTeacherIds.has(item.id))}
                      onChange={() => toggleAll(setSelectedTeacherIds, visibleTeachers.filter(item => item.id !== user.id).map(item => item.id))}
                    />
                  </th>
                  <th>工号</th><th>姓名</th><th>负责班级</th><th>最近登录</th><th>创建时间</th><th>操作</th>
                </tr>
              </thead>
              <tbody>
                {visibleTeachers.map(teacher => (
                  <tr key={teacher.id}>
                    <td className="account-admin__check">
                      <input
                        type="checkbox"
                        aria-label={`选择教师 ${teacher.name}`}
                        disabled={teacher.id === user.id}
                        checked={selectedTeacherIds.has(teacher.id)}
                        onChange={() => toggleId(setSelectedTeacherIds, teacher.id)}
                      />
                    </td>
                    <td className="account-admin__mono">{teacher.username}</td>
                    <td>{teacher.name}{teacher.id === user.id && <span className="account-admin__self">（我）</span>}</td>
                    <td>
                      <div className="account-admin__chips account-admin__chips--readonly">
                        {teacher.managedClasses.length
                          ? teacher.managedClasses.map(name => <span key={name} className="account-admin__chip active">{name}</span>)
                          : <span className="account-admin__empty-hint">未分配</span>}
                      </div>
                    </td>
                    <td>{formatTime(teacher.lastLoginAt)}</td>
                    <td>{formatTime(teacher.createdAt)}</td>
                    <td className="account-admin__ops">
                      <button className="secondary-button" disabled={busy} onClick={() => { setEditingTeacher(teacher); setEditClasses([...teacher.managedClasses]); setShowCreate(false); setTimeout(() => editRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50); }}>编辑班级</button>
                      <button className="secondary-button" disabled={busy} onClick={() => void resetPassword(teacher)}>重置密码</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      {tab === "students" && (
        <>
          <div className="account-admin__toolbar">
            <input
              className="student-mgmt-search"
              placeholder="搜索学号 / 姓名 / 班级"
              value={studentKeyword}
              onChange={event => setStudentKeyword(event.target.value)}
            />
            <select
              className="student-mgmt-filter"
              value={studentClassFilter}
              onChange={event => setStudentClassFilter(event.target.value)}
            >
              <option value="">全部班级（{students.length} 人）</option>
              {studentClassNames.map(name => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </div>
          <span className="account-admin__hint">全校学生名录，共 {visibleStudents.length} 人；勾选后可批量删除，新增、转班、重置密码请在「学生名录」中按班级管理。</span>

          {selectedStudentIds.size > 0 && (
            <div className="account-admin__batchbar">
              <span className="account-admin__batchcount">已选 {selectedStudentIds.size} 名学生</span>
              <button className="student-mgmt-danger" disabled={busy} onClick={() => void doBatchRemoveStudents()}>批量删除</button>
              <button className="secondary-button" disabled={busy} onClick={() => setSelectedStudentIds(new Set())}>清除选择</button>
            </div>
          )}

          {loading || error ? (
            <TeacherDataState loading={loading} error={error} retry={loadTeachers} />
          ) : !visibleStudents.length ? (
            <div className="student-mgmt-empty">暂无匹配的学生账号</div>
          ) : (
            <table className="account-admin__table">
              <thead>
                <tr>
                  <th className="account-admin__check">
                    <input
                      type="checkbox"
                      aria-label="全选学生"
                      checked={visibleStudents.length > 0 && visibleStudents.every(item => selectedStudentIds.has(item.id))}
                      onChange={() => toggleAll(setSelectedStudentIds, visibleStudents.map(item => item.id))}
                    />
                  </th>
                  <th>学号</th><th>姓名</th><th>班级</th><th>最近登录</th><th>创建时间</th>
                </tr>
              </thead>
              <tbody>
                {visibleStudents.map(student => (
                  <tr key={student.id}>
                    <td className="account-admin__check">
                      <input
                        type="checkbox"
                        aria-label={`选择学生 ${student.name}`}
                        checked={selectedStudentIds.has(student.id)}
                        onChange={() => toggleId(setSelectedStudentIds, student.id)}
                      />
                    </td>
                    <td className="account-admin__mono">{student.studentNo || student.username}</td>
                    <td>{student.name}</td>
                    <td>{student.className || <span className="account-admin__empty-hint">未分配班级</span>}</td>
                    <td>{formatTime(student.lastLoginAt)}</td>
                    <td>{formatTime(student.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      {tab === "classes" && (
        <>
          <div className="account-admin__toolbar">
            <span className="account-admin__hint">班级目录为全校统一视图；停用的班级不再出现在导入与分配下拉中。</span>
            <button className="primary-button" onClick={() => { setShowClassForm(true); setTimeout(() => classFormRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50); }}>＋ 新建班级</button>
          </div>

          {showClassForm && (
            <div className="account-admin__panel" ref={classFormRef}>
              <h3>新建班级</h3>
              <div className="account-admin__form-grid">
                <label>班级名称<input value={classForm.name} onChange={event => setClassForm(form => ({ ...form, name: event.target.value }))} placeholder="如 装饰24-1" /></label>
                <label>学年<input value={classForm.schoolYear} onChange={event => setClassForm(form => ({ ...form, schoolYear: event.target.value }))} placeholder="如 2026" /></label>
              </div>
              <div className="account-admin__actions">
                <button className="primary-button" disabled={busy} onClick={() => void submitCreateClass()}>{busy ? "提交中…" : "创建班级"}</button>
                <button className="secondary-button" onClick={() => setShowClassForm(false)}>取消</button>
              </div>
            </div>
          )}

          {selectedClassIds.size > 0 && (
            <div className="account-admin__batchbar">
              <span className="account-admin__batchcount">已选 {selectedClassIds.size} 个班级</span>
              <button className="secondary-button" disabled={busy} onClick={() => void doBatchClassStatus("active")}>批量启用</button>
              <button className="student-mgmt-danger" disabled={busy} onClick={() => void doBatchClassStatus("archived")}>批量停用</button>
              <button className="secondary-button" disabled={busy} onClick={() => setSelectedClassIds(new Set())}>清除选择</button>
            </div>
          )}

          {loading || error ? (
            <TeacherDataState loading={loading} error={error} retry={loadClasses} />
          ) : !classes.length ? (
            <p className="student-mgmt-empty">暂无班级，点击右上角「新建班级」创建。</p>
          ) : (
            <table className="account-admin__table">
              <thead>
                <tr>
                  <th className="account-admin__check">
                    <input
                      type="checkbox"
                      aria-label="全选班级"
                      checked={classes.length > 0 && classes.every(item => selectedClassIds.has(item.id))}
                      onChange={() => toggleAll(setSelectedClassIds, classes.map(item => item.id))}
                    />
                  </th>
                  <th>班级名称</th><th>学年</th><th>学生数</th><th>任课教师数</th><th>状态</th><th>操作</th>
                </tr>
              </thead>
              <tbody>
                {classes.map(row => (
                  <tr key={row.id} className={row.status !== "active" ? "account-admin__row--muted" : ""}>
                    <td className="account-admin__check">
                      <input
                        type="checkbox"
                        aria-label={`选择班级 ${row.name}`}
                        checked={selectedClassIds.has(row.id)}
                        onChange={() => toggleId(setSelectedClassIds, row.id)}
                      />
                    </td>
                    <td>{row.name}</td>
                    <td>{row.schoolYear}</td>
                    <td>{row.studentCount}</td>
                    <td>{row.teacherCount}</td>
                    <td>
                      <span className={`account-admin__status${row.status === "active" ? " account-admin__status--active" : ""}`}>
                        {row.status === "active" ? "使用中" : "已停用"}
                      </span>
                    </td>
                    <td>
                      <button className="secondary-button" disabled={busy} onClick={() => void toggleClassStatus(row)}>
                        {row.status === "active" ? "停用" : "启用"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}
