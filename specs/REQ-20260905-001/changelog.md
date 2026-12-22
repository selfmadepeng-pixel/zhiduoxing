# 实施记录

## 2026-09-06 / Slice 6b
- APPROVED: 教师端采用“顶部一级空间 + 左侧分组功能”的混合导航。顶部保留教学工作台、内容中心、记录与分析；左侧按课堂运行、资源库、教学工具、记录分析组织具体入口，当前项使用文字、底色和橙色竖线共同标识。
- 教师身份、个人设置和退出合并进顶部，移除教师端重复的第二条身份栏；当前班级继续在顶部品牌区和班级/轮次上下文条中同步显示。窄屏侧栏转为横向可滚动分组。
- Verification: 224 tests passed, 0 failed, 0 skipped (`baseline/after-teacher-shell-tests.log`); TypeScript and optimized Next.js production build passed (`baseline/after-teacher-shell-build.log`). 未启动项目，视觉浏览器验收待用户下次运行时确认。

## 2026-09-06 / Slice 4d
- APPROVED: 完成“教师退回指定部分 → 学生按范围修改 → 重新提交”闭环。教师选择源头部分并填写原因后，系统自动展开受影响的后续环节；学生只能编辑允许范围，未退回字段由服务端保留。
- 修改单逐项记录完成状态，未保存全部必修部分不能重新提交；重新修改前序内容会使后续完成状态失效。退回、学习实例重开、学生通知、评价撤回和教师审计在同一事务内提交，失败整体回滚。
- 重新提交生成递增且不可变的成果版本，旧版本保留；修改单转为 resolved，教师端显示新版本并恢复评价入口。
- Verification: isolated PostgreSQL transaction/version/permission tests passed; full regression 223 tests passed, 0 failed, 0 skipped (`baseline/after-revision-flow-tests.log`); TypeScript and optimized Next.js production build passed (`baseline/after-revision-flow-build.log`). 迁移 26–27 仅应用于本地隔离测试库，目标数据库迁移与浏览器角色联调待执行。

## 2026-09-06 / Slice 3e
- APPROVED: teacher, student and persisted completion state now derive from the same closure calculation. Teacher classroom separates four-gate work progress from required-round completion and its class completion rate counts only closed student runs.
- Required resource assignment and completion recalculate closure in their surrounding transaction. Work-order save/submit also refresh closure, and closing a teaching run first recalculates every participant so stale persisted flags cannot bypass unfinished evidence.
- Closed or paused runs reject new postclass/resource requirements and new resource evidence writes. Isolated PostgreSQL verifies the sequence 50% after a required exercise is assigned, 100% after it is done, 80% after a required resource is assigned, and 100% after the resource is completed; student context, teacher workspace and database agree at every point.
- Verification: 221 tests passed, 0 failed, 0 skipped (`baseline/p0-3-tests.log`); optimized Next.js production build and TypeScript passed (`baseline/p0-3-build.log`). This completes P0 item 3 as a verified implementation milestone. Browser smoke testing and target-database migration remain pending, so the overall project is not production-ready.

- Slice 3d APPROVED: actual API/UI diff reviewed; all assigned postclass exercises selectable, pending oldest defaults, completed evidence remains readable without AI, unassigned paper rejected. PostgreSQL verifies three exercises and 75% to 100% completion. 12 focused tests pass; tsc pass after excluding the copied baseline from compilation by using .txt.

## Slice 4c / 3c review
- Slice 4c APPROVED for evaluation version seam: inspected migration, actual service/teacher UI changes and PostgreSQL assertions; 2 focused tests passed including real draft hiding, stale rejection, published corrections with reason, legacy history and rollback. Return/resubmit remains pending, per user's instruction to prioritize P0 3.
- Slice 3c APPROVED: inspected actual diff; postclass publish/submit now recalculate closure transactionally, publication notifies recipients, closed/paused runs reject new writes, optional AI summary failure does not undo completed evidence. Closure calculation serializes on student run row. 11 focused tests including PostgreSQL passed. Next: multiple assigned exercises access and cross-role completion presentation.

## 2026-09-06 / Slice 4b
- APPROVED: reviewed actual changes against slice4b baselines in workspace, route, hooks, types and migration registration. Save/initial submit now use one transaction including progress/capability writes; student row lock serializes writes; optimistic lockVersion rejects stale edits; first formal submission stores a snapshot and retries are idempotent.
- Corrected rollback test failure injection to the actual capability query. Added isolated PostgreSQL submission/progress/snapshot persistence and SQL-failure rollback coverage using temporary copies of tables; run-status lookup remains supplied by the fixture, so this does not claim real lifecycle concurrency coverage.
- Real PostgreSQL test uncovered missing student_learning_runs.submitted_at; migration 24 adds the column along with submission lock_version and submission versions. Local test database migration runner is current; no remote migration or project startup performed.
- Full regression: 219 tests passed, 0 failed, 0 skipped; baseline/after-submission-tests.log. Updated prior source contract to require capability recalculation on the transaction connection.
- Remaining P0: formal evaluation versions, return/resubmit versions, complete authorization/lifecycle concurrency coverage, and browser acceptance. This is an incremental slice, not completion of REQ-006 or the project. Also found learning-run reviewed_at missing from migrations; address with real evaluation persistence coverage in the next slice.

