import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const exactStudentOverview = await readFile(new URL("../app/student/overview/page.tsx", import.meta.url), "utf8");
const catchAll = await readFile(new URL("../app/[...segments]/page.tsx", import.meta.url), "utf8");

test("exact student overview and catch-all routes share the root application entry", () => {
  assert.equal(exactStudentOverview.trim(), 'export { default } from "../../page";');
  assert.equal(catchAll.trim(), 'export { default } from "../page";');
  assert.doesNotMatch(exactStudentOverview, /AppShell|OverviewBody|useSessionContext/);
});

