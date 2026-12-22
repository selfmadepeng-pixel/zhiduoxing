const statements = [
  "ALTER TABLE student_wrong_questions ADD COLUMN IF NOT EXISTS practice_attempts SMALLINT NOT NULL DEFAULT 0",
  "ALTER TABLE student_wrong_questions ADD COLUMN IF NOT EXISTS teacher_attention_at TIMESTAMPTZ NULL",
];

export const p1LearningContentMigration = {
  version: 13,
  name: "p1_learning_content",
  // Versions 4—15 were registered by the legacy compatibility bridge with this fixed checksum.
  checksum: "sha256:1f03241de6091eac1e3eec824ae23e60c80d2aa2389ee2b09a6eafabe5e108b1",
  async up(db) { for (const statement of statements) await db.query(statement); },
};
