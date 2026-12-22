import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresPool } from "../server/postgres.mjs";
import { createWorkOrderWorkspace, expandRevisionSections } from "../server/work-order-workspace.mjs";
import { runMigrations } from "../db/migrate.mjs";

const target = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
const isolated = target && ["127.0.0.1", "localhost"].includes(target.hostname) && target.pathname === "/zhiduoxing_req_20260905_test";
const event = { id: "e1", claimable: true, claimabilityChosen: true, responsibility: "owner", noticeStatus: "on_time", evidenceId: "E01", criticalImpact: true, overlapDays: 0, days: 3, cost: 100, reason: "业主责任；已通知；证据 E01" };
const form = { eventOverview: "事实", claimBasis: "合同依据", timeCalculation: "3天", costCalculation: "100元", evidenceList: "E01", claimRequest: "确认工期费用", finalCheck: "confirmed" };

test("revision dependency expansion is deterministic", () => {
  assert.deepEqual(expandRevisionSections(["calculation"]), { requested: ["calculation"], required: ["calculation", "deliverable", "final_check"] });
  assert.deepEqual(expandRevisionSections(["deliverable", "final_check"]), { requested: ["deliverable", "final_check"], required: ["deliverable", "final_check"] });
  assert.throws(() => expandRevisionSections(["unknown"]), { status: 400 });
});

