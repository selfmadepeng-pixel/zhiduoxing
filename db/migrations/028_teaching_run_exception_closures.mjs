import crypto from "node:crypto";

const statements = [
  `CREATE TABLE IF NOT EXISTS teaching_run_exception_closures (
    teaching_run_id BIGINT PRIMARY KEY REFERENCES learning_teaching_runs(id) ON DELETE CASCADE,
    closed_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    reason TEXT NOT NULL CHECK (char_length(trim(reason)) >= 8),
    unfinished_count INTEGER NOT NULL CHECK (unfinished_count > 0),
    student_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS idx_exception_closures_teacher_created
   ON teaching_run_exception_closures (closed_by,created_at DESC)`,
];

export const teachingRunExceptionClosuresMigration = {
  version: 30,
  name: "teaching_run_exception_closures",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const sql of statements) await db.query(sql); },
};
