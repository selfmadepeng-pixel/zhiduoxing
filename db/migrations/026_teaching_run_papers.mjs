import crypto from "node:crypto";

const statements = [
  `CREATE TABLE IF NOT EXISTS teaching_run_papers (
    teaching_run_id BIGINT NOT NULL REFERENCES learning_teaching_runs(id) ON DELETE CASCADE,
    paper_usage VARCHAR(20) NOT NULL CHECK (paper_usage IN ('diagnosis','postclass')),
    paper_id BIGINT NOT NULL REFERENCES diagnostic_papers(id) ON DELETE RESTRICT,
    configured_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (teaching_run_id,paper_usage),
    UNIQUE (paper_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_teaching_run_papers_paper
   ON teaching_run_papers (paper_id)`,
];

export const teachingRunPapersMigration = {
  version: 28,
  name: "teaching_run_papers",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const sql of statements) await db.query(sql); },
};

