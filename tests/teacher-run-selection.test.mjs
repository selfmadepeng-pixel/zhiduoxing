import test from "node:test";
import assert from "node:assert/strict";
import { createTeachingRunWorkspace } from "../server/teaching-run-workspace.mjs";
import { createWorkOrderWorkspace } from "../server/work-order-workspace.mjs";

function harness(result = []) {
  const calls = [];
  const pool = { async execute(sql, params) { calls.push({ sql, params }); return [result]; } };
  return { calls, workspace: createTeachingRunWorkspace(pool) };
}

test("implicit current run always scopes to the selected teacher class or first managed class", async () => {
  for (const teacher of [{ id: 7, class_name: "B", managed_classes: ["A", "B"] }, { id: 7, managed_classes: ["B", "A"] }, { id: 7, managedClasses: ["B"] }]) {
    const { calls, workspace } = harness();
    assert.equal(await workspace.getCurrentTeacherRun(teacher), null);
    assert.deepEqual(calls[0].params, [7, "B"]);
    assert.match(calls[0].sql, /WHERE tc\.name=\? AND tr\.status IN/);
  }
});

test("missing class fails before any potentially global query", async () => {
  const { calls, workspace } = harness();
  await assert.rejects(workspace.getCurrentTeacherRun({ id: 7 }), error => error.status === 403);
  assert.equal(calls.length, 0);
});

test("explicit selected run is scoped by class and active teacher membership, allowing archived history", async () => {
  const { calls, workspace } = harness([{ id: 81, status: "archived" }]);
  const run = await workspace.getCurrentTeacherRun({ id: 7, class_name: "B", selectedTeachingRunId: "81" });
  assert.equal(run.status, "archived");
  assert.deepEqual(calls[0].params, [7, "B", 81]);
  assert.match(calls[0].sql, /WHERE tc\.name=\? AND tr\.id=\?/);
  assert.match(calls[0].sql, /cm\.user_id=\? AND cm\.member_role='teacher' AND cm\.left_at IS NULL/);
  assert.doesNotMatch(calls[0].sql, /tr\.status IN/);
});

test("explicit inaccessible or missing run fails without falling back to current run", async () => {
  const { calls, workspace } = harness();
  await assert.rejects(workspace.getCurrentTeacherRun({ id: 7, class_name: "B", selectedTeachingRunId: 99 }), error => error.status === 404);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].params, [7, "B", 99]);
});

test("explicit malformed run IDs fail before querying", async () => {
  for (const selectedTeachingRunId of ["", "abc", 0, -1, 1.5, true, "1 OR 1=1", "9007199254740993"]) {
    const { calls, workspace } = harness();
    await assert.rejects(workspace.getCurrentTeacherRun({ id: 7, class_name: "B", selectedTeachingRunId }), error => error.status === 400);
    assert.equal(calls.length, 0);
  }
});

test("teacher work-order forwards class and propagates selected-run access errors", async () => {
  let received;
  const runs = { async getCurrentTeacherRun(teacher, options) { received = { teacher, options }; throw Object.assign(new Error("unavailable"), { status: 404 }); } };
  const pool = { async execute() { assert.fail("Must not fall back to active work order"); } };
  const teacher = { id: 7, class_name: "B", selectedTeachingRunId: 99 };
  await assert.rejects(createWorkOrderWorkspace(pool, runs).getTeacherWorkOrder(teacher), error => error.status === 404);
  assert.deepEqual(received, { teacher, options: { className: "B" } });
});

test("configured teaching workspace never falls back to global work order for missing run or snapshot", async () => {
  for (const [run, status] of [[null, 404], [{ id: 81, content_snapshot: {} }, 409]]) {
    const runs = { async getCurrentTeacherRun() { return run; } };
    const pool = { async execute() { assert.fail("Must not query the global active work order"); } };
    await assert.rejects(createWorkOrderWorkspace(pool, runs).getTeacherWorkOrder({ id: 7, class_name: "B" }), error => error.status === status);
  }
});
