import crypto from "node:crypto";

const sql = "ALTER TABLE capability_score_history ALTER COLUMN formula_version TYPE VARCHAR(80)";
export const capabilityFormulaVersionWidthMigration = {
  version: 21,
  name: "capability_formula_version_width",
  checksum: `sha256:${crypto.createHash("sha256").update(sql).digest("hex")}`,
  async up(db) { await db.query(sql); },
};
