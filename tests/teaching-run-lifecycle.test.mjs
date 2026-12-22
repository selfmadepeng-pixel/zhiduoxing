import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { availableTeachingRunActions, evaluateCaseCompatibility, evaluateTeachingPackageReadiness, nextTeachingRunState, planCaseSwitchContinuity, validateTeachingRunSchedule } from "../server/teaching-run-workspace.mjs";

test("教学实例主状态只能沿批准的业务链推进", () => {
  const steps = [
    ["draft", "submit_review", "pending_review"],
    ["draft", "publish_package", "published"],
    ["pending_review", "publish", "published"],
    ["published", "start_preclass", "preclass_active"],
    ["preclass_active", "start_inclass", "inclass_active"],
    ["inclass_active", "start_review", "reviewing"],
    ["reviewing", "complete", "completed"],
    ["completed", "archive", "archived"],
  ];
  for (const [from, action, to] of steps) assert.equal(nextTeachingRunState(from, action)?.status, to);
  assert.equal(nextTeachingRunState("draft", "publish"), null);
  assert.equal(nextTeachingRunState("reviewing", "start_postclass"), null);
  assert.equal(nextTeachingRunState("postclass_active", "complete")?.status, "completed");
  assert.equal(nextTeachingRunState("completed", "start_inclass"), null);
  assert.equal(nextTeachingRunState("draft", "cancel_draft")?.status, "cancelled");
  assert.equal(nextTeachingRunState("pending_review", "cancel_draft"), null);
  assert.equal(nextTeachingRunState("reviewing", "force_complete")?.status, "completed");
  assert.equal(nextTeachingRunState("draft", "force_complete"), null);
});

test("新教学实例开放时间不得早于当前时间且截止时间必须更晚", () => {
  const now = new Date("2026-09-01T08:00:00.000Z");
  assert.deepEqual(validateTeachingRunSchedule({ plannedStartAt: "2026-09-01T09:00:00.000Z", deadlineAt: "2026-09-02T09:00:00.000Z" }, now), {
    plannedStartAt: "2026-09-01T09:00:00.000Z",
    deadlineAt: "2026-09-02T09:00:00.000Z",
  });
  assert.throws(() => validateTeachingRunSchedule({ plannedStartAt: "2026-09-01T07:59:59.000Z", deadlineAt: "2026-09-02T09:00:00.000Z" }, now), /开放时间不能早于当前时间/);
  assert.throws(() => validateTeachingRunSchedule({ plannedStartAt: "2026-09-02T09:00:00.000Z", deadlineAt: "2026-09-02T09:00:00.000Z" }, now), /截止时间必须晚于开放时间/);
  assert.throws(() => validateTeachingRunSchedule({ plannedStartAt: "", deadlineAt: "" }, now), /开放时间和截止时间均为必填/);
});

test("整包发布要求案例、预告、两份检测、三档资源、四关和时间全部完整", () => {
  const base = {
    run: {
      planned_start_at: "2026-09-09T01:00:00.000Z",
      deadline_at: "2026-09-16T01:00:00.000Z",
      content_snapshot: {
        caseVersionId: 11,
        case: { disputeTitle: "钢材调价争议" },
        workOrder: { rubric: [{ dimension: "事实识别" }] },
      },
    },
    briefing: { status: "approved" },
    papers: [
      { paper_usage: "diagnosis", question_count: 4 },
      { paper_usage: "postclass", question_count: 5 },
    ],
    resourceRules: [
      { diagnostic_level: "foundation", has_learning_content: true },
      { diagnostic_level: "growth", has_learning_content: true },
      { diagnostic_level: "advanced", has_learning_content: true },
    ],
  };
  const complete = evaluateTeachingPackageReadiness(base);
  assert.equal(complete.ready, true);
  assert.equal(complete.steps.length, 6);
  assert.deepEqual(complete.blockers, []);

  const incomplete = evaluateTeachingPackageReadiness({
    ...base,
    papers: [{ paper_usage: "diagnosis", question_count: 2 }],
    resourceRules: base.resourceRules.slice(0, 2),
  });
  assert.equal(incomplete.ready, false);
  assert.deepEqual(incomplete.steps.filter(step => !step.complete).map(step => step.id), ["diagnosis", "resources", "postclass"]);
  assert.match(incomplete.blockers.join("；"), /3—5 题/);
  assert.match(incomplete.blockers.join("；"), /资源尚未配齐/);
  assert.match(incomplete.blockers.join("；"), /3—10 题/);
});

test("教师创建界面同步限制可选时间并在提交前校验", async () => {
  const page = await readFile(new URL("../app/teacher-views/teaching-runs.tsx", import.meta.url), "utf8");
  assert.match(page, /min=\{minimumStartAt\}/);
  assert.match(page, /min=\{form\.plannedStartAt \|\| minimumStartAt\}/);
  assert.match(page, /截止时间必须晚于开放时间/);
});

