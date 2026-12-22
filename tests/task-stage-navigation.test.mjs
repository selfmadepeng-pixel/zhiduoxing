import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { getStageWorkspace, OUTCOME_GATES } from "../app/task-stage-workspaces.mjs";

test("任务实施路线只保留四个岗位成果关卡", () => {
  assert.deepEqual(Object.keys(OUTCOME_GATES), ["responsibility", "calculation", "deliverable", "submit"]);
  assert.equal(getStageWorkspace("event_review"), "responsibility");
  assert.equal(getStageWorkspace("time_cost"), "calculation");
  assert.equal(getStageWorkspace("claim_draft"), "deliverable");
  assert.equal(getStageWorkspace("submit_review"), "submit");
});

test("地图不再重复课前、回顾、总结和课后做题节点", async () => {
  const page = await readFile(new URL("../app/student-views/learning-path.tsx", import.meta.url), "utf8");
  for (const evidence of ["责任与程序研判表", "工期费用计算表", "申请书草稿与证据目录", "核对记录与最终成果"]) {
    assert.match(page, new RegExp(evidence));
  }
  assert.match(page, /每个专业判断只填写一次，后续自动复用/);
  assert.doesNotMatch(page, /职业反思|知识总结|思政心语|同源重练|后测拓展|6 个实施环节/);
});

test("复杂表单使用独立工作区且每关只有一个推进主动作", async () => {
  const page = await readFile(new URL("../app/student-views/learning-path.tsx", import.meta.url), "utf8");
  assert.match(page, /\/student\/learning-path\/workbench/);
  assert.match(page, /保存研判表并进入工期费用/);
  assert.match(page, /保存计算表并生成成果/);
  assert.match(page, /保存申请书并进入核对/);
  assert.match(page, /核对通过并提交教师审核/);
  assert.match(page, /AI 助手可按需使用，但不是提交条件/);
});

test("学生工作区优先保证表单可读并在切换页面后回到顶部", async () => {
  const [pathPage, overviewPage, styles] = await Promise.all([
    readFile(new URL("../app/student-views/learning-path.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/student-views/overview.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.match(pathPage, /window\.scrollTo\(\{ top: 0, behavior: "auto" \}\)/);
  assert.match(pathPage, /className="responsibility-fields"/);
  assert.match(pathPage, /<details className="outcome-support-rail">/);
  assert.match(overviewPage, /className="student-gate-progress"/);
  assert.doesNotMatch(overviewPage, /today-task-card|case-switch-strip|home-route-summary/);
  assert.match(styles, /\.outcome-workbench-shell\{grid-template-columns:minmax\(0,1fr\)/);
  assert.match(styles, /\.outcome-route-page\{width:100%;max-width:1560px\}/);
});
