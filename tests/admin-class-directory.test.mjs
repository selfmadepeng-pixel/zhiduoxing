import assert from "node:assert/strict";
import test from "node:test";
import { createAdminClassDirectory } from "../server/admin-class-directory.mjs";
import { createPostgresPool } from "../server/postgres.mjs";
import { createAdminWorkspace } from "../server/admin-workspace.mjs";
import { resolveTeacherReadContext, requireTeacherStudentAccess, requireTeacherClassId } from "../server/teacher-class-scope.mjs";
import { createStudentImportService } from "../server/student-import-service.mjs";

test("class validation rejects incomplete input before opening a transaction", async () => {
  const directory = createAdminClassDirectory({ getConnection() { assert.fail("must validate first"); } }, "test-admin");
  for (const body of [{}, { name: "A", schoolYear: "" }, { name: "A".repeat(121), schoolYear: "2026" }]) {
    await assert.rejects(directory.createClass(body), { status: 400 });
  }
});

test("failed audit rolls back class creation", async () => {
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push("begin"); },
    async commit() { calls.push("commit"); },
    async rollback() { calls.push("rollback"); },
    release() { calls.push("release"); },
    async execute(sql) {
      if (sql.includes("admin_change_logs")) throw new Error("audit unavailable");
      return [{ insertId: 123 }];
    },
  };
  await assert.rejects(createAdminClassDirectory({ getConnection: async () => connection }, "test-admin")
    .createClass({ name: "A", schoolYear: "2026" }), /audit unavailable/);
  assert.deepEqual(calls, ["begin", "rollback", "release"]);
});

const target = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
const isolated = target && ["localhost", "127.0.0.1"].includes(target.hostname)
  && target.pathname === "/zhiduoxing_req_20260905_test";
