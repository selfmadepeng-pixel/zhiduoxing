import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { createWrongQuestionWorkspace } from "../server/wrong-question-workspace.mjs";

test("错题只能通过后端判分完成，学生不能直接标记掌握", async () => {
  const workspace = createWrongQuestionWorkspace({});
  assert.equal(workspace.markMastered, undefined);

  const [serverSource, studentSource] = await Promise.all([
    readFile(new URL("../server/index.mjs", import.meta.url), "utf8"),
    readFile(new URL("../app/student-views/wrong-book.tsx", import.meta.url), "utf8"),
  ]);

  assert.doesNotMatch(serverSource, /wrongMasterMatch|markMastered/);
  assert.doesNotMatch(studentSource, /标记掌握|wrong-questions\/\$\{id\}\/master/);
});

test("两次错题练习结束后由学生自行回顾，不再生成教师接管任务", async () => {
  const [workspaceSource, serverSource, teacherSource] = await Promise.all([
    readFile(new URL("../server/wrong-question-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/index.mjs", import.meta.url), "utf8"),
    readFile(new URL("../app/teacher-views/utility.tsx", import.meta.url), "utf8"),
  ]);
  assert.doesNotMatch(workspaceSource, /resolveTeacherAttention|wrong_practice_limit/);
  assert.match(workspaceSource, /selfReview/);
  assert.match(workspaceSource, /回到错题页对照原题、答案和解析自行回顾/);
  assert.match(workspaceSource, /recalculateStudentCapabilities\(connection/);
  assert.match(workspaceSource, /recalculateLearningRunClosure\(connection/);
  assert.ok(workspaceSource.indexOf("recalculateLearningRunClosure(connection") < workspaceSource.lastIndexOf("connection.commit()"));
  assert.match(serverSource, /教师错题接管已停用/);
  assert.doesNotMatch(teacherSource, /复测达标|顺延关注|resolveWrongQuestion/);
});

test("教师快照只保留课堂进度、成果审核和过程预警待办", async () => {
  const [workspaceSource, typesSource] = await Promise.all([
    readFile(new URL("../server/teacher-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../app/types.ts", import.meta.url), "utf8"),
  ]);
  for (const source of [workspaceSource, typesSource]) {
    assert.doesNotMatch(source, /averageThinking|guardrailHits|interventionReviews|resourceEscalations/);
  }
  assert.doesNotMatch(workspaceSource, /tutor_conversation_messages|capability_interventions ci/);
  assert.match(workspaceSource, /workOrders:[\s\S]*alerts:[\s\S]*missingEvidence:/);
});
