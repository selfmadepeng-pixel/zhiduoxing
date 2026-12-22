# 实施交接

## Approved scope

在现有教学工作台内实现七步教学包发布向导；支持草稿阶段绑定课前诊断、三档资源、固定四关、课后检测和任务预告，并由服务端完成整包检查和原子发布。

## Excluded scope

不允许教师改变四关数量和顺序；不重建内容中心；不实现多主案例并行；不让 AI 绕过教师审核自动发布内容。

## Target repository

`.`（智多星 Next.js、Node.js 与 PostgreSQL 单体项目）

## Outputs

- 教学实例试卷绑定迁移和服务
- 发布准备检查与原子分配
- 学生课后检测解锁规则
- 教师端七步发布向导
- 自动化测试、文档和新版 Coze 交付包

## Risks

- 现有历史试卷没有明确教学实例绑定，需要保留兼容读取。
- 发布事务涉及学生实例和两类分配，必须保证幂等与回滚。
- 新向导复用内容中心能力时要避免维护界面和本轮配置状态相互污染。

## Implementation order

按 `plan.md` 的五个切片顺序实施，每个切片完成最小验证并由主代理检查后再继续。

## Implementation evidence

- 迁移 `026_teaching_run_papers.mjs` 为每个教学轮次保存一套课前诊断和一套课后检测。
- `evaluateTeachingPackageReadiness` 返回六项内容与时间检查，提交检查和发布均服务端强制执行。
- 正式发布事务同时创建 `student_learning_runs` 与两类 `diagnostic_assignments`。
- `TeachingPackageBuilder` 在教师工作台提供七步连续操作。
- `getPostclassUnlockState` 同时保护学生课后检测读取和提交接口。

## Validation evidence

- 项目本地 TypeScript 检查通过。
- 改动文件 ESLint 检查通过。
- Next.js 生产构建通过。
- 相关教学轮次、语音、组卷、学生课后和页面测试通过。