test("PostgreSQL creates empty classes by school year and audits without duplicate rows", { skip: !isolated }, async () => {
  const pool = createPostgresPool();
  const directory = createAdminClassDirectory(pool, "directory-test");
  const name = `directory-test-${Date.now()}`;
  const ids = [];
  let teacherId;
  let studentId;
  let teachingRunId;
  const fixtures = [];
  const fixture = async (table, sql, params) => {
    const [created] = await pool.execute(sql, params);
    fixtures.unshift([table, Number(created.insertId)]);
    return Number(created.insertId);
  };
  try {
    for (const schoolYear of ["2026", "2027"]) {
      const result = await directory.createClass({ name, schoolYear });
      ids.push(result.classId);
      assert.ok(result.classId > 0);
    }
    await assert.rejects(directory.createClass({ name, schoolYear: "2026" }), { status: 409 });
    const { classes } = await directory.listClasses();
    const created = classes.filter(item => ids.includes(item.id));
    assert.equal(created.length, 2);
    assert.ok(created.every(item => item.studentCount === 0 && item.teacherCount === 0));
    const [audits] = await pool.execute("SELECT actor_name,target_id FROM admin_change_logs WHERE target_id IN (?,?) AND operation='create_class'", ids);
    assert.equal(audits.length, 2);
    assert.ok(audits.every(row => row.actor_name === "directory-test"));
    const admin = createAdminWorkspace(pool, { hashPassword: () => "test-only", actorName: "directory-test" });
    const teacherNo = `DIR${Date.now()}`;
    const imported = await admin.importTeachers([{ teacherNo, name: "目录验证教师", managedClasses: [] }]);
    assert.equal(imported.insertedCount, 1);
    const [[teacher]] = await pool.execute("SELECT id FROM users WHERE username=?", [teacherNo]);
    teacherId = Number(teacher.id);
    await assert.rejects(admin.updateTeacherClasses(teacherId, { managedClasses: [name] }), { status: 409 });
    const assigned = await admin.updateTeacherClasses(teacherId, { classIds: [ids[1]] });
    assert.deepEqual(assigned.classIds, [ids[1]]);
    const [[before]] = await pool.execute("SELECT class_id,joined_at FROM class_memberships WHERE user_id=? AND left_at IS NULL", [teacherId]);
    await admin.updateTeacherClasses(teacherId, { classIds: [ids[1]] });
    const [[after]] = await pool.execute("SELECT class_id,joined_at FROM class_memberships WHERE user_id=? AND left_at IS NULL", [teacherId]);
    assert.equal(Number(after.class_id), ids[1]);
    assert.equal(new Date(before.joined_at).getTime(), new Date(after.joined_at).getTime());
    const people = await admin.listPeople();
    assert.deepEqual(people.teachers.find(item => item.id === teacherId).managedClassIds, [ids[1]]);
    const importer = createStudentImportService(pool, { hashPassword: () => "test-only", actorName: "directory-test" });
    const studentNo = `DS${Date.now()}`;
    const enrollment = await importer.importStudentsAsAdmin([
      { studentNo, name: "目录验证学生", classId: ids[0] },
      { studentNo: `${studentNo}X`, name: "同名不明学生", className: name },
    ]);
    assert.equal(enrollment.insertedCount, 1);
    assert.equal(enrollment.skippedCount, 1);
    assert.match(enrollment.skipped[0].reason, /多个学年/);
    const [[student]] = await pool.execute("SELECT id FROM users WHERE username=?", [studentNo]);
    studentId = Number(student.id);
    const teacherScope = { id: teacherId, class_name: name, managed_classes: [name], selectedClassId: ids[1] };
    await assert.rejects(requireTeacherStudentAccess(pool, teacherScope, studentId), { status: 403 });
    assert.equal(await requireTeacherClassId(pool, teacherScope), ids[1]);
    const courseId = await fixture("curriculum_courses", "INSERT INTO curriculum_courses (course_code,name,total_hours) VALUES (?, '目录验证课程',1) RETURNING id", [studentNo]);
    const projectId = await fixture("curriculum_projects", "INSERT INTO curriculum_projects (course_id,sequence_no,name,planned_hours) VALUES (?,1,'目录验证项目',1) RETURNING id", [courseId]);
    const activityId = await fixture("curriculum_activities", "INSERT INTO curriculum_activities (project_id,activity_code,sequence_no,name,planned_hours,deliverable_type) VALUES (?,?,1,'目录验证活动',1,'report') RETURNING id", [projectId, studentNo]);
    const templateId = await fixture("learning_work_order_templates", "INSERT INTO learning_work_order_templates (activity_id,template_code,name,work_order_type) VALUES (?,?,'目录验证模板','report') RETURNING id", [activityId, studentNo]);
    const versionId = await fixture("learning_work_order_template_versions", "INSERT INTO learning_work_order_template_versions (template_id,version_no,role_schema,objectives_schema,stages_schema,deliverable_schema,rubric_schema,case_requirement_schema,support_rule_schema,postclass_rule_schema) VALUES (?,1,'{}','{}','{}','{}','{}','{}','{}','{}') RETURNING id", [templateId]);
    const [run] = await pool.execute("INSERT INTO learning_teaching_runs (run_code,activity_id,template_version_id,class_id,teacher_id,status) VALUES (?,?,?,?,?,'completed') RETURNING id", [studentNo, activityId, versionId, ids[0], teacherId]);
    teachingRunId = Number(run.insertId);
    await pool.execute("INSERT INTO student_learning_runs (teaching_run_id,student_id) VALUES (?,?)", [teachingRunId, studentId]);
    await admin.updateStudent(studentId, { studentNo, name: "目录验证学生", classId: ids[1] });
    await requireTeacherStudentAccess(pool, teacherScope, studentId);
    const [members] = await pool.execute("SELECT class_id,left_at FROM class_memberships WHERE user_id=? AND member_role='student'", [studentId]);
    assert.equal(members.filter(item => item.left_at === null).length, 1);
    assert.equal(Number(members.find(item => item.left_at === null).class_id), ids[1]);
    assert.ok(members.find(item => Number(item.class_id) === ids[0]).left_at);
    const [[history]] = await pool.execute("SELECT tr.class_id,tr.teacher_id FROM learning_teaching_runs tr JOIN student_learning_runs sr ON sr.teaching_run_id=tr.id WHERE sr.student_id=?", [studentId]);
    assert.equal(Number(history.class_id), ids[0]);
    assert.equal(Number(history.teacher_id), teacherId);
    await admin.updateTeacherClasses(teacherId, { classIds: [ids[0], ids[1]] });
    await requireTeacherStudentAccess(pool, { ...teacherScope, selectedClassId: ids[0], selectedTeachingRunId: teachingRunId }, studentId);
    await assert.rejects(requireTeacherClassId(pool, { ...teacherScope, selectedClassId: null }), { status: 409 });
    await admin.updateTeacherClasses(teacherId, { classIds: [ids[1]] });
    await admin.updateTeacherClasses(teacherId, { classIds: [] });
    await assert.rejects(resolveTeacherReadContext(pool, { id: teacherId, class_name: name, managed_classes: [name] }, new URLSearchParams({ classId: String(ids[1]) })), { status: 403 });
    await assert.rejects(requireTeacherStudentAccess(pool, teacherScope, studentId), { status: 403 });
    const [changes] = await pool.execute("SELECT detail FROM admin_change_logs WHERE target_type='teacher' AND target_id=? ORDER BY id DESC", [teacherId]);
    assert.deepEqual(changes[0].detail, { before: [ids[1]], after: [] });
  } finally {
    if (teachingRunId) {
      await pool.execute("DELETE FROM student_learning_runs WHERE teaching_run_id=?", [teachingRunId]);
      await pool.execute("DELETE FROM learning_teaching_runs WHERE id=?", [teachingRunId]);
    }
    for (const [table, id] of fixtures) await pool.execute(`DELETE FROM ${table} WHERE id=?`, [id]);
    if (studentId) {
      await pool.execute("DELETE FROM admin_change_logs WHERE target_type='student' AND target_id=? AND actor_name='directory-test'", [studentId]);
      await pool.execute("DELETE FROM class_memberships WHERE user_id=?", [studentId]);
      await pool.execute("DELETE FROM learning_progress WHERE user_id=?", [studentId]);
      await pool.execute("DELETE FROM users WHERE id=?", [studentId]);
    }
    if (teacherId) {
      await pool.execute("DELETE FROM admin_change_logs WHERE target_type='teacher' AND target_id=? AND actor_name='directory-test'", [teacherId]);
      await pool.execute("DELETE FROM class_memberships WHERE user_id=?", [teacherId]);
      await pool.execute("DELETE FROM users WHERE id=?", [teacherId]);
    }
    for (const id of ids) {
      await pool.execute("DELETE FROM admin_change_logs WHERE target_type='class' AND target_id=? AND actor_name='directory-test'", [id]);
      await pool.execute("DELETE FROM teaching_classes WHERE id=? AND name=?", [id, name]);
    }
    await pool.end();
  }
});
