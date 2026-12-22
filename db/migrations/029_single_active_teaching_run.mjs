import crypto from "node:crypto";

const statements = [
  `INSERT INTO teacher_audit_logs (teacher_id,action_type,description,metadata_json)
   SELECT duplicate.teacher_id,'legacy_active_run_archived',
          '系统归档历史重复活动轮次 ' || duplicate.run_code,
          jsonb_build_object('teachingRunId',duplicate.id,'classId',duplicate.class_id,
            'previousStatus',duplicate.status,'reason','启用每班唯一活动轮次约束')
   FROM (
     SELECT tr.*,ROW_NUMBER() OVER (
       PARTITION BY tr.class_id
       ORDER BY CASE tr.status
         WHEN 'reviewing' THEN 1 WHEN 'inclass_active' THEN 2 WHEN 'preclass_active' THEN 3
         WHEN 'postclass_active' THEN 4 WHEN 'published' THEN 5 WHEN 'pending_review' THEN 6
         WHEN 'draft' THEN 7 WHEN 'paused' THEN 8 ELSE 9 END,
         tr.updated_at DESC,tr.id DESC
     ) position
     FROM learning_teaching_runs tr
     WHERE tr.status NOT IN ('completed','archived','cancelled')
   ) duplicate
   WHERE duplicate.position>1`,
  `WITH ranked AS (
     SELECT tr.id,ROW_NUMBER() OVER (
       PARTITION BY tr.class_id
       ORDER BY CASE tr.status
         WHEN 'reviewing' THEN 1 WHEN 'inclass_active' THEN 2 WHEN 'preclass_active' THEN 3
         WHEN 'postclass_active' THEN 4 WHEN 'published' THEN 5 WHEN 'pending_review' THEN 6
         WHEN 'draft' THEN 7 WHEN 'paused' THEN 8 ELSE 9 END,
         tr.updated_at DESC,tr.id DESC
     ) position
     FROM learning_teaching_runs tr
     WHERE tr.status NOT IN ('completed','archived','cancelled')
   )
   UPDATE learning_teaching_runs tr SET status='archived',previous_status=NULL,
     completed_at=COALESCE(tr.completed_at,NOW()),updated_at=NOW(),lock_version=tr.lock_version+1
   FROM ranked WHERE ranked.id=tr.id AND ranked.position>1`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uk_learning_teaching_runs_one_active_per_class
   ON learning_teaching_runs (class_id)
   WHERE status NOT IN ('completed','archived','cancelled')`,
];

export const singleActiveTeachingRunMigration = {
  version: 31,
  name: "single_active_teaching_run_per_class",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const sql of statements) await db.query(sql); },
};
