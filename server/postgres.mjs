import pg from "pg";

const { Pool } = pg;

const conflictTargets = new Map([
  ["business_cases", ["case_code"]],
  ["capability_nodes", ["capability_code"]],
  ["case_evidence", ["case_id", "evidence_code"]],
  ["case_recommendations", ["case_id", "teacher_id", "target_level"]],
  ["diagnostic_papers", ["paper_code"]],
  ["diagnostic_questions", ["question_code"]],
  ["learning_progress", ["user_id", "unit_code"]],
  ["resource_packages", ["package_code"]],
  ["resource_learning_materials", ["package_id"]],
  ["resource_learning_progress", ["delivery_id"]],
  ["student_case_selections", ["student_id"]],
  ["student_wrong_questions", ["student_id", "source_type", "source_key"]],
  ["teaching_work_orders", ["work_order_code"]],
  ["work_order_reviews", ["submission_id"]],
]);

const serialTables = new Set([
  "business_cases",
  "capability_interventions",
  "capability_intervention_submissions",
  "case_assignments",
  "case_evidence",
  "case_recommendations",
  "diagnostic_papers",
  "diagnostic_questions",
  "learning_alerts",
  "learning_progress",
  "resource_deliveries",
  "resource_packages",
  "student_badges",
  "student_work_order_submissions",
  "student_wrong_questions",
  "teacher_audit_logs",
  "teaching_work_orders",
  "tutor_conversation_messages",
  "tutor_conversations",
  "users",
  "work_order_reviews",
]);

