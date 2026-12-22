import assert from "node:assert/strict";
import test from "node:test";

import { teachingRunPapersMigration } from "../db/migrations/026_teaching_run_papers.mjs";
import { migrations } from "../db/migrations/index.mjs";
import { classifyQuestionForTeachingCase, createDiagnosticWorkspace } from "../server/diagnostic-workspace.mjs";

function createHarness({ status = "draft", usage = "diagnosis" } = {}) {
  const calls = [];
  let committed = false;
  let rolledBack = false;
  const questions = Array.from({ length: 3 }, (_, index) => ({
    id: index + 1,
    case_id: 9,
    status: "approved",
    question_usage: usage,
    presentation_type: usage === "diagnosis" ? "single_choice" : "multiple_choice",
    question_kind: "concept",
    knowledge_point: "合同风险",
  }));
  const connection = {
    async beginTransaction() { calls.push("BEGIN"); },
    async commit() { committed = true; calls.push("COMMIT"); },
    async rollback() { rolledBack = true; calls.push("ROLLBACK"); },
    release() { calls.push("RELEASE"); },
    async execute(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("SELECT id,status FROM learning_teaching_runs")) return [[{ id: 41, status }]];
      if (sql.includes("INSERT INTO diagnostic_papers")) return [{ insertId: usage === "diagnosis" ? 71 : 72, affectedRows: 1 }];
      return [{ affectedRows: 1 }];
    },
  };
  const pool = {
    async execute(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("FROM diagnostic_questions WHERE id IN")) return [questions];
      if (sql.includes("SELECT DISTINCT knowledge_point")) return [[{ knowledge_point: "合同风险" }]];
      return [[]];
    },
    async getConnection() { return connection; },
  };
  const teachingRunWorkspace = {
    async getCurrentTeacherRun() {
      return { id: 41, case_id: 9, dispute_title: "钢材调价争议" };
    },
  };
  const workspace = createDiagnosticWorkspace(pool, { configured: false }, teachingRunWorkspace);
  return { workspace, calls, get committed() { return committed; }, get rolledBack() { return rolledBack; } };
}

test("组卷题目可来自当前案例、通用题库或相同知识点", () => {
  const points = ["合同风险"];
  assert.equal(classifyQuestionForTeachingCase({ case_id: 9 }, 9, points), "current");
  assert.equal(classifyQuestionForTeachingCase({ case_id: null }, 9, points), "common");
  assert.equal(classifyQuestionForTeachingCase({ case_id: 8, question_kind: "concept", knowledge_point: "合同风险" }, 9, points), "same_knowledge");
  assert.equal(classifyQuestionForTeachingCase({ case_id: 8, question_kind: "transfer", knowledge_point: "合同风险" }, 9, points), "unavailable");
  assert.equal(classifyQuestionForTeachingCase({ case_id: 8, question_kind: "concept", knowledge_point: "无关知识" }, 9, points), "unavailable");
});

test("migration adds one diagnosis and one postclass paper binding per teaching run", () => {
  assert.equal(teachingRunPapersMigration.version, 28);
  assert.ok(migrations.includes(teachingRunPapersMigration));
  assert.match(teachingRunPapersMigration.name, /teaching_run_papers/);
});

test("draft run configures diagnosis without creating student assignments", async () => {
  const harness = createHarness({ usage: "diagnosis" });
  const result = await harness.workspace.publishPaper({ id: 5 }, { title: "课前诊断", questionIds: [1, 2, 3] });
  const sql = harness.calls.filter(item => typeof item === "object").map(item => item.sql).join("\n");
  assert.equal(result.configured, true);
  assert.equal(result.teachingRunId, 41);
  assert.equal(harness.committed, true);
  assert.match(sql, /INSERT INTO teaching_run_papers/);
  assert.doesNotMatch(sql, /INSERT INTO diagnostic_assignments/);
});

test("draft run configures postclass paper without notifying students", async () => {
  const harness = createHarness({ usage: "postclass" });
  const result = await harness.workspace.publishPostclassPaper({ id: 5 }, { title: "课后检测", questionIds: [1, 2, 3] });
  const sql = harness.calls.filter(item => typeof item === "object").map(item => item.sql).join("\n");
  assert.equal(result.configured, true);
  assert.equal(harness.committed, true);
  assert.match(sql, /INSERT INTO teaching_run_papers/);
  assert.doesNotMatch(sql, /diagnostic_assignments|student_learning_run_notices/);
});

test("paper configuration rejects a run that already left draft", async () => {
  const harness = createHarness({ status: "published", usage: "diagnosis" });
  await assert.rejects(
    harness.workspace.publishPaper({ id: 5 }, { title: "课前诊断", questionIds: [1, 2, 3] }),
    /只能在草稿阶段配置/,
  );
  assert.equal(harness.committed, false);
  assert.equal(harness.rolledBack, true);
});
