import assert from "node:assert/strict";
import test from "node:test";
import { createStudentImportService, StudentImportError } from "../server/student-import-service.mjs";

function fakePool({ existing = new Set(), failOnStudentNo = "" } = {}) {
  const calls = [];
  let nextId = 100;
  const connection = {
    async beginTransaction() { calls.push(["begin"]); },
    async commit() { calls.push(["commit"]); },
    async rollback() { calls.push(["rollback"]); },
    release() { calls.push(["release"]); },
    async execute(sql, params = []) {
      calls.push([sql, params]);
      if (sql.startsWith("SELECT id FROM users")) return [existing.has(params[0]) ? [{ id: 9 }] : []];
      if (sql.startsWith("INSERT INTO users")) {
        if (params[0] === failOnStudentNo) throw new Error("insert failed");
        return [{ insertId: nextId++ }];
      }
      if (sql.startsWith("SELECT id,name FROM teaching_classes")) return [[{id:5,name:params[0]}]];
      if (sql.startsWith("SELECT id FROM class_memberships")) return [[{id:1}]];
      if (sql.startsWith("SELECT class_id FROM class_memberships")) return [[]];
      return [{ affectedRows: 1 }];
    },
  };
  return { calls, getConnection: async () => connection };
}

const teacher = { id: 1, class_name: "工程管理 2401 班", managed_classes: ["工程管理 2401 班"] };

test("student import is transactional, class-scoped, and creates learning progress", async () => {
  const pool = fakePool({ existing: new Set(["20264002"]) });
  const service = createStudentImportService(pool, { hashPassword: password => `hash:${password}`, randomSalt: () => "salt" });
  const result = await service.importStudents(teacher, [
    { studentNo: "20264001", name: "陈同学", className: "工程管理 2401 班" },
    { studentNo: "20264002", name: "李同学", className: "工程管理 2401 班" },
    { studentNo: "20264003", name: "王同学", className: "未授权班级" },
  ]);

  assert.equal(result.insertedCount, 1);
  assert.equal(result.skippedCount, 2);
  assert.deepEqual(result.skipped.map(item => item.reason), ["学号已存在", "无权导入该班级"]);
  assert.ok(pool.calls.some(([sql]) => sql?.startsWith("INSERT IGNORE INTO learning_progress")));
  assert.deepEqual(pool.calls.filter(([name]) => ["begin", "commit", "rollback", "release"].includes(name)).map(([name]) => name), ["begin", "commit", "release"]);
});

test("student import rolls back the entire batch on a database failure", async () => {
  const pool = fakePool({ failOnStudentNo: "20264002" });
  const service = createStudentImportService(pool, { hashPassword: password => `hash:${password}`, randomSalt: () => "salt" });
  await assert.rejects(service.importStudents(teacher, [
    { studentNo: "20264001", name: "陈同学", className: "工程管理 2401 班" },
    { studentNo: "20264002", name: "李同学", className: "工程管理 2401 班" },
  ]), /insert failed/);
  assert.deepEqual(pool.calls.filter(([name]) => ["begin", "commit", "rollback", "release"].includes(name)).map(([name]) => name), ["begin", "rollback", "release"]);
});

test("student import rejects oversized batches before opening a transaction", async () => {
  const pool = fakePool();
  const service = createStudentImportService(pool, { hashPassword: password => password, randomSalt: () => "salt" });
  await assert.rejects(service.importStudents(teacher, Array.from({ length: 501 }, (_, index) => ({ studentNo: `S${String(index).padStart(4, "0")}`, name: "学生" }))), error => error instanceof StudentImportError && error.status === 400);
  assert.equal(pool.calls.length, 0);
});

test("administrator can batch import students for any explicitly supplied class", async () => {
  const passwords = [];
  const pool = fakePool();
  const service = createStudentImportService(pool, { hashPassword: password => { passwords.push(password); return `hash:${password}`; }, randomSalt: () => "salt" });
  const result = await service.importStudentsAsAdmin([
    { studentNo: "20265001", name: "赵同学", className: "工程造价 2501 班" },
    { studentNo: "20265002", name: "钱同学", className: "工程管理 2502 班" },
  ]);
  assert.equal(result.insertedCount, 2);
  assert.deepEqual(passwords, ["20265001", "20265002"]);
});
