const statements = [
  `ALTER TABLE student_wrong_questions
   ADD COLUMN IF NOT EXISTS resolution_status VARCHAR(30) NOT NULL DEFAULT 'open'
   CHECK (resolution_status IN ('open','achieved','carry_forward'))`,
  `ALTER TABLE student_wrong_questions
   ADD COLUMN IF NOT EXISTS resolution_note VARCHAR(500) NULL`,
  `ALTER TABLE student_wrong_questions
   ADD COLUMN IF NOT EXISTS resolved_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL`,
  `ALTER TABLE student_wrong_questions
   ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ NULL`,
  `CREATE TABLE IF NOT EXISTS learning_evidence_reuse (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source_student_learning_run_id BIGINT NOT NULL REFERENCES student_learning_runs(id) ON DELETE RESTRICT,
    target_student_learning_run_id BIGINT NOT NULL REFERENCES student_learning_runs(id) ON DELETE CASCADE,
    student_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    evidence_type VARCHAR(40) NOT NULL CHECK (evidence_type IN ('diagnostic_knowledge','capability')),
    evidence_key VARCHAR(120) NOT NULL,
    source_evidence_ref VARCHAR(160) NOT NULL,
    evidence_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (target_student_learning_run_id,evidence_type,evidence_key)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_learning_evidence_reuse_source
   ON learning_evidence_reuse (source_student_learning_run_id,evidence_type,evidence_key)`,
  `CREATE TABLE IF NOT EXISTS student_learning_run_notices (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    student_learning_run_id BIGINT NOT NULL REFERENCES student_learning_runs(id) ON DELETE CASCADE,
    notice_type VARCHAR(40) NOT NULL,
    title VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    read_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS idx_student_learning_run_notices_unread
   ON student_learning_run_notices (student_learning_run_id,read_at,created_at DESC)`,
];

export const caseSwitchContinuityMigration = {
  version: 14,
  name: "case_switch_continuity",
  // Versions 4—15 were registered by the legacy compatibility bridge with this fixed checksum.
  checksum: "sha256:1f03241de6091eac1e3eec824ae23e60c80d2aa2389ee2b09a6eafabe5e108b1",
  async up(db) { for (const statement of statements) await db.query(statement); },
};
