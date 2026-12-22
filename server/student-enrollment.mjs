export class StudentEnrollmentError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function resolveEnrollmentClass(db, { classId, className, schoolYear }, teacher = null) {
  const hasId = classId !== undefined && classId !== null && classId !== "";
  if (hasId && (!/^[1-9]\d*$/.test(String(classId)) || !Number.isSafeInteger(Number(classId)))) throw new StudentEnrollmentError(400, "班级编号无效");
  const params = [hasId ? Number(classId) : className];
  if (!hasId && schoolYear) params.push(schoolYear);
  const [rows] = await db.execute(`SELECT id,name FROM teaching_classes WHERE ${hasId ? "id" : "name"}=?
    ${!hasId && schoolYear ? "AND school_year=?" : ""} AND status='active' FOR SHARE`, params);
  if (!rows.length) throw new StudentEnrollmentError(400, "班级不存在或已停用，请先在班级管理中建立班级");
  if (rows.length !== 1) throw new StudentEnrollmentError(409, "班级名称对应多个学年，请指定班级编号或学年");
  const target = rows[0];
  if (teacher) {
    const [access] = await db.execute("SELECT id FROM class_memberships WHERE class_id=? AND user_id=? AND member_role='teacher' AND left_at IS NULL", [target.id, teacher.id]);
    if (!access.length) throw new StudentEnrollmentError(403, "无权导入该班级");
  }
  return target;
}

export async function enrollStudent(db, studentId, target, actorName, status = "active") {
  const [previous] = await db.execute("SELECT class_id FROM class_memberships WHERE user_id=? AND member_role='student' AND left_at IS NULL", [studentId]);
  const before = previous.map(item => Number(item.class_id));
  const alreadyInClass = before.length === 1 && before[0] === Number(target.id);
  if (!alreadyInClass) {
    await db.execute("UPDATE class_memberships SET left_at=CURRENT_TIMESTAMP WHERE user_id=? AND member_role='student' AND left_at IS NULL AND class_id<>?", [studentId, target.id]);
    await db.execute(`INSERT INTO class_memberships (class_id,user_id,member_role,joined_at,left_at,status)
      VALUES (?,?,'student',CURRENT_TIMESTAMP,NULL,?) ON CONFLICT (class_id,user_id,member_role)
      DO UPDATE SET joined_at=CURRENT_TIMESTAMP,left_at=NULL,status=EXCLUDED.status WHERE class_memberships.left_at IS NOT NULL`, [target.id, studentId, status]);
    await db.execute("INSERT INTO admin_change_logs (actor_name,operation,target_type,target_id,detail) VALUES (?,'student_class','student',?,?::jsonb)",
      [actorName, studentId, JSON.stringify({ before, after: [Number(target.id)], status })]);
  }
  // 班级存在进行中轮次时，把学生自动纳入轮次（含诊断卷派发）：
  // 否则轮次发布后才入班的学生，"工程索赔"等案例工单会一直显示"待发布"
  await db.execute(
    `INSERT INTO student_learning_runs (teaching_run_id,student_id,status,readiness_status,closure_status)
     SELECT tr.id, ?, 'assigned', 'incomplete', 'open'
     FROM learning_teaching_runs tr
     WHERE tr.class_id=? AND tr.status IN ('published','preclass_active','inclass_active','reviewing','postclass_active')
     ON CONFLICT (teaching_run_id,student_id) DO NOTHING`,
    [studentId, target.id],
  );
  await db.execute(
    `INSERT INTO diagnostic_assignments (paper_id,student_id,student_learning_run_id,status)
     SELECT trp.paper_id, ?, slr.id, 'assigned'
     FROM teaching_run_papers trp
     JOIN learning_teaching_runs tr ON tr.id=trp.teaching_run_id AND tr.class_id=?
       AND tr.status IN ('published','preclass_active','inclass_active','reviewing','postclass_active')
     JOIN student_learning_runs slr ON slr.teaching_run_id=tr.id AND slr.student_id=?
     ON CONFLICT (paper_id,student_id) DO NOTHING`,
    [studentId, target.id, studentId],
  );
}
