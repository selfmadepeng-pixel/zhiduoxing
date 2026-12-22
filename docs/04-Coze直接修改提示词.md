# 给 Coze 编程 AI 的直接修改提示词

## 1. 导入后第一次发送

```text
请先理解这个现有项目，不要重新建项目，也不要替换技术栈。

依次阅读：
1. docs/00-交付包使用说明.md
2. docs/01-项目说明.md
3. docs/02-Coze部署操作手册.md
4. docs/03-业务逻辑与二次开发指南.md
5. README.md、COZE_DEPLOY.md、AGENTS.md
6. specs/REQ-20260905-001/overview.md、data-flow.md、pages-and-permissions.md

然后检查：
- .coze 的开发与部署命令是否可识别；
- package.json 与 pnpm-lock.yaml 是否完整；
- app、server、domain、db/migrations、public、tests 是否齐全；
- PostgreSQL 是否已开通，DATABASE_URL 或 PGDATABASE_URL 是否已注入；
- AI_PROVIDER=sdk 时平台 SDK 是否可用；
- public 下图片和音频是否可读取。

先执行类型检查和构建，再启动预览。不要删除数据库迁移、权限校验、教学轮次范围、成果版本、退回重提和教师审核逻辑。完成后告诉我：项目结构检查结果、构建结果、数据库状态、预览地址和仍需我配置的环境变量。
```

## 2. 首次部署提示词

```text
请按 docs/02-Coze部署操作手册.md 部署当前项目。使用现有 .coze 和 .cozeproj 脚本，不要改成纯静态站点。

部署前检查生产环境：
- PostgreSQL 已配置；
- ALLOW_DB_DEGRADED_START=false；
- AI_PROVIDER=sdk；
- 正式数据使用 DEMO_MODE=false、SEED_DEMO_DATA=false；
- 如果 ADMIN_REMOTE_ACCESS=true，确认 ADMIN_PASSWORD 已设置且不少于 12 位。

部署完成后访问 /api/health、/login、教师端和学生端。只报告真实检查结果；如失败，保留日志并说明具体失败阶段，不要用假数据绕过数据库错误。
```

## 3. 修改 UI 的提示词模板

```text
请修改【页面路径或文件】的【具体区域】。
目标：【期望效果】。
保留现有顶部班级/教学轮次权威范围、角色权限、API 契约和业务按钮行为。先在现有组件与 CSS 中最小修改，不要重写整页。
完成后运行 TypeScript、相关页面测试和生产构建，并在 1280px 桌面与窄屏下截图检查文字、滚动、点击区域和空状态。
```

## 4. 修改业务流程的提示词模板

```text
我要调整【业务流程】。请先从页面事件追踪到 server/index.mjs 路由、对应 workspace/service、domain 规则和数据库表，画出当前状态转换与证据写入。

提出最小方案后实现，并遵守：
- 数据库变更新增迁移，不修改旧迁移；
- 跨表状态、证据、评价和审计在一个事务完成；
- 教师只能操作负责班级，学生只能操作本人当前轮次；
- AI 只能生成建议或草稿，高影响结果由教师确认；
- 并发写入使用版本或锁字段；
- 增加正常、越权、重复提交和失败回滚测试。
```

## 5. 修改课程案例或评价标准

```text
请先确认我要修改的是“案例库未来版本”还是“已发布教学轮次快照”。不要覆盖已发布轮次的历史案例、成果或评价证据。

如果是新内容，请通过案例版本、工单模板或新教学轮次实现；如果需要修改能力评价公式，只修改 capability-score-service，并增加公式版本和迁移/回归测试。完成后说明对旧轮次、新轮次和学生历史记录分别有什么影响。
```

## 6. 故障排查提示词

```text
当前项目出现【粘贴错误或现象】。请先收集构建日志、运行日志、/api/health、相关请求状态和数据库连接状态。判断故障发生在依赖安装、Next.js 构建、统一服务启动、数据库迁移、权限范围、AI Provider 还是浏览器渲染。

先给出证据和根因，再做最小修复。不要删除失败校验、不要开启 ALLOW_DB_DEGRADED_START 掩盖生产数据库错误、不要重建整个项目。
```

