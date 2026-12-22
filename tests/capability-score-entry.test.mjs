import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const triggers = [
  "diagnostic-workspace.mjs",
  "work-order-workspace.mjs",
  "wrong-question-workspace.mjs",
];

test("all cross-module capability recalculation triggers use the service entry", async () => {
  for (const file of triggers) {
    const source = await readFile(new URL(`../server/${file}`, import.meta.url), "utf8");
    assert.match(source, /from "\.\/capability-score-service\.mjs"/);
    assert.doesNotMatch(source, /recalcStudentCapabilityScores/);
    assert.match(source, /recalculateStudentCapabilities\(/);
  }
});

test("the service exposes one named capability recalculation operation", async () => {
  const service = await import("../server/capability-score-service.mjs");
  assert.equal(typeof service.recalculateStudentCapabilities, "function");
  assert.equal("recalcStudentCapabilityScores" in service, false);
});

test("invalid remedial evidence never lowers a capability score", async () => {
  const { recalculateWithIntervention } = await import("../server/capability-score-service.mjs");
  assert.equal(recalculateWithIntervention(70, 60), 70);
});
