import crypto from "node:crypto";

const statements = [
  `ALTER TABLE diagnostic_papers
   ADD COLUMN IF NOT EXISTS paper_usage VARCHAR(20) NOT NULL DEFAULT 'diagnosis'
   CHECK (paper_usage IN ('diagnosis','postclass'))`,
  `CREATE INDEX IF NOT EXISTS idx_diagnostic_papers_usage_teacher
   ON diagnostic_papers (paper_usage,teacher_id,published_at DESC)`,
];

export const postclassExercisePapersMigration = {
  version: 19,
  name: "postclass_exercise_papers",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const statement of statements) await db.query(statement); },
};
