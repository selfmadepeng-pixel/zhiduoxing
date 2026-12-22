import assert from "node:assert/strict";
import test from "node:test";

import { initialSchemaMigration, BASELINE_TABLES } from "../db/migrations/001_initial_schema.mjs";
import { createPostgresPool } from "../server/postgres.mjs";

const databaseUrl = process.env.DATABASE_URL || process.env.PGDATABASE_URL;

test("the baseline migration creates the complete schema on the real PostgreSQL adapter", { skip: !databaseUrl }, async () => {
  const pool = createPostgresPool({ connectionString: databaseUrl, max: 1 });
  const connection = await pool.getConnection();
  const schemaName = `migration_test_${process.pid}_${Date.now()}`;
  try {
    await connection.query(`CREATE SCHEMA "${schemaName}"`);
    await connection.beginTransaction();
    await connection.query(`SET LOCAL search_path TO "${schemaName}"`);
    await initialSchemaMigration.up(connection);
    const [rows] = await connection.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = ? AND table_type = 'BASE TABLE' ORDER BY table_name",
      [schemaName],
    );
    assert.deepEqual(rows.map(row => row.table_name).sort(), [...BASELINE_TABLES].sort());
    const [columns] = await connection.query(
      "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = ?",
      [schemaName],
    );
    const keys = new Set(columns.map(row => `${row.table_name}.${row.column_name}`));
    for (const key of [
      "users.managed_classes", "users.active_case_id", "business_cases.lifecycle_status",
      "diagnostic_questions.answer_type", "resource_learning_progress.transfer_attempts",
      "tutor_conversation_messages.thinking_dimensions_json", "teaching_work_orders.implementation_json",
    ]) assert.ok(keys.has(key), key);
    await connection.rollback();
  } finally {
    try { await connection.rollback(); } catch {}
    try { await connection.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`); } finally {
      await connection.release();
      await pool.end();
    }
  }
});