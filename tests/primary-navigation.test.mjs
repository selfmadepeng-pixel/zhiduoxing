import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
function load(file, dependency) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  const moduleShim = { exports: {} };
  vm.runInNewContext(output, { module: moduleShim, exports: moduleShim.exports, require: id => id === "../navigation" ? dependency : id === "../teacher-context" ? { useTeacherContext: () => null } : require(id) });
  return moduleShim.exports;
}
const navigation = load("../app/navigation.ts");
const { PrimaryNavigation, LearningTools, TeacherSectionNavigation, teacherSectionGroups } = load("../app/components/primary-navigation.tsx", navigation);

test("student and teacher have exactly two and three primary spaces", () => {
  for (const [role, expected] of [["student", ["当前学习", "成果与成长"]], ["teacher", ["教学工作台", "内容中心", "记录与分析"]]]) {
    assert.deepEqual(Array.from(navigation.primarySpaces[role], item => item.label), expected);
    const html = renderToStaticMarkup(React.createElement(PrimaryNavigation, { role, view: role === "teacher" ? "workorders" : "path", go() {}, onHelp() {} }));
    assert.equal((html.match(/aria-current="page"/g) || []).length, 1);
    assert.ok(html.includes(`aria-label="${role === "teacher" ? "教师" : "学生"}主导航"`));
  }
});

test("student header shows the signed-in student identity", () => {
  const html = renderToStaticMarkup(React.createElement(PrimaryNavigation, { role: "student", view: "overview", go() {}, onHelp() {}, onLogout() {}, user: { realName: "陈雨桐" } }));
  assert.match(html, /陈雨桐/);
  assert.match(html, />退出</);
  assert.doesNotMatch(html, />个人设置</);
});

test("student learning labels use one vocabulary across navigation data", () => {
  const labels = navigation.studentNavGroups.flatMap(group => Array.from(group.items, item => item.label));
  for (const label of ["案例任务", "任务确认", "快速诊断", "学习支持", "任务路线", "AI 帮助", "课后检测", "成长画像"]) assert.ok(labels.includes(label));
  for (const retired of ["任务唤醒", "能力诊断", "任务实施路线", "AI 智伴学", "课后提升"]) assert.ok(!labels.includes(retired));
});

test("existing deep links stay permitted and select their parent space", () => {
  for (const [role, path, expected] of [["teacher", "/teacher/work-orders", "runs"], ["teacher", "/teacher/questions", "cases"], ["teacher", "/teacher/capabilities", "capabilities"], ["student", "/student/postclass", "overview"], ["student", "/student/profile", "profile"]]) {
    assert.equal(navigation.primarySpaceFor(role, navigation.permittedView(path, role)), expected);
  }
  assert.equal(navigation.primarySpaceFor("student", "settings"), null);
});

test("primary-space buttons invoke existing navigation and every learning step stays reachable", () => {
  const clicked = [];
  const tree = PrimaryNavigation({ role: "teacher", view: "runs", go: view => clicked.push(view), onHelp() {} });
  const nav = tree.props.children.find(child => child.type === "nav");
  nav.props.children[1].props.onClick();
  assert.deepEqual(clicked, ["cases"]);
  const html = renderToStaticMarkup(React.createElement(LearningTools, { view: "overview", go() {} }));
  for (const label of ["学习首页", "案例任务", "任务确认", "快速诊断", "学习支持", "任务路线", "AI 帮助", "课后检测"]) assert.match(html, new RegExp(label));
  assert.match(html, /aria-label="本轮学习导航"/);
  for (const phase of ["课前", "课中", "课后"]) assert.match(html, new RegExp(`aria-label="${phase}学习阶段"`));
  assert.equal((html.match(/student-phase-actions/g) || []).length, 3);
  assert.equal((html.match(/aria-current="page"/g) || []).length, 1);
  assert.equal(LearningTools({ view: "profile", go() {} }), null);
});

test("teacher secondary navigation does not duplicate in-page workflows", () => {
  assert.deepEqual(Array.from(teacherSectionGroups, group => [group.label, Array.from(group.items, item => item.label)]), [
    ["本轮教学", ["备课与发布", "课堂运行", "成果审核"]],
    ["教学内容", ["案例库", "题库", "资源库"]],
    ["记录分析", ["能力记录", "学情预警", "分层名单"]],
  ]);
  const html = renderToStaticMarkup(React.createElement(TeacherSectionNavigation, { view: "workorders", go() {} }));
  assert.match(html, /aria-label="教师功能导航"/);
  assert.equal((html.match(/aria-current="page"/g) || []).length, 1);
  assert.match(html, /当前教学包/);
  assert.match(html, /本轮概况/);
  assert.match(html, /本班暂无教学轮次/);
  assert.doesNotMatch(html, /暂停轮次/);
});
