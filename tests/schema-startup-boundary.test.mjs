import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const server = await readFile(new URL("../server/index.mjs", import.meta.url), "utf8");
const seedScript = await readFile(new URL("../server/seed-realistic-data.mjs", import.meta.url), "utf8");

test("server startup runs versioned migrations before optional seed data", () => {
  assert.match(server, /import \{ runMigrations \} from "\.\.\/db\/migrate\.mjs"/);
  assert.match(server, /pool = createPostgresPool\(\);\s*await runMigrations\(pool\);\s*await ensureLegacyTeachingRuns\(pool\);\s*if \(config\.seedDemoData\)/s);
  assert.doesNotMatch(server, /ensure[A-Z][A-Za-z]+Schema|ensureDiagnosticQuestionBlueprint/);
  assert.doesNotMatch(server, /CREATE TABLE|ALTER TABLE/);
});

test("the standalone realistic seed command uses the same migration entry", () => {
  assert.match(seedScript, /import \{ runMigrations \} from "\.\.\/db\/migrate\.mjs"/);
  assert.match(seedScript, /await runMigrations\(pool\);\s*await connection\.beginTransaction\(\)/s);
  assert.doesNotMatch(seedScript, /ensure[A-Z][A-Za-z]+Schema/);
});
