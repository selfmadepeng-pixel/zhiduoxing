import assert from "node:assert/strict";
import test from "node:test";

import { createCaseWorkspace } from "../server/case-workspace.mjs";

test("teacher case list uses PostgreSQL-safe recommendation aggregation", async () => {
  const row = {
    id: 1,
    case_code: "CASE-QA",
    unit_code: "UNIT-04",
    lifecycle_status: "draft",
    origin: "manual",
    hot_topic: "合同风险",
    project_name: "测试项目",
    dispute_title: "测试争议",
    contract_name: "施工合同",
    contract_amount: 1000,
    claim_amount: 80,
    role_title: "合约专员",
    background: "用于验证案例列表查询。",
    deliverable_name: "研判意见",
    deliverable_format: "一页报告",
    deadline: new Date("2026-08-17T00:00:00Z"),
    status: "待研判",
    review_comment: null,
    learning_objectives_json: [],
    parties_json: [],
    events_json: [],
    tasks_json: [],
    source_notes_json: [],
    created_at: new Date("2026-08-10T00:00:00Z"),
    reviewed_at: null,
    published_at: null,
    creator_name: "测试教师",
    recommended_count: 3,
  };
  const pool = {
    async execute(sql) {
      if (sql.includes("FROM business_cases c")) {
        assert.doesNotMatch(sql, /GROUP BY\s+c\.id/i);
        assert.match(sql, /recommended_count/i);
        return [[row]];
      }
      if (sql.includes("FROM case_evidence")) return [[]];
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  const result = await createCaseWorkspace(pool).listCases({ class_name: "工程管理 2401 班" });

  assert.equal(result.cases.length, 1);
  assert.equal(result.cases[0].creatorName, "测试教师");
  assert.equal(result.cases[0].recommendedCount, 3);
});
