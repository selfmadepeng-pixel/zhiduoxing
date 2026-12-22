import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createWorkOrderWorkspace } from "../server/work-order-workspace.mjs";

test("teacher review uses the selected run's snapshot rubric, including an empty rubric", async () => {
  for (const rubric of [[{ key: "custom", label: "Case B rubric", max: 30, detail: "Check this version's evidence" }], []]) {
    const pool = { async execute() { return [[]]; } };
    const runs = { async getCurrentTeacherRun() {
      return { id: 202, content_snapshot: { workOrder: { id: 81, code: "CASE-B-V2", title: "Case B", rubric } }, case_snapshot: { caseCode: "B", projectName: "Project B" } };
    } };
    const result = await createWorkOrderWorkspace(pool, runs).getTeacherWorkOrder({ id: 1, class_name: "B" });
    assert.equal(result.workOrder.code, "CASE-B-V2");
    assert.deepEqual(result.workOrder.rubric, rubric);
  }
});

test("review UI has no seeded reference answer and explains missing reference evidence", async () => {
  const source = await readFile(new URL("../app/teacher-views/work-order.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /REFERENCE_CLAIM|3600|参考\s*9\s*天|工期索赔\s*9\s*天/);
  assert.match(source, /data\.workOrder\.rubric\.map/);
  assert.match(source, /当前任务评价量规.*data\.workOrder\.code/);
  assert.match(source, /当前任务尚未配置评价量规/);
  assert.match(source, /当前任务未提供结构化参考答案/);
});
