import { ResourceWorkspaceError } from "./resource-workspace.mjs";
import { recalculateLearningRunClosure } from "./learning-run-closure-service.mjs";
import { requireTeacherClass, teacherManagedClasses } from "./teacher-class-scope.mjs";

const RECOMMENDATION_THRESHOLD = 40;
const POSTCLASS_SUPPORT_TARGET_SCORE = 80;

const WEIGHTS = { capability: 30, errorTag: 30, level: 30, case: 10 };

const capabilityRules = [
  { code: "CLM-TIME", pattern: /工期|延误|关键线路|时限/ },
  { code: "CLM-COST", pattern: /费用|计价|调价|价格|成本/ },
  { code: "CLM-REPORT", pattern: /证据|申请书|目录|表达/ },
  { code: "CLM-RULES", pattern: /责任|程序|条款|索赔资格|风险分配/ },
];

export function buildPostclassSupportProfile(postclassResponse = {}) {
  const score = Number(postclassResponse.score || 0);
  const wrongDetails = (postclassResponse.details || []).filter(detail => !detail.correct);
  if (score >= POSTCLASS_SUPPORT_TARGET_SCORE || wrongDetails.length === 0) return null;

  const wrongPoints = [...new Set(wrongDetails.map(detail => String(detail.knowledgePoint || "当前案例关键判断").trim()).filter(Boolean))];
  const joinedPoints = wrongPoints.join(" ");
  const capabilityCode = capabilityRules.find(rule => rule.pattern.test(joinedPoints))?.code || "CLM-ANALYZE";
  return {
    score,
    targetScore: POSTCLASS_SUPPORT_TARGET_SCORE,
    wrongCount: wrongDetails.length,
    wrongPoints,
    questionIds: wrongDetails.map(detail => Number(detail.questionId)).filter(Number.isFinite),
    capabilityCode,
    reason: `课后练习 ${score} 分；优先补强：${wrongPoints.slice(0, 2).join("、") || "当前案例关键判断"}`,
  };
}

const transferTaskCatalog = {
  "PKG-FOUNDATION-04": {
    title: "基础层迁移：用新案例判断索赔成立条件",
    scenario: "某市政道路工程，施工中发现地下管线图与实际不符，导致挖断自来水管，停工3天修复。承包人提交索赔意向通知时间为事件发生后第35天。",
    questions: [
      { id: "ft1", stem: "此事件索赔意向通知是否在有效时限内？", options: ["是，35天在合理范围内", "否，超过28天程序时效", "是，因为地下管线不是承包人责任", "无法判断"], correctIndex: 1, explanation: "事件发生后28天内必须提交意向通知，第35天已超期。" },
      { id: "ft2", stem: "挖断自来水管的责任主体是谁？", options: ["业主（提供错误管线图）", "承包人（未核实）", "监理", "管线权属单位"], correctIndex: 0, explanation: "业主提供的地下管线图与实际不符属于业主风险，承包人可据此索赔。" },
      { id: "ft3", stem: "以下哪组是索赔成立的必要条件？", options: ["非承包人原因+实际影响+合同权利+程序时效", "只要停工就可索赔", "只要业主有错就可索赔", "只要有损失就可索赔"], correctIndex: 0, explanation: "四个条件缺一不可。" },
    ],
  },
  "PKG-GROWTH-04": {
    title: "巩固层迁移：用新数据计算工期与费用",
    scenario: "某房建项目，设计变更导致土建工程量增加12%。原工期20个月，原土建工程量10000m³。安装工程量增加8%，原安装工期15个月。",
    questions: [
      { id: "gt1", stem: "土建工程量增加12%，可索赔工期为？", options: ["2.0个月", "2.4个月", "2.2个月", "1.6个月"], correctIndex: 1, explanation: "12%×20=2.4个月（超过10%阈值部分按比例计算）。" },
      { id: "gt2", stem: "安装工程量增加8%，可索赔工期为？", options: ["1.2个月", "1.5个月", "0个月", "0.8个月"], correctIndex: 2, explanation: "8%在10%以内，由承包人承担，不可索赔。" },
      { id: "gt3", stem: "费用计算中，以下哪项必须标注？", options: ["数量、单价、费率、凭证来源", "仅金额合计", "仅签字盖章", "仅日期"], correctIndex: 0, explanation: "费用计算需展示完整链条。" },
    ],
  },
  "PKG-ADVANCED-04": {
    title: "高阶层迁移：设计复杂索赔谈判方案",
    scenario: "某EPC项目，业主指令变更工艺方案导致工期延长6个月、费用增加800万。承包人有4项证据，其中2项为间接证据。业主对间接证据证明力有异议。",
    questions: [
      { id: "at1", stem: "谈判方案中最专业的做法是？", options: ["直接要求全额赔偿", "将无争议部分先确认，争议部分绑定补证条件", "放弃间接证据部分", "提交仲裁"], correctIndex: 1, explanation: "分段确认+条件绑定是专业谈判的核心策略。" },
      { id: "at2", stem: "仲裁者最关注的证明标准是？", options: ["证据数量", "事实、合同、程序、损失和证据证明力", "承包人企业资质", "业主资金状况"], correctIndex: 1, explanation: "仲裁需要全面审查证明力。" },
      { id: "at3", stem: "让步条件应绑定什么？", options: ["时间节点", "补证方式和复核机制", "金额比例", "口头承诺"], correctIndex: 1, explanation: "可执行的让步必须绑定补证和复核。" },
    ],
  },
};

