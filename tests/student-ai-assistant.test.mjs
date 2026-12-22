import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { classifyTutorTopic } from "../server/tutor-workspace.mjs";

test("AI 问题按学习主题归类", () => {
  assert.equal(classifyTutorTopic("28天通知期限怎么算"), "程序与时限");
  assert.equal(classifyTutorTopic("共同延误怎么扣除重叠天数"), "工期计算");
  assert.equal(classifyTutorTopic("这笔机械费用能不能索赔"), "费用计算");
  assert.equal(classifyTutorTopic("还缺哪些签证和日志"), "证据组织");
  assert.equal(classifyTutorTopic("申请书请求应该怎么表达"), "成果表达");
});

test("AI 会话绑定当前学习实例并只写对话和问题主题", async () => {
  const workspace = await readFile(new URL("../server/tutor-workspace.mjs", import.meta.url), "utf8");
  assert.match(workspace, /student_learning_run_id=\?/);
  assert.match(workspace, /current_stage_code/);
  assert.match(workspace, /event_analysis_json,claim_form_json/);
  assert.match(workspace, /role,content,topic_label/);
  assert.doesNotMatch(workspace, /INSERT INTO tutor_conversation_messages[\s\S]{0,220}thinking_score/);
});

test("AI 使用次数不进入能力分", async () => {
  const [scoreService, capabilityWorkspace] = await Promise.all([
    readFile(new URL("../server/capability-score-service.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/capability-workspace.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(scoreService, /claim-capability-v2-no-ai-score/);
  assert.doesNotMatch(scoreService, /avg_thinking|thinkingBonus|tutorThinking/);
  assert.match(scoreService, /"CLM-NEGOTIATE": clamp\(reviewed \? reviewScores\.ability \* 2 : 0\)/);
  assert.match(capabilityWorkspace, /AI 使用不计分/);
  assert.doesNotMatch(capabilityWorkspace, /AI 质询与思维质量/);
});

test("AI 当前关卡只显示学生可理解的中文名称", async () => {
  const [tutor, labels] = await Promise.all([
    readFile(new URL("../app/student-views/tutor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/student-stage-labels.ts", import.meta.url), "utf8"),
  ]);
  assert.match(tutor, /studentLearningStageLabel\(context\?\.currentStage\)/);
  assert.match(labels, /await_reopen:\s*"等待教师安排补交"/);
  assert.match(labels, /case_switch_diagnosis_pending:\s*"等待案例切换诊断"/);
  assert.match(labels, /return studentLearningStageLabels\[code\] \|\| "当前任务进行中"/);
  assert.doesNotMatch(tutor, /\|\| context\.currentStage/);
});
