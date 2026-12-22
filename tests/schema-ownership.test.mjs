import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const businessModules = [
  "teacher-workspace.mjs",
  "case-workspace.mjs",
  "diagnostic-workspace.mjs",
  "resource-workspace.mjs",
  "resource-recommendation-service.mjs",
  "tutor-workspace.mjs",
  "work-order-workspace.mjs",
  "capability-workspace.mjs",
  "wrong-question-workspace.mjs",
];

const moduleSources = await Promise.all(
  businessModules.map(async file => ({
    file,
    source: await readFile(new URL(`../server/${file}`, import.meta.url), "utf8"),
  })),
);
const migrationSource = await readFile(new URL("../db/migrations/001_initial_schema.mjs", import.meta.url), "utf8");
const serverSource = await readFile(new URL("../server/index.mjs", import.meta.url), "utf8");

test("business modules contain no runtime schema ownership", () => {
  for (const { file, source } of moduleSources) {
    assert.doesNotMatch(source, /\b(?:CREATE|ALTER)\s+TABLE\b/i, file);
    assert.doesNotMatch(source, /\bensure(?:[A-Z][A-Za-z]+)?(?:Schema|QuestionBlueprint)\b/, file);
  }
});

test("the versioned migration is the schema source for every business table", () => {
  for (const table of [
    "learning_alerts",
    "case_assignments",
    "diagnostic_questions",
    "resource_learning_progress",
    "resource_recommendations",
    "tutor_conversations",
    "teaching_work_orders",
    "capability_nodes",
    "student_wrong_questions",
  ]) {
    assert.match(migrationSource, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\b`, "i"), table);
  }
});

test("resource transfer task catalog remains explicit seed data after resources exist", () => {
  const recommendationSource = moduleSources.find(item => item.file === "resource-recommendation-service.mjs").source;
  assert.match(recommendationSource, /export async function seedResourceTransferTasks\(pool\)/);
  assert.match(serverSource, /seedResourceLearning\(pool\);\s*await seedResourceTransferTasks\(pool\);/s);
});
test("legacy Drizzle and D1 schema entrypoints are absent from the Coze runtime", async () => {
  for (const relativePath of [
    "../db/index.ts",
    "../db/schema.ts",
    "../src/storage/database/index.ts",
    "../src/storage/database/shared/schema.ts",
    "../drizzle.config.ts",
    "../drizzle/meta/_journal.json",
  ]) {
    await assert.rejects(access(new URL(relativePath, import.meta.url)), { code: "ENOENT" }, relativePath);
  }

  const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(packageJson.scripts["db:generate"], undefined);
  assert.equal(packageJson.dependencies?.["drizzle-orm"], undefined);
  assert.equal(packageJson.devDependencies?.["drizzle-kit"], undefined);

  const packager = await readFile(new URL("../scripts/package-coze.ps1", import.meta.url), "utf8");
  assert.doesNotMatch(packager, /^\s*"drizzle",?\s*$/m);

  const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
  assert.match(readme, /db\/migrations\/001_initial_schema\.mjs/);
  assert.match(readme, /npm run db:seed/);
});