export async function seedResourceTransferTasks(pool) {
  for (const [code, task] of Object.entries(transferTaskCatalog)) {
    const [pkgRows] = await pool.query("SELECT id FROM resource_packages WHERE package_code=?", [code]);
    if (pkgRows.length === 0) continue;
    const [existingRows] = await pool.query("SELECT id FROM resource_transfer_tasks WHERE package_id=?", [pkgRows[0].id]);
    if (existingRows.length === 0) {
      await pool.query(
        "INSERT INTO resource_transfer_tasks (package_id, title, scenario, questions) VALUES (?,?,?,?)",
        [pkgRows[0].id, task.title, task.scenario, JSON.stringify(task.questions)],
      );
    }
  }
}

function calculateScore(studentCapability, resourceCapability, studentLevel, resourceLevel, studentCaseId, resourceCaseId, errorTags, resourceErrorTags) {
  let score = 0;
  const reasons = [];
  if (studentCapability && resourceCapability === studentCapability) {
    score += WEIGHTS.capability;
    reasons.push(`能力节点匹配 +${WEIGHTS.capability}`);
  }
  const matchingErrors = (errorTags || []).filter(tag => (resourceErrorTags || []).includes(tag));
  if (matchingErrors.length > 0) {
    score += WEIGHTS.errorTag;
    reasons.push(`错因标签匹配(${matchingErrors.join(",")}) +${WEIGHTS.errorTag}`);
  }
  if (studentLevel === resourceLevel) {
    score += WEIGHTS.level;
    reasons.push(`诊断层级匹配 +${WEIGHTS.level}`);
  }
  if (studentCaseId && resourceCaseId && studentCaseId === resourceCaseId) {
    score += WEIGHTS.case;
    reasons.push(`当前案例匹配 +${WEIGHTS.case}`);
  }
  return { score, reasons: reasons.join("；") };
}

