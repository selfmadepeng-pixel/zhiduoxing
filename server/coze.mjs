import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicPort = Number(process.env.PORT || 3000);
const apiPort = Number(process.env.API_PORT || 3100);
const webPort = Number(process.env.WEB_INTERNAL_PORT || 3101);

if (![publicPort, apiPort, webPort].every(Number.isInteger) || new Set([publicPort, apiPort, webPort]).size !== 3) {
  throw new Error("PORT、API_PORT 和 WEB_INTERNAL_PORT 必须是三个不同的整数端口");
}

const children = [];
let shuttingDown = false;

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

const api = run(["server/index.mjs"], {
  ...process.env,
  API_PORT: String(apiPort),
});
const web = run(
  ["node_modules/vinext/dist/cli.js", "start", "--hostname", "127.0.0.1", "--port", String(webPort)],
  { ...process.env, PORT: String(webPort) },
);

function waitForService(port, path, maxAttempts = 60) {
  return new Promise((resolve) => {
    let attempts = 0;
    const check = () => {
      attempts += 1;
      const req = http.get({ hostname: "127.0.0.1", port, path, timeout: 1000 }, (res) => {
        res.resume();
        res.on("end", () => resolve(true));
      });
      req.on("error", () => {
        if (attempts < maxAttempts) setTimeout(check, 500);
        else resolve(false);
      });
      req.on("timeout", () => {
        req.destroy();
        if (attempts < maxAttempts) setTimeout(check, 500);
        else resolve(false);
      });
    };
    check();
  });
}

const gateway = http.createServer((req, res) => {
  const targetPort = (req.url || "/").startsWith("/api") ? apiPort : webPort;
  const upstream = http.request({
    hostname: "127.0.0.1",
    port: targetPort,
    path: req.url,
    method: req.method,
    headers: {
      ...req.headers,
      "x-forwarded-host": req.headers.host || "",
      "x-forwarded-proto": req.headers["x-forwarded-proto"] || "http",
    },
  }, upstreamResponse => {
    res.writeHead(upstreamResponse.statusCode || 502, upstreamResponse.headers);
    upstreamResponse.pipe(res);
  });
  upstream.on("error", error => {
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
    }
    res.end(JSON.stringify({ message: "服务正在启动，请稍后刷新", detail: error.code || "UPSTREAM_UNAVAILABLE" }));
  });
  req.pipe(upstream);
});

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  gateway.close(() => process.exit(code));
  for (const child of children) {
    if (!child.killed) child.kill("SIGTERM");
  }
  setTimeout(() => process.exit(code), 4000).unref();
}

for (const child of [api, web]) {
  child.on("exit", code => {
    if (!shuttingDown && code !== 0) shutdown(code || 1);
  });
}

gateway.listen(publicPort, "0.0.0.0", async () => {
  console.log(`智多星伴学 Coze 网关已启动：http://0.0.0.0:${publicPort}`);
  console.log(`内部服务：Web ${webPort} / API ${apiPort}`);
  console.log("等待内部服务就绪...");
  const [apiReady, webReady] = await Promise.all([
    waitForService(apiPort, "/api/health"),
    waitForService(webPort, "/"),
  ]);
  if (apiReady && webReady) {
    console.log("所有内部服务已就绪");
  } else {
    console.error(`服务就绪状态：API=${apiReady} Web=${webReady}`);
  }
});

process.on("SIGINT", () => shutdown());
process.on("SIGTERM", () => shutdown());
