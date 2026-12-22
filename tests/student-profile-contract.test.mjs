import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { buildLearningJourney } from "../server/capability-workspace.mjs";

test("成长画像使用六个真实学习环节并以课后练习收束", () => {
  const loop = buildLearningJourney({
    hasAcceptedTask: true,
    diagnosisStatus: "completed",
    supportTotal: 1,
    supportCompleted: 1,
    taskCompletionPercent: 100,
    submissionStatus: "reviewed",
    postclassStatus: "completed",
  });

  assert.deepEqual(loop.map(item => item.title), [
    "任务接单",
    "能力诊断",
    "学习支持",
    "四关任务实施",
    "成果提交与教师评价",
    "课后练习",
  ]);
  assert.ok(loop.every(item => item.status === "completed"));
  assert.doesNotMatch(JSON.stringify(loop), /补救|再次取证/);
});

test("成长画像环节不会把仅开始分析或仅填写表单误判为完成", () => {
  const loop = buildLearningJourney({
    hasAcceptedTask: true,
    diagnosisStatus: "completed",
    supportTotal: 0,
    supportCompleted: 0,
    taskCompletionPercent: 75,
    submissionStatus: "draft",
    postclassStatus: null,
  });

  assert.equal(loop[2].status, "completed");
  assert.equal(loop[2].evidence, "诊断后本轮无需补强");
  assert.equal(loop[3].status, "active");
  assert.equal(loop[4].status, "locked");
  assert.equal(loop[5].status, "locked");
});

test("成长画像案例成绩来自当前有效分数且历史只保留已结束案例", async () => {
  const workspace = await readFile(new URL("../server/capability-workspace.mjs", import.meta.url), "utf8");

  assert.match(workspace, /capability_student_scores/);
  assert.doesNotMatch(workspace, /AVG\(h\.score\)/);
  assert.match(workspace, /slr\.completed_at IS NOT NULL/);
  assert.match(workspace, /currentCase/);
  assert.match(workspace, /p\.paper_usage='diagnosis'/);
  assert.match(workspace, /p\.paper_usage='postclass'/);
});

test("四关任务保存和提交后都会刷新当前学习实例的能力分数", async () => {
  const workOrder = await readFile(new URL("../server/work-order-workspace.mjs", import.meta.url), "utf8");
  const recalculationCalls = workOrder.match(/recalculateStudentCapabilities\(connection, student\.id, \{ studentLearningRunId: learningRun\?\.id \|\| null \}\)/g) || [];

  assert.ok(recalculationCalls.length >= 2, "保存和提交应各触发一次能力重算");
});
