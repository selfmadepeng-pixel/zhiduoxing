import { migrations as registeredMigrations } from "./migrations/index.mjs";

const MIGRATION_LOCK_KEY = 982451653;

export class MigrationError extends Error {}

function orderedMigrations(migrations) {
  const ordered = [...migrations].sort((left, right) => left.version - right.version);
  const seen = new Set();
  for (const migration of ordered) {
    if (!Number.isInteger(migration.version) || migration.version <= 0) throw new MigrationError("Migration versions must be positive integers");
    if (seen.has(migration.version)) throw new MigrationError(`Duplicate migration version ${migration.version}`);
    if (!migration.name || !migration.checksum || typeof migration.up !== "function") throw new MigrationError(`Migration ${migration.version} is incomplete`);
    seen.add(migration.version);
  }
  return ordered;
}

export async function runMigrations(pool, { migrations = registeredMigrations } = {}) {
  const ordered = orderedMigrations(migrations);
  const byVersion = new Map(ordered.map(migration => [migration.version, migration]));
  const connection = await pool.getConnection();
  let transactionOpen = false;
  try {
    await connection.beginTransaction();
    transactionOpen = true;
    await connection.query(`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK_KEY})`);
    await connection.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    const [appliedRows] = await connection.query("SELECT version, name, checksum FROM schema_migrations ORDER BY version");
    const applied = new Map(appliedRows.map(row => [Number(row.version), row]));
    for (const row of appliedRows) {
      const migration = byVersion.get(Number(row.version));
      if (!migration) throw new MigrationError(`Database contains unknown migration version ${row.version}`);
      if (row.name !== migration.name || row.checksum !== migration.checksum) {
        throw new MigrationError(`Migration ${row.version} does not match the applied checksum`);
      }
    }

    const executed = [];
    for (const migration of ordered) {
      if (applied.has(migration.version)) continue;
      try {
        await migration.up(connection);
      } catch (error) {
        throw new MigrationError(`Migration ${migration.version} (${migration.name}) failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      await connection.query(
        "INSERT INTO schema_migrations (version, name, checksum) VALUES (?, ?, ?)",
        [migration.version, migration.name, migration.checksum],
      );
      executed.push(migration.version);
    }
    await connection.commit();
    transactionOpen = false;
    return executed;
  } catch (error) {
    if (transactionOpen) await connection.rollback();
    throw error;
  } finally {
    await connection.release();
  }
}