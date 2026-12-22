import crypto from "node:crypto";

const statements = [
  `CREATE TABLE IF NOT EXISTS teaching_run_briefings (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    teaching_run_id BIGINT NOT NULL UNIQUE REFERENCES learning_teaching_runs(id) ON DELETE CASCADE,
    case_version_id BIGINT NOT NULL REFERENCES business_case_versions(id) ON DELETE RESTRICT,
    script TEXT NOT NULL,
    script_hash CHAR(64) NOT NULL,
    voice_id VARCHAR(120) NOT NULL DEFAULT 'zh_female_xiaohe_uranus_bigtts',
    speech_rate SMALLINT NOT NULL DEFAULT 0 CHECK (speech_rate BETWEEN -5 AND 5),
    audio_format VARCHAR(20) NOT NULL DEFAULT 'mp3' CHECK (audio_format IN ('mp3','ogg_opus')),
    storage_provider VARCHAR(20) NULL CHECK (storage_provider IS NULL OR storage_provider IN ('local','s3')),
    storage_key TEXT NULL,
    mime_type VARCHAR(80) NULL,
    audio_size BIGINT NULL CHECK (audio_size IS NULL OR audio_size >= 0),
    duration_seconds INTEGER NULL CHECK (duration_seconds IS NULL OR duration_seconds > 0),
    status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN (
      'draft','generating','ready','approved','failed','stale'
    )),
    last_error TEXT NULL,
    version_no INTEGER NOT NULL DEFAULT 1 CHECK (version_no > 0),
    generated_at TIMESTAMPTZ NULL,
    approved_at TIMESTAMPTZ NULL,
    approved_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS idx_teaching_run_briefings_case_version
   ON teaching_run_briefings (case_version_id,status,updated_at DESC)`,
];

export const teachingRunBriefingsMigration = {
  version: 16,
  name: "teaching_run_briefings",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const statement of statements) await db.query(statement); },
};
