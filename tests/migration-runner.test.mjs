import assert from "node:assert/strict";
import test from "node:test";

import { MigrationError, runMigrations } from "../db/migrate.mjs";

function fakePool(initialRows = []) {
  const applied = initialRows.map(row => ({ ...row }));
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push("BEGIN"); },
    async commit() { calls.push("COMMIT"); },
    async rollback() { calls.push("ROLLBACK"); },
    async release() { calls.push("RELEASE"); },
    async query(sql, params = []) {
      calls.push(sql.trim().split(/\s+/).slice(0, 3).join(" "));
      if (/SELECT version, name, checksum FROM schema_migrations/i.test(sql)) return [applied.map(row => ({ ...row }))];
      if (/INSERT INTO schema_migrations/i.test(sql)) {
        applied.push({ version: Number(params[0]), name: params[1], checksum: params[2] });
      }
      return [[], []];
    },
  };
  return { applied, calls, async getConnection() { return connection; } };
}

const migration = (version, name, checksum, effect) => ({ version, name, checksum, async up(db) { effect?.(db); } });

test("migrations run in version order and are recorded once", async () => {
  const effects = [];
  const pool = fakePool();
  const migrations = [migration(2, "second", "b", () => effects.push(2)), migration(1, "first", "a", () => effects.push(1))];
  assert.deepEqual(await runMigrations(pool, { migrations }), [1, 2]);
  assert.deepEqual(await runMigrations(pool, { migrations }), []);
  assert.deepEqual(effects, [1, 2]);
  assert.deepEqual(pool.applied.map(item => item.version), [1, 2]);
});

test("a failed migration rolls back without recording its version", async () => {
  const pool = fakePool();
  const migrations = [migration(1, "broken", "x", () => { throw new Error("boom"); })];
  await assert.rejects(() => runMigrations(pool, { migrations }), /Migration 1 \(broken\) failed: boom/);
  assert.deepEqual(pool.applied, []);
  assert.ok(pool.calls.includes("ROLLBACK"));
  assert.ok(!pool.calls.includes("COMMIT"));
});

test("checksum drift and unknown applied versions fail closed", async () => {
  const drifted = fakePool([{ version: 1, name: "first", checksum: "old" }]);
  await assert.rejects(() => runMigrations(drifted, { migrations: [migration(1, "first", "new")] }), MigrationError);
  const newerDatabase = fakePool([{ version: 9, name: "future", checksum: "z" }]);
  await assert.rejects(() => runMigrations(newerDatabase, { migrations: [] }), /unknown migration version 9/);
});