import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createAdminWorkspace, AdminWorkspaceError } from "../server/admin-workspace.mjs";

function createHarness({ teacherExists = true } = {}) {
  const calls = [];
  let classId = 40;
  const connection = {
    beginTransaction: async () => calls.push({ type: "begin" }),
    commit: async () => calls.push({ type: "commit" }),
    rollback: async () => calls.push({ type: "rollback" }),
    release: () => calls.push({ type: "release" }),
    execute: async (sql, params = []) => {
      calls.push({ type: "execute", sql, params });
      if (/SELECT id FROM users WHERE id=.*role='teacher'/.test(sql)) return [teacherExists ? [{ id: 7 }] : []];
      if (/SELECT id,name FROM teaching_classes/.test(sql)) return [[{ id: classId++, name: params[0] }]];
      if (/SELECT class_id FROM class_memberships/.test(sql)) return [[]];
      return [{ affectedRows: 1, insertId: 0 }];
    },
    query: async (sql, params = []) => {
      calls.push({ type: "query", sql, params });
      return [{ affectedRows: 1, insertId: 0 }];
    },
  };
  const pool = { getConnection: async () => connection };
  return { workspace: createAdminWorkspace(pool, { hashPassword: () => "hash" }), calls };
}

test("administrator replaces a teacher's class assignments atomically", async () => {
  const { workspace, calls } = createHarness();
  const result = await workspace.updateTeacherClasses(7, {
    managedClasses: ["工程管理 2402 班", "工程管理 2401 班", "工程管理 2402 班"],
  });

  assert.deepEqual(result.managedClasses, ["工程管理 2402 班", "工程管理 2401 班"]);
  assert.equal(calls.filter(call => call.type === "commit").length, 1);
  assert.equal(calls.filter(call => call.type === "rollback").length, 0);
  const userUpdate = calls.find(call => call.type === "query" && /UPDATE users SET class_name/.test(call.sql));
  assert.deepEqual(userUpdate.params, ["工程管理 2402 班", ["工程管理 2402 班", "工程管理 2401 班"], 7]);
  const memberships = calls.filter(call => call.type === "execute" && /INSERT INTO class_memberships/.test(call.sql));
  assert.equal(memberships.length, 2);
});

test("administrator may clear all teacher class assignments", async () => {
  const { workspace, calls } = createHarness();
  const result = await workspace.updateTeacherClasses(7, { managedClasses: [] });
  assert.deepEqual(result.managedClasses, []);
  const userUpdate = calls.find(call => call.type === "query" && /UPDATE users SET class_name/.test(call.sql));
  assert.deepEqual(userUpdate.params, ["", [], 7]);
  assert.equal(calls.some(call => call.type === "execute" && /INSERT INTO class_memberships/.test(call.sql)), false);
});

test("class assignment rejects a missing teacher and rolls back", async () => {
  const { workspace, calls } = createHarness({ teacherExists: false });
  await assert.rejects(
    workspace.updateTeacherClasses(99, { managedClasses: ["工程管理 2401 班"] }),
    error => error instanceof AdminWorkspaceError && error.status === 404,
  );
  assert.equal(calls.filter(call => call.type === "rollback").length, 1);
  assert.equal(calls.filter(call => call.type === "commit").length, 0);
});

test("class assignment validates class names", async () => {
  const { workspace } = createHarness();
  await assert.rejects(
    workspace.updateTeacherClasses(7, { managedClasses: ["x".repeat(121)] }),
    error => error instanceof AdminWorkspaceError && error.status === 400,
  );
});

test("only the authenticated administrator route can change teacher classes", async () => {
  const api = await readFile(new URL("../server/index.mjs", import.meta.url), "utf8");
  assert.match(api, /adminTeacherClassesMatch/);
  assert.match(api, /teachers\\\/\(\\d\+\)\\\/classes/);
  assert.match(api, /adminWorkspace\.updateTeacherClasses/);
  assert.match(api, /教师负责班级由管理员统一设置/);
  assert.doesNotMatch(api, /UPDATE users SET managed_classes = \$1::TEXT\[\] WHERE id = \$2/);
});

test("administrator UI edits existing teacher classes and teacher settings are read-only", async () => {
  const [adminPage, settings] = await Promise.all([
    readFile(new URL("../app/admin/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/settings-panel.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(adminPage, /设置班级/);
  assert.match(adminPage, /\/api\/admin\/teachers\/\$\{classEditing\.teacher\.id\}\/classes/);
  assert.match(adminPage, /type="checkbox"/);
  assert.match(settings, /负责班级由管理员统一设置/);
  assert.doesNotMatch(settings, /JSON\.stringify\(\{ managedClasses:/);
  assert.doesNotMatch(settings, /添加授课班级/);
});
