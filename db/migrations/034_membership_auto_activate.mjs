import crypto from "node:crypto";

// 注册审核机制下线：学生注册即直接通过，不再经过教师审核。
// 存量 class_memberships 中仍处于 pending 的记录统一激活为 active，
// 避免历史待审核学生在新逻辑下无法登录/被任务页拦截。
const statements = [
  `UPDATE class_memberships SET status = 'active' WHERE status = 'pending'`,
];

export const membershipAutoActivateMigration = {
  version: 36,
  name: "membership_auto_activate",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const sql of statements) await db.query(sql); },
};
