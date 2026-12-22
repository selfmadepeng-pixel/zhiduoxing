import test from "node:test";
import assert from "node:assert/strict";
import { createWorkOrderWorkspace } from "../server/work-order-workspace.mjs";
import { createPostgresPool } from "../server/postgres.mjs";
import { submissionVersionsMigration } from "../db/migrations/022_submission_versions.mjs";

const event = { id: "e1", claimable: true, claimabilityChosen: true, responsibility: "owner", noticeStatus: "on_time", evidenceId: "E01", criticalImpact: true, overlapDays: 0, days: 3, cost: 100, reason: "业主责任；已在时限内通知；证据 E01" };
const form = { eventOverview: "事件事实", claimBasis: "合同依据", timeCalculation: "净工期 3 天", costCalculation: "费用 100 元", evidenceList: "E01", claimRequest: "请求确认工期和费用", finalCheck: "confirmed" };
function harness({ status = "inclass_active", fail = false } = {}) {
  let state = { submission_id: 1, id: 1, status: "draft", lock_version: 0, event_analysis_json: [event], claim_form_json: form, student_learning_run_id: 8 };
  let snapshots = [];
  let saved;
  const calls = [];
  const connection = {
    async beginTransaction() { saved = structuredClone({ state, snapshots }); calls.push("begin"); },
    async commit() { calls.push("commit"); },
    async rollback() { ({ state, snapshots } = saved); calls.push("rollback"); },
    release() { calls.push("release"); },
    async execute(sql, values = []) {
      if (sql.startsWith("SELECT tr.status")) return [[{ status }]];
      if (sql.includes("SELECT s.id submission_id")) return [[structuredClone(state)]];
      if (sql.includes("SET claim_form_json=?")) { state.claim_form_json = JSON.parse(values[0]); state.lock_version++; }
      if (sql.includes("SET status='submitted',submitted_at")) state.status = "submitted";
      if (sql.includes("INSERT INTO work_order_submission_versions")) snapshots.push(structuredClone(state));
      if (sql.includes("SELECT c.unit_code FROM student_learning_runs slr")) {
        if (fail) throw new Error("capability update failed");
        return [[]];
      }
      return [[]];
    },
  };
  const pool = { getConnection: async () => connection, execute: (...args) => connection.execute(...args) };
  const runs = { async requireCurrentStudentRun() { return { id: 8, teaching_run_id: 9, content_snapshot: { workOrder: { id: 2, code: "TEST", eventTasks: [{ id: "e1", expectedClaimable: true, expectedDays: 3, expectedCost: 100 }], stages: [], rubric: [] } }, case_snapshot: {} }; } };
  return { workspace: createWorkOrderWorkspace(pool, runs), calls, current: () => ({ state, snapshots }) };
}

test("stale save and paused round leave work unchanged", async () => {
  const stale = harness();
  await assert.rejects(stale.workspace.saveStudentWork({ id: 3 }, { claimForm: {}, lockVersion: 9 }), { status: 409 });
  assert.equal(stale.current().state.lock_version, 0);
  assert.deepEqual(stale.calls, ["begin", "rollback", "release"]);
  const paused = harness({ status: "paused" });
  await assert.rejects(paused.workspace.saveStudentWork({ id: 3 }, { claimForm: {}, lockVersion: 0 }), { status: 409 });
  assert.deepEqual(paused.calls, ["begin", "rollback", "release"]);
});

test("save increments version and submit stores exactly one immutable snapshot", async () => {
  const h = harness();
  const result = await h.workspace.saveStudentWork({ id: 3 }, { claimForm: form, lockVersion: 0 });
  assert.equal(result.submission.lockVersion, 1);
  await assert.rejects(h.workspace.submitStudentWork({ id: 3 }, { lockVersion: 0 }), { status: 409 });
  await h.workspace.submitStudentWork({ id: 3 }, { lockVersion: 1 });
  assert.equal(h.current().snapshots.length, 1);
  assert.equal(h.current().snapshots[0].status, "submitted");
  const retry = await h.workspace.submitStudentWork({ id: 3 }, { lockVersion: 1 });
  assert.equal(retry.idempotent, true);
  assert.equal(h.current().snapshots.length, 1);
});

