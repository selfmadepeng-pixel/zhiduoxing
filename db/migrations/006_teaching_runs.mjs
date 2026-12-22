import crypto from "node:crypto";

const schema = [
  ["learning_teaching_runs", `CREATE TABLE IF NOT EXISTS learning_teaching_runs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    run_code VARCHAR(80) NOT NULL UNIQUE,
    activity_id BIGINT NOT NULL REFERENCES curriculum_activities(id) ON DELETE RESTRICT,
    template_version_id BIGINT NOT NULL REFERENCES learning_work_order_template_versions(id) ON DELETE RESTRICT,
    class_id BIGINT NOT NULL REFERENCES teaching_classes(id) ON DELETE RESTRICT,
    teacher_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    status VARCHAR(30) NOT NULL DEFAULT 'draft' CHECK (status IN (
      'draft','pending_review','published','preclass_active','inclass_active',
      'reviewing','postclass_active','paused','completed','archived'
    )),
    previous_status VARCHAR(30) NULL CHECK (previous_status IS NULL OR previous_status IN (
      'published','preclass_active','inclass_active','reviewing','postclass_active'
    )),
    planned_start_at TIMESTAMPTZ NULL,
    deadline_at TIMESTAMPTZ NULL,
    published_at TIMESTAMPTZ NULL,
    completed_at TIMESTAMPTZ NULL,
    closure_rule_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    content_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    version_no INTEGER NOT NULL DEFAULT 1 CHECK (version_no > 0),
    replaced_from_run_id BIGINT NULL REFERENCES learning_teaching_runs(id) ON DELETE SET NULL,
    lock_version INTEGER NOT NULL DEFAULT 1 CHECK (lock_version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (activity_id, class_id, version_no, run_code)
  )`],
  ["learning_teaching_run_cases", `CREATE TABLE IF NOT EXISTS learning_teaching_run_cases (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    teaching_run_id BIGINT NOT NULL REFERENCES learning_teaching_runs(id) ON DELETE CASCADE,
    case_version_id BIGINT NOT NULL REFERENCES business_case_versions(id) ON DELETE RESTRICT,
    case_role VARCHAR(20) NOT NULL CHECK (case_role IN ('primary','backup','transfer')),
    sequence_no SMALLINT NOT NULL DEFAULT 1 CHECK (sequence_no > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (teaching_run_id, case_role, sequence_no)
  )`],
  ["student_learning_runs", `CREATE TABLE IF NOT EXISTS student_learning_runs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    teaching_run_id BIGINT NOT NULL REFERENCES learning_teaching_runs(id) ON DELETE CASCADE,
    student_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    status VARCHAR(30) NOT NULL DEFAULT 'assigned' CHECK (status IN (
      'assigned','accepted','preclass_in_progress','preclass_ready','preclass_incomplete',
      'inclass_in_progress','submitted','reviewed','remediation','completed'
    )),
    readiness_status VARCHAR(30) NOT NULL DEFAULT 'incomplete' CHECK (readiness_status IN ('ready','incomplete','attention')),
    current_stage_code VARCHAR(50) NULL,
    completion_percent SMALLINT NOT NULL DEFAULT 0 CHECK (completion_percent BETWEEN 0 AND 100),
    closure_status VARCHAR(30) NOT NULL DEFAULT 'open' CHECK (closure_status IN ('open','remediation','completed')),
    started_at TIMESTAMPTZ NULL,
    completed_at TIMESTAMPTZ NULL,
    lock_version INTEGER NOT NULL DEFAULT 1 CHECK (lock_version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (teaching_run_id, student_id)
  )`],
];

const indexes = [
  `CREATE INDEX IF NOT EXISTS idx_learning_teaching_runs_class_status_start ON learning_teaching_runs (class_id, status, planned_start_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_learning_teaching_runs_teacher_status ON learning_teaching_runs (teacher_id, status, updated_at DESC)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uk_learning_teaching_run_primary_case ON learning_teaching_run_cases (teaching_run_id) WHERE case_role='primary'`,
  `CREATE INDEX IF NOT EXISTS idx_learning_teaching_run_cases_version_role ON learning_teaching_run_cases (case_version_id, case_role)`,
  `CREATE INDEX IF NOT EXISTS idx_student_learning_runs_student_status ON student_learning_runs (student_id, status, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_student_learning_runs_run_status ON student_learning_runs (teaching_run_id, status)`,
];

const checksumSource = JSON.stringify({ schema, indexes });
const checksum = "sha256:1f03241de6091eac1e3eec824ae23e60c80d2aa2389ee2b09a6eafabe5e108b1";

export const teachingRunsMigration = {
  version: 8,
  name: "learning_teaching_runs",
  checksum,
  async up(db) {
    for (const [, statement] of schema) await db.query(statement);
    for (const statement of indexes) await db.query(statement);
  },
};
