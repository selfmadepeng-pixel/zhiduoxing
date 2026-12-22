import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { createTeachingRunWorkspace } from "../server/teaching-run-workspace.mjs";

test("教师选择班级时只读取该班级的当前教学实例", async () => {
  const calls = [];
  const pool = {
    async execute(sql, params) {
      calls.push({ sql, params });
      return [[{ id: 81, status: "inclass_active", case_id: 6 }]];
    },
  };

  const run = await createTeachingRunWorkspace(pool).getCurrentTeacherRun(
    { id: 12 },
    { className: "工程管理 2402 班" },
  );

  assert.equal(run.id, 81);
  assert.deepEqual(calls[0].params, [12, "工程管理 2402 班"]);
  assert.match(calls[0].sql, /JOIN teaching_classes tc ON tc\.id=tr\.class_id/);
  assert.match(calls[0].sql, /JOIN class_memberships cm ON cm\.class_id=tr\.class_id AND cm\.user_id=\?/);
  assert.match(calls[0].sql, /tc\.name=\?/);
  assert.doesNotMatch(calls[0].sql, /tr\.teacher_id=\?/);
});

test("负责同一班级的教师可以看到并操作该班当前教学实例", async () => {
  const [workspace, scope, briefing] = await Promise.all([
    readFile(new URL("../server/teaching-run-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/teacher-class-scope.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/briefing-workspace.mjs", import.meta.url), "utf8"),
  ]);

  assert.match(workspace, /WHERE tr\.class_id=\?/
  );
  assert.match(workspace, /runRows\.find\(item => !\["archived", "cancelled"\]\.includes\(item\.status\)\)/);
  assert.match(workspace, /JOIN class_memberships cm ON cm\.class_id=tr\.class_id AND cm\.user_id=\?/);
  assert.doesNotMatch(workspace, /WHERE tr\.teacher_id=\? AND tr\.class_id=\?/);
  assert.doesNotMatch(workspace, /SELECT \* FROM learning_teaching_runs WHERE id=\? AND teacher_id=\? FOR UPDATE/);
  assert.match(scope, /JOIN class_memberships cm ON cm\.class_id=tr\.class_id AND cm\.user_id=\?/);
  assert.doesNotMatch(scope, /WHERE tr\.id=\? AND tr\.teacher_id=\?/);
  assert.match(briefing, /JOIN class_memberships cm ON cm\.class_id=tr\.class_id AND cm\.user_id=\?/);
  assert.doesNotMatch(briefing, /WHERE tr\.id=\? AND tr\.teacher_id=\?/);
});

test("教师课堂读写均携带 teaching_run_id，且不再使用固定单元或学生案例", async () => {
  const [workspace, hooks, api] = await Promise.all([
    readFile(new URL("../server/teacher-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../app/hooks.ts", import.meta.url), "utf8"),
    readFile(new URL("../server/index.mjs", import.meta.url), "utf8"),
  ]);

  assert.match(workspace, /WHERE slr\.teaching_run_id=\?/);
  assert.match(workspace, /slr\.teaching_run_id=\? AND tr\.teacher_id=\?/);
  assert.match(workspace, /student_learning_run_id=slr\.id/);
  assert.doesNotMatch(workspace, /active_case_id/);
  assert.doesNotMatch(workspace, /unit_code\s*=\s*['"]UNIT-04['"]/);
  assert.match(hooks, /teachingRunId: data\?\.teachingRun\?\.id/);
  assert.match(api, /teacherWorkspace\.handleAlert\([^\n]+Number\(teachingRunId\)\)/);
  assert.doesNotMatch(api, /teacherWorkspace\.changeLevel/);
});
