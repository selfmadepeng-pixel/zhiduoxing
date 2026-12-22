import crypto from "node:crypto";

// 招投标工单成果审核：bidding_task_progress 增加教师审核维度。
// review_status: pending(待审核，默认) / reviewed(已审核) / returned(已退回，学生可修改后重新提交)。
// 退回时 status 由服务层改回 in_progress，学生重新提交后 review_status 重置为 pending。
const statements = [
  `ALTER TABLE bidding_task_progress ADD COLUMN IF NOT EXISTS teacher_score INTEGER`,
  `ALTER TABLE bidding_task_progress ADD COLUMN IF NOT EXISTS teacher_comment TEXT`,
  `ALTER TABLE bidding_task_progress ADD COLUMN IF NOT EXISTS review_status VARCHAR(20) NOT NULL DEFAULT 'pending'`,
  `ALTER TABLE bidding_task_progress ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMP`,
];

export const biddingReviewMigration = {
  version: 39,
  name: "bidding_review",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const sql of statements) await db.query(sql); },
};
