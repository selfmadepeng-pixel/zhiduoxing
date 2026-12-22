const statements = [
  `ALTER TABLE tutor_conversation_messages
   ADD COLUMN IF NOT EXISTS topic_label VARCHAR(60) NULL`,
  `CREATE INDEX IF NOT EXISTS idx_tutor_message_topic
   ON tutor_conversation_messages (conversation_id,topic_label)`,
];

export const tutorQuestionTopicsMigration = {
  version: 15,
  name: "tutor_question_topics",
  // Versions 4—15 were registered by the legacy compatibility bridge with this fixed checksum.
  checksum: "sha256:1f03241de6091eac1e3eec824ae23e60c80d2aa2389ee2b09a6eafabe5e108b1",
  async up(db) { for (const statement of statements) await db.query(statement); },
};
