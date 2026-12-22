import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresPool } from "../server/postgres.mjs";
import { recalculateLearningRunClosure } from "../server/learning-run-closure-service.mjs";

const target = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
const isolated = target && ["127.0.0.1", "localhost"].includes(target.hostname) && target.pathname === "/zhiduoxing_req_20260905_test";
test("PostgreSQL mandatory tasks reopen completion while old rules stay complete", { skip: !isolated }, async () => {
  const pool = createPostgresPool();
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    const tables = [
      "learning_teaching_runs (id BIGINT,closure_rule_snapshot JSONB)",
      "student_learning_runs (id BIGINT,teaching_run_id BIGINT,closure_status TEXT,status TEXT,completion_percent INT,completed_at TIMESTAMPTZ,lock_version INT DEFAULT 1,updated_at TIMESTAMPTZ)",
      "student_work_order_submissions (student_learning_run_id BIGINT,status TEXT,id BIGSERIAL)",
      "resource_deliveries (student_learning_run_id BIGINT,is_required BOOLEAN,status TEXT,id BIGSERIAL)",
      "capability_interventions (student_learning_run_id BIGINT,status TEXT)",
      "student_wrong_questions (student_learning_run_id BIGINT,status TEXT,resolution_status TEXT)",
      "diagnostic_papers (id BIGINT,title TEXT,paper_usage TEXT,status TEXT)",
      "diagnostic_assignments (paper_id BIGINT,student_learning_run_id BIGINT,status TEXT)",
    ];
    for (const table of tables) await db.query(`CREATE TEMP TABLE ${table} ON COMMIT DROP`);
    await db.execute("INSERT INTO learning_teaching_runs VALUES (1,'{\"policyVersion\":2}'),(2,'{}')");
    await db.execute("INSERT INTO student_learning_runs (id,teaching_run_id,status,closure_status,completion_percent) VALUES (1,1,'reviewed','open',0),(2,2,'reviewed','open',0)");
    await db.execute("INSERT INTO student_work_order_submissions VALUES (1,'reviewed'),(2,'reviewed')");
    assert.equal((await recalculateLearningRunClosure(db, 1)).isComplete, true);
    await db.execute("INSERT INTO resource_deliveries VALUES (1,FALSE,'assigned'),(1,TRUE,'assigned'),(2,TRUE,'assigned')");
    assert.equal((await recalculateLearningRunClosure(db, 1)).isComplete, false);
    const [[pending]] = await db.execute("SELECT status,completed_at,completion_percent FROM student_learning_runs WHERE id=1");
    assert.equal(pending.status, "remediation"); assert.equal(pending.completed_at, null); assert.equal(pending.completion_percent, 50);
    assert.equal((await recalculateLearningRunClosure(db, 2)).isComplete, true);
    await db.execute("UPDATE resource_deliveries SET status='completed' WHERE is_required=TRUE AND student_learning_run_id=1");
    await db.execute("INSERT INTO diagnostic_papers VALUES (9,'本轮课后练习','postclass','published')");
    await db.execute("INSERT INTO diagnostic_assignments VALUES (9,1,'assigned')");
    assert.equal((await recalculateLearningRunClosure(db, 1)).isComplete, false);
    await db.execute("UPDATE diagnostic_assignments SET status='completed' WHERE paper_id=9");
    assert.equal((await recalculateLearningRunClosure(db, 1)).isComplete, true);
  } finally { await db.rollback(); db.release(); await pool.end(); }
});
