import crypto from "node:crypto";

const checksumSource = "run scoped resources, wrong questions, capability evidence and alerts v1";

export const runScopedLearningEvidenceMigration = {
  version: 11,
  name: "run_scoped_learning_evidence",
  checksum: "sha256:1f03241de6091eac1e3eec824ae23e60c80d2aa2389ee2b09a6eafabe5e108b1",
  async up(pool) {
    await pool.query(`ALTER TABLE resource_deliveries DROP CONSTRAINT IF EXISTS uk_delivery`);
    await pool.query(`DROP INDEX IF EXISTS uk_delivery`);
    await pool.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uk_delivery_by_run
      ON resource_deliveries (student_learning_run_id, package_id)
      WHERE student_learning_run_id IS NOT NULL
    `);
    await pool.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uk_delivery_legacy
      ON resource_deliveries (package_id, student_id, unit_code)
      WHERE student_learning_run_id IS NULL
    `);

    await pool.query(`ALTER TABLE student_wrong_questions DROP CONSTRAINT IF EXISTS uk_wrong_source`);
    await pool.query(`DROP INDEX IF EXISTS uk_wrong_source`);
    await pool.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uk_wrong_source_by_run
      ON student_wrong_questions (student_learning_run_id, source_type, source_key)
      WHERE student_learning_run_id IS NOT NULL
    `);
    await pool.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uk_wrong_source_legacy
      ON student_wrong_questions (student_id, source_type, source_key)
      WHERE student_learning_run_id IS NULL
    `);

    await pool.query(`
      ALTER TABLE resource_capability_evidence
      ADD COLUMN IF NOT EXISTS student_learning_run_id BIGINT NULL
      REFERENCES student_learning_runs(id) ON DELETE SET NULL
    `);
    await pool.query(`
      ALTER TABLE learning_alerts
      ADD COLUMN IF NOT EXISTS student_learning_run_id BIGINT NULL
      REFERENCES student_learning_runs(id) ON DELETE SET NULL
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_resource_evidence_learning_run
      ON resource_capability_evidence (student_learning_run_id, capability_code)
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_learning_alert_learning_run
      ON learning_alerts (student_learning_run_id, status, severity)
    `);

    await pool.query(`
      UPDATE resource_deliveries rd
      SET student_learning_run_id=matched.learning_run_id
      FROM (
        SELECT rd2.id delivery_id,MAX(slr.id) learning_run_id
        FROM resource_deliveries rd2
        JOIN student_learning_runs slr ON slr.student_id=rd2.student_id
        JOIN learning_teaching_runs tr ON tr.id=slr.teaching_run_id
        JOIN business_cases c ON c.unit_code=rd2.unit_code
        JOIN learning_teaching_run_cases trc ON trc.teaching_run_id=tr.id AND trc.case_role='primary'
        JOIN business_case_versions cv ON cv.id=trc.case_version_id AND cv.case_id=c.id
        GROUP BY rd2.id
        HAVING COUNT(DISTINCT slr.id)=1
      ) matched
      WHERE rd.id=matched.delivery_id AND rd.student_learning_run_id IS NULL
    `);
    await pool.query(`
      UPDATE student_wrong_questions swq
      SET student_learning_run_id=matched.learning_run_id
      FROM (
        SELECT swq2.id wrong_id,MAX(slr.id) learning_run_id
        FROM student_wrong_questions swq2
        JOIN student_learning_runs slr ON slr.student_id=swq2.student_id
        GROUP BY swq2.id
        HAVING COUNT(DISTINCT slr.id)=1
      ) matched
      WHERE swq.id=matched.wrong_id AND swq.student_learning_run_id IS NULL
    `);
    await pool.query(`
      UPDATE resource_capability_evidence evidence
      SET student_learning_run_id=rd.student_learning_run_id
      FROM resource_deliveries rd
      WHERE evidence.delivery_id=rd.id AND evidence.student_learning_run_id IS NULL
    `);
    await pool.query(`
      UPDATE learning_alerts alert
      SET student_learning_run_id=matched.learning_run_id
      FROM (
        SELECT alert2.id alert_id,MAX(slr.id) learning_run_id
        FROM learning_alerts alert2
        JOIN student_learning_runs slr ON slr.student_id=alert2.student_id
        GROUP BY alert2.id
        HAVING COUNT(DISTINCT slr.id)=1
      ) matched
      WHERE alert.id=matched.alert_id AND alert.student_learning_run_id IS NULL
    `);
  },
};
