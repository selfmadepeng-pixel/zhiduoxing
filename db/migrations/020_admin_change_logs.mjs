import crypto from "node:crypto";

const sql = `CREATE TABLE IF NOT EXISTS admin_change_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_name VARCHAR(120) NOT NULL,
  operation VARCHAR(60) NOT NULL,
  target_type VARCHAR(40) NOT NULL,
  target_id BIGINT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
)`;

export const adminChangeLogsMigration = {
  version: 22,
  name: "admin_change_logs",
  checksum: `sha256:${crypto.createHash("sha256").update(sql).digest("hex")}`,
  async up(db) { await db.query(sql); },
};
