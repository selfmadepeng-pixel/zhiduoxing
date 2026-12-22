import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { normalizePostgresSql } from "../server/postgres.mjs";

test("converts mysql placeholders without touching quoted question marks", () => {
  const { text } = normalizePostgresSql("SELECT '?' AS literal, id FROM users WHERE username=? AND role=?");
  assert.equal(text, "SELECT '?' AS literal, id FROM users WHERE username=$1 AND role=$2");
});

test("converts mysql ddl and preserves indexes as follow-up statements", () => {
  const normalized = normalizePostgresSql(`CREATE TABLE IF NOT EXISTS demo (
    id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
    kind ENUM('a','b') NOT NULL,
    payload JSON NOT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uk_demo_kind (kind),
    INDEX idx_demo_updated (updated_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  assert.match(normalized.text, /id BIGSERIAL PRIMARY KEY/);
  assert.match(normalized.text, /kind VARCHAR\(40\) NOT NULL/);
  assert.match(normalized.text, /payload JSONB NOT NULL/);
  assert.match(normalized.text, /CONSTRAINT "uk_demo_kind" UNIQUE \(kind\)/);
  assert.doesNotMatch(normalized.text, /ENGINE|AUTO_INCREMENT|ON UPDATE|INDEX/);
  assert.deepEqual(normalized.postStatements, [
    'CREATE INDEX IF NOT EXISTS "idx_demo_updated" ON "demo" (updated_at)',
  ]);
});

test("converts insert ignore to PostgreSQL conflict handling", () => {
  const { text } = normalizePostgresSql(
    "INSERT IGNORE INTO student_badges (student_id,badge_code) VALUES (?,?)",
  );
  assert.equal(
    text,
    "INSERT INTO student_badges (student_id,badge_code) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING id",
  );
});

test("does not request a synthetic id from composite-key tables", () => {
  const { text } = normalizePostgresSql(
    "INSERT IGNORE INTO diagnostic_assignments (paper_id,student_id) VALUES (?,?)",
  );
  assert.equal(
    text,
    "INSERT INTO diagnostic_assignments (paper_id,student_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
  );
});

test("converts known upserts and qualifies counters", () => {
  const { text } = normalizePostgresSql(
    "INSERT INTO resource_learning_progress (delivery_id,attempts) VALUES (?,1) ON DUPLICATE KEY UPDATE attempts=attempts+1",
  );
  assert.equal(
    text,
    "INSERT INTO resource_learning_progress (delivery_id,attempts) VALUES ($1,1) ON CONFLICT (delivery_id) DO UPDATE SET  attempts=resource_learning_progress.attempts+1",
  );
});

test("converts resource package seed upserts", () => {
  const { text } = normalizePostgresSql(
    "INSERT INTO resource_packages (package_code,title) VALUES (?,?) ON DUPLICATE KEY UPDATE title=VALUES(title)",
  );
  assert.equal(
    text,
    "INSERT INTO resource_packages (package_code,title) VALUES ($1,$2) ON CONFLICT (package_code) DO UPDATE SET  title=EXCLUDED.title RETURNING id",
  );
});

test("converts information schema checks and date/json functions", () => {
  const columns = normalizePostgresSql(
    "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users'",
  ).text;
  assert.equal(
    columns,
    'SELECT column_name AS "COLUMN_NAME" FROM information_schema.columns WHERE table_schema = current_schema() AND table_name=\'users\'',
  );

  const functions = normalizePostgresSql(
    "SELECT JSON_LENGTH(payload), DATE_SUB(NOW(), INTERVAL ? MINUTE), TIMESTAMPDIFF(MINUTE, created_at, NOW()) FROM demo",
  ).text;
  assert.match(functions, /jsonb_array_length\(payload\)/);
  assert.match(functions, /CURRENT_TIMESTAMP - \(\$1 \* INTERVAL '1 minute'\)/);
  assert.match(functions, /EXTRACT\(EPOCH FROM \(CURRENT_TIMESTAMP - created_at\)\)/);
});

test("converts mysql column definitions in incremental schema updates", () => {
  assert.equal(
    normalizePostgresSql("ALTER TABLE business_cases ADD COLUMN `events_json` JSON NULL AFTER background").text,
    'ALTER TABLE business_cases ADD COLUMN "events_json" JSONB NULL',
  );
  assert.equal(
    normalizePostgresSql("ALTER TABLE business_cases ADD COLUMN `lifecycle_status` ENUM('draft','published') NOT NULL DEFAULT 'draft'").text,
    'ALTER TABLE business_cases ADD COLUMN "lifecycle_status" VARCHAR(40) NOT NULL DEFAULT \'draft\'',
  );
});

test("teacher snapshot ordering is native PostgreSQL SQL", async () => {
  const source = await readFile(new URL("../server/teacher-workspace.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(source, /FIELD\s*\(/i);
  assert.match(source, /ORDER BY CASE a\.severity/);
  assert.match(source, /ORDER BY CASE rp\.diagnostic_level/);
});
