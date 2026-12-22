import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const serverSource = await readFile(new URL("../server/index.mjs", import.meta.url), "utf8");
const previewScript = await readFile(new URL("../scripts/run.sh", import.meta.url), "utf8");
const deployScript = await readFile(new URL("../.cozeproj/scripts/deploy_run.sh", import.meta.url), "utf8");

test("development, production, preview, and Coze deploy use the unified Next server", () => {
  assert.equal(packageJson.scripts.dev, "node --env-file-if-exists=.env.local server/index.mjs --dev");
  assert.equal(packageJson.scripts.start, "node --env-file-if-exists=.env.local server/index.mjs");
  assert.doesNotMatch(JSON.stringify(packageJson.scripts), /vinext|server\/coze|server\/dev/);
  assert.match(serverSource, /const developmentMode = process\.argv\.includes\("--dev"\)/);
  assert.match(serverSource, /next\(\{ dev: developmentMode,/);
  assert.match(previewScript, /exec node --env-file-if-exists=\.env\.local server\/index\.mjs/);
  assert.match(deployScript, /exec node server\/index\.mjs/);
});
