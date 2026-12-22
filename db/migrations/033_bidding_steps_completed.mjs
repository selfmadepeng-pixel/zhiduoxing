import crypto from "node:crypto";

// 招投标任务作答的步骤完成度统计：学生在步骤工作台每填写一个步骤会自动保存，
// steps_completed 记录已填写的步骤数，供教师端工单学情与学生端成长画像按步骤粒度统计。
const statements = [
  `ALTER TABLE bidding_task_progress ADD COLUMN IF NOT EXISTS steps_completed INT NOT NULL DEFAULT 0`,
];

export const biddingStepsCompletedMigration = {
  version: 35,
  name: "bidding_steps_completed",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const sql of statements) await db.query(sql); },
};
