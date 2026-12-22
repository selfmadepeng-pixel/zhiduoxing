import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresPool } from "../server/postgres.mjs";
import { createDiagnosticWorkspace } from "../server/diagnostic-workspace.mjs";
import { recalculateLearningRunClosure } from "../server/learning-run-closure-service.mjs";
import { createTeacherWorkspace } from "../server/teacher-workspace.mjs";
import { createSessionContextService } from "../server/session-context.mjs";
import { createResourceWorkspace } from "../server/resource-workspace.mjs";
import { createTeachingRunWorkspace } from "../server/teaching-run-workspace.mjs";

const target = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
const isolated = target && ["127.0.0.1", "localhost"].includes(target.hostname) && target.pathname === "/zhiduoxing_req_20260905_test";
test("PostgreSQL postclass publication reopens completion; submission closes atomically without AI", { skip: !isolated }, async () => {
  const pool = createPostgresPool({ max: 1 });
  const db = await pool.getConnection();
  let fail = false;
  const connection = { ...db, release() {}, async execute(sql, values) {
    if (fail && sql.includes("UPDATE student_learning_runs SET closure_status")) return db.execute("SELECT 1/0");
    return db.execute(sql, values);
  } };
  try {
    const [tables] = await db.query("SELECT tablename FROM pg_tables WHERE schemaname='public'");
    for (const { tablename } of tables) {
      assert.match(tablename, /^[a-z_]+$/);
      await db.query(`CREATE TEMP TABLE "${tablename}" (LIKE public."${tablename}" INCLUDING DEFAULTS INCLUDING IDENTITY INCLUDING INDEXES)`);
    }
    await db.execute("INSERT INTO learning_teaching_runs (id,run_code,activity_id,template_version_id,class_id,teacher_id,status,closure_rule_snapshot) OVERRIDING SYSTEM VALUE VALUES (7,'CLOSURE-TEST',1,1,1,4,'reviewing','{\"policyVersion\":2}')");
    await db.execute("INSERT INTO student_learning_runs (id,teaching_run_id,student_id,status) OVERRIDING SYSTEM VALUE VALUES (8,7,3,'reviewed')");
    await db.execute("INSERT INTO student_work_order_submissions (id,work_order_id,student_id,student_learning_run_id,status) VALUES (1,2,3,8,'reviewed')");
    await db.execute("INSERT INTO users (id,username,password_hash,password_salt,real_name,role,class_name) VALUES (3,'closure-student','x','x','测试学生','student','测试班'),(4,'closure-teacher','x','x','测试教师','teacher','测试班')");
    for (const id of [1, 2, 3]) await db.execute(`INSERT INTO diagnostic_questions (id,question_code,case_id,source,stem,options_json,correct_index,explanation,tags_json,status,created_by)
      VALUES (?,?,2,'manual','选择正确项','["甲","乙"]',0,'甲为正确项','[]','approved',4)`, [id, `closure-q${id}`]);
    const runs = {
      async getCurrentTeacherRun() { return { id: 7, case_id: 2, unit_code: "UNIT-04" }; },
      async requireCurrentStudentRun() { return { id: 8 }; },
      async getCurrentStudentRun() {
        return { ...(await db.execute("SELECT sr.*,tr.status teaching_run_status FROM student_learning_runs sr JOIN learning_teaching_runs tr ON tr.id=sr.teaching_run_id WHERE sr.id=8"))[0][0], case_id: 2, content_snapshot: { workOrder: { id: 2, eventTasks: [], stages: [] } } };
      },
    };
    const workspace = createDiagnosticWorkspace({ ...connection, getConnection: async () => connection }, null, runs, { async summarize() { throw new Error("AI unavailable"); } });
    const read = async () => (await db.execute("SELECT status,closure_status,completion_percent,completed_at FROM student_learning_runs WHERE id=8"))[0][0];
    const teacherWorkspace = createTeacherWorkspace({ ...connection, getConnection: async () => connection }, runs);
    const session = createSessionContextService(connection, runs);
    const assertConsistent = async (percent, status) => {
      const stored = await read();
      const student = await session.getSessionContext({ id: 3, username: "closure-student" });
      const teacher = await teacherWorkspace.getSnapshot({ id: 4, class_name: "测试班", managed_classes: ["测试班"] });
      assert.equal(stored.completion_percent, percent);
      assert.equal(student.studentLearningRun.completionPercent, percent);
      assert.equal(student.closure.closureStatus, status);
      assert.equal(teacher.students[0].closure.requiredTasks.percent, percent);
      assert.equal(teacher.students[0].closure.closureStatus, status);
      assert.equal(teacher.stats.completionRate, status === "completed" ? 100 : 0);
    };
    assert.equal((await recalculateLearningRunClosure(db, 8)).isComplete, true);
    const paper = await workspace.publishPostclassPaper({ id: 4 }, { questionIds: [1, 2, 3], title: "本轮必做练习" });
    assert.equal((await read()).status, "remediation");
    assert.equal((await read()).completion_percent, 50);
    assert.equal((await read()).completed_at, null);
    await assertConsistent(50, "remediation");
    assert.equal((await db.execute("SELECT * FROM student_learning_run_notices"))[0].length, 1);
    fail = true;
    await assert.rejects(workspace.submitPostclassExercise({ id: 3 }, paper.paperId, { answers: [0, 0, 0] }), /division by zero/);
    assert.equal((await db.execute("SELECT status FROM diagnostic_assignments WHERE paper_id=?", [paper.paperId]))[0][0].status, "assigned");
    fail = false;
    const result = await workspace.submitPostclassExercise({ id: 3 }, paper.paperId, { answers: [0, 0, 0] });
    assert.equal(result.learningSummary, null);
    assert.equal(result.closure.isComplete, true);
    assert.equal((await read()).completion_percent, 100);
    assert.ok((await read()).completed_at);
    await assertConsistent(100, "completed");
    assert.equal((await workspace.submitPostclassExercise({ id: 3 }, paper.paperId, { answers: [1, 1, 1] })).idempotent, true);
    const second = await workspace.publishPostclassPaper({ id: 4 }, { questionIds: [1, 2, 3], title: "第二份练习" });
    const third = await workspace.publishPostclassPaper({ id: 4 }, { questionIds: [1, 2, 3], title: "第三份练习" });
    assert.equal((await workspace.getStudentPostclassExercise({ id: 3 })).exercise.id, second.paperId);
    const historical = await workspace.getStudentPostclassExercise({ id: 3 }, paper.paperId);
    assert.equal(historical.exercise.completed, true);
    assert.equal(historical.exercises.length, 3);
    await assert.rejects(workspace.getStudentPostclassExercise({ id: 3 }, 999999), { status: 404 });
    await workspace.submitPostclassExercise({ id: 3 }, second.paperId, { answers: [0, 0, 0] });
    assert.equal((await read()).completion_percent, 75);
    assert.equal((await workspace.getStudentPostclassExercise({ id: 3 })).exercise.id, third.paperId);
    await workspace.submitPostclassExercise({ id: 3 }, third.paperId, { answers: [0, 0, 0] });
    assert.equal((await read()).closure_status, "completed");
    await db.execute("INSERT INTO resource_packages (id,package_code,title,diagnostic_level,description,duration_minutes,contents_json) VALUES (1,'CLOSURE-PKG','补强材料','growth','测试',5,'[]')");
    await db.execute("INSERT INTO resource_learning_materials (package_id,knowledge_json,exercises_json) VALUES (1,'[]','[{\"id\":\"q1\",\"stem\":\"测试\",\"options\":[\"甲\",\"乙\"],\"correctIndex\":0,\"explanation\":\"甲\"}]')");
    const delivery = await teacherWorkspace.pushResource({ id: 4, class_name: "测试班", managed_classes: ["测试班"] }, 1, "测试班", { required: true });
    assert.equal(delivery.assignedCount, 1);
    await assertConsistent(80, "remediation");
    const [[assigned]] = await db.execute("SELECT id FROM resource_deliveries WHERE student_learning_run_id=8");
    const resources = createResourceWorkspace({ ...connection, getConnection: async () => connection }, runs);
    await resources.submitPractice({ id: 3 }, assigned.id, [0]);
    await assertConsistent(100, "completed");
    // A stale completed flag cannot let a teacher close a run with unfinished evidence.
    await db.execute("INSERT INTO class_memberships (class_id,user_id,member_role) VALUES (1,4,'teacher')");
    const lifecycle = createTeachingRunWorkspace({ ...connection, getConnection: async () => connection });
    await db.execute("UPDATE resource_deliveries SET status='assigned' WHERE id=?", [assigned.id]);
    await assert.rejects(lifecycle.transitionTeachingRun({ id: 4 }, 7, "complete", { lockVersion: 1 }, "blocked-close"), { status: 409 });
    await resources.submitPractice({ id: 3 }, assigned.id, [0]);
    const closed = await lifecycle.transitionTeachingRun({ id: 4 }, 7, "complete", { lockVersion: 1 }, "valid-close");
    assert.equal(closed.status, "completed");
    await assert.rejects(workspace.publishPostclassPaper({ id: 4 }, { questionIds: [1, 2, 3] }), { status: 409 });
    await assert.rejects(teacherWorkspace.pushResource({ id: 4, class_name: "测试班" }, 1, "测试班"), { status: 409 });
    assert.equal((await db.execute("SELECT * FROM diagnostic_papers"))[0].length, 3);
  } finally {
    await db.rollback();
    await db.query("DISCARD TEMP");
    db.release();
    await pool.end();
  }
});
