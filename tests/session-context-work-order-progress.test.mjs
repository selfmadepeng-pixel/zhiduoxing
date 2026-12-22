import assert from "node:assert/strict";
import test from "node:test";

import { deriveSessionWorkOrderProgress } from "../server/session-context.mjs";

const workOrder = {
  warmup_json: JSON.stringify([{ id: "basis", answer: "yes", explanation: "test" }]),
  event_tasks_json: JSON.stringify([{ id: "event-1", expectedClaimable: true, expectedDays: 2, expectedCost: 0, explanation: "test" }]),
};

const responsibility = {
  id: "event-1",
  claimable: true,
  claimabilityChosen: true,
  responsibility: "owner",
  noticeStatus: "on_time",
  evidenceId: "E01",
  days: 0,
  cost: 0,
  reason: "业主责任；已在时限内通知；证据 E01",
};

const claimForm = {
  eventOverview: "系统装配的事件事实",
  claimBasis: "合同变更条款适用",
  timeCalculation: "净工期 2 天",
  costCalculation: "暂无费用主张",
  evidenceList: "E01",
  claimRequest: "请求确认工期顺延 2 天",
};

test("学生会话按照四个成果关卡推进", () => {
  const base = { status: "draft", warmup_answers_json: {}, event_analysis_json: [], claim_form_json: {} };
  assert.equal(deriveSessionWorkOrderProgress(workOrder, base).currentNodeIndex, 1);

  const gateOne = deriveSessionWorkOrderProgress(workOrder, { ...base, event_analysis_json: [responsibility] });
  assert.equal(gateOne.grading.responsibilityComplete, true);
  assert.equal(gateOne.grading.completionPercent, 25);
  assert.equal(gateOne.currentNodeIndex, 2);

  const calculated = { ...responsibility, criticalImpact: true, days: 2 };
  const gateTwo = deriveSessionWorkOrderProgress(workOrder, { ...base, event_analysis_json: [calculated] });
  assert.equal(gateTwo.grading.eventsComplete, true);
  assert.equal(gateTwo.grading.completionPercent, 50);
  assert.equal(gateTwo.currentNodeIndex, 3);

  const gateThree = deriveSessionWorkOrderProgress(workOrder, { ...base, event_analysis_json: [calculated], claim_form_json: claimForm });
  assert.equal(gateThree.grading.claimComplete, true);
  assert.equal(gateThree.grading.completionPercent, 75);
  assert.equal(gateThree.currentNodeIndex, 4);

  const final = deriveSessionWorkOrderProgress(workOrder, { ...base, event_analysis_json: [calculated], claim_form_json: { ...claimForm, finalCheck: "confirmed" } });
  assert.equal(final.grading.finalCheckComplete, true);
  assert.equal(final.grading.completionPercent, 100);
  assert.equal(final.currentNodeIndex, 4);
});
