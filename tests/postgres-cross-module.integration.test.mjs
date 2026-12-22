import assert from "node:assert/strict";
import test from "node:test";
import { backfillMissingCapabilityScores, recalculateStudentCapabilities } from "../server/capability-score-service.mjs";
import { createDiagnosticWorkspace } from "../server/diagnostic-workspace.mjs";
import { createPostgresPool } from "../server/postgres.mjs";
import { createStudentImportService } from "../server/student-import-service.mjs";
import { createResourceLearningService } from "../server/resource-learning-service.mjs";
import { createCapabilityWorkspace, seedCapabilities } from "../server/capability-workspace.mjs";
import { runMigrations } from "../db/migrate.mjs";
import { migrations } from "../db/migrations/index.mjs";

const postgresTest = process.env.DATABASE_URL ? test : test.skip;
async function withRollback(run) {
  const pool = createPostgresPool({ max: 1 });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await run(connection);
  } finally {
    await connection.rollback();
    connection.release();
    await pool.end();
  }
}

postgresTest("PostgreSQL persists diagnostic composite-key transitions", async () => {
  await withRollback(async connection => {
    await connection.query(`CREATE TEMP TABLE diagnostic_assignments (
      paper_id BIGINT NOT NULL,student_id BIGINT NOT NULL,status VARCHAR(20) NOT NULL,
      student_learning_run_id BIGINT NULL,started_at TIMESTAMPTZ NULL,PRIMARY KEY(paper_id,student_id)
    ) ON COMMIT DROP`);
    await connection.execute("INSERT INTO diagnostic_assignments (paper_id,student_id,status) VALUES (?,?,?)", [7001,8001,"assigned"]);
    const workspace = createDiagnosticWorkspace(connection, null);
    assert.equal((await workspace.startDiagnosis({ id: 8001 }, 7001)).status, "in_progress");
    const [[started]] = await connection.execute("SELECT status,started_at FROM diagnostic_assignments WHERE paper_id=? AND student_id=?", [7001,8001]);
    assert.equal(started.status, "in_progress");
    assert.ok(started.started_at);
    assert.equal((await workspace.startDiagnosis({ id: 8001 }, 7001)).status, "in_progress");
    const [[restarted]] = await connection.execute("SELECT started_at FROM diagnostic_assignments WHERE paper_id=? AND student_id=?", [7001,8001]);
    assert.equal(new Date(restarted.started_at).getTime(), new Date(started.started_at).getTime());
    await connection.execute("UPDATE diagnostic_assignments SET status='completed' WHERE paper_id=? AND student_id=?", [7001,8001]);
    await assert.rejects(workspace.startDiagnosis({ id: 8001 }, 7001), error => error?.status === 409);
  });
});