function tableFromInsert(sql) {
  return sql.match(/^\s*INSERT(?:\s+IGNORE)?\s+INTO\s+[`"]?([a-zA-Z0-9_]+)[`"]?/i)?.[1]?.toLowerCase();
}

function convertPlaceholders(sql) {
  let index = 0;
  let quote = null;
  let result = "";
  for (let cursor = 0; cursor < sql.length; cursor += 1) {
    const character = sql[cursor];
    if (quote) {
      result += character;
      if (character === quote) {
        if (sql[cursor + 1] === quote) {
          result += sql[cursor + 1];
          cursor += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      result += character;
    } else if (character === "?") {
      index += 1;
      result += `$${index}`;
    } else {
      result += character;
    }
  }
  return result;
}

function normalizeDdl(sql) {
  const table = sql.match(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+[`"]?([a-zA-Z0-9_]+)[`"]?/i)?.[1];
  const postStatements = [];
  const lines = sql.split(/\r?\n/).filter((line) => {
    const match = line.trim().match(/^(?:INDEX|KEY)\s+[`"]?([a-zA-Z0-9_]+)[`"]?\s*\(([^)]+)\)\s*,?$/i);
    if (!match || !table) return true;
    postStatements.push(`CREATE INDEX IF NOT EXISTS "${match[1]}" ON "${table}" (${match[2].replaceAll("`", '"')})`);
    return false;
  });

  let text = lines.join("\n")
    .replace(/ENGINE\s*=\s*InnoDB\s+DEFAULT\s+CHARSET\s*=\s*utf8mb4/gi, "")
    .replace(/BIGINT\s+UNSIGNED\s+PRIMARY\s+KEY\s+AUTO_INCREMENT/gi, "BIGSERIAL PRIMARY KEY")
    .replace(/\bBIGINT\s+UNSIGNED\b/gi, "BIGINT")
    .replace(/\b(?:TINYINT|SMALLINT|INT|INTEGER)\s+UNSIGNED\b/gi, "INTEGER")
    .replace(/\bTINYINT\s*\(\s*1\s*\)/gi, "SMALLINT")
    .replace(/\bDATETIME\b/gi, "TIMESTAMPTZ")
    .replace(/\bJSON\b/gi, "JSONB")
    .replace(/\bENUM\s*\((?:'[^']*'\s*,?\s*)+\)/gi, "VARCHAR(40)")
    .replace(/\s+ON\s+UPDATE\s+CURRENT_TIMESTAMP/gi, "")
    .replace(/UNIQUE\s+KEY\s+[`"]?([a-zA-Z0-9_]+)[`"]?\s*\(([^)]+)\)/gi, 'CONSTRAINT "$1" UNIQUE ($2)')
    .replace(/`/g, '"')
    .replace(/,\s*\)/g, "\n  )")
    .trim();
  return { text, postStatements };
}

function normalizeInformationSchema(sql) {
  if (!/INFORMATION_SCHEMA\.COLUMNS/i.test(sql)) return sql;
  return sql
    .replace(/SELECT\s+COLUMN_NAME/i, 'SELECT column_name AS "COLUMN_NAME"')
    .replace(/INFORMATION_SCHEMA\.COLUMNS/gi, "information_schema.columns")
    .replace(/TABLE_SCHEMA\s*=\s*DATABASE\(\)/gi, "table_schema = current_schema()")
    .replace(/TABLE_NAME/gi, "table_name");
}

function normalizeFunctions(sql) {
  return sql
    .replace(/JSON_LENGTH\s*\(([^)]+)\)/gi, "jsonb_array_length($1)")
    .replace(/DATE_SUB\s*\(\s*NOW\(\)\s*,\s*INTERVAL\s+\?\s+MINUTE\s*\)/gi, "(CURRENT_TIMESTAMP - (? * INTERVAL '1 minute'))")
    .replace(/DATE_SUB\s*\(\s*NOW\(\)\s*,\s*INTERVAL\s+(\d+)\s+DAY\s*\)/gi, "(CURRENT_TIMESTAMP - INTERVAL '$1 day')")
    .replace(/TIMESTAMPDIFF\s*\(\s*MINUTE\s*,\s*([^,]+)\s*,\s*NOW\(\)\s*\)/gi, "FLOOR(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - $1)) / 60)");
}

function qualifyConflictReferences(updateSql, table) {
  const assignedColumns = [...updateSql.matchAll(/(?:^|,)\s*([a-zA-Z0-9_]+)\s*=/g)].map((match) => match[1]);
  let qualified = updateSql;
  for (const column of assignedColumns) {
    const expression = new RegExp(`(?<![.a-zA-Z0-9_])${column}(?=\\s*(?:\\+|-|\\*|\\/|,|\\)))`, "g");
    qualified = qualified.replace(expression, `${table}.${column}`);
  }
  return qualified;
}

function normalizeInsert(sql) {
  const table = tableFromInsert(sql);
  if (!table) return sql;
  let text = sql;
  const ignore = /^\s*INSERT\s+IGNORE\s+INTO/i.test(text);
  text = text.replace(/^\s*INSERT\s+IGNORE\s+INTO/i, "INSERT INTO");

  if (/ON\s+DUPLICATE\s+KEY\s+UPDATE/i.test(text)) {
    const target = conflictTargets.get(table);
    if (!target) throw new Error(`缺少 ${table} 的 PostgreSQL 冲突键映射`);
    const [insertSql, updateSql] = text.split(/ON\s+DUPLICATE\s+KEY\s+UPDATE/i);
    const excludedUpdate = qualifyConflictReferences(
      updateSql.replace(/VALUES\s*\(\s*([a-zA-Z0-9_]+)\s*\)/gi, "EXCLUDED.$1"),
      table,
    );
    text = `${insertSql}ON CONFLICT (${target.join(", ")}) DO UPDATE SET ${excludedUpdate}`;
  } else if (ignore) {
    text = `${text.trim().replace(/;$/, "")} ON CONFLICT DO NOTHING`;
  }

  if (serialTables.has(table) && !/\bRETURNING\b/i.test(text)) {
    text = `${text.trim().replace(/;$/, "")} RETURNING id`;
  }
  return text;
}

export function normalizePostgresSql(sourceSql) {
  let sql = String(sourceSql).trim();
  let postStatements = [];
  if (/^CREATE\s+TABLE/i.test(sql)) {
    const normalized = normalizeDdl(sql);
    sql = normalized.text;
    postStatements = normalized.postStatements;
  } else {
    sql = sql
      .replace(/`/g, '"')
      .replace(/\s+AFTER\s+"?[a-zA-Z0-9_]+"?/gi, "");
  }
  sql = sql
    .replace(/BIGINT\s+UNSIGNED\s+PRIMARY\s+KEY\s+AUTO_INCREMENT/gi, "BIGSERIAL PRIMARY KEY")
    .replace(/\bBIGINT\s+UNSIGNED\b/gi, "BIGINT")
    .replace(/\b(?:TINYINT|SMALLINT|INT|INTEGER)\s+UNSIGNED\b/gi, "INTEGER")
    .replace(/\bTINYINT\s*\(\s*1\s*\)/gi, "SMALLINT")
    .replace(/\bDATETIME\b/gi, "TIMESTAMPTZ")
    .replace(/\bJSON\b/gi, "JSONB")
    .replace(/\bENUM\s*\((?:'[^']*'\s*,?\s*)+\)/gi, "VARCHAR(40)")
    .replace(/\s+ON\s+UPDATE\s+CURRENT_TIMESTAMP/gi, "");
  sql = normalizeInformationSchema(sql);
  sql = normalizeFunctions(sql);
  sql = normalizeInsert(sql);
  return { text: convertPlaceholders(sql), postStatements };
}

function isRowQuery(sql) {
  return /^\s*(?:SELECT|WITH|SHOW|EXPLAIN)\b/i.test(sql);
}

function wrapClient(client) {
  async function run(sql, params = []) {
    const normalized = normalizePostgresSql(sql);
    const execAll = async () => {
      const result = await client.query(normalized.text, params);
      for (const statement of normalized.postStatements) await client.query(statement);
      return result;
    };
    const result = await runWithConnRetry(execAll, { readonly: isRowQuery(sql) });
    if (isRowQuery(sql)) return [result.rows, result.fields];
    const insertId = result.rows?.[0]?.id;
    return [{
      insertId: insertId == null ? 0 : Number(insertId),
      affectedRows: result.rowCount ?? 0,
      changedRows: result.rowCount ?? 0,
    }, result.fields];
  }

  return {
    query: run,
    execute: run,
    beginTransaction: () => client.query("BEGIN"),
    commit: () => client.query("COMMIT"),
    rollback: () => client.query("ROLLBACK"),
    release: () => client.release?.(),
  };
}

function postgresSsl() {
  const mode = String(process.env.PGSSL_MODE || "").toLowerCase();
  if (!mode) return undefined;
  if (["disable", "disabled", "false", "0"].includes(mode)) return false;
  const ca = process.env.PGSSL_CA_BASE64
    ? Buffer.from(process.env.PGSSL_CA_BASE64, "base64").toString("utf8")
    : process.env.PGSSL_CA;
  return {
    rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED !== "false",
    ...(ca ? { ca } : {}),
  };
}

const RETRYABLE_CONN_CODES = new Set(["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "ENETUNREACH", "EPIPE", "EHOSTUNREACH"]);

function isRetryableConnectionError(error) {
  if (!error) return false;
  if (RETRYABLE_CONN_CODES.has(error.code)) return true;
  const inner = Array.isArray(error.errors) ? error.errors : [];
  return inner.some(item => RETRYABLE_CONN_CODES.has(item?.code));
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// serverless/FaaS 场景下实例空闲后网络映射可能失效，新建连接会间歇性 ETIMEDOUT。
// 对「只读查询」做有限重试（连接阶段失败时查询必然未执行，重试安全）；
// 写查询不重试，避免连接在写入后断开导致的重复写入。
async function runWithConnRetry(queryFn, { readonly, attempts = 2 } = {}) {
  let lastError = null;
  const maxTries = readonly ? attempts + 1 : 1;
  for (let i = 0; i < maxTries; i++) {
    try {
      return await queryFn();
    } catch (error) {
      lastError = error;
      if (!readonly || !isRetryableConnectionError(error) || i === maxTries - 1) throw error;
      await sleep(300 * (i + 1));
    }
  }
  throw lastError;
}

export function createPostgresPool(options = {}) {
  const connectionString = options.connectionString || process.env.DATABASE_URL || process.env.PGDATABASE_URL;
  if (!connectionString) {
    throw new Error("缺少 DATABASE_URL，请配置 PostgreSQL 连接字符串后再启动服务");
  }
  const rawPool = new Pool({
    connectionString,
    max: Number(options.max || process.env.PG_POOL_MAX || 20),
    idleTimeoutMillis: Number(process.env.PG_IDLE_TIMEOUT_MS || 30000),
    connectionTimeoutMillis: Number(process.env.PG_CONNECT_TIMEOUT_MS || 10000),
    keepAlive: true,
    keepAliveInitialDelayMillis: Number(process.env.PG_KEEPALIVE_DELAY_MS || 10000),
    application_name: "zhiduoxing-companion",
    ...(postgresSsl() === undefined ? {} : { ssl: postgresSsl() }),
  });
  const pool = wrapClient(rawPool);
  return {
    ...pool,
    async getConnection() {
      // 建连失败重试对事务型调用同样安全（此时业务语句尚未开始执行）
      const client = await runWithConnRetry(() => rawPool.connect(), { readonly: true });
      return wrapClient(client);
    },
    end: () => rawPool.end(),
  };
}
