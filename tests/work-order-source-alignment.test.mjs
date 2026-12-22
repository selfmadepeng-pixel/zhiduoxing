import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { gradeWork } from "../domain/work-order-policy.mjs";

const row = {
  warmup_json: JSON.stringify([{ id: "q1", answer: "A", explanation: "测试解析" }]),
  event_tasks_json: JSON.stringify([{ id: "e1", expectedClaimable: true, expectedDays: 3, expectedCost: 100, explanation: "测试事件" }]),
};
const event = {
  id: "e1", claimable: true, claimabilityChosen: true, responsibility: "owner",
  noticeStatus: "on_time", evidenceId: "E01", criticalImpact: true,
  overlapDays: 0, days: 3, cost: 100, reason: "业主责任；已在时限内通知；证据 E01",
};
const form = {
  eventOverview: "事件事实", claimBasis: "合同依据", timeCalculation: "净工期 3 天",
  costCalculation: "费用 100 元", evidenceList: "E01", claimRequest: "请求确认工期和费用",
};

test("四关成果以专业字段完整性为门槛，不要求课前题或最低字数", () => {
  const beforeCheck = gradeWork(row, { warmupAnswers: {}, eventAnalysis: [event], claimForm: form, reflection: "" });
  assert.equal(beforeCheck.responsibilityComplete, true);
  assert.equal(beforeCheck.eventsComplete, true);
  assert.equal(beforeCheck.claimComplete, true);
  assert.equal(beforeCheck.finalCheckComplete, false);
  assert.equal(beforeCheck.validation.canSubmit, false);

  const ready = gradeWork(row, { warmupAnswers: {}, eventAnalysis: [event], claimForm: { ...form, finalCheck: "confirmed" }, reflection: "" });
  assert.equal(ready.warmupComplete, false);
  assert.equal(ready.validation.canSubmit, true);

  const missingEvidence = gradeWork(row, { eventAnalysis: [{ ...event, evidenceId: "", reason: "" }], claimForm: form });
  assert.equal(missingEvidence.responsibilityComplete, false);
});

test("历史记录用完整结构化字段表达不具备索赔入口时仍可提交", () => {
  const legacyNegativeDecision = {
    id: "e1",
    claimable: false,
    claimabilityChosen: false,
    responsibility: "contractor",
    noticeStatus: "late",
    evidenceId: "E02",
    days: 0,
    cost: 0,
    reason: "承包人责任；通知可能逾期；证据 E02",
  };
  const result = gradeWork(row, {
    eventAnalysis: [legacyNegativeDecision],
    claimForm: { ...form, finalCheck: "confirmed" },
  });
  assert.equal(result.responsibilityComplete, true);
  assert.equal(result.eventsComplete, true);
  assert.equal(result.validation.canSubmit, true);
});

test("后端提交门槛对应四关证据且不再要求 AI、反思或字数", async () => {
  const source = await readFile(new URL("../server/work-order-workspace.mjs", import.meta.url), "utf8");
  assert.match(source, /请先补齐责任主体、索赔条件、通知程序和证据编号/);
  assert.match(source, /请先完成关键线路、重叠区间、净工期和费用计算/);
  assert.match(source, /请先形成完整的申请书草稿与证据目录/);
  assert.match(source, /请先完成提交前一致性核对/);
  assert.match(source, /stage >= 3 \? "final_check" : stage >= 2 \? "deliverable_draft" : "time_cost"/);
  assert.doesNotMatch(source, /请先完成任务实施的案例回顾、AI 支招/);
  assert.doesNotMatch(source, /请先完成职业反思/);
  assert.doesNotMatch(source, /各不少于 8 字/);
});

test("学生工作区自动装配前序证据并保留唯一最终提交动作", async () => {
  const page = await readFile(new URL("../app/student-views/learning-path.tsx", import.meta.url), "utf8");
  assert.match(page, /assembledFields/);
  assert.match(page, /eventOverview/);
  assert.match(page, /timeCalculation/);
  assert.match(page, /costCalculation/);
  assert.match(page, /建议总量不超过 350 字，不设最低字数/);
  assert.match(page, /workspace\.save\("final-check"/);
  assert.match(page, /eventAnalysis/);
  assert.match(page, /workspace\.submit\(\)/);
  assert.doesNotMatch(page, /workspace\.save\("reflection"/);
});
