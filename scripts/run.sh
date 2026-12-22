#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_DIR"

EXPOSE_PORT=$(awk -F '[ =]+' '/^expose_port/ {gsub(/[^0-9]/, "", $2); print $2; exit}' .preview 2>/dev/null || echo 5000)

if command -v fuser >/dev/null 2>&1; then
  fuser -k "${EXPOSE_PORT}/tcp" 2>/dev/null || true
else
  for pid in $(ss -tlnp 2>/dev/null | grep ":${EXPOSE_PORT} " | grep -oP 'pid=\K[0-9]+' | sort -u); do
    kill "$pid" 2>/dev/null || true
  done
fi
sleep 1

export PORT="$EXPOSE_PORT"
export API_PORT="$EXPOSE_PORT"
export DATABASE_URL="${DATABASE_URL:-${PGDATABASE_URL:-}}"
export ALLOW_DB_DEGRADED_START="${ALLOW_DB_DEGRADED_START:-true}"
export ADMIN_REMOTE_ACCESS="${ADMIN_REMOTE_ACCESS:-true}"
# 不内置默认口令：本地可在 .env.local 配置 ADMIN_PASSWORD；未配置时首次创建 admin 将随机生成并打印到日志
export ADMIN_PASSWORD="${ADMIN_PASSWORD:-}"

exec node --env-file-if-exists=.env.local server/index.mjs
