import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const hooksSource = readFileSync(new URL("../app/hooks.ts", import.meta.url), "utf8");
const teacherContextSource = readFileSync(new URL("../app/teacher-context.tsx", import.meta.url), "utf8");

test("teacher snapshot refetches whenever the selected class changes", () => {
  assert.match(hooksSource, /}, \[className\]\);/, "the snapshot effect must depend on className");
});

test("teacher class selector keeps every managed class as an option", () => {
  assert.doesNotMatch(teacherContextSource, /ctx\.classes\.filter\([^\n]+className/);
  assert.match(teacherContextSource, /ctx\.classes\.map\(/);
});
