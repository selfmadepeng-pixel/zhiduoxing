import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("direct review and analysis routes use the same teacher class as the workbench", async () => {
  const page = await source("app/page.tsx");
  for (const component of ["TeacherWorkOrderPage", "TeacherCapabilityCenter"]) {
    // The callback arrow is part of the review route's JSX props.
    const line = page.split("\n").find(line => line.includes(`<${component} `));
    assert.ok(line, component);
    assert.match(line, /selectedClass=\{selectedTeacherClass\}/);
    assert.match(line, /setSelectedClass=\{setSelectedTeacherClass\}/);
  }
  const workbench = await source("app/teacher-views/teaching-workbench.tsx");
  assert.match(workbench, /<TeacherTeachingRuns[\s\S]+selectedClass=\{selectedClass\}[\s\S]+setSelectedClass=\{setSelectedClass\}/);
  assert.doesNotMatch(workbench, /TeacherWorkOrderPage/);
});

test("class change discards local review/analysis state and invalidates pending loads", async () => {
  for (const [file, component] of [["work-order", "ClassWorkOrderPanel"], ["capability-center", "ClassCapabilityCenter"]]) {
    const code = await source(`app/teacher-views/${file}.tsx`);
    assert.doesNotMatch(code, /\[selectedClass, setSelectedClass\]\s*=\s*useState/);
    assert.match(code, new RegExp(`<${component} key=\\{props.selectedClass\\} \\{\\.\\.\\.props\\} />`));
    assert.match(code, /alive\.current = false; loadVersion\.current \+= 1/);
    assert.match(code, /if \(!alive\.current \|\| version !== loadVersion\.current\) return;\s*setData/);
    assert.match(code, /if \(alive\.current && version === loadVersion\.current\) setLoading\(false\)/);
  }
});

test("review guards AI and save continuations and hydrates the auto-selected student's review", async () => {
  const code = await source("app/teacher-views/work-order.tsx");
  assert.match(code, /if \(!alive\.current \|\| selection !== selectionVersion\.current\) return;\s*const suggestion/);
  assert.match(code, /await load\(\);\s*if \(!alive\.current \|\| selection !== selectionVersion\.current\) return;/);
  assert.match(code, /selectedIdRef\.current = first\?\.id \|\| null;\s*setSelectedId\(selectedIdRef\.current\);\s*setReview\(first\?\.review/);
  assert.match(code, /export function TeacherWorkOrderPage\(props: WorkOrderProps\)/);
  assert.match(code, /<TeacherWorkOrderPanel \{\.\.\.props\} \/>/);
});
