import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../app/teacher-context.tsx", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
const moduleShim = { exports: {} };
vm.runInNewContext(compiled, { module: moduleShim, exports: moduleShim.exports, require, URL, URLSearchParams });
const { restoreTeacherSelection, teacherSelectionParams, teacherReadUrl } = moduleShim.exports;
const plain = value => JSON.parse(JSON.stringify(value));

test("same-name classes remain distinct by stable ID in preference and request", () => {
  for (const classId of [11, 22]) {
    const selected = restoreTeacherSelection({ classId, className: "造价一班", runId: 9 }, ["造价一班"], "造价一班");
    assert.deepEqual(plain(selected), { classId, className: "造价一班", runId: 9 });
    assert.equal(teacherSelectionParams(selected).toString(), `classId=${classId}&runId=9`);
  }
});

test("legacy name-only preferences preserve authorized historical selection", () => {
  assert.deepEqual(plain(restoreTeacherSelection({ className: "二班", runId: 8 }, ["一班", "二班"], "一班")), { classId: null, className: "二班", runId: 8 });
  assert.deepEqual(plain(restoreTeacherSelection({ className: "已移交班级", runId: 8 }, ["一班"], "一班")), { classId: null, className: "一班", runId: null });
});

test("renamed classes resolve through ID without sending obsolete name", () => {
  const selected = restoreTeacherSelection({ classId: 22, className: "旧名称", runId: 8 }, ["新名称"], "新名称");
  assert.equal(teacherSelectionParams(selected).toString(), "classId=22&runId=8");
  const normalized = { ...selected, className: "服务器新名称" };
  assert.equal(teacherSelectionParams(normalized).toString(), teacherSelectionParams(selected).toString());
});

test("malformed storage IDs are discarded and current-round recovery removes run ID", () => {
  const selected = restoreTeacherSelection({ classId: -1, className: "一班", runId: "9 OR 1=1" }, ["一班"], "一班");
  assert.deepEqual(plain(selected), { classId: null, className: "一班", runId: null });
  assert.equal(teacherSelectionParams({ classId: 22, className: "一班", runId: null }).toString(), "classId=22");
  assert.deepEqual(plain(restoreTeacherSelection(null, ["一班"], "一班")), { classId: null, className: "一班", runId: null });
});

test("shared scope overrides stale request identifiers including empty round", () => {
  const scope = { userId: 1, classId: 22, className: "一班", runId: 88, status: "draft" };
  const url = new URL(teacherReadUrl("/api/teacher/teaching-runs?classId=11&runId=77", scope), "http://localhost");
  assert.equal(url.searchParams.get("classId"), "22");
  assert.equal(url.searchParams.get("runId"), "88");
  const empty = new URL(teacherReadUrl("/api/teacher/work-order?runId=77", { ...scope, runId: null }), "http://localhost");
  assert.equal(empty.searchParams.has("runId"), false);
  assert.equal(teacherReadUrl("/api/student/session-context", scope), "/api/student/session-context");
});

test("cancelled teaching runs are read-only historical context", () => {
  assert.match(source, /\["archived", "cancelled", "completed", "paused"\]/);
  assert.match(source, /item\.status === "cancelled" \? " · 已取消"/);
});
