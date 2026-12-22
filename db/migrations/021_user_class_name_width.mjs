import crypto from "node:crypto";
const sql = "ALTER TABLE users ALTER COLUMN class_name TYPE VARCHAR(120)";
export const userClassNameWidthMigration = {
  version: 23,
  name: "user_class_name_width",
  checksum: `sha256:${crypto.createHash("sha256").update(sql).digest("hex")}`,
  async up(db) { await db.query(sql); },
};
