export class TeacherClassScopeError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function teacherManagedClasses(teacher) {
  const declared = Array.isArray(teacher?.managed_classes)
    ? teacher.managed_classes
    : Array.isArray(teacher?.managedClasses)
      ? teacher.managedClasses
      : [];
  const normalized = [...new Set(declared.map(item => String(item || "").trim()).filter(Boolean))];
  if (normalized.length) return normalized;
  const primary = String(teacher?.class_name || teacher?.className || "").trim();
  return primary ? [primary] : [];
}

export function requireTeacherClass(teacher, requestedClass = "") {
  const allowed = teacherManagedClasses(teacher);
  if (!allowed.length) throw new TeacherClassScopeError(403, "管理员尚未为当前教师分配负责班级");
  const requested = String(requestedClass || "").trim();
  if (requested && !allowed.includes(requested)) {
    throw new TeacherClassScopeError(403, "该班级不在当前教师负责范围内");
  }
  const current = String(teacher?.class_name || teacher?.className || "").trim();
  return requested || (allowed.includes(current) ? current : allowed[0]);
}

export function teacherForClass(teacher, requestedClass = "") {
  return { ...teacher, class_name: requireTeacherClass(teacher, requestedClass) };
}

export async function requireTeacherStudentAccess(pool, teacher, studentId) {
  const id = Number(studentId);
  if (!Number.isInteger(id) || id <= 0) throw new TeacherClassScopeError(400, "学生编号无效");
  const [[student]] = await pool.execute(
    "SELECT id,class_name FROM users WHERE id=? AND role='student' LIMIT 1",
    [id],
  );
  if (!student) throw new TeacherClassScopeError(404, "学生不存在");
  if (teacher.selectedTeachingRunId) {
    const run = await requireTeacherTeachingRunAccess(pool, teacher, teacher.selectedTeachingRunId);
    if (teacher.selectedClassId && Number(run.class_id) !== Number(teacher.selectedClassId)) throw new TeacherClassScopeError(403, "教学轮次不属于所选班级");
    const [records] = await pool.execute("SELECT id FROM student_learning_runs WHERE teaching_run_id=? AND student_id=?", [run.id, id]);
    if (!records.length) throw new TeacherClassScopeError(403, "学生不属于当前教学轮次");
  } else {
    const [memberships] = await pool.execute(`SELECT s.class_id FROM class_memberships s
      JOIN class_memberships t ON t.class_id=s.class_id AND t.user_id=? AND t.member_role='teacher' AND t.left_at IS NULL
      WHERE s.user_id=? AND s.member_role='student' AND s.left_at IS NULL
      ${teacher.selectedClassId ? "AND s.class_id=?" : ""}`,
    [teacher.id, id, ...(teacher.selectedClassId ? [teacher.selectedClassId] : [])]);
    if (!memberships.length) throw new TeacherClassScopeError(403, "无权访问该学生所在班级");
  }
  return student;
}

// 学生账号管理专用归属校验：只要求学生所在班级在教师 managed_classes 内，与教学轮次无关。
// 学生资料编辑/重置密码/移除/注册审核/学情查看属于教师的全局账号管理权限（同 teacherFetch 与 requireTeacherWriteContext 对 students 路径的豁免语义），
// 不应要求学生在当前选中轮次的 student_learning_runs 里有记录——否则新导入/未开始本轮学习的学生无法被编辑或查看学情。
export async function requireTeacherStudentClassAccess(pool, teacher, studentId) {
  const id = Number(studentId);
  if (!Number.isInteger(id) || id <= 0) throw new TeacherClassScopeError(400, "学生编号无效");
  const [[student]] = await pool.execute(
    "SELECT id,class_name FROM users WHERE id=? AND role='student' LIMIT 1",
    [id],
  );
  if (!student) throw new TeacherClassScopeError(404, "学生不存在");
  const allowed = teacherManagedClasses(teacher);
  if (!allowed.length) throw new TeacherClassScopeError(403, "管理员尚未为当前教师分配负责班级");
  if (!allowed.includes(String(student.class_name || "").trim())) {
    throw new TeacherClassScopeError(403, "该学生不在你负责的班级内");
  }
  return student;
}

