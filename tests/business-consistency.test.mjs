import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readAppSource } from "./helpers/app-source.mjs";

const root = new URL("../", import.meta.url);
async function source(relativePath) { return readFile(new URL(relativePath, root), "utf8"); }

test("学生端统一使用当前案例、真实截止日期和四关成果进度", async () => {
  const session = await source("server/session-context.mjs");
  const teachingRun = await source("server/teaching-run-workspace.mjs");
  const overview = await source("app/student-views/overview.tsx");
  const header = await source("app/components/app-header.tsx");
  const page = await readAppSource();
  assert.match(session, /c\.deadline\s+AS\s+deadline_at/i);
  assert.match(session, /work_order_code\s+AS\s+code/i);
  assert.match(session, /const TOTAL_NODES = 4/);
  assert.match(page, /totalActivities\s*\?\?\s*4/);
  assert.match(teachingRun, /curriculum_project_name/);
  assert.match(teachingRun, /course_name/);
  assert.match(header, /studentRun\?\.projectName/);
  assert.doesNotMatch(header, /项目五 · 一带一路项目索赔/);
  assert.match(overview, /progress\.workOrderCompletion\?\.percent/);
  assert.match(overview, /学生只能查看，不能切换/);
  assert.doesNotMatch(overview, /visibleCases\.map/);
});

test("教师班级筛选由页面外壳统一管理并同步顶部与侧栏", async () => {
  const page = await readAppSource();
  assert.match(page, /selectedTeacherClass/);
  assert.match(page, /teacher\/snapshot\?class=/);
  assert.match(page, /activeClassName=/);
});

test("事件研判不能把纯数字或无意义短文本计为有效", async () => {
  const page = await readAppSource();
  const workOrder = await source("server/work-order-workspace.mjs");
  assert.match(page, /isValidEventReason/);
  assert.match(workOrder, /isValidEventReason/);
});

test("教师风险结论同时考虑预警和关键证据缺口", async () => {
  const page = await readAppSource();
  assert.match(page, /riskCount\s*=\s*alerts\.length\s*\+\s*\(missingEvidence\s*\?\s*1\s*:\s*0\)/);
});

test("题库种子按案例归类，并能修复历史错误归属", async () => {
  const diagnostics = await source("server/diagnostic-workspace.mjs");
  assert.match(diagnostics, /case_id\s*=\s*VALUES\(case_id\)/i);
  const start = diagnostics.indexOf("export async function seedDiagnostics");
  const end = diagnostics.indexOf("function parse", start);
  assert.doesNotMatch(diagnostics.slice(start, end), /道路修复|停电损失|挖掘机大修/);
});

test("事件理由语义校验拒绝纯数字，接受充分说明", async () => {
  const { isValidEventReason } = await import("../domain/work-order-policy.mjs");
  assert.equal(isValidEventReason("12345678901234567890"), false);
  assert.equal(isValidEventReason("本事件属于承包人自身设备维护责任，不应向发包人索赔。"), true);
});
