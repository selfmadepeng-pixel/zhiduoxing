import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { getPostclassUnlockState, gradePracticeAnswer } from "../server/diagnostic-workspace.mjs";
import { balanceGeneratedAnswerPositions } from "../server/ai-question-generator.mjs";

test("课后多选题按答案集合判分，不受选择顺序影响", () => {
  const row = { presentation_type: "multiple_choice", correct_answers_json: [0, 2] };
  assert.equal(gradePracticeAnswer(row, [2, 0]), true);
  assert.equal(gradePracticeAnswer(row, [0, 1]), false);
});

test("证据排序题要求顺序完全一致，计算题允许教师设置误差", () => {
  assert.equal(gradePracticeAnswer({ presentation_type: "evidence_order", correct_answers_json: [2, 0, 1] }, [2, 0, 1]), true);
  assert.equal(gradePracticeAnswer({ presentation_type: "evidence_order", correct_answers_json: [2, 0, 1] }, [0, 2, 1]), false);
  assert.equal(gradePracticeAnswer({ presentation_type: "calculation", numeric_answer: 100, answer_tolerance: 0.5 }, 100.4), true);
  assert.equal(gradePracticeAnswer({ presentation_type: "calculation", numeric_answer: 100, answer_tolerance: 0.5 }, 100.8), false);
});

test("课后检测只在当前学生的四关成果审核发布后解锁", async () => {
  const reviewed = await getPostclassUnlockState({
    async execute() { return [[{ status: "reviewed", reviewed_at: "2026-09-08T08:00:00.000Z" }]]; },
  }, 3, 8);
  assert.equal(reviewed.unlocked, true);
  assert.equal(reviewed.locked, false);

  for (const status of [undefined, "draft", "submitted"]) {
    const waiting = await getPostclassUnlockState({
      async execute() { return [status ? [{ status }] : []]; },
    }, 3, 8);
    assert.equal(waiting.unlocked, false);
    assert.equal(waiting.locked, true);
    assert.match(waiting.reason, /教师发布成果审核后开放/);
  }
});

test("教师课后组卷、学生课后作答与发布接口形成闭环", async () => {
  const content = await readFile(new URL("../app/teacher-views/content-center.tsx", import.meta.url), "utf8");
  const teacher = await readFile(new URL("../app/teacher-views/postclass-exercises.tsx", import.meta.url), "utf8");
  const student = await readFile(new URL("../app/student-views/wrong-book.tsx", import.meta.url), "utf8");
  const api = await readFile(new URL("../server/index.mjs", import.meta.url), "utf8");
  assert.match(content, /TeacherPostclassExercises/);
  assert.match(teacher, /\/api\/teacher\/postclass\/publish/);
  assert.match(student, /\/api\/student\/postclass-exercise/);
  assert.match(student, /presentationType === "multiple_choice"/);
  assert.match(student, /presentationType === "evidence_order"/);
  assert.match(student, /等待教师发布成果审核/);
  assert.match(student, /postclassLocked/);
  assert.match(api, /\/api\/student\/postclass-exercise/);
  assert.match(api, /\/api\/teacher\/postclass\/publish/);
});

test("学生提交课后练习后可以逐题对照本人答案、正确答案和解析", async () => {
  const student = await readFile(new URL("../app/student-views/wrong-book.tsx", import.meta.url), "utf8");
  assert.match(student, /本人答案/);
  assert.match(student, /正确答案/);
  assert.match(student, /formatPracticeAnswer/);
  assert.match(student, /practiceAnswerIndexes/);
  assert.match(student, /exercise\.completed &&/);
  assert.match(student, /activeReviewQuestion\.explanation/);
});

test("通用题库向组卷端提供题目案例标识和当前教学案例", async () => {
  const [workspace, types] = await Promise.all([
    readFile(new URL("../server/diagnostic-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../app/types.ts", import.meta.url), "utf8"),
  ]);
  assert.match(types, /BankQuestion=\{id:number;caseId:number\|null;/);
  assert.match(workspace, /teachingCase:/);
  assert.match(workspace, /caseId:row\.case_id/);
  assert.match(workspace, /当前案例、通用题库或相同知识点/);
  assert.match(workspace, /getPostclassUnlockState/);
  assert.match(workspace, /if \(unlock\.locked\) throw new DiagnosticWorkspaceError\(409/);
});

test("教师端统一题目生成入口，组卷只读取当前案例题目", async () => {
  const [content, bank, postclass, diagnostics] = await Promise.all([
    readFile(new URL("../app/teacher-views/content-center.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/teacher-views/question-bank.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/teacher-views/postclass-exercises.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/teacher-views/diagnostics.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(content, /题目生成/);
  assert.doesNotMatch(content, /diagnosticQuestions|scope="diagnosis"/);
  assert.match(bank, /通用题（不绑定案例）/);
  assert.match(bank, /caseScope:selectedCaseId\?"case":"common"/);
  assert.doesNotMatch(bank, /questionUsage===scope|诊断题库|课后练习题库/);
  assert.match(postclass, /question\.caseId === teachingCase\.id/);
  assert.doesNotMatch(postclass, /维护课后题库|scope="postclass"/);
  assert.match(diagnostics, /q\.caseId === teachingCase\?\.id/);
});

test("学生题目不默认选择 A，AI 客观题答案位置按批次均衡", async () => {
  const [resources, bank, workspace] = await Promise.all([
    readFile(new URL("../app/student-views/resources.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/teacher-views/question-bank.tsx", import.meta.url), "utf8"),
    readFile(new URL("../server/diagnostic-workspace.mjs", import.meta.url), "utf8"),
  ]);
  assert.doesNotMatch(resources, /data\.questions\.length\)\.fill\(0\)/);
  assert.match(resources, /answers\.some\(answer=>answer===null\)/);
  assert.match(bank, /correctIndex:""/);
  assert.match(workspace, /body\.correctIndex === ""/);

  const generated = Array.from({ length: 5 }, (_, index) => ({
    stem: `题目 ${index + 1}`,
    options: ["甲", "乙", "丙", "丁"],
    correctIndex: 0,
    correctAnswers: [],
  }));
  const balanced = balanceGeneratedAnswerPositions(generated, "single_choice");
  assert.deepEqual(balanced.map(question => question.correctIndex), [0, 1, 2, 3, 0]);
  balanced.forEach(question => assert.equal(question.options[question.correctIndex], "甲"));
});

test("教师端题库与课后组卷按当前案例和题型快速筛选", async () => {
  const [bank, postclass] = await Promise.all([
    readFile(new URL("../app/teacher-views/question-bank.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/teacher-views/postclass-exercises.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(bank, /scopeFilter/);
  assert.match(bank, /typeFilter/);
  assert.match(bank, /difficultyFilter/);
  assert.match(bank, /questionSearch/);
  assert.match(bank, /每页 8 题/);
  assert.match(postclass, /typeFilter/);
  assert.match(postclass, /difficultyFilter/);
  assert.match(postclass, /questionSearch/);
  assert.match(postclass, /筛选后/);
});
