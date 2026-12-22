import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("学生账号入口只保留在管理员端", async () => {
  const navigation = await readFile(new URL("../app/navigation.ts", import.meta.url), "utf8");
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(navigation, /importStudents|学生管理.*名单 · 账号/);
  assert.doesNotMatch(page, /<ImportStudents/);
});

test("管理员端提供学生单条和 Excel 批量导入", async () => {
  const admin = await readFile(new URL("../app/admin/page.tsx", import.meta.url), "utf8");
  const api = await readFile(new URL("../server/index.mjs", import.meta.url), "utf8");
  assert.match(admin, /\/api\/admin\/students\/import/);
  assert.match(admin, /选择学生名单 Excel/);
  assert.match(admin, /创建学生账号/);
  assert.match(api, /\/api\/admin\/students\/import/);
});
