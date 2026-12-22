import crypto from "node:crypto";

// 学生招投标实训学情落库：补齐"学生做任务 → 教师看学情"的断裂链路。
// 此前 /api/student/bidding/chat 只返回 AI 回复、不持久化，导致教师端看不到学生学情。
// bidding_task_progress: 每个学生每个任务的进度快照（对话轮次/最新成果/最近活跃），UNIQUE(user_id,task_id)。
// bidding_task_messages: 学生与专属智能体的对话流水，供教师端查看完整辅导过程。
const statements = [
  `CREATE TABLE IF NOT EXISTS bidding_task_progress (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    task_id VARCHAR(40) NOT NULL,
    class_name VARCHAR(120),
    status VARCHAR(20) NOT NULL DEFAULT 'in_progress',
    message_count INT NOT NULL DEFAULT 0,
    draft TEXT,
    last_student_message TEXT,
    last_ai_reply TEXT,
    started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_active_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (user_id, task_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bidding_progress_class_task ON bidding_task_progress (class_name, task_id)`,
  `CREATE TABLE IF NOT EXISTS bidding_task_messages (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    task_id VARCHAR(40) NOT NULL,
    role VARCHAR(20) NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bidding_messages_user_task ON bidding_task_messages (user_id, task_id, id)`,
];

export const biddingTaskProgressMigration = {
  version: 33,
  name: "bidding_task_progress",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const sql of statements) await db.query(sql); },
};
