# Coze Coding 部署操作手册

## 1. 导入前准备

准备以下内容：

- 本交付生成的 `zhiduoxing-coze-*.zip`。
- 一个 Coze Coding 项目空间。
- Coze 内置 PostgreSQL 或可从 Coze 访问的 PostgreSQL 连接串。
- 若要开放管理员端，准备独立的 12 位以上强密码。

不要把本地 `.env.local` 上传，也不要把密钥直接写进代码。

## 2. 导入 ZIP

在 Coze CLI 对话中上传 ZIP，并发送：

```text
使用 Coze CLI 导入这个本地项目压缩包：@zhiduoxing-coze-时间戳.zip。
导入完成后告诉我项目链接和初始化状态，并检查根目录中的 .coze、package.json、pnpm-lock.yaml、app、server、db、public、docs 是否完整。先阅读 docs/00-交付包使用说明.md 和 docs/02-Coze部署操作手册.md，不要重写项目架构。
```

Coze 官方目前支持本地 ZIP 工程导入，单包最大 500 MB。导入文档：<https://docs.coze.cn/coze-cli-import-existing-project>。

## 3. 开通数据库

在 Coze Coding 的集成服务中开通数据库。系统使用 PostgreSQL，启动时自动执行 `db/migrations/index.mjs` 注册的全部未应用迁移。

数据库连接支持：

- `DATABASE_URL`
- `PGDATABASE_URL`

`.cozeproj/scripts/deploy_run.sh` 会在只有 `PGDATABASE_URL` 时自动映射到 `DATABASE_URL`。

Coze 数据库说明：<https://docs.coze.cn/guides_integrate_database>。

## 4. 配置环境变量

在“集成服务 → 环境变量”配置开发环境；首次部署时再确认生产环境变量。生产和开发环境互相隔离。

### 必需配置

| 变量 | 推荐值 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` 或 `PGDATABASE_URL` | 平台提供 | PostgreSQL 完整连接串 |
| `DEMO_MODE` | 首次体验 `true`；正式 `false` | 控制演示提示和默认行为 |
| `SEED_DEMO_DATA` | 第一次体验 `true`；完成后改 `false` | 是否写入演示账号和业务数据 |
| `ALLOW_DB_DEGRADED_START` | `false` | 数据库失败时阻止带病启动 |
| `AI_PROVIDER` | `sdk` | Coze Coding 内使用平台 SDK |

### 管理员端

| 变量 | 推荐值 | 说明 |
| --- | --- | --- |
| `ADMIN_REMOTE_ACCESS` | 需要管理员公网使用时 `true` | 默认 `false` |
| `ADMIN_USERNAME` | 自定义 | 管理员登录名 |
| `ADMIN_PASSWORD` | 12 位以上强密码 | 开启远程访问时强制要求 |
| `ADMIN_SESSION_TTL_HOURS` | `8` | 管理会话有效时间 |

只有在 `ADMIN_REMOTE_ACCESS=true` 且设置强密码后，才访问 `/admin`。不要沿用演示或默认密码。

### AI 与语音

`AI_PROVIDER=sdk` 时，`COZE_` 前缀变量由平台管理，通常不要手工创建。Coze 官方规定自定义变量不能使用 `COZE_` 前缀。

如果使用已发布的 Coze 智能体：

```text
AI_PROVIDER=coze
COZE_API_TOKEN=你的服务端 Token
COZE_BOT_ID=智能体 ID
COZE_API_BASE=https://api.coze.cn
```

如果使用 OpenAI-compatible 服务：

```text
AI_PROVIDER=compatible
AI_API_KEY=服务端密钥
AI_BASE_URL=兼容接口地址
AI_MODEL=模型名称
```

环境变量说明：<https://docs.coze.cn/guides_environment_variables>。

## 5. 构建和运行

项目根目录 `.coze` 已配置：

- 开发构建：`bash scripts/build.sh`
- 开发运行：`bash scripts/run.sh`
- 部署构建：`bash .cozeproj/scripts/deploy_build.sh`
- 部署运行：`bash .cozeproj/scripts/deploy_run.sh`

部署构建会自动执行：

```bash
pnpm install --frozen-lockfile
pnpm exec next build
```

部署运行会使用 Coze 提供的端口启动 `node server/index.mjs`。

## 6. 首次体验部署

第一次验证可设置：

```text
DEMO_MODE=true
SEED_DEMO_DATA=true
ALLOW_DB_DEGRADED_START=false
AI_PROVIDER=sdk
ADMIN_REMOTE_ACCESS=false
```

部署成功并确认演示数据生成后，把 `SEED_DEMO_DATA` 改成 `false`，然后重新部署，避免每次启动都执行演示数据补齐。

## 7. 正式部署

正式环境建议：

```text
DEMO_MODE=false
SEED_DEMO_DATA=false
ALLOW_DB_DEGRADED_START=false
AI_PROVIDER=sdk
ADMIN_REMOTE_ACCESS=true
ADMIN_USERNAME=自定义管理员名
ADMIN_PASSWORD=独立强密码
```

首次部署时选择是否同步开发数据库数据。正式使用建议只同步表结构，再由管理员导入真实班级和人员。

## 8. 部署后验收

依次检查：

1. `GET /api/health` 返回 `ok: true`、`database: connected`。
2. `/login` 可以打开，学生和教师身份能切换。
3. 教师登录后能看到班级和教学轮次。
4. 学生登录后能看到当前任务。
5. 开放管理员端时，`/admin` 能登录并查看人员台账。
6. AI 按钮可调用；AI 未配置时普通页面仍可使用。
7. `public/` 中首页图片、图标和示例音频能正常加载。

## 9. 常见问题

### 构建阶段下载依赖失败

- 确认使用 `pnpm install --frozen-lockfile`。
- 不要删除 `pnpm-lock.yaml` 和 `pnpm-workspace.yaml`。
- 不要上传 Windows `node_modules` 替代 Linux 安装。

### 数据库未连接

- 检查 `DATABASE_URL` 或 `PGDATABASE_URL` 是否存在于当前环境。
- 检查生产环境变量是否在部署页面配置，而不是只配置在开发环境。
- 保持 `ALLOW_DB_DEGRADED_START=false`，通过启动日志定位真实错误。

### 管理员页面返回 403

- 设置 `ADMIN_REMOTE_ACCESS=true`。
- 同时设置不少于 12 位的 `ADMIN_PASSWORD`。
- 修改生产环境变量后重新部署。

### 图片开发时可见、部署后不可见

固定资源必须位于 `public/`。运行中上传或生成的文件不要写临时本地路径，改用 Coze 对象存储。Coze 说明：<https://docs.coze.cn/guides_vibe_coding_faq>。

### 修改环境变量后没有生效

开发环境需要重启预览；生产环境需要重新部署。变量名称变化时，还要同步修改代码引用。

