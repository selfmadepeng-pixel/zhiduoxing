import crypto from "node:crypto";

const statements = [
  `CREATE TABLE IF NOT EXISTS work_order_revision_requests (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    submission_id BIGINT NOT NULL REFERENCES student_work_order_submissions(id) ON DELETE RESTRICT,
    request_no INTEGER NOT NULL CHECK (request_no>0),
    requested_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    requested_sections JSONB NOT NULL,
    required_sections JSONB NOT NULL,
    reason TEXT NOT NULL,
    base_submission_version_no INTEGER NOT NULL CHECK (base_submission_version_no>0),
    status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','superseded')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at TIMESTAMPTZ,
    UNIQUE (submission_id,request_no)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uk_work_order_revision_open
   ON work_order_revision_requests (submission_id) WHERE status='open'`,
];

export const workOrderRevisionRequestsMigration = {
  version: 26,
  name: "work_order_revision_requests",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const sql of statements) await db.query(sql); },
};
