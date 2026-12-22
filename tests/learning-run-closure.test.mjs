import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { deriveLearningRunClosure } from "../server/learning-run-closure-service.mjs";

test("成果未审核时学习实例保持开放", () => {
  const closure = deriveLearningRunClosure({ requiredResourcesTotal: 1, requiredResourcesCompleted: 1 });
  assert.equal(closure.closureStatus, "open");
  assert.equal(closure.label, "等待成果审核");
});

test("旧规则轮次保留审核关闭语义，不被新规则追溯撤销", () => {
  const closure = deriveLearningRunClosure({
    workOrderReviewed: true,
    requiredResourcesTotal: 2,
    requiredResourcesCompleted: 1,
    submittedInterventions: 1,
    unresolvedWrongQuestions: 1,
    pendingSupplementalDiagnosis: 1,
  });
  assert.equal(closure.closureStatus, "completed");
  assert.equal(closure.isComplete, true);
  assert.equal(closure.requiredResources.pending, 1);
  assert.equal(closure.interventions.pending, 1);
  assert.equal(closure.wrongQuestions.unresolved, 1);
  assert.equal(closure.supplementalDiagnosis.pending, 1);
});

test("新规则要求审核、必做材料和课后练习全部完成", () => {
  const closure = deriveLearningRunClosure({ policyVersion: 2, workOrderReviewed: true,
    requiredResourcesTotal: 2, requiredResourcesCompleted: 1, requiredExercisesTotal: 1 });
  assert.equal(closure.closureStatus, "remediation");
  assert.equal(closure.isComplete, false);
  assert.deepEqual(closure.requiredTasks, { total: 4, completed: 2, pending: 2, percent: 50 });
});

test("错题、旧干预和 AI 不成为新规则必做完成门槛", () => {
  const closure = deriveLearningRunClosure({ policyVersion: 2, workOrderReviewed: true,
    requiredExercisesTotal: 1, requiredExercisesCompleted: 1, openInterventions: 3, unresolvedWrongQuestions: 8 });
  assert.equal(closure.isComplete, true);
  assert.equal(closure.requiredTasks.percent, 100);
});

test("零课后任务也不能绕过成果审核，补充诊断完成后才关闭", () => {
  assert.equal(deriveLearningRunClosure({ policyVersion: 2 }).requiredTasks.percent, 0);
  assert.equal(deriveLearningRunClosure({ policyVersion: 2, workOrderReviewed: true, supplementalDiagnosisTotal: 1, pendingSupplementalDiagnosis: 1 }).isComplete, false);
  assert.equal(deriveLearningRunClosure({ policyVersion: 2, workOrderReviewed: true, supplementalDiagnosisTotal: 1 }).isComplete, true);
});

test("全部必要证据完成后才关闭学生学习实例", () => {
  const closure = deriveLearningRunClosure({ workOrderReviewed: true, requiredResourcesTotal: 2, requiredResourcesCompleted: 2 });
  assert.equal(closure.closureStatus, "completed");
  assert.equal(closure.isComplete, true);
});

test("学生首页和持久化更新共用唯一关闭状态服务", async () => {
  const [service, session] = await Promise.all([
    readFile(new URL("../server/learning-run-closure-service.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/session-context.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(session, /calculateLearningRunClosure\(pool, currentRun\.id\)/);
  assert.match(service, /UPDATE student_learning_runs SET closure_status=\?/);
  assert.match(service, /student_wrong_questions WHERE student_learning_run_id=\?/);
  assert.match(service, /p\.title='案例切换补充诊断'/);
});

test("教师成果审核、能力重算和关闭状态在同一事务提交", async () => {
  const workspace = await readFile(new URL("../server/work-order-workspace.mjs", import.meta.url), "utf8");
  const reviewStart = workspace.indexOf("async function reviewSubmission");
  const capabilityIndex = workspace.indexOf("recalculateStudentCapabilities(connection", reviewStart);
  const closureIndex = workspace.indexOf("recalculateLearningRunClosure(connection", capabilityIndex);
  const commitIndex = workspace.indexOf("await connection.commit();", closureIndex);
  assert.ok(reviewStart >= 0 && capabilityIndex > reviewStart);
  assert.ok(closureIndex > capabilityIndex);
  assert.ok(commitIndex > closureIndex);
});

test("资源、补救和诊断写入都在提交事务前刷新唯一闭环", async () => {
  const [resource, capability, diagnosis, teacher] = await Promise.all([
    readFile(new URL("../server/resource-learning-service.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/capability-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/diagnostic-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/teacher-workspace.mjs", import.meta.url), "utf8"),
  ]);
  for (const source of [resource, capability, diagnosis, teacher]) assert.match(source, /recalculateLearningRunClosure/);
  const transferStart = resource.indexOf("async function submitTransferTask");
  const transferClosure = resource.indexOf("recalculateLearningRunClosure(client", transferStart);
  assert.ok(transferClosure > transferStart);
  assert.ok(resource.indexOf('await client.query("COMMIT")', transferClosure) > transferClosure);
  const reviewStart = capability.indexOf("async function reviewInterventionEvidence");
  const reviewClosure = capability.indexOf("recalculateLearningRunClosure(connection", reviewStart);
  assert.ok(reviewClosure > reviewStart);
  assert.ok(capability.indexOf("await connection.commit();", reviewClosure) > reviewClosure);
  const diagnosisStart = diagnosis.indexOf("async function submitDiagnosis");
  const diagnosisClosure = diagnosis.indexOf("recalculateLearningRunClosure(conn", diagnosisStart);
  assert.ok(diagnosisClosure > diagnosisStart);
  assert.ok(diagnosis.indexOf("await conn.commit();", diagnosisClosure) > diagnosisClosure);
  const pushStart = teacher.indexOf("async function pushResource");
  const pushClosure = teacher.indexOf("recalculateLearningRunClosure(connection", pushStart);
  assert.ok(pushClosure > pushStart);
  assert.ok(teacher.indexOf("await connection.commit();", pushClosure) > pushClosure);
});
