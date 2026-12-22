import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createDiagnosticWorkspace, gradeDiagnosticAnswer } from "../server/diagnostic-workspace.mjs";
import { readAppSource } from "./helpers/app-source.mjs";

test("calculation questions accept numeric answers inside the configured tolerance", () => {
  const question = { answer_type: "calculation", numeric_answer: "2700", answer_tolerance: "0.5" };
  assert.equal(gradeDiagnosticAnswer(question, "2700.4"), true);
  assert.equal(gradeDiagnosticAnswer(question, "2700.6"), false);
  assert.equal(gradeDiagnosticAnswer(question, "not-a-number"), false);
});

test("single-choice questions retain index-based grading", () => {
  assert.equal(gradeDiagnosticAnswer({ answer_type: "single_choice", correct_index: 2 }, 2), true);
  assert.equal(gradeDiagnosticAnswer({ answer_type: "single_choice", correct_index: 2 }, 1), false);
});

test("manual calculation question creation persists answer metadata without fake options", async () => {
  const inserts = [];
  const pool = {
    async execute(sql, params = []) {
      if (sql.startsWith("SELECT id FROM business_cases")) return [[{ id: 9 }]];
      if (sql.startsWith("INSERT INTO diagnostic_questions")) {
        inserts.push({ sql, params });
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    async query() { return [[{ id: 9 }]]; },
  };
  const workspace = createDiagnosticWorkspace(pool, { configured: false });
  await workspace.createManualQuestion({ id: 3 }, {
    caseId: 9,
    stem: "5 + 3 + 1 等于多少？",
    answerType: "calculation",
    numericAnswer: 9,
    answerUnit: "天",
    answerTolerance: 0,
    knowledgePoint: "工期计算",
    questionKind: "transfer",
    difficulty: "growth",
    explanation: "合计为 9 天。",
  });
  assert.equal(inserts.length, 1);
  assert.match(inserts[0].sql, /answer_type,numeric_answer,answer_unit,answer_tolerance/);
  assert.equal(inserts[0].params[3], "diagnosis");
  assert.equal(inserts[0].params[4], "calculation");
  assert.equal(inserts[0].params[7], "calculation");
  assert.equal(inserts[0].params[8], 9);
  assert.equal(inserts[0].params[9], "天");
  assert.equal(inserts[0].params[12], "[]");
});

test("manual post-class questions preserve the requested presentation type and usage", async () => {
  const inserts = [];
  const pool = {
    async execute(sql, params = []) {
      if (sql.startsWith("SELECT id FROM business_cases")) return [[{ id: 9 }]];
      if (sql.startsWith("INSERT INTO diagnostic_questions")) { inserts.push({ sql, params }); return [{ affectedRows: 1 }]; }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    async query() { return [[{ id: 9 }]]; },
  };
  const workspace = createDiagnosticWorkspace(pool, { configured: false });
  await workspace.createManualQuestion({ id: 3 }, {
    caseId: 9, questionUsage: "postclass", presentationType: "multiple_choice",
    stem: "哪些材料能形成采购成本证据链？", options: ["采购合同", "发票", "付款凭证", "宣传册"],
    correctAnswers: [0, 1, 2], knowledgePoint: "采购证据", questionKind: "transfer", difficulty: "growth",
  });
  assert.equal(inserts[0].params[3], "postclass");
  assert.equal(inserts[0].params[4], "multiple_choice");
  assert.equal(inserts[0].params[5], "[0,1,2]");
});

test("teacher creation, student answering and work-order seeds expose calculation questions", async () => {
  const [page, diagnostic, workOrder, schemaMigration] = await Promise.all([
    readAppSource(),
    readFile(new URL("../server/diagnostic-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/work-order-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../db/migrations/001_initial_schema.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(page, /<option value="calculation">计算题<\/option>/);
  assert.match(page, /diagnosis-calculation-answer/);
  assert.match(schemaMigration, /answer_type ENUM\('single_choice','calculation'\)/);
  assert.match(diagnostic, /gradeDiagnosticAnswer\(row,answers\[i\]\)/);
  assert.match(diagnostic, /与标准结果/);
  assert.doesNotMatch(diagnostic, /rows\.filter\(row => row\.answer_type !== "calculation"\)/);
  assert.match(workOrder, /WO522-DQ-06/);
  assert.match(workOrder, /WO522-DQ-07/);
});
