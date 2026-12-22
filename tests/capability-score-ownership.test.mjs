import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const scoreService = await readFile(new URL("../server/capability-score-service.mjs", import.meta.url), "utf8");
const workspace = await readFile(new URL("../server/capability-workspace.mjs", import.meta.url), "utf8");

test("the capability score module owns calculation, persistence, and backfill", () => {
  assert.match(scoreService, /export async function recalculateStudentCapabilities\(pool, studentId, options = \{\}\)/);
  assert.match(scoreService, /export async function ensureStudentCapabilityScores\(pool, studentId, options = \{\}\)/);
  assert.match(scoreService, /export async function backfillMissingCapabilityScores\(pool/);
  assert.match(scoreService, /INSERT INTO capability_student_scores/);
  assert.doesNotMatch(scoreService, /export \{[^}]+\} from "\.\/capability-workspace\.mjs"/s);
});

test("the capability workspace composes profiles only from persisted scores", () => {
  assert.match(workspace, /from "\.\/capability-score-service\.mjs"/);
  assert.match(workspace, /ensureStudentCapabilityScores\(pool, student\.id, \{ studentLearningRunId:/);
  assert.match(workspace, /loadRawProfile\(pool, student, studentRun\)/);
  assert.doesNotMatch(workspace, /const baseCalculated\s*=|storedScore\s*!=\s*null\s*\?/);
  assert.doesNotMatch(workspace, /export async function recalculateStudentCapabilities/);
});