postgresTest("PostgreSQL applies mapped resource evidence during capability recalculation", async () => {
  await withRollback(async connection => {
    const definitions = [
      "CREATE TEMP TABLE learning_progress (id BIGSERIAL PRIMARY KEY,user_id BIGINT,unit_code TEXT,diagnostic_level TEXT,progress_percent INT,thinking_score INT,completed_stages INT,wrong_count INT) ON COMMIT DROP",
      "CREATE TEMP TABLE student_work_order_submissions (id BIGINT,student_id BIGINT,student_learning_run_id BIGINT,event_analysis_json JSONB,claim_form_json JSONB,warmup_answers_json JSONB,status TEXT,reviewed_at TIMESTAMPTZ,reflection_text TEXT,updated_at TIMESTAMPTZ) ON COMMIT DROP",
      "CREATE TEMP TABLE work_order_reviews (submission_id BIGINT,knowledge_score INT,ability_score INT,quality_score INT,total_score INT,comment TEXT) ON COMMIT DROP",
      "CREATE TEMP TABLE student_wrong_questions (student_id BIGINT,student_learning_run_id BIGINT,status TEXT) ON COMMIT DROP",
      "CREATE TEMP TABLE tutor_conversations (id BIGINT,student_id BIGINT,student_learning_run_id BIGINT) ON COMMIT DROP",
      "CREATE TEMP TABLE tutor_conversation_messages (conversation_id BIGINT,role TEXT,thinking_score INT) ON COMMIT DROP",
      "CREATE TEMP TABLE resource_deliveries (id BIGINT,student_id BIGINT,student_learning_run_id BIGINT,package_id BIGINT,status TEXT,completed_at TIMESTAMPTZ) ON COMMIT DROP",
      "CREATE TEMP TABLE resource_learning_progress (delivery_id BIGINT,score INT) ON COMMIT DROP",
      "CREATE TEMP TABLE resource_capability_evidence (id BIGSERIAL PRIMARY KEY,student_id BIGINT,student_learning_run_id BIGINT,capability_code TEXT,evidence_score INT) ON COMMIT DROP",
      "CREATE TEMP TABLE capability_interventions (id BIGINT,student_id BIGINT,student_learning_run_id BIGINT,capability_code TEXT,action TEXT,status TEXT) ON COMMIT DROP",
      "CREATE TEMP TABLE capability_intervention_submissions (intervention_id BIGINT,student_id BIGINT,status TEXT,score INT) ON COMMIT DROP",
      "CREATE TEMP TABLE capability_nodes (capability_code TEXT PRIMARY KEY,capability_name TEXT,category TEXT,workflow_stage TEXT,description TEXT,target_score INT,evidence_rule TEXT,sort_order INT) ON COMMIT DROP",
      "CREATE TEMP TABLE capability_student_scores (id BIGSERIAL PRIMARY KEY,student_id BIGINT,student_learning_run_id BIGINT,capability_code TEXT,score INT,evidence_summary TEXT,updated_at TIMESTAMPTZ) ON COMMIT DROP",
      "CREATE TEMP TABLE capability_score_history (student_id BIGINT,student_learning_run_id BIGINT,snapshot_key TEXT,capability_code TEXT,score INT,target_score INT,formula_version TEXT,evidence_summary TEXT,recorded_at TIMESTAMPTZ DEFAULT NOW(),UNIQUE(student_id,snapshot_key,capability_code)) ON COMMIT DROP",
    ];
    for (const statement of definitions) await connection.query(statement);
    await seedCapabilities(connection);
    await connection.execute(
      "INSERT INTO learning_progress (user_id,unit_code,diagnostic_level,progress_percent,thinking_score,completed_stages,wrong_count) VALUES (?,?,?,?,?,?,?)",
      [8002,"UNIT-04","growth",24,0,2,0],
    );
    await connection.execute(
      "INSERT INTO resource_deliveries (id,student_id,package_id,status,completed_at) VALUES (?,?,?,?,NOW())",
      [7002,8002,9002,"completed"],
    );
    await connection.execute("INSERT INTO resource_learning_progress (delivery_id,score) VALUES (?,?)", [7002,80]);
    await connection.execute(
      "INSERT INTO resource_capability_evidence (student_id,capability_code,evidence_score) VALUES (?,?,?)",
      [8002,"CLM-METHODS",90],
    );
    const scores = await recalculateStudentCapabilities(connection, 8002);
    assert.equal(scores.length, 8);
    assert.equal(scores.find(item => item.capabilityCode === "CLM-METHODS")?.score, 36);
    const [[persisted]] = await connection.execute(
      "SELECT score,evidence_summary FROM capability_student_scores WHERE student_id=? AND capability_code=?",
      [8002,"CLM-METHODS"],
    );
    assert.equal(Number(persisted.score), 36);
    assert.equal(JSON.parse(persisted.evidence_summary).resourceEvidence, 90);
  });
});
postgresTest("PostgreSQL imports students atomically and rolls back a failed batch", async () => {
  const pool = createPostgresPool({ max: 1 });
  const connection = await pool.getConnection();
  const serviceConnection = {
    beginTransaction: () => connection.beginTransaction(),
    execute: (...args) => connection.execute(...args),
    commit: () => connection.commit(),
    rollback: () => connection.rollback(),
    release: () => {},
  };
  const service = createStudentImportService(
    { getConnection: async () => serviceConnection },
    { hashPassword: value => "hash-" + value, randomSalt: () => "test-salt" },
  );
  try {
    await connection.query("CREATE TEMP TABLE users (id BIGSERIAL PRIMARY KEY, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, real_name TEXT NOT NULL CHECK (real_name <> '触发回滚'), role TEXT NOT NULL, student_no TEXT NOT NULL, class_name TEXT NOT NULL) ON COMMIT PRESERVE ROWS");
    await connection.query("CREATE TEMP TABLE learning_progress (id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL, unit_code TEXT NOT NULL, diagnostic_level TEXT NOT NULL, UNIQUE(user_id, unit_code)) ON COMMIT PRESERVE ROWS");
    await connection.query("CREATE TEMP TABLE teaching_classes (id BIGINT PRIMARY KEY,name TEXT,school_year TEXT,status TEXT) ON COMMIT PRESERVE ROWS");
    await connection.query("CREATE TEMP TABLE class_memberships (id BIGSERIAL PRIMARY KEY,class_id BIGINT,user_id BIGINT,member_role TEXT,joined_at TIMESTAMPTZ,left_at TIMESTAMPTZ,UNIQUE(class_id,user_id,member_role)) ON COMMIT PRESERVE ROWS");
    await connection.query("CREATE TEMP TABLE admin_change_logs (actor_name TEXT,operation TEXT,target_type TEXT,target_id BIGINT,detail JSONB) ON COMMIT PRESERVE ROWS");
    await connection.execute("INSERT INTO teaching_classes VALUES (1,'造价2401','2026','active')");
    await connection.execute("INSERT INTO class_memberships (class_id,user_id,member_role) VALUES (1,999,'teacher')");
    const teacher = { id:999, class_name: "造价2401", managed_classes: ["造价2401"] };

    const imported = await service.importStudents(teacher, [
      { studentNo: "PG240001", name: "事务学生", className: "造价2401" },
      { studentNo: "PG240001", name: "重复学生", className: "造价2401" },
      { studentNo: "PG240002", name: "越权学生", className: "造价2402" },
    ]);
    assert.equal(imported.insertedCount, 1);
    assert.deepEqual(imported.skipped.map(item => item.reason), ["文件内学号重复", "无权导入该班级"]);
    const [[stored]] = await connection.execute("SELECT u.username,p.diagnostic_level FROM users u JOIN learning_progress p ON p.user_id=u.id WHERE u.username=?", ["PG240001"]);
    assert.equal(stored.diagnostic_level, "growth");

    await assert.rejects(service.importStudents(teacher, [
      { studentNo: "PG240003", name: "应被回滚", className: "造价2401" },
      { studentNo: "PG240004", name: "触发回滚", className: "造价2401" },
    ]));
    const [[afterFailure]] = await connection.execute("SELECT COUNT(*) AS total FROM users");
    assert.equal(Number(afterFailure.total), 1);
  } finally {
    connection.release();
    await pool.end();
  }
});
postgresTest("resource learning evidence is identical in student and teacher capability profiles", async () => {
  const pool = createPostgresPool({ max: 4 });
  const suffix = `${process.pid}-${Date.now()}`;
  const className = `能力闭环集成班-${suffix}`;
  let studentId = null;
  let teacherId = null;
  let packageId = null;
  try {
    await runMigrations(pool);
    await seedCapabilities(pool);
    const [teacherInsert] = await pool.execute(
      `INSERT INTO users (username,password_hash,password_salt,real_name,role,class_name,managed_classes)
       VALUES (?,?,?,?,?,?,?) RETURNING id`,
      [`PG-T-${suffix}`, "a".repeat(128), "b".repeat(32), "集成教师", "teacher", className, [className]],
    );
    teacherId = Number(teacherInsert.insertId);
    const [studentInsert] = await pool.execute(
      `INSERT INTO users (username,password_hash,password_salt,real_name,role,student_no,class_name)
       VALUES (?,?,?,?,?,?,?) RETURNING id`,
      [`PG-S-${suffix}`, "c".repeat(128), "d".repeat(32), "集成学生", "student", `PG-S-${suffix}`, className],
    );
    studentId = Number(studentInsert.insertId);
    await pool.execute(
      `INSERT INTO learning_progress (user_id,unit_code,diagnostic_level,progress_percent,thinking_score,completed_stages,wrong_count)
       VALUES (?, 'UNIT-04', 'growth', 0, 0, 0, 0)`,
      [studentId],
    );
    const [packageInsert] = await pool.execute(
      `INSERT INTO resource_packages (package_code,title,diagnostic_level,description,duration_minutes,contents_json)
       VALUES (?,?,?,?,?,?) RETURNING id`,
      [`PG-R-${suffix}`, "成长层同源资源", "growth", "用于验证学习证据进入能力闭环", 15, "[]"],
    );
    packageId = Number(packageInsert.insertId);
    const [deliveryInsert] = await pool.execute(
      `INSERT INTO resource_deliveries (package_id,student_id,teacher_id,unit_code,status)
       VALUES (?,?,?,'UNIT-04','transfer_pending') RETURNING id`,
      [packageId, studentId, teacherId],
    );
    const deliveryId = Number(deliveryInsert.insertId);
    await pool.execute(
      `INSERT INTO resource_learning_progress (delivery_id,read_point_ids_json,score,attempts,transfer_attempts)
       VALUES (?,'[]',80,1,0)`,
      [deliveryId],
    );
    await pool.execute(
      `INSERT INTO resource_transfer_tasks (package_id,title,scenario,questions,passing_score,max_attempts)
       VALUES (?,?,?,?,70,2)`,
      [packageId, "工期费用迁移研判", "在新案例中复核工期与费用计算链", JSON.stringify([
        { id: "q1", stem: "已核算的工期与费用链是否完整？", options: ["完整", "不完整"], correctIndex: 0, explanation: "证据链完整。" },
      ])],
    );

    const transfer = await createResourceLearningService(pool).submitTransferTask({ id: studentId }, deliveryId, [0]);
    assert.deepEqual({ passed: transfer.passed, status: transfer.status, score: transfer.score }, { passed: true, status: "completed", score: 100 });

    const workspace = createCapabilityWorkspace(pool);
    const studentProfile = await workspace.getStudentProfile({ id: studentId, real_name: "集成学生", student_no: `PG-S-${suffix}`, class_name: className });
    const teacherOverview = await workspace.getTeacherOverview({ id: teacherId, class_name: className, managed_classes: [className] }, className);
    const studentCapability = studentProfile.capabilities.find(item => item.code === "CLM-METHODS");
    const teacherCapability = teacherOverview.capabilitySummary.find(item => item.code === "CLM-METHODS");

    assert.equal(studentCapability.score, 37);
    assert.equal(teacherCapability.average, studentCapability.score);
    assert.equal(studentCapability.scoreEvidence.formulaVersion, "claim-capability-v2-no-ai-score");
    assert.deepEqual(studentCapability.scoreEvidence.weights.resourceEvidence, { base: 0.7, evidence: 0.3, applied: true });
    assert.ok(studentCapability.scoreEvidence.evidenceRefs.some(ref => /^resource_capability_evidence:\d+$/.test(ref)));
  } finally {
    if (studentId !== null) await pool.execute("DELETE FROM capability_student_scores WHERE student_id=?", [studentId]);
    if (studentId !== null || teacherId !== null) {
      const ids = [studentId, teacherId].filter(id => id !== null);
      for (const id of ids) await pool.execute("DELETE FROM users WHERE id=?", [id]);
    }
    if (packageId !== null) await pool.execute("DELETE FROM resource_packages WHERE id=?", [packageId]);
    await pool.end();
  }
});
postgresTest("fresh PostgreSQL migrations install the capability catalog without demo seed data", async () => {
  const admin = createPostgresPool({ max: 1 });
  const databaseName = `zhiduoxing_catalog_${process.pid}_${Date.now()}`;
  const databaseUrl = new URL(process.env.DATABASE_URL);
  databaseUrl.pathname = `/${databaseName}`;
  let fresh = null;
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    fresh = createPostgresPool({ connectionString: databaseUrl.toString(), max: 1 });
    const executed = await runMigrations(fresh);
    assert.deepEqual(executed, migrations.map(migration => migration.version));
    const [nodes] = await fresh.execute("SELECT capability_code FROM capability_nodes ORDER BY sort_order");
    assert.equal(nodes.length, 8);
    assert.deepEqual(nodes.map(item => item.capability_code), [
      "CLM-RULES", "CLM-METHODS", "CLM-ANALYZE", "CLM-TIME",
      "CLM-COST", "CLM-REPORT", "CLM-NEGOTIATE", "CLM-ETHICS",
    ]);
  } finally {
    if (fresh) await fresh.end();
    await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await admin.end();
  }
});
postgresTest("historical capability backfill recalculates missing students once", async () => {
  const pool = createPostgresPool({ max: 2 });
  const suffix = `${process.pid}-${Date.now()}`;
  let studentId = null;
  try {
    await runMigrations(pool);
    const [studentInsert] = await pool.execute(
      `INSERT INTO users (username,password_hash,password_salt,real_name,role,student_no,class_name)
       VALUES (?,?,?,?,?,?,?) RETURNING id`,
      [`PG-B-${suffix}`, "e".repeat(128), "f".repeat(32), "回填学生", "student", `PG-B-${suffix}`, `历史回填班-${suffix}`],
    );
    studentId = Number(studentInsert.insertId);
    await pool.execute(
      `INSERT INTO learning_progress (user_id,unit_code,diagnostic_level,progress_percent,thinking_score,completed_stages,wrong_count)
       VALUES (?, 'UNIT-04', 'growth', 10, 0, 1, 0)`,
      [studentId],
    );

    assert.deepEqual(await backfillMissingCapabilityScores(pool, { studentIds: [studentId] }), { scanned: 1, recalculated: 1, unchanged: 0 });
    const workspace = createCapabilityWorkspace(pool);
    const profile = await workspace.getStudentProfile({ id: studentId, real_name: "回填学生", student_no: `PG-B-${suffix}`, class_name: `历史回填班-${suffix}` });
    assert.equal(profile.capabilities.length, 8);
    assert.ok(profile.capabilities.every(item => item.scoreEvidence.formulaVersion === "claim-capability-v2-no-ai-score"));
    assert.deepEqual(await backfillMissingCapabilityScores(pool, { studentIds: [studentId] }), { scanned: 1, recalculated: 0, unchanged: 1 });
  } finally {
    if (studentId !== null) {
      await pool.execute("DELETE FROM capability_student_scores WHERE student_id=?", [studentId]);
      await pool.execute("DELETE FROM users WHERE id=?", [studentId]);
    }
    await pool.end();
  }
});
