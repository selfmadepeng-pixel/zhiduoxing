import crypto from "node:crypto";

const statements = [
  `ALTER TABLE capability_student_scores
   ADD COLUMN IF NOT EXISTS student_learning_run_id BIGINT NULL
   REFERENCES student_learning_runs(id) ON DELETE SET NULL`,
  `ALTER TABLE capability_student_scores
   DROP CONSTRAINT IF EXISTS capability_student_scores_student_id_capability_code_key`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uk_capability_score_by_run
   ON capability_student_scores (student_learning_run_id, capability_code)
   WHERE student_learning_run_id IS NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uk_capability_score_legacy
   ON capability_student_scores (student_id, capability_code)
   WHERE student_learning_run_id IS NULL`,
  `CREATE INDEX IF NOT EXISTS idx_capability_score_learning_run
   ON capability_student_scores (student_learning_run_id, capability_code)`,
];

export const runScopedCapabilityScoresMigration = {
  version: 12,
  name: "run_scoped_capability_scores",
  checksum: "sha256:1f03241de6091eac1e3eec824ae23e60c80d2aa2389ee2b09a6eafabe5e108b1",
  async up(pool) {
    for (const statement of statements) await pool.query(statement);
  },
};