test("capability failure rolls back both draft mutation and formal snapshot", async () => {
  const save = harness({ fail: true });
  await assert.rejects(save.workspace.saveStudentWork({ id: 3 }, { claimForm: form, lockVersion: 0 }), /capability update failed/);
  assert.equal(save.current().state.lock_version, 0);
  const submit = harness({ fail: true });
  await assert.rejects(submit.workspace.submitStudentWork({ id: 3 }, { lockVersion: 0 }), /capability update failed/);
  assert.equal(submit.current().state.status, "draft");
  assert.equal(submit.current().snapshots.length, 0);
});

const target = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
const isolated = target && ["127.0.0.1", "localhost"].includes(target.hostname) && target.pathname === "/zhiduoxing_req_20260905_test";
test("PostgreSQL save/submit rollback, conflict and snapshot persistence", { skip: !isolated }, async () => {
  const pool = createPostgresPool({ max: 1 });
  const db = await pool.getConnection();
  let injectFailure = false;
  const connection = { ...db, release() {}, async execute(sql, values) {
    if (injectFailure && sql.includes("SELECT c.unit_code FROM student_learning_runs slr")) return db.execute("SELECT 1/0");
    return db.execute(sql, values);
  } };
  try {
    const [tables] = await db.query("SELECT tablename FROM pg_tables WHERE schemaname='public'");
    for (const { tablename } of tables) {
      assert.match(tablename, /^[a-z_]+$/);
      await db.query(`CREATE TEMP TABLE "${tablename}" (LIKE public."${tablename}" INCLUDING DEFAULTS INCLUDING IDENTITY INCLUDING INDEXES)`);
    }
    await submissionVersionsMigration.up({ query: sql => db.query(sql.replace("CREATE TABLE IF NOT EXISTS", "CREATE TEMP TABLE IF NOT EXISTS")) });
    // Temporary fixtures retain real submission columns and indexes without public foreign keys.
    await db.query("CREATE TEMP TABLE write_test_user (id BIGINT PRIMARY KEY)");
    await db.query("INSERT INTO write_test_user VALUES (3)");
    const originalExecute = connection.execute;
    connection.execute = (sql, values) => originalExecute(sql.replace("SELECT id FROM users WHERE id=? FOR UPDATE", "SELECT id FROM write_test_user WHERE id=? FOR UPDATE"), values);
    await db.execute("INSERT INTO student_work_order_submissions (work_order_id,student_id,student_learning_run_id,event_analysis_json,claim_form_json) VALUES (2,3,8,?,?)", [JSON.stringify([event]), JSON.stringify(form)]);
    const runs = { async requireCurrentStudentRun() { return { id: 8, content_snapshot: { workOrder: { id: 2, code: "TEST", eventTasks: [{ id: "e1", expectedClaimable: true, expectedDays: 3, expectedCost: 100 }], stages: [], rubric: [] } }, case_snapshot: {} }; } };
    // Scope status is supplied separately; all submission/progress/snapshot SQL uses PostgreSQL.
    const execute = connection.execute;
    connection.execute = (sql, values) => sql.startsWith("SELECT tr.status") ? Promise.resolve([[{ status: "inclass_active" }]]) : execute(sql, values);
    const workspace = createWorkOrderWorkspace({ execute: connection.execute, getConnection: async () => connection }, runs);
    injectFailure = true;
    await assert.rejects(workspace.saveStudentWork({ id: 3 }, { claimForm: form, lockVersion: 0 }), /division by zero/);
    let [[stored]] = await db.execute("SELECT lock_version,status FROM student_work_order_submissions WHERE student_id=3");
    assert.equal(stored.lock_version, 0);
    await assert.rejects(workspace.submitStudentWork({ id: 3 }, { lockVersion: 0 }), /division by zero/);
    assert.equal((await db.execute("SELECT * FROM work_order_submission_versions"))[0].length, 0);
    injectFailure = false;
    await workspace.saveStudentWork({ id: 3 }, { claimForm: form, lockVersion: 0 });
    await assert.rejects(workspace.saveStudentWork({ id: 3 }, { claimForm: form, lockVersion: 0 }), { status: 409 });
    await workspace.submitStudentWork({ id: 3 }, { lockVersion: 1 });
    await workspace.submitStudentWork({ id: 3 }, { lockVersion: 1 });
    const [versions] = await db.execute("SELECT snapshot FROM work_order_submission_versions");
    assert.equal(versions.length, 1);
    assert.equal(versions[0].snapshot.status, "submitted");
    assert.equal(versions[0].snapshot.lock_version, 1);
  } finally {
    await db.rollback();
    await db.query("DISCARD TEMP");
    db.release();
    await pool.end();
  }
});
