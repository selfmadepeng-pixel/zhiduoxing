import crypto from "node:crypto";

const statements = [
  `ALTER TABLE diagnostic_questions
   ADD COLUMN IF NOT EXISTS question_usage VARCHAR(20) NOT NULL DEFAULT 'diagnosis'
   CHECK (question_usage IN ('diagnosis','postclass'))`,
  `ALTER TABLE diagnostic_questions
   ADD COLUMN IF NOT EXISTS presentation_type VARCHAR(30) NOT NULL DEFAULT 'single_choice'
   CHECK (presentation_type IN ('judgment','single_choice','multiple_choice','calculation','evidence_order'))`,
  `ALTER TABLE diagnostic_questions
   ADD COLUMN IF NOT EXISTS correct_answers_json JSONB NOT NULL DEFAULT '[]'::jsonb`,
  `UPDATE diagnostic_questions
   SET question_usage=CASE WHEN question_kind='transfer' THEN 'postclass' ELSE 'diagnosis' END
   WHERE question_usage='diagnosis'`,
  `UPDATE diagnostic_questions
   SET presentation_type=CASE WHEN answer_type='calculation' THEN 'calculation' ELSE 'single_choice' END
   WHERE presentation_type='single_choice'`,
  `CREATE INDEX IF NOT EXISTS idx_diagnostic_questions_usage_status
   ON diagnostic_questions (question_usage,status,case_id,created_at DESC)`,
];

export const questionUsageAndTypesMigration = {
  version: 17,
  name: "question_usage_and_types",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const statement of statements) await db.query(statement); },
};
