import crypto from "node:crypto";

const statements = [
  `CREATE TABLE IF NOT EXISTS teaching_run_resource_rules (
    id BIGSERIAL PRIMARY KEY,
    teaching_run_id BIGINT NOT NULL REFERENCES learning_teaching_runs(id) ON DELETE CASCADE,
    diagnostic_level VARCHAR(20) NOT NULL CHECK (diagnostic_level IN ('foundation','growth','advanced')),
    package_id BIGINT NOT NULL REFERENCES resource_packages(id) ON DELETE CASCADE,
    is_required BOOLEAN NOT NULL DEFAULT TRUE,
    configured_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uk_teaching_run_resource_level UNIQUE (teaching_run_id,diagnostic_level)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_teaching_run_resource_rules_package ON teaching_run_resource_rules(package_id)`,
];

export const teachingRunResourceRulesMigration = {
  version: 18,
  name: "teaching_run_resource_rules",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const statement of statements) await db.query(statement); },
};
