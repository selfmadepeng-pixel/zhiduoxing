import { recordWrongQuestions } from "./wrong-question-workspace.mjs";
import { recalculateLearningRunClosure } from "./learning-run-closure-service.mjs";
import { getBiddingTask } from "./bidding-tasks.mjs";

export class ResourceWorkspaceError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const learningCatalog = {
  "PKG-FOUNDATION-04": {
    knowledge: [
      { id:"f-condition", title:"先判断索赔是否成立", summary:"索赔计算之前必须同时核验非承包人原因、实际影响、合同权利和程序时效。", keyPoints:["找出索赔事件与责任主体","区分工期权利和费用权利","核验实际损失与因果关系"], caseConnection:"软弱夹层、异常暴雨和道路抢修的责任与权利不同，不能看到停工就全部计入索赔。", example:"事件事实 → 责任主体 → 合同权利 → 实际影响 → 是否可索赔。" },
      { id:"f-notice", title:"记住 28 天程序链", summary:"有实体理由不等于程序有效，通知、详细报告、中间报告和最终报告必须按节点提交。", keyPoints:["事件后 28 天内提交意向通知","意向通知后 28 天内提交详细报告","持续影响滚动报送","影响结束后 28 天内提交最终报告"], caseConnection:"村民阻工后紧急改用破碎锤，即使事实存在，也要核验是否及时通知并持续保留记录。", example:"用时间轴写清事件日、通知截止日、详细报告截止日和最终报告截止日。" },
      { id:"f-evidence", title:"建立索赔证据目录", summary:"合同、指令、现场记录、人员机械台班和成本凭证分别证明不同环节。", keyPoints:["合同证明权利基础","指令与日志证明事件事实","台班与票据证明实际损失"], caseConnection:"E05 签证缺失时，应使用现场日志、影像、证人和机械台班形成相互印证的事实链。", example:"每份证据都补全：用于证明____，仍不能单独证明____。" },
    ],
    exercises: [
      { id:"fq1", stem:"索赔事件发生后，工单要求在多少天内提交索赔意向通知？", options:["7 天","14 天","28 天","60 天"], correctIndex:2, explanation:"本工单采用事件发生后 28 天内提交索赔意向通知的程序节点。" },
      { id:"fq2", stem:"承包人自有挖掘机大修导致延误，通常应由谁承担？", options:["业主","监理","承包人","属地村民"], correctIndex:2, explanation:"自有设备维护属于承包人施工组织责任，通常不构成向业主索赔的理由。" },
      { id:"fq3", stem:"变更签证缺失时最专业的处理是？", options:["事后编造签证","直接放弃索赔","用日志、指令、影像和台班记录补强并如实披露缺口","只提交费用合计"], correctIndex:2, explanation:"间接证据可以补强事实链，但必须如实说明程序与书面证据缺口。" },
    ],
  },
  "PKG-GROWTH-04": {
    knowledge: [
      { id:"g-delay", title:"复核工期与共同延误", summary:"先判断每个事件是否可索赔，再核验是否影响关键线路；共同延误按工单口径先发生原因承担责任。", keyPoints:["软弱夹层 5 天","异常暴雨 3 天","道路抢修 1 天","设备大修由承包人承担"], caseConnection:"本工单可索赔工期为 5 + 3 + 1 = 9 天，不能把所有停工简单相加。", example:"逐项写出事件期间、责任、关键线路影响和与其他延误是否重叠。" },
      { id:"g-cost", title:"复核可索赔费用", summary:"费用计算必须同时展示数量、单价、费率、公式和凭证来源。", keyPoints:["道路抢修 20×100×1.35=2700 元","停电损失 2×200+10×50=900 元","合计 3600 元"], caseConnection:"异常天气按本工单只支持工期，不支持 30 个工日窝工费用。", example:"金额旁必须标注责任、数量来源、单价来源、费率来源和对应证据。" },
      { id:"g-report", title:"完成六项索赔申请", summary:"项目索赔申请书需要把事实、依据、工期、费用、证据和请求连接成一份可审核成果。", keyPoints:["事件概述","索赔依据","工期计算","费用计算","证据目录","索赔请求"], caseConnection:"E05 缺失不能隐藏，应在证据目录中列为补证计划并说明现有交叉证据。", example:"每一项请求都必须能回到事件、合同、计算和附件。" },
    ],
    exercises: [
      { id:"gq1", stem:"软弱夹层 5 天、异常暴雨 3 天、道路抢修 1 天，可索赔工期合计为？", options:["5 天","8 天","9 天","11 天"], correctIndex:2, explanation:"按工单事件口径，5 + 3 + 1 = 9 天。" },
      { id:"gq2", stem:"道路抢修投入 20 工日、100 元/工日、综合费率 35%，费用为？", options:["2000 元","2700 元","3500 元","4700 元"], correctIndex:1, explanation:"20×100×（1+35%）=2700 元。" },
      { id:"gq3", stem:"索赔申请书中哪一组字段最完整？", options:["标题、姓名、日期","事实、依据、工期、费用、证据、请求","结论、页码、附件数量","金额、签字、盖章"], correctIndex:1, explanation:"六项字段共同形成可审核、可复核的索赔申请。" },
    ],
  },
  "PKG-ADVANCED-04": {
    knowledge: [
      { id:"a-perspective", title:"完成四方角色质询", summary:"分别站在业主、监理、承包人和仲裁者立场，用不同证据标准检验同一索赔申请。", keyPoints:["业主关注权利边界与减损","监理关注事实与程序","承包人关注实际影响","仲裁者关注证明标准"], caseConnection:"变更签证缺失时，各方对现场日志、口头指令和间接证据的证明力会有不同判断。", example:"每个角色至少提出一项质询，并指出回应所需证据。" },
      { id:"a-range", title:"设计索赔谈判区间", summary:"把工期、费用和证据成熟度转化为可执行的目标、让步条件和底线。", keyPoints:["拆分无争议与争议事项","让步必须绑定补证条件","设置提交与复核时间节点"], caseConnection:"可先确认 9 天/3600 元中证据成熟部分，再对签证缺口设置补证和第三方复核条件。", example:"方案A严格按现有证据；方案B补证后分段确认；方案C提交第三方复核。" },
      { id:"a-transfer", title:"迁移复杂工期计算", summary:"把比例法与责任区间迁移到土建、安装工程数量增加的复杂情境。", keyPoints:["10% 以内数量增加由承包人承担","土建可索赔 5.5 个月","安装可索赔 6.2 个月","合计 11.7 个月"], caseConnection:"迁移题用于检验学生是否真正掌握方法，而不是只记住 9 天答案。", example:"分别计算可索赔数量增量，再按原工期和原数量比例换算。" },
    ],
    exercises: [
      { id:"aq1", stem:"仲裁者视角最关注哪组内容？", options:["团队口号与排版","事实、合同、程序、损失和证据证明力","承包人企业规模","项目所在地天气"], correctIndex:1, explanation:"仲裁判断需要完整审查事实、权利、程序、损失与证明标准。" },
      { id:"aq2", stem:"设计谈判让步时，哪种做法最专业？", options:["直接对半分","只听项目经理意见","让每项让步绑定证据条件、复核方式和截止节点","回避证据缺口"], correctIndex:2, explanation:"可执行的谈判方案必须说明条件、边界和复核机制。" },
      { id:"aq3", stem:"复杂工期迁移题中，土建 5.5 个月与安装 6.2 个月合计为？", options:["9.0 个月","10.7 个月","11.7 个月","12.7 个月"], correctIndex:2, explanation:"5.5 + 6.2 = 11.7 个月。" },
    ],
  },
};

