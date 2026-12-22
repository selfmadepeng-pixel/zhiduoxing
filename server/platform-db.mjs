/**
 * 平台托管 PostgreSQL 连接串自动发现。
 *
 * 当环境变量中未显式提供 DATABASE_URL / PGDATABASE_URL 时，
 * 通过 Coze 平台集成 API（workload 身份）获取当前项目绑定的数据库连接串。
 * 这样在预览（run.sh）与部署（deploy_run.sh）环境中都能自动连上托管 PG，
 * 无需在 .env.local 中硬编码连接串。
 */

const ENSURE_ENDPOINT = "https://integration.coze.cn/api/v1/integration/database/ensure";
const TOKEN_ENDPOINT = "https://api.coze.cn/.well-known/token";

function parseProjectId() {
  const fromEnv = (process.env.COZE_PROJECT_ID || "").trim();
  if (/^\d+$/.test(fromEnv)) return fromEnv;
  return null;
}

/**
 * 解析访问令牌，按优先级：
 * 1. COZE_WORKLOAD_API_TOKEN（平台注入的工作负载访问令牌，直接可用）
 * 2. client_id/client_secret 通过 workload identity OAuth 换取的 JWT
 * 3. COZE_WORKLOAD_IDENTITY_API_KEY 作为 Bearer 回退
 */
async function resolveAccessToken() {
  const direct = (process.env.COZE_WORKLOAD_API_TOKEN || "").trim();
  if (direct) return direct;

  const apiKey = (process.env.COZE_WORKLOAD_IDENTITY_API_KEY || "").trim();
  const clientId = (process.env.COZE_WORKLOAD_IDENTITY_CLIENT_ID || "").trim();
  const clientSecret = (process.env.COZE_WORKLOAD_IDENTITY_CLIENT_SECRET || "").trim();

  if (clientId && clientSecret) {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "client_credentials",
    });
    const resp = await fetch(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(15000),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data?.access_token) return String(data.access_token);
    }
  }

  if (apiKey) return apiKey;
  return null;
}

/**
 * 从平台集成 API 获取数据库连接串。
 * 失败时返回 null（由调用方决定降级还是抛错）。
 */
export async function fetchPlatformDatabaseUrl() {
  const projectId = parseProjectId();
  if (!projectId) return null;

  let token;
  try {
    token = await resolveAccessToken();
  } catch {
    token = null;
  }
  if (!token) return null;

  const projectEnv = String(process.env.COZE_PROJECT_ENV || "DEV").trim().toUpperCase() === "PROD" ? "PROD" : "DEV";

  try {
    const resp = await fetch(ENSURE_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-Coze-Runtime-Platform": "local",
        "X-Coze-Project-Env": projectEnv,
        "X-Coze-Project-Id": projectId,
      },
      // project_id 是超大整数（超过 Number.MAX_SAFE_INTEGER），
      // 必须拼接原始数字字面量，避免 JSON.stringify(Number()) 精度丢失导致与 header 不匹配。
      body: `{"project_id":${projectId}}`,
      signal: AbortSignal.timeout(20000),
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const url = String(data?.database_url || "").trim();
    if (url && /^postgres(ql)?:\/\//.test(url)) return url;
    return null;
  } catch {
    return null;
  }
}

/**
 * 解析当前进程应使用的数据库连接串：
 * 1. 已显式设置的 DATABASE_URL / PGDATABASE_URL
 * 2. 平台集成 API 自动获取
 * 获取成功后会回写 process.env 以便其他模块复用。
 */
export async function resolveDatabaseUrl() {
  const existing = (process.env.DATABASE_URL || process.env.PGDATABASE_URL || "").trim();
  if (existing) return existing;

  const platformUrl = await fetchPlatformDatabaseUrl();
  if (platformUrl) {
    process.env.DATABASE_URL = platformUrl;
    process.env.PGDATABASE_URL = platformUrl;
    return platformUrl;
  }
  return null;
}
