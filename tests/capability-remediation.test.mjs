import assert from "node:assert/strict";
import test from "node:test";

import { recalculateWithIntervention } from "../server/capability-score-service.mjs";

test("approved remedial evidence can improve but never reduce a capability score", () => {
  assert.equal(recalculateWithIntervention(52, null), 52);
  assert.equal(recalculateWithIntervention(70, 60), 70);
  assert.equal(recalculateWithIntervention(40, 95), 84);
  assert.equal(recalculateWithIntervention(0, 100), 80);
});

test("remedial capability scores remain in the 0-100 range", () => {
  assert.equal(recalculateWithIntervention(-20, 120), 80);
  assert.equal(recalculateWithIntervention(120, 100), 100);
});
