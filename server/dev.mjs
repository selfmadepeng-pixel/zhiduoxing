import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const children = [];

function run(args, env = process.env) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    env,
    stdio: "inherit",
    windowsHide: true,
  });
  children.push(child);
  return child;
}

const apiPort = String(process.env.API_PORT || 3100);
const api = run(["--env-file=.env.local", "server/index.mjs"], {
  ...process.env,
  PORT: apiPort,
  API_PORT: apiPort,
});
const web = run(["node_modules/vinext/dist/cli.js", "dev"]);

function shutdown(code = 0) {
  for (const child of children) {
    if (!child.killed) child.kill("SIGTERM");
  }
  process.exit(code);
}

api.on("exit", (code) => { if (code && code !== 0) shutdown(code); });
web.on("exit", (code) => { if (code && code !== 0) shutdown(code); });
process.on("SIGINT", () => shutdown());
process.on("SIGTERM", () => shutdown());