## 2026-09-05
- Date: 2026-09-05T00:00:00+08:00
- 用户批准 v1；开始基线检查。尚无业务切片完成。

## Slice 0 / 1a / 1b
- Date: 2026-09-05T00:00:00+08:00
- Baseline: 179 tests, 172 pass, 7 skip, 0 fail. Remote read-only audit: 38 users, 2 classes, 2 teaching runs, 62 student runs, 1 of 6 submissions unlinked, 0 student class-membership mismatches; migrations 1–20.
- Isolated local database zhiduoxing_req_20260905_test created; baseline migrations applied. Remote data unchanged.
- Slice 1a APPROVED: shared teacher class in review/analysis and stale request guards; 11 focused tests and local tsc passed; actual baseline diff reviewed.
- Slice 1b APPROVED: removed fixed case answers, displays current snapshot rubric/explicit empty reference; 9 focused tests and local tsc passed; actual diff reviewed. Browser validation pending.
- Slice 1c APPROVED: default class resolver and explicit run ID fail closed; missing run/snapshot no global work-order fallback. Actual diff inspected; 22 focused tests and syntax passed. Local PostgreSQL baseline: 5 pass, 2 fail, 0 skip; failure detail in baseline/postgres-tests.log.
- Baseline DB fix APPROVED: actual cause was 29-character formula version versus VARCHAR(20), not fixture IDs. Reverted fixture ID experiment; appended migration 21 to VARCHAR(80), updated obsolete v1 assertion. Local PostgreSQL suite now 7/7 pass; migration applied only to isolated test DB.
- Slice 1d APPROVED: classId/runId read context, class membership and mismatch checks, history list and explicit selection; actual helper/workspace/route reviewed; 20 related tests passed. Slice 1e APPROVED for read navigation seam: shared selector, preference persistence and keyed stale-state isolation; local tsc and 188 non-DB tests passed (7 DB tests skipped). Runtime browser checks and write-context guard follow before delivery.

- Slice 1f APPROVED: server scoped writes reject archived/completed/paused rounds, lifecycle exceptions are explicit, review checks submission round. Actual diff reviewed; 12 focused tests passed; full suite 190 pass / 7 DB skip / 0 fail. Unscoped service authority remains a later verification item.
- Slice 1g APPROVED: class ID preference and selection, same-name school years, new-round selection and stale scope invalidation. Actual source/diff reviewed; 11 focused tests and tsc passed. Browser interaction verification pending.

- Slice 2a APPROVED: independent class directory/create API and admin UI, migration 22 records class creation atomically. Actual source/diff reviewed. 11 admin tests including isolated PostgreSQL passed, 3 migration checks passed, tsc passed. Migration applied only to local test DB. Teacher assignment ID wiring is next; browser acceptance pending.

- Slice 2b APPROVED: class-ID teacher bindings and UI, name ambiguity rejected, no implicit legacy class creation, teacher imports can start unassigned, preserved membership join date, before/after assignment audit. Actual diff inspected; 9 tests including isolated PostgreSQL pass; tsc pass. Course/co-teacher permissions and full ID authorization remain pending.

- Slice 2c APPROVED: student import/update synchronizes ID membership and actor audit transactionally; imports resolve school year and expose skipped-row reasons; teacher import HTTP route denied. Old teaching-run class/author unchanged in real PostgreSQL transfer test. Migration 23 aligns users.class_name width with teaching_classes; applied only local test DB. 7 focused tests pass, 197 non-DB pass/8 skip; cross-module DB tests passed while fixture setup issue was corrected and class integration rerun green.

- Slice 2d APPROVED: teacher roster/direct student access use membership class IDs; explicit historical run permits original participant access after transfer; ambiguous unselected same-name classes rejected. Actual helper/route diff inspected. 12 scope tests and isolated PostgreSQL directory/transfer/revocation integration passed. Other service-level ID/role coverage remains pending.

- Slice 6a APPROVED for functional navigation seam (independent slice advanced after context): teacher three/student two top spaces, no permanent sidebar/spine, task tools remain contextual, deep-link mapping preserved. Actual diff reviewed; tsc and all 208 tests including local PostgreSQL passed (baseline/after-navigation-tests.log). Visual acceptance pending: browser security policy denied file:// preview; no bypass attempted. Static verification artifact output/navigation-preview/index.html.

- Slice 3a APPROVED: new teaching runs snapshot policyVersion 2; closure requires formal review plus assigned mandatory resources/postclass/supplemental diagnosis. Optional resources and legacy wrong/intervention counts do not block. Newly required tasks reopen completion and clear completed_at; legacy policy unchanged. Actual diff reviewed; 10 focused including PostgreSQL persistence tests pass; 10 lifecycle tests previously passed. Postclass optional flags and explicit requirement append/version notices remain pending.

- Slice 3b APPROVED: closure-aware next action and required progress in student overview; explicit publication/pause/reopen wait states; no-task overview does not show sample tasks. Actual source/diff inspected; 11 focused tests and tsc passed. Server-enforced reopen windows and full task snapshot work remain pending.

- Slice 4a APPROVED: unpublished review scores/comments excluded at student serializer, profile SQL/output and capability scoring. Teacher review workspace retains draft editing. Actual diffs inspected; 5 focused tests and 7 tests including PostgreSQL cross-module pass. Review versions/concurrent edits still pending.
