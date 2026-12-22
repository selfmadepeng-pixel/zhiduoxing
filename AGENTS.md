# AGENTS.md — 智多星伴学

## 项目概述

教学能力闭环系统：工程案例驱动，串联课前唤醒、课中研判、AI 质询、成果交付、教师干预。教师端（案例/题库/资源/诊断/轮次/账号管理、学情与工单审核），学生端（任务工单、AI 伴学、诊断、成长画像）。核心业务主线：**04 工程索赔工单**（轮次驱动）+ **招投标三工单**（01 投标决策 / 02 不平衡报价 / 03 商务标编制，各自独立、内部按课前/课中/课后分步）。

## 技术栈

- Next.js 16 (App Router, **custom server** 模式) + React 19 + TypeScript 5.9 (ESM) + Tailwind CSS 4
- PostgreSQL（平台托管，`pg` 驱动）、coze-coding-dev-sdk（AI_PROVIDER=sdk，模型 doubao-seed-2-0-lite-260215）
- Node.js >= 22.13（生产 nodejs-24）、**包管理器只用 pnpm**

## 架构铁律（改动前必读）

1. **单进程**：`server/index.mjs` 同时服务 /api/* 与页面（Next.js custom server），端口固定 **5000**（禁 9000）。server/*.mjs 运行时加载（改后端重启即生效）；前端是 `.next/` 构建产物——**`run.sh` 不含 build，改前端必须 `pnpm exec next build` 再重启，否则浏览器拿旧 bundle**（接口测试测不出来，极易误判）。
2. **前端视图分发显式白名单**：`app/page.tsx` 只做登录态与视图路由，新增视图必须在 page.tsx 加 `view === "xxx" &&` 显式分支（禁止排除列表/兜底渲染），并在 `app/navigation.ts` 注册。视图 id 全小写。
3. **前端按视图分文件**：学生端 `app/student-views/`、教师端 `app/teacher-views/`（一视图一文件），共享组件 `app/components/`，hooks `app/hooks.ts`，类型 `app/types.ts`，导航/常量 `app/navigation.ts`。
4. **领域层单一来源**：工单节点计算与评分在 `domain/work-order-policy.mjs`，server 与 app 共同依赖（`app/work-order-validation.mjs` 仅 re-export）。stepFilled 语义前端 `isStepFilled` ↔ 后端 `stepFilled` 两份实现必须同构（table 任一格 / checklist 任一项 / body 含 `____` 看 blanks 任一空 / 否则 text 非空）。
5. **账号管理不绑定教学轮次**：`/api/teacher/{students|classes|admin}/*` 是教师全局权限。双层写保护豁免正则必须对齐——前端 `teacherFetch`（teacher-context.tsx）与后端 `requireTeacherWriteContext`（teacher-class-scope.mjs）都是 `/^\/api\/teacher\/(students|classes|admin)(\/|$)/`，漏一层则轮次非进行中时 409。归属校验：账号类用 `requireTeacherStudentClassAccess`（班级归属 managed_classes），工单批改等轮次内业务才用 `requireTeacherStudentAccess`。
6. **teacherFetch 的两个特性**：① GET 注入 scope `?class=` 会**覆盖**视图自带 class 筛选（students|classes|admin 路径已跳过注入）；② **不注入 Authorization**——调用方必须手动 `headers: { Authorization: Bearer sessionStorage.qisi_session }`，否则 401。
7. **工单文本忠实原文，不得擅自篡改**；02 不平衡报价的 `teacherOnly`（参考答案/核算规则/层级反馈）由 `publicTask()` 剔除，学生接口绝不能返回，仅注入 AI prompt 作核验基准。

## 目录速查

```
domain/work-order-policy.mjs   # 工单节点/评分/事件校验（跨端领域层）
app/
  page.tsx                     # 入口：登录态+视图分发（显式白名单）
  navigation.ts                # 导航/路由/常量（studentSpaces/teacherSectionGroups/viewRoutes）
  types.ts / hooks.ts / globals.css
  student-views/  teacher-views/  components/
server/
  index.mjs                    # 统一入口（API+Web:5000）；工具函数必须在模块顶层（ESM try 块内 function 是块级作用域）
  postgres.mjs                 # 连接池 + MySQL→PG SQL 转换层（keepAlive + 只读重试 runWithConnRetry）
  runtime-policy.mjs           # ALLOW_DB_DEGRADED_START（预览 true 降级启动 / 部署 false 无 DB 即终止）
  ai-client.mjs                # AI 客户端（streamInternal 真流式 + parseAiJson 容错）
  session-context.mjs          # GET /api/student/session-context 全站学生上下文
  bidding-tasks.mjs            # 招投标三任务定义（工单原文；steps[].stage=pre/during/post）
  bidding-tutor.mjs            # 三任务专属智能体（角色/四性核验/边界；buildTutorMessages）
  bidding-assignment-service.mjs / bidding-progress-service.mjs / bidding-attachment-service.mjs
db/migrate.mjs + db/migrations/  # 版本化迁移（无 drizzle）
scripts/run.sh                 # 预览启动；.cozeproj/scripts/deploy_run.sh 部署启动
```

## 运行 / 构建 / 账号

- 构建 `pnpm exec next build`；预览 `bash scripts/run.sh`；部署 `.cozeproj/scripts/deploy_run.sh`
- 登录 `POST /api/auth/login`（**只传 username/password**，单端口按账号识别身份，无 role 字段；学生自助注册已整体下线，新生由教师端创建）
- 测试账号：学生 `20264001`/`student123`；教师 `T001`/`teacher123`（均为 DEMO 种子账号）。管理员 `admin` 密码只来自 `ADMIN_PASSWORD` 环境变量，**代码与脚本均不内置默认口令**；未配置时启动生成随机强口令并打印日志，仅首次创建 admin 生效（已有 admin 不重置）。管理员经 `ensureAdminTeacherUser()` 映射为教师身份+isSuper，`currentUser` 每请求 `syncAdminTeacherScope` 同步全部班级

## 招投标模块（当前主战场）

- **结构**：三工单互相独立平级（01/02/03），每个工单 steps 内含 pre/during/post 阶段；01/02 共 7 步、03 共 8 步。不再有跨工单递进锁。
- **发布**：`bidding_task_assignments`（class_name+task_id+user_id，`user_id=0`=全班、非 0=定向学生；两者可并存互不影响）。教师端发布面板 `bidding-task-panel.tsx`（面板内用原生 fetch 不用 teacherFetch，避免 scope 注入覆盖发布班级）。
- **闯关**：前端 `canEnterStep/goToStep` 前序全填才解锁；后端提交 `validateBiddingSubmission` 兜底（**draft 键=步骤索引**，非 step.id）。
- **附件**：01/03 `attachmentRequired`；S3 只持久化 key，下载时 generatePresignedUrl + fetch/blob（跨域禁 `<a download>`）；白名单 doc/docx/pdf，20MB。上传区在**课中交付步**（最后一个 `stage==="during"` 的步骤：01=第6步、03=第7步），最后一步只回显附件状态；无附件提交会拦截并自动跳回交付步。
- **审核状态机**：`review_status` pending/reviewed/returned；打回必填评语（400 校验），打回后 status 回 in_progress 学生可改后重交，重交重置 pending。教师端两个入口：工单学情详情页 + 成果审核 tab。**显示状态时 returned 优先于 status 判断**（打回后 status 已是 in_progress）。
- **发布校验全链路**：学生 chat/save-draft/upload/submit 都必须校验本班已发布（全班 user_id=0 或定向本人 open），chat 须在 `openSse` 之前校验并返回 404 JSON。
- **提交后服务端锁定**：`saveBiddingDraft`/`saveBiddingAttachment` 的 ON CONFLICT 带 `WHERE status<>'submitted'`（已提交写入被忽略，防审核期篡改）；`recordBiddingChat` 仍记对话但 draft 用 CASE 不覆盖已提交快照。`submitBiddingTask` 必须传 className（直交无草稿行时教师端按班级可查）。教师查学生对话/附件必须先做班级归属校验。改密（/api/auth/update-profile）删除该用户其他 sessions、保留当前会话。
- **智能体核验**：`POST /api/student/bidding/chat` SSE 流式；system 消息注入任务背景+学生 draft（compact 1500 字）+最近 8 轮历史；学生只需输入本轮问题。对话与草稿快照落库（bidding_task_messages/progress）供教师端回放。
- **学生端关键字段**：`myProgress.status`（submitted→只读 readOnly）、`myProgress.draft`（重进恢复）；`scaffold` 字段是 `level/focus/action`。
- **能力分口径**：步骤完成 40% + 提交 20% + 教师评分 40%（未审核时前两维按 60 分制折算）。

## 数据层注意

- **迁移**：`runMigrations` 检测到 DB 有代码中不存在的版本号会拒绝启动（报"数据库未连接"是误导文案）；从归档合并代码后必须核对 `db/migrations/` 与 `SELECT * FROM schema_migrations`。
- **`currentUser` 返回 snake_case DB 行**（`class_name`/`managed_classes`/`real_name`）；camelCase 只在 `publicUser()` 输出上。路由取用户字段用 snake_case。
- **列名**：`learning_progress.diagnostic_level`（非 level）；`student_work_order_submissions.student_id`（非 user_id，无 score 用 completion_percent）；能力表 `capability_student_scores`；`student_work_order_submissions` 无 `version_no`（取最新用 `id DESC`）。写 SQL 前先查 information_schema。pg bigint 返回**字符串**。
- **批量导入学生必须同步建 learning_progress**（unit_code='UNIT-04'），否则调分层/推资源因 INNER JOIN 静默漏人。
- **createClass 三步缺一不可**：INSERT teaching_classes → INSERT class_memberships(teacher) → UPDATE users.managed_classes（TEXT[] 数组，漏了则新班级 403）；仅按 name+active 查重（同名班会致 JOIN 重复）。`enrollStudent` 副作用：入班自动加入该班进行中轮次并派发诊断（对齐 publish）。
- 资源包可绑定工单：`resource_packages.task_id/task_stage`（NULL=通用，校验 taskId ∈ BIDDING_TASKS、stage ∈ pre/during/post）；学生端 `GET /api/student/bidding/tasks/:id/resources`。
- **种子数据只在部署执行**（SEED_DEMO_DATA 由 deploy_run.sh 设置）：改 index.mjs 种子块或 seed*Workspace 后必须本地镜像部署环境验证 `env -u DATABASE_URL PORT=5099 SEED_DEMO_DATA=true DEMO_MODE=true node server/index.mjs`，日志需出现 `[DB] PostgreSQL connected successfully`。
- DB 连接三层保障缺一不可：run.sh/deploy_run.sh 映射 `DATABASE_URL=${PGDATABASE_URL}`；postgres.mjs 回退读 PGDATABASE_URL；手动启动也要传。
- 带 run_id 部分唯一索引的表做回填 UPDATE 必须加 `NOT EXISTS` 防御（23505 部署崩溃教训）。

## 环境坑速查

- `pnpm-workspace.yaml` 必须含 `packages: ["."]` + `onlyBuiltDependencies: ["*"]`（pnpm v10 兼容，勿删）；构建脚本不用 `--frozen-lockfile`；`next.config.ts` 用 `turbopack.root: process.cwd()`（禁 import.meta.url）。
- `vinext` 依赖保留但构建用 `next build`（产物目录不同）；tsconfig exclude db/worker/src/storage/build。
- `.env.local` 仅本地预览（gitignored，build.sh 会 rm）；沙箱无 `fuser`，端口清理用 `ss -lptn 'sport = :5000'` 取 pid。
- 资源包 `contents` 必须 **string[]**（对象数组触发 React #31 整页崩溃；服务端已 400 校验）。
- readRawBody 抛 413 时必须 `res.setHeader("Connection","close")`（否则 undici 复用僵尸连接后续请求 ECONNRESET）。
- **exec_sql 的 develop/product 库 ≠ 预览服务运行时库**：查/改预览真实数据用 `node -e` + pg 直连 `process.env.PGDATABASE_URL`。生产排障用 search_runtime_log 搜关键词（如 `bidding-upload`/`bidding-submit`）。
- SSE 协议：`data: {"delta":...}` → `data: {"done":true,...}` / `data: {"error":...}`；测试用 `curl -s -N --max-time 90`。前端统一走 `readSseStream`（app/hooks.ts）。
- 中文输入表单如遇 IME 组合被 React 重渲染销毁，用非受控输入（ref+defaultValue）。

## 测试方法论

- **真实浏览器**：playwright-core + 完整版 chromium（`/root/.cache/ms-playwright/chromium-1161/...`），**禁用 headless_shell**（对 `<details>` 直接崩溃）。React 受控组件填值必须用 `locator.fill()`（原生 `el.value=x+dispatchEvent` 被 value tracker 忽略）。
- 登录选择器：`input[placeholder="请输入学号 / 工号"]` + `请输入登录密码` + `button[type="submit"]`；hidden file input 用 `setInputFiles({name,mimeType,buffer})`。
- **node 脚本测试必须 `node --no-warnings <script> 2>&1`**（stderr 有内容会吞掉 stdout 且判 failed）；exit 前留 500ms 防截断。
- **test_run 多 curl 并行**：有依赖顺序的操作（先发布再撤销）必须合并到单条命令用 `;` 串联。
- UI 测试学生端任务前先在 DB 清空 draft（草稿全填时 openTask 自动定位到最后一步）；`.bidding-blank-input` 选择器要限定 `.bidding-blankflow` 容器（review 区也有同名 class）。
- **禁止用演示账号 20264001 调 `/api/student/bidding/submit` 做冒烟**（会锁定第一关）；测 submit 用临时账号或测后清理。

## 用户偏好与长期约束

- pnpm / PostgreSQL（平台托管）/ coze-coding-dev-sdk 三件套不变
- 学生登录落地页 = 任务工单选择页（taskhub，四工单并列入口）
- 品牌区副标题固定"教学空间/学习空间"（不显示班级名）；侧边栏宽度 150px 定稿
- 学生管理批量导入只保留粘贴名单入口（教师账号 Excel 导入在"账号与班级"）；学生初始密码统一 123456
