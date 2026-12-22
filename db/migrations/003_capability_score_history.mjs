import crypto from "node:crypto";

const schema = [
  ["capability_score_history", `CREATE TABLE IF NOT EXISTS capability_score_history (
    id BIGSERIAL PRIMARY KEY,
    student_id BIGINT NOT NULL,
    snapshot_key VARCHAR(100) NOT NULL,
    capability_code VARCHAR(30) NOT NULL,
    score INTEGER NOT NULL,
    target_score INTEGER NOT NULL,
    formula_version VARCHAR(20) NOT NULL,
    evidence_summary TEXT NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (student_id, snapshot_key, capability_code)
  )`],
];

const extra = [
  `CREATE INDEX IF NOT EXISTS idx_capability_score_history_student_time ON capability_score_history (student_id, recorded_at DESC)`,
];

const checksumSource = JSON.stringify({ schema, extra });
const checksum = `sha256:${crypto.createHash("sha256").update(checksumSource).digest("hex")}`;

export const capabilityScoreHistoryMigration = {
  version: 3,
  name: "capability_score_history",
  checksum,
  async up(db) {
    for (const [, statement] of schema) await db.query(statement);
    for (const statement of extra) await db.query(statement);
  },
};
