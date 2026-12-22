# Coze 编程部署说明

## 直接部署

1. 优先上传 `zhiduoxing-coze-*.zip`，通过 Coze CLI 导入为现有项目；`.tar.gz` 用于服务器备份。
2. 在 Coze 编程中绑定 PostgreSQL 数据库和对象存储；平台提供的 `PGDATABASE_URL` 会自动映射为 `DATABASE_URL`。
3. 执行 `.cozeproj/scripts/deploy_build.sh`。
4. 执行 `.cozeproj/scripts/deploy_run.sh`。
5. 访问 `/api/health`，确认 `ok` 与 `database` 均为正常状态。

## 环境变量

- `DATABASE_URL` 或 `PGDATABASE_URL`：PostgreSQL 连接串。
- `AI_PROVIDER`：默认 `sdk`。
- `DEMO_MODE`：体验环境设为 `true`；正式环境设为 `false`。
- `SEED_DEMO_DATA`：首次体验部署设为 `true`；正式环境设为 `false`。
- `DEPLOY_RUN_PORT`：平台运行端口；未提供时使用 5000。
- `COZE_WORKLOAD_IDENTITY_API_KEY`：Coze 编程工作负载身份，由平台注入，供 LLM/TTS SDK 调用。
- `COZE_BUCKET_ENDPOINT_URL`、`COZE_BUCKET_NAME`：对象存储配置，由平台绑定存储后注入。教师生成的案例语音写入该存储。
- `ADMIN_REMOTE_ACCESS`：需要从 Coze 公网地址使用管理员端时设为 `true`。
- `ADMIN_USERNAME`、`ADMIN_PASSWORD`：管理员凭据；远程访问开启时密码至少 12 位。

## 案例语音工作流

教师创建教学实例后，系统会根据该实例绑定的案例版本生成一份任务预告文案。教师在“实例与发布”中可编辑文案、调用 Coze TTS 生成音频、试听并确认。只有确认后的音频会提供给学生；生成失败时学生仍读取同一案例版本的文字预告，并可使用浏览器系统朗读，因此不会阻塞教学实例发布。

语音不保存在案例的固定文件名中，而是绑定 `教学实例 + 案例版本`。老师后续新建案例或新教学轮次时会产生新的文案和音频记录，已发布实例不会被覆盖。

体验模式会生成学生账号 `20264001 / student123` 和教师账号 `T001 / teacher123`。正式环境务必关闭体验模式和演示数据初始化。

## 包内容边界

打包器包含当前 Next.js/Node/PostgreSQL 运行所需的源码、全部 `public/` 本地资源、配置、数据库迁移、测试、需求规格、项目文档和部署脚本。不会包含 `.env.local`、`node_modules`、`.next`、历史资源压缩包或本地构建缓存。

完整图文步骤、业务逻辑和可直接发送给 Coze 编程 AI 的提示词见 `docs/`。

## 本地重新打包

```powershell
npm run package:coze
```

输出文件位于 `artifacts/coze`。
