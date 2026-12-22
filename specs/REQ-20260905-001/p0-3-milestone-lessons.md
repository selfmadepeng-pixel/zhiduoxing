# P0 完成状态一致性里程碑经验条目

- **Project ID:** `zhiduoxing-learning-system`
- **Milestone:** P0 完成状态一致性
- **Completed on:** 2026-09-06
- **Status:** milestone complete; overall project partial
- **Confidence:** high for code, isolated PostgreSQL and production-build verification; browser and target environment remain unverified
- **Primary sources:** `specs/REQ-20260905-001/changelog.md`, `specs/REQ-20260905-001/baseline/p0-3-tests.log`, `specs/REQ-20260905-001/baseline/p0-3-build.log`

## Outcome and evidence

教师端、学生端与数据库统一使用正式评价和已发布必做证据计算本轮完成状态。真实 PostgreSQL 测试覆盖追加课后练习、完成多份练习、追加必做资源、资源达标、过期完成标志及轮次结束校验；221 项测试与生产构建通过。

## Decisions and lessons

- 将“四关成果进度”和“本轮必做完成进度”分开展示，避免已审核被误读为整轮完成。
- 所有改变必做分母或完成证据的写操作，在同一事务中重算学生轮次；轮次结束前再次从证据重算，不能信任缓存状态。
- 新增必做任务必须通知学生；已结束或暂停轮次禁止静默追加。
- AI 总结属于可选派生内容。生成失败不能撤销已经持久化的作答证据。

## Open risks

- 目标数据库尚未执行迁移 21—25。
- 尚未进行真实浏览器三端冒烟测试。
- 退回指定部分与重交版本、迟交与补交窗口、个别学生结转仍待完成。

当前环境不能写入 `E:/codex/skills/capture-project-lessons/references/project-index.md`；此条目可在获得权限后合并到既有“智多星伴学系统”记录。
