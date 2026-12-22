import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { capabilityForResourceLevel } from "../server/resource-learning-service.mjs";
import { applyResourceEvidence } from "../server/capability-score-service.mjs";

test("resource levels map deterministically to domain capabilities", () => {
  assert.equal(capabilityForResourceLevel("foundation"), "CLM-RULES");
  assert.equal(capabilityForResourceLevel("growth"), "CLM-METHODS");
  assert.equal(capabilityForResourceLevel("advanced"), "CLM-NEGOTIATE");
  assert.equal(capabilityForResourceLevel("custom"), "CLM-ANALYZE");
});

test("mapped resource evidence can improve but never lower its capability", () => {
  assert.equal(applyResourceEvidence(40, 90), 55);
  assert.equal(applyResourceEvidence(80, 60), 80);
  assert.equal(applyResourceEvidence(40, null), 40);
  assert.equal(applyResourceEvidence(120, 100), 100);
});

test("terminal resource states cannot be reopened by knowledge or practice submissions", async () => {
  const source = await readFile(new URL("../server/resource-learning-service.mjs", import.meta.url), "utf8");
  assert.match(source, /\["assigned", "learning", "practice_failed"\]\.includes\(row\[0\]\.status\)/);
  assert.match(source, /\["learning", "practice_failed"\]\.includes\(data\.status\)/);
  assert.match(source, /data\.status !== "transfer_pending" && data\.status !== "remediation"/);
});

test("practice attempts and transfer attempts are persisted independently", async () => {
  const service = await readFile(new URL("../server/resource-learning-service.mjs", import.meta.url), "utf8");
  const schemaMigration = await readFile(new URL("../db/migrations/001_initial_schema.mjs", import.meta.url), "utf8");
  assert.match(schemaMigration, /transfer_attempts INT NOT NULL DEFAULT 0/);
  assert.match(service, /lp\.transfer_attempts/);
  assert.match(service, /SET transfer_attempts=\?/);
  assert.doesNotMatch(service, /SET attempts=\? WHERE delivery_id/);
});

test("successful transfer recalculates capabilities before committing the resource closure", async () => {
  const source = await readFile(new URL("../server/resource-learning-service.mjs", import.meta.url), "utf8");
  const transferStart = source.indexOf("async function submitTransferTask");
  const recalcIndex = source.indexOf("await recalculateStudentCapabilities(client, student.id, { studentLearningRunId:", transferStart);
  const commitIndex = source.indexOf('await client.query("COMMIT")', recalcIndex);
  assert.ok(recalcIndex > transferStart);
  assert.ok(commitIndex > recalcIndex);
});

test("resource evidence uses the mapped capability instead of an arbitrary first node", async () => {
  const source = await readFile(new URL("../server/resource-learning-service.mjs", import.meta.url), "utf8");
  const capabilitySource = await readFile(new URL("../server/capability-score-service.mjs", import.meta.url), "utf8");
  assert.match(source, /capabilityForResourceLevel\(data\.diagnostic_level\)/);
  assert.match(source, /WHERE capability_code=\? LIMIT 1/);
  assert.doesNotMatch(source, /FROM capability_nodes LIMIT 1/);
  assert.match(capabilitySource, /FROM resource_capability_evidence/);
});

