import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { createQuestionGenerator } from "../server/ai-question-generator.mjs";
import { createDiagnosticWorkspace } from "../server/diagnostic-workspace.mjs";

const generatedQuestion = {
  stem: "审查合同风险分配时，应优先核对什么？",
  options: ["合同条款", "宣传材料", "口头期望", "无关项目资料"],
  correctIndex: 0,
  correctAnswers: [],
  difficulty: "growth",
  explanation: "合同条款是判断风险分配的直接依据。",
  tags: ["单选题", "课前诊断"],
  questionKind: "concept",
  knowledgePoint: "合同风险分配",
};

test("AI generator creates a self-contained prompt when no case is supplied", async () => {
  let completionRequest;
  const generator = createQuestionGenerator({
    client: {
      configured: true,
      provider: "test",
      async complete(request) {
        completionRequest = request;
        return { content: JSON.stringify({ questions: [generatedQuestion] }) };
      },
    },
  });

  const questions = await generator.generate(null, {
    count: 1,
    purpose: "diagnosis",
    questionType: "single_choice",
    knowledgePoint: "合同风险分配",
    difficulty: "growth",
  });

  assert.equal(questions.length, 1);
  assert.match(completionRequest.messages[0].content, /可跨案例复用的通用题/);
  assert.match(completionRequest.messages[1].content, /通用题/);
  assert.doesNotMatch(completionRequest.messages[1].content, /案例：null/);
});

test("AI common questions are stored without a case id", async () => {
  const calls = [];
  let generatorContext = "not-called";
  const pool = {
    async execute(sql, params = []) {
      calls.push({ sql, params });
      return [{ affectedRows: 1 }];
    },
    async query() {
      throw new Error("common question generation must not query a fallback case");
    },
  };
  const generator = {
    configured: true,
    async generate(context) {
      generatorContext = context;
      return [generatedQuestion];
    },
  };
  const workspace = createDiagnosticWorkspace(pool, generator);

  const result = await workspace.generateQuestions(
    { id: 7 },
    { caseScope: "common", questionType: "single_choice", purpose: "diagnosis" },
  );

  const insert = calls.find(call => call.sql.includes("INSERT INTO diagnostic_questions"));
  assert.equal(generatorContext, null);
  assert.equal(insert.params[1], null);
  assert.match(result.message, /通用题待审核草稿/);
});

test("question bank UI lets teachers choose AI common questions", () => {
  const source = fs.readFileSync(new URL("../app/teacher-views/question-bank.tsx", import.meta.url), "utf8");
  assert.match(source, /AI QUESTION GENERATION/);
  assert.match(source, /通用题（不绑定案例）/);
  assert.match(source, /caseScope:aiCaseId\?"case":"common"/);
  assert.match(source, /setScopeFilter\(aiCaseId\?"current":"common"\)/);
  assert.match(source, /await load\(true\)/);
  assert.doesNotMatch(source, /busy==="ai"\|\|!aiCaseId/);
});
