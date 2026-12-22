import crypto from "node:crypto";

const statements = [
  `ALTER TABLE work_order_revision_requests
   ADD COLUMN IF NOT EXISTS completed_sections JSONB NOT NULL DEFAULT '[]'::jsonb`,
];

export const revisionRequestCompletionMigration = {
  version: 27,
  name: "revision_request_completion",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const sql of statements) await db.query(sql); },
};
