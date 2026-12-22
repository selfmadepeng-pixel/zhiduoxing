import test from "node:test";
import assert from "node:assert/strict";
import { createWorkOrderWorkspace } from "../server/work-order-workspace.mjs";

test("student work-order response hides teacher draft scores and comments until publication", async () => {
  for (const status of ["submitted", "reviewed"]) {
    const pool = { async execute() { return [[{ submission_id: 1, status, review_id: 2,
      knowledge_score: 25, ability_score: 40, quality_score: 15, total_score: 80, review_comment: "尚未发布的内部评价" }]]; } };
    const runs = { async requireCurrentStudentRun() { return { id: 8, teaching_run_id: 9,
      content_snapshot: { workOrder: { id: 2, code: "TEST", eventTasks: [], stages: [], rubric: [] } }, case_snapshot: {} }; } };
    const data = await createWorkOrderWorkspace(pool, runs).getStudentWorkOrder({ id: 3 });
    if (status === "submitted") {
      assert.equal(data.submission.review, null);
      assert.ok(!JSON.stringify(data).includes("尚未发布的内部评价"));
    } else assert.equal(data.submission.review.totalScore, 80);
  }
});