function parse(value, fallback=[]) { if(value==null)return fallback;return typeof value === "string" ? JSON.parse(value) : value; }

export async function assignDiagnosticSupport(connection, { studentId, studentLearningRunId, teachingRunId, level }) {
  const [[rule]] = await connection.execute(
    `SELECT rr.package_id,rr.is_required,tr.teacher_id,c.unit_code,rp.title
     FROM teaching_run_resource_rules rr
     JOIN learning_teaching_runs tr ON tr.id=rr.teaching_run_id
     JOIN resource_packages rp ON rp.id=rr.package_id
     JOIN learning_teaching_run_cases trc ON trc.teaching_run_id=tr.id AND trc.case_role='primary'
     JOIN business_case_versions cv ON cv.id=trc.case_version_id
     JOIN business_cases c ON c.id=cv.case_id
     WHERE rr.teaching_run_id=? AND rr.diagnostic_level=? LIMIT 1`,
    [teachingRunId, level],
  );
  if (!rule) return { assigned: false, reason: "not_configured" };
  const [inserted] = await connection.execute(
    "INSERT IGNORE INTO resource_deliveries (package_id,student_id,teacher_id,student_learning_run_id,unit_code,is_required) VALUES (?,?,?,?,?,?)",
    [rule.package_id, studentId, rule.teacher_id, studentLearningRunId, rule.unit_code || "UNIT-04", Boolean(rule.is_required)],
  );
  return { assigned: Boolean(inserted.affectedRows), deliveryId: inserted.insertId ? Number(inserted.insertId) : null, packageId: Number(rule.package_id), packageTitle: rule.title };
}

