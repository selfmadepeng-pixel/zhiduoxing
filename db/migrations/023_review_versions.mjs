import crypto from "node:crypto";
const statements = [
  "ALTER TABLE student_learning_runs ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ",
  "ALTER TABLE student_work_order_submissions ADD COLUMN IF NOT EXISTS review_version INTEGER NOT NULL DEFAULT 0",
  `CREATE TABLE IF NOT EXISTS work_order_review_versions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    submission_id BIGINT NOT NULL REFERENCES student_work_order_submissions(id) ON DELETE RESTRICT,
    version_no INTEGER NOT NULL CHECK (version_no>=0),
    submission_version_no INTEGER NOT NULL CHECK (submission_version_no>=0),
    reviewer_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    snapshot JSONB NOT NULL,
    correction_reason TEXT,
    published_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (submission_id,version_no)
  )`,
  // Version zero explicitly denotes legacy evidence without a versioned submission.
  `INSERT INTO work_order_review_versions (submission_id,version_no,submission_version_no,reviewer_id,snapshot,published_at)
   SELECT r.submission_id,0,COALESCE((SELECT MAX(v.version_no) FROM work_order_submission_versions v WHERE v.submission_id=r.submission_id),0),r.reviewer_id,to_jsonb(r),COALESCE(s.reviewed_at,NOW())
   FROM work_order_reviews r JOIN student_work_order_submissions s ON s.id=r.submission_id AND s.status='reviewed'
   ON CONFLICT (submission_id,version_no) DO NOTHING`,
];
export const reviewVersionsMigration = {
  version: 25, name: "review_versions",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const sql of statements) await db.query(sql); },
};
