import crypto from "node:crypto";

const statements = [
  `ALTER TABLE student_work_order_submissions DROP CONSTRAINT IF EXISTS uk_work_submission`,
  `DROP INDEX IF EXISTS uk_work_submission`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uk_work_submission_by_run
   ON student_work_order_submissions (student_learning_run_id, work_order_id)
   WHERE student_learning_run_id IS NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uk_work_submission_legacy
   ON student_work_order_submissions (work_order_id, student_id)
   WHERE student_learning_run_id IS NULL`,
];

export const runScopedWorkOrdersMigration = {
  version: 10,
  name: "run_scoped_work_orders",
  checksum: "sha256:1f03241de6091eac1e3eec824ae23e60c80d2aa2389ee2b09a6eafabe5e108b1",
  async up(pool) {
    for (const statement of statements) await pool.query(statement);
  },
};
