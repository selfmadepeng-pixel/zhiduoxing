import test from "node:test";
import assert from "node:assert/strict";

import { adminRemoteAccessPolicy } from "../server/runtime-policy.mjs";

test("remote administrator access stays disabled unless explicitly enabled", () => {
  assert.deepEqual(adminRemoteAccessPolicy({}), { enabled: false, configured: true, reason: "" });
});

test("remote administrator access requires a strong configured password", () => {
  const missing = adminRemoteAccessPolicy({ ADMIN_REMOTE_ACCESS: "true" });
  assert.equal(missing.enabled, true);
  assert.equal(missing.configured, false);
  assert.match(missing.reason, /至少需要 12 个字符/);

  const configured = adminRemoteAccessPolicy({ ADMIN_REMOTE_ACCESS: "TRUE", ADMIN_PASSWORD: "change-me-1234" });
  assert.deepEqual(configured, { enabled: true, configured: true, reason: "" });
});
