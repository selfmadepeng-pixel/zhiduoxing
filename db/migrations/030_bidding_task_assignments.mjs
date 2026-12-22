import crypto from "node:crypto";

// 招投标实训任务的"教师按班级发布/分配"记录表。
// 打通"教师端发布 → 学生端按班级接收"的真实链路：
// 学生端 /api/student/bidding/tasks 只返回本班已发布(status='open')的任务，
// 不再无条件返回全部静态任务，与资源推送(resource_deliveries)同构。
// stage: pre(课前)/during(课中)/post(课后)，按工单设计标注任务的教学阶段。
const statements = [
  `CREATE TABLE IF NOT EXISTS bidding_task_assignments (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    class_name VARCHAR(120) NOT NULL,
    task_id VARCHAR(40) NOT NULL,
    stage VARCHAR(20) NOT NULL DEFAULT 'during',
    status VARCHAR(20) NOT NULL DEFAULT 'open',
    assigned_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (class_name, task_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bidding_assign_class_status ON bidding_task_assignments (class_name, status)`,
];

export const biddingTaskAssignmentsMigration = {
  version: 32,
  name: "bidding_task_assignments",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const sql of statements) await db.query(sql); },
};
