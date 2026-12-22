import assert from "node:assert/strict";
import test from "node:test";
import { deriveClosureStatus } from "../server/session-context.mjs";
import { readFile } from "node:fs/promises";

test("reviewed work order completes even when optional resources remain", () => {
  const closure = deriveClosureStatus({ submissionStatus: "reviewed", requiredTotal: 3, requiredCompleted: 1 });
  assert.equal(closure.status, "completed");
  assert.equal(closure.isComplete, true);
  assert.equal(closure.requiredResources.pending, 2);
});

test("historical interventions are informational and no longer block completion", () => {
  const closure = deriveClosureStatus({ submissionStatus: "reviewed", requiredTotal: 1, requiredCompleted: 1, submittedInterventions: 1 });
  assert.equal(closure.status, "completed");
  assert.equal(closure.label, "本轮已完成");
  assert.equal(closure.interventions.pending, 1);
});

test("final teacher review is the only completion gate", () => {
  const closure = deriveClosureStatus({ submissionStatus: "reviewed", requiredTotal: 2, requiredCompleted: 2 });
  assert.equal(closure.status, "completed");
  assert.equal(closure.isComplete, true);
});

test("postclass next action always returns to evaluation and profile", async () => {
  const sessionContext = await readFile(new URL("../server/session-context.mjs", import.meta.url), "utf8");
  assert.match(sessionContext, /nodeName: "查看本轮评价与成长画像"/);
  assert.doesNotMatch(sessionContext, /nodeName: "提交能力补救再次取证"|nodeName: "等待教师审核再次取证"|nodeName: "完成必修资源补强"/);
});

test("approved remedial evidence is recalculated before the transaction commits", async () => {
  const workspace = await readFile(new URL("../server/capability-workspace.mjs", import.meta.url), "utf8");
  const recalcIndex = workspace.indexOf("recalculateStudentCapabilities(connection, intervention.student_id, { studentLearningRunId:");
  const commitIndex = workspace.indexOf("await connection.commit();", recalcIndex);
  assert.ok(recalcIndex >= 0);
  assert.ok(commitIndex > recalcIndex);
  assert.match(workspace, /capabilityUpdated:\s*approved/);
});

test("only required resource deliveries participate in closure accounting", async () => {
  const sessionContext = await readFile(new URL("../server/session-context.mjs", import.meta.url), "utf8");
  const schemaMigration = await readFile(new URL("../db/migrations/001_initial_schema.mjs", import.meta.url), "utf8");
  const resourceWorkspace = await readFile(new URL("../server/resource-workspace.mjs", import.meta.url), "utf8");
  assert.match(sessionContext, /COALESCE\(is_required,\s*TRUE\)\s*=\s*TRUE/);
  assert.match(schemaMigration, /ADD COLUMN IF NOT EXISTS is_required BOOLEAN NOT NULL DEFAULT TRUE/);
  assert.match(resourceWorkspace, /required:\s*Boolean\(row\.is_required\)/);
});
