import crypto from "node:crypto";

const statements = [
  `ALTER TABLE learning_teaching_runs ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ NULL`,
  `ALTER TABLE learning_teaching_runs ADD COLUMN IF NOT EXISTS cancel_reason TEXT NULL`,
  `ALTER TABLE learning_teaching_runs DROP CONSTRAINT IF EXISTS learning_teaching_runs_status_check`,
  `ALTER TABLE learning_teaching_runs ADD CONSTRAINT learning_teaching_runs_status_check CHECK (status IN (
    'draft','pending_review','published','preclass_active','inclass_active',
    'reviewing','postclass_active','paused','completed','archived','cancelled'
  ))`,
];

export const teachingRunCancellationMigration = {
  version: 29,
  name: "teaching_run_cancellation",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const sql of statements) await db.query(sql); },
};
