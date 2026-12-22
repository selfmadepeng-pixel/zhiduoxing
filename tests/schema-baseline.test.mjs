import assert from "node:assert/strict";
import test from "node:test";

import { BASELINE_TABLES, initialSchemaMigration } from "../db/migrations/001_initial_schema.mjs";
import { capabilityNodeCatalogMigration } from "../db/migrations/002_capability_node_catalog.mjs";
import { capabilityScoreHistoryMigration } from "../db/migrations/003_capability_score_history.mjs";
import { migrations } from "../db/migrations/index.mjs";

const expectedTables = [
  "users", "sessions", "learning_progress", "business_cases", "case_evidence", "learning_alerts",
  "resource_packages", "resource_deliveries", "teacher_audit_logs", "case_assignments", "student_badges",
  "case_recommendations", "student_case_recommendations", "student_case_selections", "diagnostic_questions",
  "diagnostic_papers", "diagnostic_paper_questions", "diagnostic_assignments", "resource_learning_materials",
  "resource_learning_progress", "resource_recommendations", "resource_transfer_tasks", "resource_capability_evidence",
  "tutor_conversations", "tutor_conversation_messages", "teaching_work_orders", "student_work_order_submissions",
  "work_order_reviews", "capability_nodes", "capability_interventions", "capability_intervention_submissions",
  "capability_student_scores", "student_wrong_questions",
];

test("the initial migration is the complete ordered PostgreSQL schema baseline", async () => {
  assert.deepEqual(BASELINE_TABLES, expectedTables);
  assert.deepEqual(migrations.slice(0, 3), [initialSchemaMigration, capabilityNodeCatalogMigration, capabilityScoreHistoryMigration]);
  assert.deepEqual(migrations.map(migration => migration.version), Array.from({ length: migrations.length }, (_, index) => index + 1));
  assert.ok(migrations.every(migration => /^sha256:[a-f0-9]{64}$/.test(migration.checksum)));
  assert.equal(initialSchemaMigration.version, 1);
  assert.match(initialSchemaMigration.checksum, /^sha256:[a-f0-9]{64}$/);
  assert.equal(capabilityNodeCatalogMigration.version, 2);
  assert.match(capabilityNodeCatalogMigration.checksum, /^sha256:[a-f0-9]{64}$/);
  assert.equal(capabilityScoreHistoryMigration.version, 3);
  assert.match(capabilityScoreHistoryMigration.checksum, /^sha256:[a-f0-9]{64}$/);

  const statements = [];
  await initialSchemaMigration.up({ async query(sql) { statements.push(sql); return [[], []]; } });
  for (const table of expectedTables) {
    assert.equal(statements.filter(sql => new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\b`, "i").test(sql)).length, 1, table);
  }
  assert.ok(statements.every(sql => !/INFORMATION_SCHEMA|DATABASE\(\)/i.test(sql)));
  assert.match(statements.join("\n"), /ALTER TABLE business_cases ADD COLUMN IF NOT EXISTS lifecycle_status/);
  assert.match(statements.join("\n"), /ALTER TABLE diagnostic_questions ADD COLUMN IF NOT EXISTS answer_type/);
});
