import crypto from "node:crypto";

// 学生班级成员的"审核状态"：支撑"学生自助注册 → 教师批量审核通过"链路。
// 学生自助注册加入班级后默认 status='pending'（待审核），教师在学生管理中
// 审核通过后变为 'active'；教师手动创建/批量导入的学生直接为 'active'。
// pending 学生可登录但学习功能受限（提示待教师审核）。
const statements = [
  `ALTER TABLE class_memberships ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active'`,
  `CREATE INDEX IF NOT EXISTS idx_class_memberships_status ON class_memberships (class_id, member_role, status)`,
];

export const classMembershipStatusMigration = {
  version: 34,
  name: "class_membership_status",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const sql of statements) await db.query(sql); },
};
