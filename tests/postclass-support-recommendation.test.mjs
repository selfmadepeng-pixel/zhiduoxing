import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { buildPostclassSupportProfile, createRecommendationService } from "../server/resource-recommendation-service.mjs";

test("课后低于80分时只形成一条可解释的智帮扶缺口", () => {
  const profile = buildPostclassSupportProfile({
    score: 60,
    details: [
      { questionId: 1, correct: false, knowledgePoint: "工期索赔测算" },
      { questionId: 2, correct: true, knowledgePoint: "责任判断" },
      { questionId: 3, correct: false, knowledgePoint: "共同延误" },
    ],
  });
  assert.deepEqual(profile.wrongPoints, ["工期索赔测算", "共同延误"]);
  assert.equal(profile.capabilityCode, "CLM-TIME");
  assert.equal(profile.targetScore, 80);
  assert.match(profile.reason, /课后练习 60 分/);
});

test("课后达到80分或没有错题时不生成智帮扶建议", () => {
  assert.equal(buildPostclassSupportProfile({ score: 80, details: [{ correct: false }] }), null);
  assert.equal(buildPostclassSupportProfile({ score: 60, details: [{ correct: true }] }), null);
});

test("智帮扶优先使用当前教学实例配置资源并保持待教师确认", async () => {
  const calls = [];
  const pool = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes("FROM users")) return [[{ id: 9, class_name: "工程管理 2401 班" }]];
      if (sql.includes("FROM learning_progress")) return [[{ diagnostic_level: "growth" }]];
      if (sql.includes("FROM diagnostic_assignments a")) return [[{ id: 77, title: "巩固提升包", diagnostic_level: "growth" }]];
      if (sql.includes("INSERT INTO resource_recommendations")) return [{ affectedRows: 1 }];
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };
  const service = createRecommendationService(pool);
  const result = await service.generateFromPostclass(9, {
    id: 31,
    score: 50,
    details: [{ questionId: 6, correct: false, knowledgePoint: "费用索赔计算" }],
  });
  assert.equal(result.length, 1);
  assert.equal(result[0].packageId, 77);
  assert.equal(result[0].evidenceType, "postclass");
  assert.equal(result[0].capabilityCode, "CLM-COST");
  const insert = calls.find(call => call.sql.includes("INSERT INTO resource_recommendations"));
  assert.ok(insert);
  assert.match(insert.sql, /'pending'/);
  assert.equal(insert.params[6], "postclass");
  assert.equal(insert.params[7], 31);
});

test("教师在现有支持建议页审核课后智帮扶，不增加独立菜单", async () => {
  const page = await readFile(new URL("../app/teacher-views/resource-center.tsx", import.meta.url), "utf8");
  assert.match(page, /SMART SUPPORT · 智帮扶/);
  assert.match(page, /当前 \{rec\.currentScore\} \/ 目标 \{rec\.targetScore\}/);
  assert.match(page, /确认并推送/);
  assert.match(page, /evidenceType === "postclass"/);
  assert.doesNotMatch(page, /智帮扶中心/);
});

test("学生课后结果页只显示一张智帮扶卡并进入现有学习支持", async () => {
  const [page, workspace, service, api] = await Promise.all([
    readFile(new URL("../app/student-views/wrong-book.tsx", import.meta.url), "utf8"),
    readFile(new URL("../server/diagnostic-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/resource-recommendation-service.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/index.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(page, /postclass-smart-support/);
  assert.match(page, /本轮只补这一项/);
  assert.match(page, /等待老师确认后推送/);
  assert.match(page, /go\("kit"\)/);
  assert.match(workspace, /evidence_type='postclass'/);
  assert.match(workspace, /learningSummary, support/);
  assert.match(service, /student_learning_run_id/);
  assert.match(api, /result\.exercise\?\.completed && !result\.exercise\.support/);
  assert.match(api, /历史课后智帮扶建议补建失败/);
});
