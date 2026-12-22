import assert from "node:assert/strict";
import test from "node:test";
import { databaseStartupPolicy } from "../server/runtime-policy.mjs";

test("database degradation is disabled unless explicitly enabled", () => {
  assert.deepEqual(databaseStartupPolicy({ NODE_ENV: "production" }), {
    allowDegradedStart: false,
    missingDatabaseHealthStatus: 503,
  });
});

test("preview may explicitly opt into a degraded startup", () => {
  assert.deepEqual(databaseStartupPolicy({ ALLOW_DB_DEGRADED_START: "true" }), {
    allowDegradedStart: true,
    missingDatabaseHealthStatus: 200,
  });
});
