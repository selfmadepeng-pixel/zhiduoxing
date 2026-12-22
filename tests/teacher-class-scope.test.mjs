import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  TeacherClassScopeError,
  teacherManagedClasses,
  requireTeacherClass,
  requireTeacherStudentAccess,
  requireTeacherTeachingRunAccess,
} from "../server/teacher-class-scope.mjs";

test("teacher class scope supports persisted and public user shapes without global fallback", () => {
  assert.deepEqual(
    teacherManagedClasses({ managed_classes: ["造价 2401", "造价 2402"], class_name: "造价 2401" }),
    ["造价 2401", "造价 2402"],
  );
  assert.deepEqual(
    teacherManagedClasses({ managedClasses: ["工程 2401"], className: "工程 2401" }),
    ["工程 2401"],
  );
  assert.deepEqual(teacherManagedClasses({ managed_classes: [], class_name: "" }), []);
});

test("teacher class scope resolves the first assigned class and rejects another class", () => {
  const teacher = { managed_classes: ["造价 2401", "造价 2402"], class_name: "造价 2401" };
  assert.equal(requireTeacherClass(teacher), "造价 2401");
  assert.equal(requireTeacherClass(teacher, "造价 2402"), "造价 2402");
  assert.throws(
    () => requireTeacherClass(teacher, "工程 2401"),
    error => error instanceof TeacherClassScopeError && error.status === 403,
  );
});

test("a teacher with no assigned class cannot query student information", () => {
  assert.throws(
    () => requireTeacherClass({ managed_classes: [], class_name: "" }),
    error => error instanceof TeacherClassScopeError && /尚未.*分配/.test(error.message),
  );
});

test("direct student access is checked against the student's current class", async () => {
  const pool = {
    execute: async sql => sql.includes("FROM users") ? [[{ id: 31, class_name: "工程 2402" }]] : [[]],
  };
  await assert.rejects(
    requireTeacherStudentAccess(pool, { managed_classes: ["工程 2401"], class_name: "工程 2401" }, 31),
    error => error instanceof TeacherClassScopeError && error.status === 403,
  );
});

test("direct teaching-run access is revoked when its class is no longer assigned", async () => {
  const pool = {
    execute: async () => [[{ id: 88, class_name: "工程 2402" }]],
  };
  await assert.rejects(
    requireTeacherTeachingRunAccess(pool, { id: 7, managed_classes: ["工程 2401"], class_name: "工程 2401" }, 88),
    error => error instanceof TeacherClassScopeError && error.status === 403,
  );
});

test("teacher student-list route always applies one authorized class", async () => {
  const api = await readFile(new URL("../server/index.mjs", import.meta.url), "utf8");
  assert.match(api, /requireTeacherClass\(user, url\.searchParams\.get\("class"\)/);
  assert.doesNotMatch(api, /if \(className\) \{ query \+= " AND class_name = \?"/);
  assert.match(api, /requireTeacherClassId\(pool, user, className\)/);
  assert.match(api, /cm\.class_id=\?/);
  assert.match(api, /requireTeacherTeachingRunAccess\(pool, user, teachingRunId\)/);
  assert.doesNotMatch(api, /SELECT DISTINCT class_name FROM users/);
});
