export function databaseStartupPolicy(environment = process.env) {
  const allowDegradedStart = String(environment.ALLOW_DB_DEGRADED_START || "").toLowerCase() === "true";
  return {
    allowDegradedStart,
    missingDatabaseHealthStatus: allowDegradedStart ? 200 : 503,
  };
}

export function adminRemoteAccessPolicy(environment = process.env) {
  const enabled = String(environment.ADMIN_REMOTE_ACCESS || "").toLowerCase() === "true";
  const password = String(environment.ADMIN_PASSWORD || "");
  return {
    enabled,
    configured: !enabled || password.length >= 12,
    reason: enabled && password.length < 12 ? "开启远程管理员访问时，ADMIN_PASSWORD 至少需要 12 个字符" : "",
  };
}
