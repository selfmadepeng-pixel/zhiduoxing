import crypto from "node:crypto";
const statements = [
  "ALTER TABLE student_learning_runs ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ",
  "ALTER TABLE student_work_order_submissions ADD COLUMN IF NOT EXISTS lock_version INTEGER NOT NULL DEFAULT 0",
  `CREATE TABLE IF NOT EXISTS work_order_submission_versions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    submission_id BIGINT NOT NULL REFERENCES student_work_order_submissions(id) ON DELETE RESTRICT,
    version_no INTEGER NOT NULL CHECK (version_no>0),
    snapshot JSONB NOT NULL,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (submission_id,version_no)
  )`,
];
export const submissionVersionsMigration = {
  version: 24, name: "submission_versions",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const sql of statements) await db.query(sql); },
};