test("暂停只允许发生在课前和课中，并恢复到暂停前状态", () => {
  for (const status of ["preclass_active", "inclass_active"]) {
    assert.deepEqual(nextTeachingRunState(status, "pause"), { status: "paused", previousStatus: status });
    assert.deepEqual(nextTeachingRunState("paused", "resume", status), { status, previousStatus: null });
  }
  assert.equal(nextTeachingRunState("published", "pause"), null);
  assert.equal(nextTeachingRunState("reviewing", "pause"), null);
  assert.equal(nextTeachingRunState("postclass_active", "pause"), null);
  assert.equal(nextTeachingRunState("paused", "resume", "reviewing"), null);
});

test("旧补救写接口已停用但保留只读历史数据", async () => {
  const api = await readFile(new URL("../server/index.mjs", import.meta.url), "utf8");
  assert.match(api, /补救再次取证流程已停用/);
  assert.match(api, /教师补救任务流程已停用/);
  assert.match(api, /教师再次取证审核流程已停用/);
  assert.match(api, /json\(res, 410/);
});

test("创建实例前实时列出案例缺失字段和证据结构", () => {
  const complete = {
    background: "背景", parties: [{ name: "业主" }], events: [{ title: "变更" }], tasks: [{ title: "判断" }],
    evidence: [{ name: "通知函", source: "承包人", purpose: "证明时限", status: "verified" }],
  };
  assert.deepEqual(evaluateCaseCompatibility(complete), { compatible: true, missing: [] });
  const incomplete = evaluateCaseCompatibility({ ...complete, events: [], evidence: [{ name: "通知函" }] });
  assert.equal(incomplete.compatible, false);
  assert.deepEqual(incomplete.missing, [
    "case.events", "case.evidence[0].source", "case.evidence[0].purpose", "case.evidence[0].status",
  ]);
});

test("案例切换只复用相同知识点并把其余题目列为补充诊断", () => {
  const questions = [
    { id: 1, knowledge_point: "索赔成立条件" },
    { id: 2, knowledge_point: "通知时限" },
    { id: 3, knowledge_point: "共同延误" },
  ];
  const result = planCaseSwitchContinuity(["索赔成立条件", "共同延误", "旧案例专属知识"], questions);
  assert.deepEqual(result.reusedKnowledgePoints, ["索赔成立条件", "共同延误"]);
  assert.deepEqual(result.supplementalQuestions.map(item => item.id), [2]);
});

test("案例切换保留原实例和答案，不再改写学生 active_case_id", async () => {
  const [workspace, session, overview] = await Promise.all([
    readFile(new URL("../server/teaching-run-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/session-context.mjs", import.meta.url), "utf8"),
    readFile(new URL("../app/student-views/overview.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(workspace, /learning_evidence_reuse/);
  assert.match(workspace, /案例切换补充诊断/);
  assert.match(workspace, /student_learning_run_notices/);
  assert.match(workspace, /review_status='approved'/);
  assert.match(workspace, /新案例缺少工单必需数据/);
  assert.match(workspace, /status='paused'/);
  assert.doesNotMatch(workspace, /UPDATE users SET active_case_id/);
  assert.match(session, /student_learning_run_notices/);
  assert.match(session, /student_learning_run_id=\?/);
  assert.match(overview, /run-change-notice/);
});

test("生命周期服务强制乐观锁、幂等键、关闭检查和审计", async () => {
  const [workspace, api, activeRunMigration] = await Promise.all([
    readFile(new URL("../server/teaching-run-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/index.mjs", import.meta.url), "utf8"),
    readFile(new URL("../db/migrations/029_single_active_teaching_run.mjs", import.meta.url), "utf8"),
  ]);
  assert.deepEqual(availableTeachingRunActions("draft"), ["cancel_draft", "publish_package", "submit_review"]);
  assert.match(workspace, /Number\(run\.lock_version\) !== expectedLockVersion/);
  assert.match(workspace, /request_idempotency/);
  assert.match(workspace, /closure_status='completed'/);
  assert.match(workspace, /unfinishedStudents/);
  assert.match(workspace, /teaching_run_exception_closures/);
  assert.match(workspace, /current_stage_code='await_reopen'/);
  assert.match(workspace, /异常结课原因需填写 8—500 字/);
  assert.match(workspace, /real_name/);
  assert.match(workspace, /student_no/);
  assert.match(workspace, /blockers/);
  assert.match(workspace, /teacher_audit_logs/);
  assert.match(workspace, /cancelled_at/);
  assert.match(workspace, /cancel_reason/);
  assert.match(workspace, /ON CONFLICT \(teaching_run_id,student_id\) DO NOTHING/);
  assert.match(workspace, /"submit_review", "publish", "publish_package"/);
  assert.match(workspace, /教学包尚未准备完整/);
  assert.match(workspace, /INSERT INTO diagnostic_assignments \(paper_id,student_id,student_learning_run_id,status\)/);
  assert.match(workspace, /action === "publish" \|\| action === "publish_package"/);
  assert.match(workspace, /FROM teaching_run_papers trp/);
  assert.match(workspace, /JOIN student_learning_runs slr ON slr\.teaching_run_id=trp\.teaching_run_id/);
  assert.doesNotMatch(workspace, /MAX\(version_no\)[^\n]+FOR UPDATE/);
  assert.match(workspace, /one_active_per_class/);
  assert.match(activeRunMigration, /CREATE UNIQUE INDEX IF NOT EXISTS uk_learning_teaching_runs_one_active_per_class/);
  assert.match(activeRunMigration, /status NOT IN \('completed','archived','cancelled'\)/);
  assert.match(activeRunMigration, /ROW_NUMBER\(\) OVER/);
  assert.match(activeRunMigration, /legacy_active_run_archived/);
  assert.match(api, /\/api\/teacher\/teaching-runs/);
  assert.match(api, /transitionTeachingRun/);
  assert.match(api, /Idempotency-Key/);
});

test("教师端提供独立教学实例入口并只展示当前合法操作", async () => {
  const [page, navigation, view, builder, workbench, api, briefing, teacherWorkspace] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/navigation.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/teacher-views/teaching-runs.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/teacher-views/teaching-package-builder.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/teacher-views/teaching-workbench.tsx", import.meta.url), "utf8"),
    readFile(new URL("../server/index.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/briefing-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/teacher-workspace.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(navigation, /runs: "\/teacher\/teaching-runs"/);
  assert.match(navigation, /label: "教学工作台"/);
  assert.match(page, /<TeacherTeachingWorkbench/);
  assert.match(workbench, /<TeacherTeachingRuns/);
  assert.doesNotMatch(workbench, /teacher-workbench-rail/);
  assert.match(view, /run\?\.availableActions\.find/);
  assert.match(view, /lockVersion: data\.currentRun\.lockVersion/);
  assert.match(view, /Idempotency-Key/);
  assert.match(view, /创建本轮草稿/);
  assert.match(view, /complete: "结束本轮"/);
  assert.match(view, /取消草稿/);
  assert.match(view, /异常结课/);
  assert.match(view, /exceptionCloseReason/);
  assert.doesNotMatch(view, /item\.code\} · \{item\.disputeTitle/);
  assert.doesNotMatch(view, /<code>\{run\.code\}<\/code>/);
  assert.doesNotMatch(builder, /\{run\.caseCode\} · 版本/);
  assert.doesNotMatch(view, /tr-create-locked-action/);
  assert.match(view, /待完成学生/);
  assert.match(view, /actionBlockers/);
  assert.match(view, /transition\(mainAction\)/);
  assert.match(view, /TeachingPackageBuilder/);
  assert.match(view, /tr-current-card\$\{preparingPackage \? " is-preparing"/);
  assert.match(view, /!preparingPackage && <div className="tr-release-checks"/);
  assert.match(view, /!preparingPackage && <section className="tr-timeline/);
  assert.match(view, /canCreate && <section className="tr-create-panel"/);
  for (const label of ["选择案例", "任务说明", "课前诊断", "分层支持", "任务路线", "课后检测", "检查发布"]) assert.match(builder, new RegExp(label));
  assert.match(builder, /tp-builder-body/);
  for (const source of ["当前案例", "同知识点", "通用题", "智能补足"]) assert.match(builder, new RegExp(source));
  assert.match(builder, /tp-selected-basket/);
  assert.match(builder, /tp-paper-structure/);
  assert.match(builder, /onTransition\("publish_package"\)/);
  assert.doesNotMatch(builder, /onTransition\("submit_review"\)/);
  assert.match(builder, /briefing\/approve-text/);
  assert.match(builder, /\/api\/teacher\/diagnostics\/publish/);
  assert.match(builder, /\/api\/teacher\/resource-rules/);
  assert.match(builder, /\/api\/teacher\/postclass\/publish/);
  assert.match(builder, /run\.packageReadiness\?\.ready/);
  assert.match(briefing, /EDITABLE_RUN_STATUSES = new Set\(\["draft"\]\)/);
  assert.match(teacherWorkspace, /openRun\.status !== "draft"/);
  assert.match(api, /TeachingRunWorkspaceError/);
  assert.match(api, /error instanceof TeachingRunWorkspaceError/);
});
