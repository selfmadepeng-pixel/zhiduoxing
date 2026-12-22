import crypto from "node:crypto";

// 招投标成果附件：01 投标决策书 / 03 商务标编制要求 Word/PDF 文件成果。
// attachment_key 存对象存储 key（不存签名 URL，使用时按 key 动态生成），
// attachment_name/attachment_size 供学生端回显与教师端学情明细展示。
const statements = [
  `ALTER TABLE bidding_task_progress ADD COLUMN IF NOT EXISTS attachment_key TEXT`,
  `ALTER TABLE bidding_task_progress ADD COLUMN IF NOT EXISTS attachment_name TEXT`,
  `ALTER TABLE bidding_task_progress ADD COLUMN IF NOT EXISTS attachment_size BIGINT`,
];

export const biddingAttachmentMigration = {
  version: 37,
  name: "bidding_attachment",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const sql of statements) await db.query(sql); },
};
