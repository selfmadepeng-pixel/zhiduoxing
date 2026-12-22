import { createPostgresPool } from "./postgres.mjs";
import { runMigrations } from "../db/migrate.mjs";
import { backfillMissingCapabilityScores } from "./capability-score-service.mjs";

const pool = createPostgresPool({ max: 4 });
try {
  await runMigrations(pool);
  const result = await backfillMissingCapabilityScores(pool);
  console.log(JSON.stringify({ task: "capability-score-backfill", ...result }, null, 2));
} finally {
  await pool.end();
}