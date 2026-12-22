import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = relative => readFile(new URL(`../${relative}`, import.meta.url), "utf8");

test("学生课后页同步教师练习并保留教师评价与成长画像入口", async () => {
  const [page, workspace, diagnostic] = await Promise.all([
    read("app/student-views/wrong-book.tsx"),
    read("server/capability-workspace.mjs"),
    read("server/diagnostic-workspace.mjs"),
  ]);

  assert.match(page, /\/api\/student\/postclass-exercise/);
  assert.match(page, /一次只处理一道题，完成全部题目后统一提交/);
  assert.match(page, /multiple_choice/);
  assert.match(page, /evidence_order/);
  assert.match(page, /教师评价/);
  assert.match(page, /下个案例留意/);
  assert.match(page, /postclass-completed-layout/);
  assert.match(page, /postclass-review-index/);
  assert.match(page, /activeReviewId/);
  assert.match(page, /postclass-immersive-workspace/);
  assert.match(page, /当前研判案例/);
  assert.match(page, /审查提示/);
  assert.match(page, /确认作答/);
  assert.match(page, /提交练习 →/);
  assert.match(page, /activeAnswerId/);
  assert.match(page, /confirmedAnswers/);
  assert.match(page, /disabled=\{activeAnswerConfirmed\}/);
  assert.match(page, /isPracticeAnswerComplete/);
  assert.match(page, /activeAnswerIndexes\.includes/);
  assert.doesNotMatch(page, /postclass-question-list/);
  assert.doesNotMatch(page, /Number\(answers\[questionIndex\]\) === optionIndex/);
  assert.match(page, /需回顾 \{reviewQuestions\.length\} 题/);
  assert.doesNotMatch(page, /expandedReview/);
  assert.doesNotMatch(page, /wrong-questions|同源重练|再练一次/);
  assert.match(diagnostic, /submitPostclassExercise/);
  assert.match(diagnostic, /caseTitle: learningRun\.dispute_title/);
  assert.match(diagnostic, /paper_usage='postclass'/);
  assert.match(workspace, /postclass:/);
  assert.match(workspace, /teacherComment/);
});

test("成长画像以学生视角呈现能力状态、下一步和可展开证据", async () => {
  const [page, workspace, hooks, types] = await Promise.all([
    read("app/student-views/profile.tsx"),
    read("server/capability-workspace.mjs"),
    read("app/hooks.ts"),
    read("app/types.ts"),
  ]);

  for (const label of ["规则与程序", "责任研判", "工期与费用", "成果表达", "职业规范"]) assert.match(page, new RegExp(label));
  for (const guidance of ["合同依据、责任边界和程序时限", "事实—条款—责任主体—结论", "计算口径和依据", "可复核的岗位成果", "证据来源、诚信边界"]) assert.match(page, new RegExp(guidance));
  for (const label of ["我的成长记录", "我目前最稳", "我最该练", "我的能力地图", "看看我的学习证据", "老师给我的建议", "我的案例足迹"]) assert.match(page, new RegExp(label));
  assert.match(page, /group\.evidence/);
  assert.match(page, /CLM-METHODS/);
  assert.match(page, /data\.currentCase/);
  assert.match(page, /data\.postclass\.teacherComment/);
  assert.match(page, /data\.nextAction/);
  assert.match(page, /data\.nextAction\?\.title/);
  assert.match(page, /能力形成中/);
  assert.doesNotMatch(page, /岗位能力评议单|教师看到的不是一次得分|教师判断|教师可据此/);
  assert.doesNotMatch(page, /RadarChart|八步闭环|补救任务|距达成还差/);
  assert.match(hooks, /qisi:progress-updated/);
  assert.match(hooks, /visibilitychange/);
  assert.match(types, /currentCase:/);
  assert.match(workspace, /LIMIT 3/);
  assert.match(workspace, /recentCases/);
});

test("学生个人设置只读学籍信息且后端拒绝自行改班", async () => {
  const [settings, server] = await Promise.all([
    read("app/components/settings-panel.tsx"),
    read("server/index.mjs"),
  ]);

  assert.doesNotMatch(settings, /修改班级|保存修改|student-class-name/);
  assert.match(settings, /系统锁定/);
  assert.match(settings, /修改密码/);
  assert.match(server, /学生的姓名、学号和班级由学校统一管理，不支持自行修改/);
  assert.doesNotMatch(server, /user\.role === "student" && className/);
});