export async function requireTeacherClassId(pool, teacher, requestedClass = "") {
  const className = requireTeacherClass(teacher, requestedClass);
  const [classes] = await pool.execute(`SELECT tc.id FROM teaching_classes tc
    JOIN class_memberships cm ON cm.class_id=tc.id AND cm.user_id=? AND cm.member_role='teacher' AND cm.left_at IS NULL
    WHERE tc.name=? ${teacher.selectedClassId ? "AND tc.id=?" : ""}`,
  [teacher.id, className, ...(teacher.selectedClassId ? [teacher.selectedClassId] : [])]);
  if (!classes.length) throw new TeacherClassScopeError(403, "该班级不在当前教师负责范围内");
  if (classes.length !== 1) throw new TeacherClassScopeError(409, "存在同名班级，请选择具体班级与学年");
  return Number(classes[0].id);
}

export async function requireTeacherTeachingRunAccess(pool, teacher, teachingRunId) {
  const id = Number(teachingRunId);
  if (!Number.isInteger(id) || id <= 0) throw new TeacherClassScopeError(400, "教学实例编号无效");
  const [[run]] = await pool.execute(
    `SELECT tr.id,tr.class_id,tr.status,tr.teacher_id,tc.name class_name
     FROM learning_teaching_runs tr
     JOIN teaching_classes tc ON tc.id=tr.class_id
     JOIN class_memberships cm ON cm.class_id=tr.class_id AND cm.user_id=? AND cm.member_role='teacher' AND cm.left_at IS NULL
     WHERE tr.id=? LIMIT 1`,
    [teacher.id, id],
  );
  if (!run) throw new TeacherClassScopeError(404, "教学实例不存在");
  requireTeacherClass(teacher, run.class_name);
  return run;
}


export async function resolveTeacherReadContext(pool, teacher, search) {
  let className = search.get("class") || teacher.class_name || teacherManagedClasses(teacher)[0] || "";
  const classId = search.get("classId");
  const runId = search.get("runId");
  for (const value of [classId, runId]) {
    if (value !== null && (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))) {
      throw new TeacherClassScopeError(400, "班级或教学轮次编号无效");
    }
  }
  if (classId !== null) {
    const [[row]] = await pool.execute(
      `SELECT tc.id,tc.name FROM teaching_classes tc JOIN class_memberships cm ON cm.class_id=tc.id
       WHERE tc.id=? AND cm.user_id=? AND cm.member_role='teacher' AND cm.left_at IS NULL LIMIT 1`,
      [Number(classId), teacher.id],
    );
    if (!row) throw new TeacherClassScopeError(403, "无权访问该班级");
    if (search.has("class") && search.get("class") !== row.name) throw new TeacherClassScopeError(400, "班级名称与编号不一致");
    className = row.name;
  }
  className = requireTeacherClass(teacher, className);
  const result = { ...teacher, class_name: className, selectedClassId: classId ? Number(classId) : null };
  if (runId !== null) {
    const run = await requireTeacherTeachingRunAccess(pool, teacher, Number(runId));
    if ((classId !== null && Number(run.class_id) !== Number(classId)) || run.class_name !== className) throw new TeacherClassScopeError(403, "教学轮次不属于所选班级");
    result.selectedTeachingRunId = Number(runId);
  }
  return result;
}

export async function requireTeacherWriteContext(pool, teacher, pathname) {
  if (!teacher.selectedTeachingRunId) return teacher;
  const run = await requireTeacherTeachingRunAccess(pool, teacher, teacher.selectedTeachingRunId);
  const pathRun = pathname.match(/^\/api\/teacher\/teaching-runs\/(\d+)/);
  if (pathRun && Number(pathRun[1]) !== Number(run.id)) throw new TeacherClassScopeError(409, "操作目标与所选教学轮次不一致");
  // 与前端 teacherFetch 豁免集合对齐：轮次生命周期操作、跨轮次资产（题库/案例/招投标/资源非推送）、
  // 班级与学生账号管理不受轮次状态限制——这些是教师的全局管理权限，与当前轮次无关
  if (/\/actions\/(archive|resume)$/.test(pathname)) return teacher;
  if (/^\/api\/teacher\/(questions|cases|bidding|students|classes|admin)(\/|$)/.test(pathname)) return teacher;
  if (/^\/api\/teacher\/resources(\/|$)/.test(pathname) && !/\/push$/.test(pathname)) return teacher;
  if (["archived", "completed", "paused"].includes(run.status)) {
    throw new TeacherClassScopeError(409, "当前教学轮次不可写入，请切换到进行中的轮次");
  }
  return teacher;
}
