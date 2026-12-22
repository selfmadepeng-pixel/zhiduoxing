import crypto from "node:crypto";

// This catalog is copied into an immutable data migration on purpose.
// Future catalog changes must use a new migration instead of editing version 2.
const capabilityCatalog = [
  ["CLM-RULES", "索赔成立条件与程序", "knowledge", "索赔事件分析", "掌握索赔事由成立条件、责任边界、28天通知程序及常见纠纷处理规则。", 80, "课前诊断 60% + 工单资格判断 40%", 1],
  ["CLM-METHODS", "工期与费用计算方法", "knowledge", "索赔事件申请", "掌握网络分析法、比例计算法、共同延误处理及可索赔费用计算口径。", 80, "课前诊断 20% + 工期事件复核 40% + 费用事件复核 40%", 2],
  ["CLM-ANALYZE", "索赔事件分析", "ability", "索赔事件分析", "识别索赔种类、起因、责任边界、程序时效与国际工程情境。", 80, "课前诊断 30% + 资格判断 25% + 事件复核 45%", 3],
  ["CLM-TIME", "工期索赔测算", "ability", "索赔事件申请", "运用网络分析、比例法与共同延误规则形成可复核的工期计算链。", 80, "事件天数复核 70% + 申请书计算链 20% + 教师评价 10%", 4],
  ["CLM-COST", "费用索赔测算", "ability", "索赔事件申请", "识别可索赔费用并运用实际费用法等口径完成有凭证的费用计算。", 80, "事件费用复核 70% + 申请书计算链 20% + 教师评价 10%", 5],
  ["CLM-REPORT", "索赔报告撰写", "ability", "索赔事件申请", "按事实、依据、影响、证据、请求与程序节点完成索赔申请书。", 80, "六项成果字段 60% + 正式提交 20% + 教师评价 20%", 6],
  ["CLM-NEGOTIATE", "索赔谈判与纠纷处理", "ability", "索赔事件谈判", "从业主、监理、承包人和仲裁者视角质询证据并形成协商方案。", 80, "AI 质询与思维质量 50% + 多角色/教师评价 50%", 7],
  ["CLM-ETHICS", "职业规范与大国建造", "quality", "全过程", "以诚实、细心、责任、精益求精和国际工程担当保全证据、如实申报。", 80, "职业反思 50% + 教师素质评价 50%", 8],
];

const checksum = `sha256:${crypto.createHash("sha256").update(JSON.stringify(capabilityCatalog)).digest("hex")}`;

export const capabilityNodeCatalogMigration = {
  version: 2,
  name: "capability_node_catalog",
  checksum,
  async up(db) {
    for (const node of capabilityCatalog) {
      await db.query(
        `INSERT INTO capability_nodes
          (capability_code,capability_name,category,workflow_stage,description,target_score,evidence_rule,sort_order)
         VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT (capability_code) DO UPDATE SET
           capability_name=EXCLUDED.capability_name,
           category=EXCLUDED.category,
           workflow_stage=EXCLUDED.workflow_stage,
           description=EXCLUDED.description,
           target_score=EXCLUDED.target_score,
           evidence_rule=EXCLUDED.evidence_rule,
           sort_order=EXCLUDED.sort_order,
           updated_at=NOW()`,
        node,
      );
    }
  },
};