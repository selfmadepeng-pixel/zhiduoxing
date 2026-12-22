import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("学生快速诊断稳定为3至5题并兼容历史长试卷", async () => {
  const [workspace, studentPage, teacherPage] = await Promise.all([
    readFile(new URL("../server/diagnostic-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../app/student-views/diagnosis.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/teacher-views/diagnostics.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(workspace, /MAX_STUDENT_DIAGNOSTIC_QUESTIONS = 5/);
  assert.match(workspace, /课前诊断卷应选择3–5道已审核题目/);
  assert.match(workspace, /rows\.slice\(0, isCompleted && answers\.length \? answers\.length : MAX_STUDENT_DIAGNOSTIC_QUESTIONS\)/);
  assert.match(workspace, /allRows\.slice\(0,MAX_STUDENT_DIAGNOSTIC_QUESTIONS\)/);
  assert.match(studentPage, /3—5 道题，找到本轮起点/);
  assert.match(teacherPage, /selected\.length < 3 \|\| selected\.length > 5/);
  assert.doesNotMatch(teacherPage, /selected\.length < 6 \|\| selected\.length > 8/);
});
