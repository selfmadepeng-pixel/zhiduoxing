import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { buildFallbackLearningSummary, createLearningSummaryService } from "../server/ai-learning-summary.mjs";

const context = {
  score: 60,
  caseTitle: "钢材调价争议",
  questions: [
    { knowledge_point: "价格调整条款", stem: "题目一" },
    { knowledge_point: "证据效力", stem: "题目二" },
    { knowledge_point: "价格调整条款", stem: "题目三" },
  ],
  details: [{ correct: true }, { correct: false }, { correct: true }],
};

test("规则小结能根据当前案例、得分和错题知识点形成可靠降级结果", () => {
  const summary = buildFallbackLearningSummary(context);
  assert.equal(summary.score, 60);
  assert.match(summary.overview, /钢材调价争议/);
  assert.deepEqual(summary.strengths, ["价格调整条款"]);
  assert.deepEqual(summary.reviewPoints, ["证据效力"]);
  assert.equal(summary.source, "rule");
});

test("AI 小结只返回结构化学习反馈，不改变判分", async () => {
  const service = createLearningSummaryService({ client: {
    configured: true,
    complete: async () => ({ content: JSON.stringify({
      overview: "能够完成基本判断，但证据说明仍需加强。",
      strengths: ["价格调整条款"],
      reviewPoints: ["证据效力"],
      nextAction: "回看错题解析，并说明每份证据的证明目的。",
    }) }),
  } });
  const summary = await service.summarize(context);
  assert.equal(summary.score, 60);
  assert.equal(summary.source, "ai");
  assert.equal(summary.reviewPoints[0], "证据效力");
});

test("课后提交保存并展示一次性 AI 学习小结", async () => {
  const [workspace, student, migrationIndex] = await Promise.all([
    readFile(new URL("../server/diagnostic-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../app/student-views/wrong-book.tsx", import.meta.url), "utf8"),
    readFile(new URL("../db/migrations/index.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(workspace, /ai_summary_json/);
  assert.match(workspace, /learningSummaryService\.summarize/);
  assert.match(workspace, /completed && !learningSummary/);
  assert.match(student, /AI 学习小结/);
  assert.match(student, /exercise\.learningSummary/);
  assert.match(student, /activeReviewId/);
  assert.match(student, /postclass-review-index/);
  assert.match(student, /postclass-review-detail/);
  assert.match(student, /postclass-ai-summary-compact/);
  assert.doesNotMatch(student, /expandedReview/);
  assert.match(migrationIndex, /postclassLearningSummaryMigration/);
});
