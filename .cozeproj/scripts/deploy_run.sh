#!/bin/bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$PROJECT_DIR"

export PORT="${DEPLOY_RUN_PORT:-5000}"
export API_PORT="$PORT"

export DATABASE_URL="${DATABASE_URL:-${PGDATABASE_URL:-}}"
export ALLOW_DB_DEGRADED_START="${ALLOW_DB_DEGRADED_START:-false}"
export AI_PROVIDER="${AI_PROVIDER:-sdk}"
export DEMO_MODE="${DEMO_MODE:-true}"
export SEED_DEMO_DATA="${SEED_DEMO_DATA:-true}"
export ADMIN_REMOTE_ACCESS="${ADMIN_REMOTE_ACCESS:-true}"
# 生产必须显式配置 ADMIN_PASSWORD；未配置时首次创建 admin 将随机生成并打印到部署日志（不内置弱口令）
export ADMIN_PASSWORD="${ADMIN_PASSWORD:-}"

echo "Starting unified server on port ${PORT} for deploy..."
exec node server/index.mjs
