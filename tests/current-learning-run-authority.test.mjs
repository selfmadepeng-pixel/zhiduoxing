import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { createTeachingRunWorkspace } from "../server/teaching-run-workspace.mjs";

test("当前学习实例由教学实例状态决定，不受学生 active_case_id 影响", async () => {
  const calls = [];
  const pool = {
    async execute(sql, params) {
      calls.push({ sql, params });
      return [[{ id: 71, teaching_run_status: "inclass_active", case_id: 9 }]];
    },
  };

  const run = await createTeachingRunWorkspace(pool).getCurrentStudentRun({ id: 5 });

  assert.equal(run.id, 71);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].params, [5]);
  assert.doesNotMatch(calls[0].sql, /active_case_id|CASE WHEN cv\.case_id/);
  assert.match(calls[0].sql, /WHEN 'inclass_active' THEN 1/);
});

test("学生案例页不提供改变当前主案例的接口或按钮", async () => {
  const [serverSource, hookSource, pageSource, overviewSource] = await Promise.all([
    readFile(new URL("../server/index.mjs", import.meta.url), "utf8"),
    readFile(new URL("../app/hooks.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/student-views/case-hub.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/student-views/overview.tsx", import.meta.url), "utf8"),
  ]);

  assert.doesNotMatch(serverSource, /studentCaseSelectMatch|caseWorkspace\.selectStudentCase/);
  assert.doesNotMatch(hookSource, /selectCase|\/api\/student\/cases\/\$\{id\}\/select/);
  assert.doesNotMatch(pageSource, /切换案例|确认切换|requestSwitch/);
  assert.match(pageSource, /由当前教学实例锁定/);
  assert.doesNotMatch(overviewSource, /selectCase|确认切换|切换案例后/);
  assert.match(overviewSource, /当前主案例由教师发布的教学实例锁定/);
});
