import crypto from "node:crypto";

const linkTargets = [
  ["diagnostic_assignments", "fk_diagnostic_assignment_learning_run"],
  ["resource_deliveries", "fk_resource_delivery_learning_run"],
  ["tutor_conversations", "fk_tutor_conversation_learning_run"],
  ["student_work_order_submissions", "fk_work_submission_learning_run"],
  ["student_wrong_questions", "fk_wrong_question_learning_run"],
  ["capability_interventions", "fk_capability_intervention_learning_run"],
  ["capability_score_history", "fk_capability_history_learning_run"],
];

const linkStatements = linkTargets.map(([table, constraint]) => `DO $$ BEGIN
  ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS student_learning_run_id BIGINT NULL;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='${constraint}') THEN
    ALTER TABLE ${table}
    ADD CONSTRAINT ${constraint}
    FOREIGN KEY (student_learning_run_id) REFERENCES student_learning_runs(id) ON DELETE SET NULL;
  END IF;
END $$`);

const schema = [
  ["request_idempotency", `CREATE TABLE IF NOT EXISTS request_idempotency (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    idempotency_key VARCHAR(120) NOT NULL,
    actor_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    operation VARCHAR(60) NOT NULL,
    scope_type VARCHAR(40) NOT NULL,
    scope_id BIGINT NOT NULL,
    request_fingerprint CHAR(64) NULL,
    response_status INTEGER NOT NULL DEFAULT 200,
    response_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ NULL,
    UNIQUE (actor_id, operation, idempotency_key)
  )`],
];

const indexes = [
  `CREATE INDEX IF NOT EXISTS idx_diagnostic_assignments_learning_run ON diagnostic_assignments (student_learning_run_id)`,
  `CREATE INDEX IF NOT EXISTS idx_resource_deliveries_learning_run ON resource_deliveries (student_learning_run_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_tutor_conversations_learning_run ON tutor_conversations (student_learning_run_id, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_work_submissions_learning_run ON student_work_order_submissions (student_learning_run_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_wrong_questions_learning_run ON student_wrong_questions (student_learning_run_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_capability_interventions_learning_run ON capability_interventions (student_learning_run_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_capability_history_learning_run ON capability_score_history (student_learning_run_id, recorded_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_request_idempotency_scope ON request_idempotency (scope_type, scope_id, operation, created_at DESC)`,
];

const checksumSource = JSON.stringify({ linkTargets, schema, indexes });
const checksum = "sha256:1f03241de6091eac1e3eec824ae23e60c80d2aa2389ee2b09a6eafabe5e108b1";

export const learningRunLinksMigration = {
  version: 9,
  name: "learning_run_links",
  checksum,
  async up(db) {
    for (const statement of linkStatements) await db.query(statement);
    for (const [, statement] of schema) await db.query(statement);
    for (const statement of indexes) await db.query(statement);
  },
};
