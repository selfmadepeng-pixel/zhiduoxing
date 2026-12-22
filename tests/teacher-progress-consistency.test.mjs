import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { computeWorkOrderNode, WORK_ORDER_NODE_STAGES, WORK_ORDER_STAGE_NAMES } from "../domain/work-order-policy.mjs";

test("学生会话和教师课堂共享同一个四关算法", async () => {
  const session = await readFile(new URL("../server/session-context.mjs", import.meta.url), "utf8");
  const teacher = await readFile(new URL("../server/teacher-workspace.mjs", import.meta.url), "utf8");
  assert.match(session, /computeWorkOrderNode/);
  assert.match(teacher, /computeWorkOrderNode/);
  assert.match(teacher, /WORK_ORDER_NODE_STAGES\.length/);
  assert.deepEqual(WORK_ORDER_STAGE_NAMES, ["责任与程序", "工期与费用", "成果形成", "核对与提交"]);
});

test("证据完成状态稳定映射到四个关卡", () => {
  assert.equal(computeWorkOrderNode({ responsibilityComplete: false, eventsComplete: false, claimComplete: false, finalCheckComplete: false, submissionStatus: "draft" }), 1);
  assert.equal(computeWorkOrderNode({ responsibilityComplete: true, eventsComplete: false, claimComplete: false, finalCheckComplete: false, submissionStatus: "draft" }), 2);
  assert.equal(computeWorkOrderNode({ responsibilityComplete: true, eventsComplete: true, claimComplete: false, finalCheckComplete: false, submissionStatus: "draft" }), 3);
  assert.equal(computeWorkOrderNode({ responsibilityComplete: true, eventsComplete: true, claimComplete: true, finalCheckComplete: false, submissionStatus: "draft" }), 4);
  assert.equal(computeWorkOrderNode({ responsibilityComplete: true, eventsComplete: true, claimComplete: true, finalCheckComplete: true, submissionStatus: "reviewed" }), 4);
  assert.deepEqual(WORK_ORDER_NODE_STAGES, [1, 2, 3, 4]);
});

test("教师课堂案例与全部课堂聚合限定到当前教学实例", async () => {
  const teacher = await readFile(new URL("../server/teacher-workspace.mjs", import.meta.url), "utf8");
  assert.match(teacher, /WHERE slr\.teaching_run_id=\?/);
  assert.match(teacher, /business_cases WHERE id=\?/);
  assert.match(teacher, /student_learning_run_id IN \([\s\S]*teaching_run_id=\?/);
  assert.doesNotMatch(teacher, /u\.active_case_id/);
  assert.doesNotMatch(teacher, /unit_code\s*=\s*'UNIT-04'/);
});

test("教师课堂在页面保持打开时定时刷新学生四关进度", async () => {
  const hooks = await readFile(new URL("../app/hooks.ts", import.meta.url), "utf8");
  assert.match(hooks, /useTeacherWorkspace[\s\S]*setInterval/);
  assert.match(hooks, /useTeacherWorkspace[\s\S]*visibilitychange/);
});

test("学生工作台将学习实例阶段码翻译为业务名称", async () => {
  const [page, labels] = await Promise.all([
    readFile(new URL("../app/student-views/learning-path.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/student-stage-labels.ts", import.meta.url), "utf8"),
  ]);
  assert.match(labels, /preclass_map:\s*"学习支持"/);
  assert.match(page, /studentLearningStageLabel\(ctx\.studentLearningRun\.currentStageCode\)/);
  assert.doesNotMatch(page, /学习实例阶段：\$\{ctx\.studentLearningRun\.currentStageCode\}/);
});
