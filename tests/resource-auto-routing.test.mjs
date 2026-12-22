import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { assignDiagnosticSupport } from "../server/resource-workspace.mjs";

test("诊断完成后按当前教学实例与诊断层级自动分配教师预设资源", async () => {
  const calls = [];
  const connection = {
    async execute(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("FROM teaching_run_resource_rules")) return [[{ package_id: 9, teacher_id: 2, unit_code: "UNIT-04", is_required: true, title: "基础补强包" }]];
      if (sql.includes("INSERT IGNORE INTO resource_deliveries")) return [{ affectedRows: 1, insertId: 88 }];
      return [[]];
    },
  };
  const result = await assignDiagnosticSupport(connection, { studentId: 30, studentLearningRunId: 3, teachingRunId: 1, level: "foundation" });
  assert.equal(result.assigned, true);
  assert.equal(result.packageTitle, "基础补强包");
  assert.deepEqual(calls.at(-1).params, [9, 30, 2, 3, "UNIT-04", true]);
});

test("未配置对应层级时不创建空资源任务", async () => {
  const connection = { async execute() { return [[]]; } };
  const result = await assignDiagnosticSupport(connection, { studentId: 30, studentLearningRunId: 3, teachingRunId: 1, level: "advanced" });
  assert.deepEqual(result, { assigned: false, reason: "not_configured" });
});

test("教师端提供三档自动分配配置，诊断提交事务调用同一分配服务", async () => {
  const teacher = await readFile(new URL("../app/teacher-views/resource-center.tsx", import.meta.url), "utf8");
  const diagnostic = await readFile(new URL("../server/diagnostic-workspace.mjs", import.meta.url), "utf8");
  const api = await readFile(new URL("../server/index.mjs", import.meta.url), "utf8");
  assert.match(teacher, /自动分层/);
  assert.match(teacher, /基础补强/);
  assert.match(teacher, /巩固提升/);
  assert.match(teacher, /迁移挑战/);
  assert.match(teacher, /\/api\/teacher\/resource-rules/);
  assert.match(diagnostic, /assignDiagnosticSupport\(conn/);
  assert.match(api, /\/api\/teacher\/resource-rules/);
});