export function createRecommendationService(pool) {
  async function getStudentLevel(studentId) {
    const [lp] = await pool.query("SELECT diagnostic_level FROM learning_progress WHERE user_id=? AND unit_code='UNIT-04'", [studentId]);
    return lp[0]?.diagnostic_level || null;
  }

  async function generateFromDiagnostic(studentId, diagnosticResponse) {
    const [student] = await pool.query("SELECT id, class_name FROM users WHERE id=?", [studentId]);
    if (student.length === 0) return [];
    const studentLevel = await getStudentLevel(studentId);
    if (!studentLevel) return [];

    const wrongDetails = (diagnosticResponse.details || []).filter(d => !d.correct);
    if (wrongDetails.length === 0) return [];

    const errorTags = [...new Set(wrongDetails.map(d => d.knowledgePoint || d.questionId || "unknown"))];
    const [packages] = await pool.query(
      "SELECT id, package_code, title, diagnostic_level, description, duration_minutes FROM resource_packages ORDER BY id",
    );

    const recommendations = [];
    for (const pkg of packages) {
      const { score, reasons } = calculateScore(
        null, null,
        studentLevel, pkg.diagnostic_level,
        null, null,
        errorTags, errorTags,
      );

      if (score >= RECOMMENDATION_THRESHOLD) {
        const [existing] = await pool.query(
          "SELECT id FROM resource_recommendations WHERE student_id=? AND package_id=? AND evidence_type='diagnostic' AND evidence_id=?",
          [studentId, pkg.id, diagnosticResponse.id || 0],
        );
        if (existing.length > 0) continue;

        recommendations.push({
          studentId, packageId: pkg.id, capabilityCode: "CLM-RULES",
          recommendationScore: score, errorTags, reason: reasons,
          evidenceType: "diagnostic", evidenceId: diagnosticResponse.id || 0,
          evidenceSnapshot: { wrongCount: wrongDetails.length, wrongPoints: wrongDetails.map(d => d.knowledgePoint || d.questionId) },
          currentScore: 0,
          targetScore: 100,
        });
      }
    }

    for (const rec of recommendations) {
      await pool.query(
        `INSERT INTO resource_recommendations (student_id, package_id, capability_code, recommendation_score, error_tags, reason, evidence_type, evidence_id, evidence_snapshot, current_score, target_score, status)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,'pending')
         ON CONFLICT (student_id, package_id, evidence_type, evidence_id) DO NOTHING`,
        [rec.studentId, rec.packageId, rec.capabilityCode, rec.recommendationScore,
         JSON.stringify(rec.errorTags), rec.reason, rec.evidenceType, rec.evidenceId,
         JSON.stringify(rec.evidenceSnapshot), rec.currentScore, rec.targetScore],
      );
    }
    return recommendations;
  }

  async function generateFromWorkOrder(studentId, workOrderSubmission) {
    const [student] = await pool.query("SELECT id, class_name FROM users WHERE id=?", [studentId]);
    if (student.length === 0) return [];
    const studentLevel = await getStudentLevel(studentId);
    if (!studentLevel) return [];

    const errorTags = workOrderSubmission.errorTags || ["claim-calculation", "evidence-gap"];
    const [packages] = await pool.query("SELECT id, package_code, title, diagnostic_level FROM resource_packages ORDER BY id");

    const recommendations = [];
    for (const pkg of packages) {
      if (pkg.diagnostic_level !== studentLevel) continue;
      const { score, reasons } = calculateScore(null, null, studentLevel, pkg.diagnostic_level, null, null, errorTags, errorTags);
      if (score >= RECOMMENDATION_THRESHOLD) {
        const [existing] = await pool.query(
          "SELECT id FROM resource_recommendations WHERE student_id=? AND package_id=? AND evidence_type='work_order' AND evidence_id=?",
          [studentId, pkg.id, workOrderSubmission.id || 0],
        );
        if (existing.length > 0) continue;
        recommendations.push({
          studentId, packageId: pkg.id, capabilityCode: "CLM-METHODS",
          recommendationScore: score, errorTags, reason: reasons,
          evidenceType: "work_order", evidenceId: workOrderSubmission.id || 0,
          evidenceSnapshot: { workOrderCode: workOrderSubmission.workOrderCode, reviewComment: workOrderSubmission.reviewComment },
          currentScore: workOrderSubmission.score || 0, targetScore: 100,
        });
      }
    }

    for (const rec of recommendations) {
      await pool.query(
        `INSERT INTO resource_recommendations (student_id, package_id, capability_code, recommendation_score, error_tags, reason, evidence_type, evidence_id, evidence_snapshot, current_score, target_score, status)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,'pending')
         ON CONFLICT (student_id, package_id, evidence_type, evidence_id) DO NOTHING`,
        [rec.studentId, rec.packageId, rec.capabilityCode, rec.recommendationScore,
         JSON.stringify(rec.errorTags), rec.reason, rec.evidenceType, rec.evidenceId,
         JSON.stringify(rec.evidenceSnapshot), rec.currentScore, rec.targetScore],
      );
    }
    return recommendations;
  }

  async function generateFromPostclass(studentId, postclassResponse) {
    const profile = buildPostclassSupportProfile(postclassResponse);
    if (!profile) return [];

    const [student] = await pool.query("SELECT id, class_name FROM users WHERE id=?", [studentId]);
    if (student.length === 0) return [];
    const studentLevel = await getStudentLevel(studentId);
    if (!studentLevel) return [];

    const evidenceId = Number(postclassResponse.id || 0);
    const [configuredPackages] = await pool.query(
      `SELECT rp.id,rp.package_code,rp.title,rp.diagnostic_level,rp.description,rp.duration_minutes
       FROM diagnostic_assignments a
       JOIN student_learning_runs slr ON slr.id=a.student_learning_run_id
       JOIN teaching_run_resource_rules rr ON rr.teaching_run_id=slr.teaching_run_id AND rr.diagnostic_level=?
       JOIN resource_packages rp ON rp.id=rr.package_id
       WHERE a.paper_id=? AND a.student_id=?
       ORDER BY rr.updated_at DESC,rp.id DESC LIMIT 1`,
      [studentLevel, evidenceId, studentId],
    );
    let selectedPackage = configuredPackages[0] || null;
    if (!selectedPackage) {
      const [fallbackPackages] = await pool.query(
        `SELECT id,package_code,title,diagnostic_level,description,duration_minutes
         FROM resource_packages WHERE diagnostic_level=? ORDER BY id DESC LIMIT 1`,
        [studentLevel],
      );
      selectedPackage = fallbackPackages[0] || null;
    }
    if (!selectedPackage) return [];

    const recommendation = {
      studentId,
      packageId: Number(selectedPackage.id),
      capabilityCode: profile.capabilityCode,
      recommendationScore: Math.max(POSTCLASS_SUPPORT_TARGET_SCORE - profile.score, 1),
      errorTags: profile.wrongPoints,
      reason: profile.reason,
      evidenceType: "postclass",
      evidenceId,
      evidenceSnapshot: {
        score: profile.score,
        targetScore: profile.targetScore,
        wrongCount: profile.wrongCount,
        wrongPoints: profile.wrongPoints,
        questionIds: profile.questionIds,
      },
      currentScore: profile.score,
      targetScore: profile.targetScore,
    };
    await pool.query(
      `INSERT INTO resource_recommendations
        (student_id,package_id,capability_code,recommendation_score,error_tags,reason,evidence_type,evidence_id,evidence_snapshot,current_score,target_score,status)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,'pending')
       ON CONFLICT (student_id,package_id,evidence_type,evidence_id) DO NOTHING`,
      [recommendation.studentId, recommendation.packageId, recommendation.capabilityCode, recommendation.recommendationScore,
       JSON.stringify(recommendation.errorTags), recommendation.reason, recommendation.evidenceType, recommendation.evidenceId,
       JSON.stringify(recommendation.evidenceSnapshot), recommendation.currentScore, recommendation.targetScore],
    );
    return [recommendation];
  }

  async function listPending(teacher, className) {
    const classFilter = className ? [requireTeacherClass(teacher, className)] : teacherManagedClasses(teacher);
    const [result] = await pool.query(
      `SELECT r.*, u.real_name AS student_name, u.username AS student_no, u.class_name,
              rp.title AS package_title, rp.diagnostic_level, rp.duration_minutes, rp.description,
              n.capability_name AS capability_name
       FROM resource_recommendations r
       JOIN users u ON u.id=r.student_id
       JOIN resource_packages rp ON rp.id=r.package_id
       LEFT JOIN capability_nodes n ON n.capability_code=r.capability_code
       WHERE r.status='pending' AND u.class_name = ANY(?)
       ORDER BY r.recommendation_score DESC, r.created_at DESC`,
      [classFilter],
    );
    return { recommendations: result };
  }

  async function confirm(teacher, recommendationId, options = {}) {
    const client = await pool.getConnection();
    try {
      await client.query("BEGIN");
      const [rec] = await client.query(
        "SELECT * FROM resource_recommendations WHERE id=? FOR UPDATE",
        [recommendationId],
      );
      if (rec.length === 0) throw new ResourceWorkspaceError(404, "推荐不存在");
      const recData = rec[0];
      if (recData.status !== "pending") throw new ResourceWorkspaceError(409, "该推荐已被处理");

      const [student] = await client.query("SELECT class_name FROM users WHERE id=?", [recData.student_id]);
      if (student.length === 0) throw new ResourceWorkspaceError(404, "学生不存在");
      requireTeacherClass(teacher, student[0].class_name);

      let studentLearningRunId = null;
      if (["diagnostic", "postclass"].includes(recData.evidence_type)) {
        const [runRows] = await client.query(
          "SELECT student_learning_run_id FROM diagnostic_assignments WHERE student_id=? AND paper_id=? LIMIT 1",
          [recData.student_id, recData.evidence_id],
        );
        studentLearningRunId = runRows[0]?.student_learning_run_id || null;
      } else if (recData.evidence_type === "work_order") {
        const [runRows] = await client.query(
          "SELECT student_learning_run_id FROM student_work_order_submissions WHERE student_id=? AND id=? LIMIT 1",
          [recData.student_id, recData.evidence_id],
        );
        studentLearningRunId = runRows[0]?.student_learning_run_id || null;
      }

      if (studentLearningRunId) {
        const [[openRun]] = await client.query(`SELECT tr.status FROM learning_teaching_runs tr
          JOIN student_learning_runs sr ON sr.teaching_run_id=tr.id WHERE sr.id=? FOR SHARE OF tr`, [studentLearningRunId]);
        if (!openRun || !["published", "preclass_active", "inclass_active", "reviewing", "postclass_active"].includes(openRun.status)) throw new ResourceWorkspaceError(409, "当前轮次未开放，不能追加补强任务");
      }
      const [existingDelivery] = await client.query(
        `SELECT id FROM resource_deliveries WHERE package_id=? AND student_id=?
         ${studentLearningRunId ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"}
         AND status IN ('assigned','learning','practice_failed','transfer_pending','remediation')`,
        studentLearningRunId ? [recData.package_id, recData.student_id, studentLearningRunId] : [recData.package_id, recData.student_id],
      );
      if (existingDelivery.length > 0) {
        throw new ResourceWorkspaceError(409, "该学生已有未完成的同类资源包推送");
      }

      const deadline = options.deadline || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      const isRequired = options.required !== false;
      const [deliveryResult] = await client.query(
        `INSERT INTO resource_deliveries (package_id, student_id, teacher_id, student_learning_run_id, unit_code, status, is_required, assigned_at)
         VALUES (?,?,?,?,'UNIT-04','assigned',?,NOW()) RETURNING id`,
        [recData.package_id, recData.student_id, teacher.id, studentLearningRunId, isRequired],
      );

      await client.query(
        "UPDATE resource_recommendations SET status='confirmed', confirmed_at=NOW(), teacher_note=?, deadline=? WHERE id=?",
        [options.note || null, deadline, recommendationId],
      );

      await client.query(
        `INSERT INTO teacher_audit_logs (teacher_id, student_id, action_type, description, metadata_json)
         VALUES (?,?,'resource_recommendation_confirmed',?,?)`,
        [teacher.id, recData.student_id, `确认资源推荐并推送(resource_recommendations#${recommendationId})`,
         JSON.stringify({ packageId: recData.package_id, deliveryId: deliveryResult.insertId, note: options.note, required: isRequired })],
      );

      if (studentLearningRunId) await recalculateLearningRunClosure(client, studentLearningRunId);
      await client.query("COMMIT");
      return { message: `已作为${isRequired ? "必修" : "推荐"}资源推送给学生`, deliveryId: deliveryResult.insertId, required: isRequired };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function dismiss(teacher, recommendationId, reason) {
    const client = await pool.getConnection();
    try {
      await client.query("BEGIN");
      const [rec] = await client.query(
        "SELECT * FROM resource_recommendations WHERE id=? FOR UPDATE",
        [recommendationId],
      );
      if (rec.length === 0) throw new ResourceWorkspaceError(404, "推荐不存在");
      if (rec[0].status !== "pending") throw new ResourceWorkspaceError(409, "该推荐已被处理");
      const [student] = await client.query("SELECT class_name FROM users WHERE id=?", [rec[0].student_id]);
      if (!student.length) throw new ResourceWorkspaceError(404, "学生不存在");
      requireTeacherClass(teacher, student[0].class_name);

      await client.query(
        "UPDATE resource_recommendations SET status='dismissed', dismissed_reason=? WHERE id=?",
        [reason, recommendationId],
      );
      await client.query(
        `INSERT INTO teacher_audit_logs (teacher_id, student_id, action_type, description, metadata_json)
         VALUES (?,?,'resource_recommendation_dismissed',?,?)`,
        [teacher.id, rec[0].student_id, `忽略资源推荐(resource_recommendations#${recommendationId})`, JSON.stringify({ reason })],
      );
      await client.query("COMMIT");
      return { message: "已忽略推荐" };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function batchConfirm(teacher, recommendationIds, options = {}) {
    const results = [];
    for (const id of recommendationIds) {
      try { results.push({ id, ...(await confirm(teacher, id, options)) });
      } catch (error) { results.push({ id, error: error.message }); }
    }
    return { results };
  }

  return { generateFromDiagnostic, generateFromWorkOrder, generateFromPostclass, listPending, confirm, dismiss, batchConfirm };
}
