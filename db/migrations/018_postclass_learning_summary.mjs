import crypto from "node:crypto";

const statements = [
  `ALTER TABLE diagnostic_assignments
   ADD COLUMN IF NOT EXISTS ai_summary_json JSONB NULL`,
];

export const postclassLearningSummaryMigration = {
  version: 20,
  name: "postclass_learning_summary",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const statement of statements) await db.query(statement); },
};
