import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresPool } from "../server/postgres.mjs";
import { createWorkOrderWorkspace } from "../server/work-order-workspace.mjs";
import { runMigrations } from "../db/migrate.mjs";
import { reviewVersionsMigration } from "../db/migrations/023_review_versions.mjs";

const target = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
const isolated = target && ["127.0.0.1", "localhost"].includes(target.hostname) && target.pathname === "/zhiduoxing_req_20260905_test";
test("PostgreSQL review drafts, stale versions, publication history, corrections and rollback", { skip: !isolated }, async () => {
  const pool = createPostgresPool({ max: 1 });
  await runMigrations(pool);
  const db = await pool.getConnection();
  let fail = false;
  const connection = { ...db, release() {}, async execute(sql, values) {
    if (fail && sql.includes("INSERT INTO teacher_audit_logs")) return db.execute("SELECT 1/0");
    return db.execute(sql, values);
  } };
  try {
    const [tables] = await db.query("SELECT tablename FROM pg_tables WHERE schemaname='public'");
    for (const { tablename } of tables) {
      assert.match(tablename, /^[a-z_]+$/);
      await db.query(`CREATE TEMP TABLE "${tablename}" (LIKE public."${tablename}" INCLUDING DEFAULTS INCLUDING IDENTITY INCLUDING INDEXES)`);
    }
    await db.execute("INSERT INTO users (id,username,password_hash,password_salt,real_name,role,class_name) VALUES (3,'review-student','x','x','测试学生','student','测试班'),(4,'review-teacher','x','x','测试教师','teacher','测试班')");
    await db.execute("INSERT INTO learning_teaching_runs (id,run_code,activity_id,template_version_id,class_id,teacher_id,status,closure_rule_snapshot) OVERRIDING SYSTEM VALUE VALUES (7,'REVIEW-TEST',1,1,1,4,'reviewing','{\"policyVersion\":2}')");
    await db.execute("INSERT INTO student_learning_runs (id,teaching_run_id,student_id,status) OVERRIDING SYSTEM VALUE VALUES (8,7,3,'submitted')");
    await db.execute("INSERT INTO student_work_order_submissions (id,work_order_id,student_id,student_learning_run_id,status) VALUES (1,2,3,8,'submitted')");
    await db.execute("INSERT INTO work_order_submission_versions (submission_id,version_no,snapshot) VALUES (1,1,'{\"evidence\":\"original\"}')");
    const run = { id: 7, content_snapshot: { workOrder: { id: 2, code: "TEST", eventTasks: [], stages: [], rubric: [] } }, case_snapshot: {} };
    const runs = { async getCurrentTeacherRun() { return run; }, async requireCurrentStudentRun() { return { ...run, id: 8 }; } };
    const workspace = createWorkOrderWorkspace({ execute: connection.execute, getConnection: async () => connection }, runs);
    const teacher = { id: 4, class_name: "测试班" };
    const review = { knowledgeScore: 24, abilityScore: 40, qualityScore: 16, comment: "证据完整，请继续完善细节" };
    const draft = await workspace.reviewSubmission(teacher, 1, { ...review, draft: true, reviewVersion: 0 });
    assert.equal(draft.reviewVersion, 1);
    assert.equal((await workspace.getStudentWorkOrder({ id: 3 })).submission.review, null);
    assert.equal((await workspace.getTeacherWorkOrder(teacher)).submissions[0].reviewVersion, 1);
    await assert.rejects(workspace.reviewSubmission(teacher, 1, { ...review, draft: true, reviewVersion: 0 }), { status: 409 });
    await assert.rejects(workspace.reviewSubmission(teacher, 1, { ...review, reviewVersion: 0 }), { status: 409 });
    fail = true;
    await assert.rejects(workspace.reviewSubmission(teacher, 1, { ...review, reviewVersion: 1 }), /division by zero/);
    assert.equal((await db.execute("SELECT * FROM work_order_review_versions"))[0].length, 0);
    assert.equal((await db.execute("SELECT status,review_version FROM student_work_order_submissions WHERE id=1"))[0][0].status, "submitted");
    assert.equal((await db.execute("SELECT reviewed_at FROM student_learning_runs WHERE id=8"))[0][0].reviewed_at, null);
    fail = false;
    const published = await workspace.reviewSubmission(teacher, 1, { ...review, reviewVersion: 1 });
    assert.equal(published.reviewVersion, 2);
    assert.equal(published.closure.closureStatus, "completed");
    assert.ok((await db.execute("SELECT reviewed_at FROM student_learning_runs WHERE id=8"))[0][0].reviewed_at);
    assert.equal((await workspace.getStudentWorkOrder({ id: 3 })).submission.review.totalScore, 80);
    assert.equal((await workspace.reviewSubmission(teacher, 1, { ...review, reviewVersion: 1 })).idempotent, true);
    const corrected = { ...review, qualityScore: 18, correctionReason: "复核后发现原素养分数录入有误" };
    await assert.rejects(workspace.reviewSubmission(teacher, 1, { ...corrected, reviewVersion: 1 }), { status: 409 });
    await assert.rejects(workspace.reviewSubmission(teacher, 1, { ...corrected, correctionReason: "", reviewVersion: 2 }), { status: 400 });
    await assert.rejects(workspace.reviewSubmission(teacher, 1, { ...corrected, draft: true, reviewVersion: 2 }), { status: 409 });
    await workspace.reviewSubmission(teacher, 1, { ...corrected, reviewVersion: 2 });
    const [history] = await db.execute("SELECT * FROM work_order_review_versions ORDER BY version_no");
    assert.deepEqual(history.map(row => Number(row.version_no)), [2, 3]);
    assert.deepEqual(history.map(row => Number(row.submission_version_no)), [1, 1]);
    assert.equal(Number(history[0].snapshot.total_score), 80);
    assert.equal(Number(history[1].snapshot.total_score), 82);
    assert.equal(history[1].correction_reason, corrected.correctionReason);
    assert.equal((await workspace.getStudentWorkOrder({ id: 3 })).submission.review.totalScore, 82);
    // Legacy published reviews are preserved once, with explicit version zero.
    await db.execute("INSERT INTO student_work_order_submissions (id,work_order_id,student_id,status) VALUES (9,10,3,'reviewed')");
    await db.execute("INSERT INTO work_order_reviews (submission_id,reviewer_id,knowledge_score,ability_score,quality_score,total_score,comment) VALUES (9,4,24,40,16,80,'历史评价记录')");
    const migrationDb = { query: sql => db.query(sql.replace("CREATE TABLE IF NOT EXISTS", "CREATE TEMP TABLE IF NOT EXISTS")) };
    await reviewVersionsMigration.up(migrationDb);
    await reviewVersionsMigration.up(migrationDb);
    const [legacy] = await db.execute("SELECT * FROM work_order_review_versions WHERE submission_id=9");
    assert.equal(legacy.length, 1);
    assert.equal(legacy[0].submission_version_no, 0);
  } finally {
    await db.rollback();
    await db.query("DISCARD TEMP");
    db.release();
    await pool.end();
  }
});