test("PostgreSQL teacher return and student resubmit preserve versions transactionally", { skip: !isolated }, async () => {
  const pool = createPostgresPool({ max: 1 });
  await runMigrations(pool);
  const db = await pool.getConnection();
  let failAudit = false;
  const connection = { ...db, release() {}, async execute(sql, values) {
    if (failAudit && sql.includes("INSERT INTO teacher_audit_logs")) return db.execute("SELECT 1/0");
    return db.execute(sql, values);
  } };
  try {
    const [tables] = await db.query("SELECT tablename FROM pg_tables WHERE schemaname='public'");
    for (const { tablename } of tables) {
      assert.match(tablename, /^[a-z_]+$/);
      await db.query(`CREATE TEMP TABLE "${tablename}" (LIKE public."${tablename}" INCLUDING DEFAULTS INCLUDING IDENTITY INCLUDING INDEXES)`);
    }
    await db.execute("INSERT INTO users (id,username,password_hash,password_salt,real_name,role,class_name) VALUES (3,'revision-student','x','x','测试学生','student','测试班'),(4,'revision-teacher','x','x','测试教师','teacher','测试班')");
    await db.execute("INSERT INTO learning_teaching_runs (id,run_code,activity_id,template_version_id,class_id,teacher_id,status,closure_rule_snapshot) OVERRIDING SYSTEM VALUE VALUES (7,'REVISION-TEST',1,1,1,4,'reviewing','{\"policyVersion\":2}')");
    await db.execute("INSERT INTO student_learning_runs (id,teaching_run_id,student_id,status,closure_status,completion_percent) OVERRIDING SYSTEM VALUE VALUES (8,7,3,'reviewed','completed',100)");
    await db.execute("INSERT INTO student_work_order_submissions (id,work_order_id,student_id,student_learning_run_id,event_analysis_json,claim_form_json,status,lock_version) VALUES (1,2,3,8,?,?,'reviewed',1)", [JSON.stringify([event]), JSON.stringify(form)]);
    await db.execute("INSERT INTO work_order_submission_versions (submission_id,version_no,snapshot) SELECT 1,1,to_jsonb(s) FROM student_work_order_submissions s WHERE id=1");
    await db.execute("INSERT INTO work_order_reviews (submission_id,reviewer_id,knowledge_score,ability_score,quality_score,total_score,comment) VALUES (1,4,24,40,16,80,'第一版正式评价')");
    const run = { id: 7, case_id: 2, content_snapshot: { workOrder: { id: 2, code: "TEST", eventTasks: [{ id: "e1", expectedClaimable: true, expectedDays: 3, expectedCost: 100 }], stages: [], rubric: [] } }, case_snapshot: {} };
    const runs = { async getCurrentTeacherRun() { return run; }, async requireCurrentStudentRun() { return { ...run, id: 8, teaching_run_id: 7 }; } };
    const workspace = createWorkOrderWorkspace({ execute: connection.execute, getConnection: async () => connection }, runs);
    const teacher = { id: 4, class_name: "测试班" };
    failAudit = true;
    await assert.rejects(workspace.returnSubmissionForRevision(teacher, 1, { sections: ["calculation"], reason: "工期计算依据需要复核", lockVersion: 1 }), /division by zero/);
    assert.equal((await db.execute("SELECT status FROM student_work_order_submissions WHERE id=1"))[0][0].status, "reviewed");
    assert.equal((await db.execute("SELECT * FROM work_order_revision_requests"))[0].length, 0);
    assert.equal((await db.execute("SELECT * FROM student_learning_run_notices"))[0].length, 0);
    failAudit = false;
    const returned = await workspace.returnSubmissionForRevision(teacher, 1, { sections: ["calculation"], reason: "工期计算依据需要复核", lockVersion: 1 });
    assert.deepEqual(returned.revision.requiredSections, ["calculation", "deliverable", "final_check"]);
    const studentDraft = await workspace.getStudentWorkOrder({ id: 3 });
    assert.equal(studentDraft.submission.status, "draft");
    assert.equal(studentDraft.submission.claimForm.finalCheck, undefined);
    assert.equal(studentDraft.submission.revision.reason, "工期计算依据需要复核");
    assert.equal(studentDraft.submission.submissionVersion, 1);
    assert.equal((await db.execute("SELECT status,closure_status FROM student_learning_runs WHERE id=8"))[0][0].status, "inclass_in_progress");
    const [[notice]] = await db.execute("SELECT notice_type,message,metadata_json FROM student_learning_run_notices WHERE student_learning_run_id=8");
    assert.equal(notice.notice_type, "work_order_revision");
    assert.match(notice.message, /工期计算依据需要复核/);
    assert.deepEqual(notice.metadata_json.requiredSections, ["calculation", "deliverable", "final_check"]);
    await assert.rejects(workspace.saveStudentWork({ id: 3 }, { section: "responsibility", eventAnalysis: [{ ...event, responsibility: "contractor" }], lockVersion: 2 }), { status: 403 });
    await workspace.saveStudentWork({ id: 3 }, { section: "calculation", eventAnalysis: [{ ...event, responsibility: "contractor", days: 4 }], lockVersion: 2 });
    await assert.rejects(workspace.submitStudentWork({ id: 3 }, { lockVersion: 3 }), error => error.status === 409 && /成果申请书、最终一致性核对/.test(error.message));
    assert.deepEqual((await workspace.getStudentWorkOrder({ id: 3 })).submission.revision.completedSections, ["calculation"]);
    await workspace.saveStudentWork({ id: 3 }, { section: "deliverable", claimForm: { ...form, timeCalculation: "4天", finalCheck: "confirmed" }, lockVersion: 3 });
    assert.equal((await db.execute("SELECT claim_form_json FROM student_work_order_submissions WHERE id=1"))[0][0].claim_form_json.finalCheck, undefined);
    await workspace.saveStudentWork({ id: 3 }, { section: "final-check", claimForm: { ...form, timeCalculation: "4天", finalCheck: "confirmed" }, lockVersion: 4 });
    await workspace.submitStudentWork({ id: 3 }, { lockVersion: 5 });
    const [versions] = await db.execute("SELECT version_no,snapshot FROM work_order_submission_versions WHERE submission_id=1 ORDER BY version_no");
    assert.deepEqual(versions.map(row => Number(row.version_no)), [1, 2]);
    const firstEvents = typeof versions[0].snapshot.event_analysis_json === "string" ? JSON.parse(versions[0].snapshot.event_analysis_json) : versions[0].snapshot.event_analysis_json;
    assert.equal(firstEvents[0].days, 3);
    assert.equal(versions[1].snapshot.event_analysis_json[0].days, 4);
    assert.equal(versions[1].snapshot.event_analysis_json[0].responsibility, "owner");
    assert.equal((await db.execute("SELECT status FROM work_order_revision_requests WHERE submission_id=1"))[0][0].status, "resolved");
    const resubmitted = await workspace.getStudentWorkOrder({ id: 3 });
    assert.equal(resubmitted.submission.status, "submitted");
    assert.equal(resubmitted.submission.submissionVersion, 2);
    assert.equal(resubmitted.submission.revision, null);
  } finally {
    await db.rollback();
    await db.query("DISCARD TEMP");
    db.release();
    await pool.end();
  }
});
