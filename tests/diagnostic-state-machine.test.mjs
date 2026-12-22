import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  DIAGNOSTIC_ASSIGNMENT_STATES,
  nextDiagnosticStatus,
} from "../server/diagnostic-workspace.mjs";

test("diagnostic assignment states include the persisted in-progress state", () => {
  assert.deepEqual(DIAGNOSTIC_ASSIGNMENT_STATES, ["assigned", "in_progress", "completed"]);
});

test("diagnostic state transitions are explicit and terminal after completion", () => {
  assert.equal(nextDiagnosticStatus("assigned", "start"), "in_progress");
  assert.equal(nextDiagnosticStatus("in_progress", "start"), "in_progress");
  assert.equal(nextDiagnosticStatus("assigned", "submit"), "completed");
  assert.equal(nextDiagnosticStatus("in_progress", "submit"), "completed");
  assert.equal(nextDiagnosticStatus("completed", "start"), null);
  assert.equal(nextDiagnosticStatus("completed", "submit"), null);
  assert.equal(nextDiagnosticStatus("unknown", "submit"), null);
});

test("diagnostic persistence uses the composite key and guards concurrent submit", async () => {
  const source = await readFile(new URL("../server/diagnostic-workspace.mjs", import.meta.url), "utf8");
  const schemaMigration = await readFile(new URL("../db/migrations/001_initial_schema.mjs", import.meta.url), "utf8");
  assert.match(schemaMigration, /status ENUM\('assigned','in_progress','completed'\)/);
  assert.match(source, /started_at=COALESCE\(started_at,NOW\(\)\).*paper_id=\?.*student_id=\?.*status='assigned'/);
  assert.match(source, /status IN \('assigned','in_progress'\)/);
  assert.match(source, /if \(!transition\.affectedRows\)/);
  assert.doesNotMatch(source, /WHERE id=\?[^\n]*assignment\.id/);
});
