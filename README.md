# 智多星伴学

工程案例驱动的教学能力闭环系统：串联课前唤醒、课中研判、AI 质询、成果交付、教师干预。核心业务为 **04 工程索赔工单**（轮次驱动）与 **招投标三工单**（01 投标决策 / 02 不平衡报价 / 03 商务标编制，各自独立、内部按课前/课中/课后分步）。教师端覆盖案例/题库/资源/诊断/轮次/账号管理、学情与工单审核；学生端提供任务工单、AI 伴学、诊断与成长画像。

## 技术栈与架构

- Next.js 16（App Router，custom server）+ React 19 + TypeScript + Tailwind CSS 4
- `server/index.mjs` 单进程同时服务 `/api/*` 与页面（默认端口 5000）
- PostgreSQL（`pg` 驱动，自研 MySQL→PG SQL 转换层）+ 版本化迁移（`db/migrations/`）
- AI 通过 coze-coding-dev-sdk 接入，SSE 流式输出

## 本地运行

要求 Node.js `>=22.13.0`，包管理器使用 **pnpm**，并提供 PostgreSQL 连接串。

```bash
pnpm install
pnpm exec next build   # 前端构建产物（run.sh 不含 build，改前端后必须重新构建）
bash scripts/run.sh    # 启动统一服务（默认 5000）
```

常用命令：

- `pnpm run dev`：开发模式启动统一服务。
- `pnpm run build` / `pnpm start`：生产构建 / 启动。
- `pnpm test`：构建并执行 `tests/*.test.mjs` 自动化测试。
- `pnpm run lint` / `pnpm run ts-check`：静态检查。
- `pnpm run db:seed`：写入演示数据（仅体验环境）。

## 环境变量与安全

复制 `.env.example` 为 `.env.local`（已 gitignore），至少配置：

- `DATABASE_URL` 或 `PGDATABASE_URL`：PostgreSQL 连接串。
- `ADMIN_PASSWORD`：管理员初始密码（**不内置默认口令**）。未配置时启动会生成随机强口令并打印到启动日志，仅在首次创建 admin 时生效，请登录后立即修改；已有 admin 账号不会被重置密码。
- `DEMO_MODE` / `SEED_DEMO_DATA`：体验环境开启；正式环境务必关闭，避免写入演示账号与种子数据。
- `AI_PROVIDER` 及对应模型配置：按所选大模型服务填写。

改密后其他会话自动失效；正式环境请同时保持 `ALLOW_DB_DEGRADED_START=false`。

## PostgreSQL Schema 与迁移

数据库结构只有一个来源：`db/migrations/`（基线 `001_initial_schema.mjs`，注册表 `index.mjs`，执行器 `db/migrate.mjs`）。服务连接后先执行未应用的迁移，再启动业务。业务模块不得在运行时执行 DDL；已应用迁移带名称与校验和，不应回改，结构调整请新增递增版本文件并注册。

## 部署与文档

- 部署启动脚本：`.cozeproj/scripts/deploy_run.sh`；健康检查：`/api/health`。
- 交付与二次开发文档：`docs/00~05`（使用说明 / 项目说明 / 部署手册 / 业务逻辑 / 修改提示词 / 教师操作手册）。
- 工程规范与架构铁律：`AGENTS.md`（改动前必读）。
