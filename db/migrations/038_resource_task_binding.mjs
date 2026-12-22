import crypto from "node:crypto";

// 资源库与招投标工单绑定：resource_packages 增加"适用工单 + 适用阶段"元数据。
// task_id NULL = 通用资源（原语义不变）；task_id 取值 bid-decision / unbalanced-pricing / commercial-bid。
// task_stage NULL = 工单全程适用；取值 pre(课前) / during(课中) / post(课后)。
// 学生端在工单工作台按 task_id + 当前阶段过滤呈现"教师推送资料"。
const statements = [
  `ALTER TABLE resource_packages ADD COLUMN IF NOT EXISTS task_id VARCHAR(40) NULL`,
  `ALTER TABLE resource_packages ADD COLUMN IF NOT EXISTS task_stage VARCHAR(10) NULL`,
  `CREATE INDEX IF NOT EXISTS idx_resource_packages_task ON resource_packages (task_id, task_stage)`,
];

export const resourceTaskBindingMigration = {
  version: 40,
  name: "resource_task_binding",
  checksum: `sha256:${crypto.createHash("sha256").update(JSON.stringify(statements)).digest("hex")}`,
  async up(db) { for (const sql of statements) await db.query(sql); },
};