export async function seedResourceLearning(pool){
  for(const [code,material] of Object.entries(learningCatalog)){
    const [[resource]]=await pool.execute("SELECT id FROM resource_packages WHERE package_code=?",[code]);
    if(!resource)continue;
    await pool.execute("INSERT INTO resource_learning_materials (package_id,knowledge_json,exercises_json) VALUES (?,?,?) ON DUPLICATE KEY UPDATE knowledge_json=VALUES(knowledge_json),exercises_json=VALUES(exercises_json)",[resource.id,JSON.stringify(material.knowledge),JSON.stringify(material.exercises)]);
  }
}

export function createResourceWorkspace(pool, teachingRunWorkspace = null) {
  async function currentRun(student) {
    return teachingRunWorkspace ? teachingRunWorkspace.requireCurrentStudentRun(student) : null;
  }

  async function requireDelivery(student, deliveryId) {
    const run = await currentRun(student);
    const [[delivery]] = await pool.execute(
      `SELECT id FROM resource_deliveries WHERE id=? AND student_id=? ${run ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"}`,
      run ? [deliveryId, student.id, run.id] : [deliveryId, student.id],
    );
    if (!delivery) throw new ResourceWorkspaceError(404, "资源学习任务不存在");
    return run;
  }

  async function listForStudent(student) {
    const run = await currentRun(student);
    const [rows] = await pool.execute(
      `SELECT rd.id AS delivery_id, rd.status, rd.is_required, rd.assigned_at, rd.completed_at,
              rp.id AS package_id, rp.title, rp.diagnostic_level, rp.description,
              rp.duration_minutes, rp.contents_json, t.real_name AS teacher_name,
              lp.score,lp.attempts,lp.read_point_ids_json,
              jsonb_array_length(rm.knowledge_json) AS knowledge_count
       FROM resource_deliveries rd
       JOIN resource_packages rp ON rp.id=rd.package_id
       JOIN users t ON t.id=rd.teacher_id
       LEFT JOIN resource_learning_materials rm ON rm.package_id=rp.id
       LEFT JOIN resource_learning_progress lp ON lp.delivery_id=rd.id
       WHERE rd.student_id=? ${run ? "AND rd.student_learning_run_id=?" : "AND rd.student_learning_run_id IS NULL"}
       ORDER BY rd.assigned_at DESC`, run ? [student.id, run.id] : [student.id]);
    return { resources: rows.map(row => ({
      deliveryId:Number(row.delivery_id), packageId:Number(row.package_id), title:row.title,
      level:row.diagnostic_level, description:row.description, durationMinutes:Number(row.duration_minutes),
      contents:parse(row.contents_json), status:row.status, assignedAt:row.assigned_at,
      completedAt:row.completed_at, teacherName:row.teacher_name,score:row.score===null?null:Number(row.score),
      required:Boolean(row.is_required),attempts:Number(row.attempts||0),knowledgeCompleted:parse(row.read_point_ids_json).length,knowledgeCount:Number(row.knowledge_count||0),
      recommendationReason:`本轮“${parse(row.contents_json)?.[0]||row.title}”证据尚不稳定，需要在当前案例中补强。`,
      outcomeTarget:`完成判断卡、案例操作和出口题后，形成可用于当前任务的${parse(row.contents_json)?.slice(-1)?.[0]||"学习证据"}。`,
    })) };
  }

  // 工单绑定资源：不按教学轮次过滤（招投标工单独立于索赔轮次存在），
  // 直接按"分配给我的资源包中 task_id=该工单"取数，前端按 task_stage 分组呈现。
  async function listTaskResources(student, taskId) {
    const id = String(taskId || "").trim();
    if (!id) throw new ResourceWorkspaceError(400, "缺少工单参数");
    if (!getBiddingTask(id)) throw new ResourceWorkspaceError(404, "工单不存在");
    const [rows] = await pool.execute(
      `SELECT rd.id AS delivery_id, rd.status, rd.is_required, rd.assigned_at,
              rp.id AS package_id, rp.title, rp.diagnostic_level, rp.description,
              rp.duration_minutes, rp.task_stage, t.real_name AS teacher_name
       FROM resource_deliveries rd
       JOIN resource_packages rp ON rp.id=rd.package_id
       JOIN users t ON t.id=rd.teacher_id
       WHERE rd.student_id=? AND rp.task_id=?
       ORDER BY CASE rp.task_stage WHEN 'pre' THEN 1 WHEN 'during' THEN 2 WHEN 'post' THEN 3 ELSE 4 END, rd.assigned_at DESC`,
      [student.id, id]);
    return { resources: rows.map(row => ({
      deliveryId: Number(row.delivery_id), packageId: Number(row.package_id), title: row.title,
      level: row.diagnostic_level, description: row.description, durationMinutes: Number(row.duration_minutes),
      taskStage: row.task_stage || null, status: row.status, assignedAt: row.assigned_at,
      required: Boolean(row.is_required), teacherName: row.teacher_name,
    })) };
  }

  async function getLearningSession(student,deliveryId){
    await requireDelivery(student, deliveryId);
    const [[row]]=await pool.execute(`SELECT rd.id delivery_id,rd.status,rp.title,rp.description,rp.diagnostic_level,rp.duration_minutes,
      rm.knowledge_json,rm.exercises_json,lp.read_point_ids_json,lp.score,lp.attempts
      FROM resource_deliveries rd JOIN resource_packages rp ON rp.id=rd.package_id
      JOIN resource_learning_materials rm ON rm.package_id=rp.id
      LEFT JOIN resource_learning_progress lp ON lp.delivery_id=rd.id
      WHERE rd.id=? AND rd.student_id=?`,[deliveryId,student.id]);
    if(!row)throw new ResourceWorkspaceError(404,"资源学习任务不存在");
    const readPointIds=parse(row.read_point_ids_json);const exercises=parse(row.exercises_json);
    return {session:{deliveryId:Number(row.delivery_id),title:row.title,description:row.description,level:row.diagnostic_level,durationMinutes:Number(row.duration_minutes),status:row.status,knowledge:parse(row.knowledge_json).map(point=>({...point,read:readPointIds.includes(point.id)})),exercises:exercises.map(exercise=>({id:exercise.id,stem:exercise.stem,options:exercise.options})),progress:{readPointIds,score:row.score===null?null:Number(row.score),attempts:Number(row.attempts||0)}}};
  }

  async function recordKnowledge(student,deliveryId,pointId){
    await requireDelivery(student, deliveryId);
    const connection=await pool.getConnection();try{await connection.beginTransaction();
      const [[row]]=await connection.execute(`SELECT rm.knowledge_json,lp.read_point_ids_json FROM resource_deliveries rd JOIN resource_learning_materials rm ON rm.package_id=rd.package_id LEFT JOIN resource_learning_progress lp ON lp.delivery_id=rd.id WHERE rd.id=? AND rd.student_id=? FOR UPDATE OF rd`,[deliveryId,student.id]);
      if(!row)throw new ResourceWorkspaceError(404,"资源学习任务不存在");const knowledge=parse(row.knowledge_json);if(!knowledge.some(point=>point.id===pointId))throw new ResourceWorkspaceError(400,"知识点不存在");const readIds=[...new Set([...parse(row.read_point_ids_json),pointId])];
      await connection.execute("INSERT INTO resource_learning_progress (delivery_id,read_point_ids_json) VALUES (?,?) ON DUPLICATE KEY UPDATE read_point_ids_json=VALUES(read_point_ids_json)",[deliveryId,JSON.stringify(readIds)]);await connection.commit();return {message:"知识点学习记录已保存",readPointIds:readIds};
    }catch(error){await connection.rollback();throw error}finally{connection.release()}}

  async function submitPractice(student,deliveryId,answers){
    const run = await requireDelivery(student, deliveryId);
    const connection=await pool.getConnection();try{await connection.beginTransaction();
      if(run){const [[openRun]]=await connection.execute("SELECT tr.status FROM learning_teaching_runs tr JOIN student_learning_runs sr ON sr.teaching_run_id=tr.id WHERE sr.id=? FOR SHARE OF tr",[run.id]);if(!openRun||!["published","preclass_active","inclass_active","reviewing","postclass_active"].includes(openRun.status))throw new ResourceWorkspaceError(409,"当前轮次未开放，暂不能提交资源学习");}
      const [[row]]=await connection.execute(`SELECT rd.status,rp.title,rm.knowledge_json,rm.exercises_json,lp.read_point_ids_json FROM resource_deliveries rd JOIN resource_packages rp ON rp.id=rd.package_id JOIN resource_learning_materials rm ON rm.package_id=rd.package_id LEFT JOIN resource_learning_progress lp ON lp.delivery_id=rd.id WHERE rd.id=? AND rd.student_id=? FOR UPDATE OF rd`,[deliveryId,student.id]);
      if(!row)throw new ResourceWorkspaceError(404,"资源学习任务不存在");const knowledge=parse(row.knowledge_json),readIds=parse(row.read_point_ids_json),exercises=parse(row.exercises_json);if(knowledge.some(point=>!readIds.includes(point.id)))throw new ResourceWorkspaceError(409,"请先完成全部知识点学习");if(!Array.isArray(answers)||answers.length!==exercises.length)throw new ResourceWorkspaceError(400,"请完成全部巩固练习");let correct=0;const details=exercises.map((exercise,index)=>{const ok=Number(answers[index])===exercise.correctIndex;if(ok)correct+=1;return {exerciseId:exercise.id,correct:ok,correctIndex:exercise.correctIndex,explanation:exercise.explanation}});const score=Math.round(correct/exercises.length*100),passed=score>=60;
      await connection.execute("INSERT INTO resource_learning_progress (delivery_id,read_point_ids_json,answers_json,score,attempts,completed_at) VALUES (?,?,?,?,1,?) ON DUPLICATE KEY UPDATE answers_json=VALUES(answers_json),score=VALUES(score),attempts=attempts+1,completed_at=VALUES(completed_at)",[deliveryId,JSON.stringify(readIds),JSON.stringify(answers),score,passed?new Date():null]);
      let progressAwarded=false;if(passed&&row.status!=="completed"){await connection.execute("UPDATE resource_deliveries SET status='completed',completed_at=NOW() WHERE id=?",[deliveryId]);await connection.execute("UPDATE learning_progress SET progress_percent=GREATEST(progress_percent,24),completed_stages=GREATEST(completed_stages,2) WHERE user_id=? AND unit_code=?",[student.id,run?.unit_code || "UNIT-04"]);if(run)await connection.execute("UPDATE student_learning_runs SET completion_percent=GREATEST(completion_percent,45),current_stage_code='preclass_map' WHERE id=?",[run.id]);progressAwarded=true}if(run)await recalculateLearningRunClosure(connection,run.id);await connection.commit();
      await recordWrongQuestions(pool, student.id, "resource", row.title, exercises.map((exercise,index)=>({sourceKey:`delivery-${deliveryId}-exercise-${exercise.id}`,stem:exercise.stem,options:exercise.options,correctIndex:exercise.correctIndex,studentAnswerIndex:Number(answers[index]),correct:Number(answers[index])===exercise.correctIndex,explanation:exercise.explanation,tags:["专属资源包"],errorReason:"知识点已阅读，但在迁移判断或计算口径上仍需巩固。"})),{studentLearningRunId:run?.id || null,unitCode:run?.unit_code || "UNIT-04"});
      return {score,correct,total:exercises.length,passed,progressAwarded,message:passed?"巩固练习达标，资源包已完成":"暂未达标，请根据解析复习后重试",details};
    }catch(error){await connection.rollback();throw error}finally{connection.release()}}

  async function complete(){throw new ResourceWorkspaceError(409,"请进入资源包，完成知识学习和巩固练习后再提交")}
  return {listForStudent,listTaskResources,getLearningSession,recordKnowledge,submitPractice,complete};
}
