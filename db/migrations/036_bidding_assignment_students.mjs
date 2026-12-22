import crypto from "node:crypto";

// 招投标任务按学生定向发布：bidding_task_assignments 增加 user_id 维度。
// user_id = 0 表示全班发布（存量行默认 0，语义不变）；user_id > 0 表示定向发布给具体学生。
// 唯一约束相应从 (class_name, task_id) 升级为 (class_name, task_id, user_id)：
// 同一班级同一任务可同时存在 1 条全班发布 + N 条学生定向发布。
const statements = [
  `ALTER TABLE bidding_task_assignments ADD COLUMN IF NOT EXISTS user_id BIGINT NOT NULL DEFAULT 0`,
  `ALTER TABLE bidding_task_assignments DROP CONSTRAINT IF EXISTS bidding_task_assignments_class_name_task_id_key`,
  `ALTER TABLE bidding_task_assignments DROP CONSTRAINT IF EXISTS bidding_task_assignments_class_task_user_key`,
  `ALTER TABLE bidding_task_assignments ADD CONSTRAINT bidding_task_assignments_class_task_user_key UNIQUE (class_name, task_id, user_id)`,
];

export const biddingAssignmentStudentsMigration = {
  version: 38,
  name: "bidding_assignment_students",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const sql of statements) await db.query(sql); },
};
