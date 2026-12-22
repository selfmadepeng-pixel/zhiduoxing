import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const serverFiles = ["session-context.mjs", "teacher-workspace.mjs", "work-order-workspace.mjs"];

test("work-order policy is owned by the domain layer and server modules never import app code", async () => {
  const policy = await import("../domain/work-order-policy.mjs");
  assert.equal(typeof policy.computeWorkOrderNode, "function");
  assert.equal(typeof policy.gradeWork, "function");
  for (const file of serverFiles) {
    const source = await readFile(new URL(`../server/${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /from ["']\.\.\/app\//, `${file} must not depend on the UI layer`);
    assert.match(source, /domain\/work-order-policy\.mjs/);
  }
});