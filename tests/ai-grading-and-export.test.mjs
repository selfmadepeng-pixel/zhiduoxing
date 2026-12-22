import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { buildRuleBasedReview } from "../server/ai-grading-service.mjs";

test("AI不可用时仍能生成有边界的量规建议，但不自动完成教师审核", () => {
  const suggestion = buildRuleBasedReview({
    warmupScore: 80, timeClaimDays: 9, costClaimAmount: 3600,
    claimForm: { eventOverview: "事件事实和责任完整", claimBasis: "依据合同条款", timeCalculation: "5+3+1=9天", costCalculation: "2700+900=3600元", evidenceList: "E01、E02、E03、E04", claimRequest: "请求工期9天费用3600元" },
    reflection: "本次任务让我认识到程序时限、证据保全和诚实申报同样重要。",
  });
  assert.ok(suggestion.knowledgeScore >= 0 && suggestion.knowledgeScore <= 30);
  assert.ok(suggestion.abilityScore >= 0 && suggestion.abilityScore <= 50);
  assert.ok(suggestion.qualityScore >= 0 && suggestion.qualityScore <= 20);
  assert.match(suggestion.comment, /建议|核对/);
  assert.equal(suggestion.requiresTeacherReview, true);
});

test("成果审核页提供AI建议、教师确认和申请书导出", async () => {
  const ui = await readFile(new URL("../app/teacher-views/work-order.tsx", import.meta.url), "utf8");
  const api = await readFile(new URL("../server/index.mjs", import.meta.url), "utf8");
  assert.match(ui, /AI 辅助批改/);
  assert.match(ui, /AI 建议仅供参考/);
  assert.match(ui, /导出索赔申请书/);
  assert.match(ui, /application\/msword/);
  assert.match(api, /\/ai-review/);
});
