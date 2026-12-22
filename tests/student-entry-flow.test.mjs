import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { computeNextAction } from "../server/session-context.mjs";

test("任务唤醒只用于理解和接单，不再重复能力诊断", async () => {
  const [awakening, workOrder] = await Promise.all([
    readFile(new URL("../app/student-views/awakening.tsx", import.meta.url), "utf8"),
    readFile(new URL("../server/work-order-workspace.mjs", import.meta.url), "utf8"),
  ]);

  assert.match(awakening, /60 秒任务唤醒/);
  assert.match(awakening, /不判对错，也不影响接单/);
  assert.match(awakening, /接受任务，开始诊断/);
  assert.doesNotMatch(awakening, /workOrder\.warmup|answer-grid|确认判断|答错可重试|correctQuestions/);

  const acceptStart = workOrder.indexOf("async function acceptChallenge");
  const acceptEnd = workOrder.indexOf("async function saveStudentWork", acceptStart);
  const acceptSource = workOrder.slice(acceptStart, acceptEnd);
  assert.match(acceptSource, /status=CASE WHEN status='assigned' THEN 'accepted'/);
  assert.match(acceptSource, /current_stage_code='task_accept'.*'preclass_diagnosis'/s);
  assert.match(acceptSource, /sceneIds/);
  assert.doesNotMatch(acceptSource, /providedAnswers|question\.answer|还有一张情境卡|换个角度再试/);
});

test("学生首页按学习实例状态区分未接单和待诊断", async () => {
  assert.deepEqual(computeNextAction(1, { status: "assigned" }), {
    nodeCode: "task_accept",
    nodeName: "接受当前任务",
    estimatedMinutes: 1,
    actionType: "navigate",
    targetRoute: "/student/awakening",
  });
  assert.equal(computeNextAction(1, { status: "accepted" }).targetRoute, "/student/diagnosis");
  assert.equal(computeNextAction(1, { status: "preclass_in_progress", current_stage_code: "preclass_diagnosis" }).targetRoute, "/student/diagnosis");

  const overview = await readFile(new URL("../app/student-views/overview.tsx", import.meta.url), "utf8");
  assert.match(overview, /targetRoute\.includes\("awakening"\)/);
  assert.match(overview, /targetRoute\.includes\("diagnosis"\)/);
  assert.match(overview, /completed: "本轮已结束"/);
  assert.doesNotMatch(overview, /home-next-action/);
});

test("已审核学生继续必做课后任务，完成后才进入成长记录", () => {
  const run = { status: "reviewed" };
  const closure = { policyVersion: 2, isComplete: false, requiredExercises: { pending: 1 }, requiredResources: { pending: 1 } };
  assert.equal(computeNextAction(4, run, closure).targetRoute, "/student/postclass");
  closure.requiredExercises.pending = 0;
  assert.equal(computeNextAction(4, run, closure).targetRoute, "/student/resources");
  closure.requiredResources.pending = 0;
  closure.isComplete = true;
  assert.equal(computeNextAction(4, run, closure).actionType, "complete");
  assert.equal(computeNextAction(4, run, closure).targetRoute, "/student/profile");
});

test("未发布、暂停和结束后待补交不再指向可写工单", () => {
  assert.equal(computeNextAction(1).nodeCode, "await_publication");
  assert.equal(computeNextAction(2, { status: "inclass_in_progress", teaching_run_status: "paused" }).actionType, "wait");
  assert.equal(computeNextAction(4, { status: "remediation", teaching_run_status: "completed" }, { isComplete: false }).nodeCode, "await_reopen");
});
