import { computeWorkOrderNode, gradeWork, WORK_ORDER_NODE_STAGES, WORK_ORDER_STAGE_NAMES } from "../domain/work-order-policy.mjs";
import { recalculateLearningRunClosure, calculateLearningRunClosure } from "./learning-run-closure-service.mjs";

export class TeacherWorkspaceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const levelLabels = {
  foundation: "基础补强",
  growth: "巩固提升",
  advanced: "高阶迁移",
};

// 资源包与招投标工单的绑定元数据（task_id 取值与 server/bidding-tasks.mjs 的任务 id 对齐）。
// taskId/taskStage 传空串或 null 均视为"通用资源/全程适用"。
const BINDABLE_TASK_IDS = new Set(["bid-decision", "unbalanced-pricing", "commercial-bid"]);
const BINDABLE_TASK_STAGES = new Set(["pre", "during", "post"]);
function normalizeTaskBinding(taskId, taskStage) {
  const id = String(taskId || "").trim() || null;
  const stage = String(taskStage || "").trim() || null;
  if (id && !BINDABLE_TASK_IDS.has(id)) throw new TeacherWorkspaceError(400, "适用工单无效");
  if (stage && !BINDABLE_TASK_STAGES.has(stage)) throw new TeacherWorkspaceError(400, "适用阶段无效");
  if (stage && !id) throw new TeacherWorkspaceError(400, "请先选择适用工单，再指定适用阶段");
  return { taskId: id, taskStage: id ? stage : null };
}

export async function seedTeacherWorkspace(pool) {
  await pool.execute(
    `INSERT INTO business_cases
      (case_code, unit_code, project_name, dispute_title, contract_name, contract_amount, claim_amount, role_title, deliverable_name, deliverable_format, deadline, status)
     VALUES ('CASE-04', 'UNIT-04', '北岸会展中心二期工程', '钢材调价争议', '钢结构专业分包合同', 2860, 146, '发包方合约专员', '工程价款调整审查意见', '一页研判单 + 3 分钟汇报', '2026-07-30 16:00:00', '待形成审查意见')
     ON DUPLICATE KEY UPDATE project_name = VALUES(project_name), dispute_title = VALUES(dispute_title), contract_amount = VALUES(contract_amount), claim_amount = VALUES(claim_amount), deadline = VALUES(deadline), status = VALUES(status)`,
  );
  const [[businessCase]] = await pool.execute("SELECT id FROM business_cases WHERE case_code = 'CASE-04' LIMIT 1");
  const evidenceRows = [
    ["E01", "专用合同条款 11.1", "合同文件", "证明异常波动例外条款及协商边界", "verified"],
    ["E02", "省造价信息钢材指数", "官方信息价", "证明投标基准期与施工期市场价格变化", "verified"],
    ["E03", "承包人调价计算书", "索赔附件", "复核索赔金额、数量口径与计算公式", "review"],
    ["E04", "采购询价与锁价记录", "承包人留档", "判断承包人是否履行合理采购与减损义务", "missing"],
  ];
  for (const row of evidenceRows) {
    await pool.execute(
      `INSERT INTO case_evidence (case_id, evidence_code, name, source, purpose, status)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), source = VALUES(source), purpose = VALUES(purpose), status = VALUES(status)`,
      [businessCase.id, ...row],
    );
  }

  const packages = [
    ["PKG-FOUNDATION-04", "索赔资格与程序补强包", "foundation", "先判断索赔成立条件、责任边界和 28 天程序节点，再进入计算。", 12, ["索赔成立条件卡", "28 天程序时间轴", "3 道资格辨析题"]],
    ["PKG-GROWTH-04", "工期费用计算进阶包", "growth", "围绕共同延误、可索赔费用和计算口径形成可复核的 9 天、3600 元计算链。", 15, ["共同延误判断表", "工期费用计算复核单", "申请书六项检查表"]],
    ["PKG-ADVANCED-04", "国际索赔谈判与迁移包", "advanced", "以业主、监理、承包人和仲裁者视角完成质询、谈判区间与复杂工期迁移。", 18, ["四方质询卡", "索赔谈判策略模板", "11.7 个月复杂变式"]],
  ];
  for (const resource of packages) {
    await pool.execute(
      `INSERT INTO resource_packages (package_code, title, diagnostic_level, description, duration_minutes, contents_json)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE title = VALUES(title), description = VALUES(description), duration_minutes = VALUES(duration_minutes), contents_json = VALUES(contents_json)`,
      [resource[0], resource[1], resource[2], resource[3], resource[4], JSON.stringify(resource[5])],
    );
  }

  const [[teacher]] = await pool.execute("SELECT id FROM users WHERE username = 'T001' AND role = 'teacher' LIMIT 1");
  const [students] = await pool.query("SELECT id, username FROM users WHERE username IN ('20264003','20264005','20264002','20264004','20264006')");
  const studentByUsername = Object.fromEntries(students.map(student => [student.username, student.id]));
  const alerts = [
    ["alert-linhao-e01", "20264003", "E01", "evidence_gap", "urgent", "条款适用", "连续 3 次只陈述结论", "尚未说明“异常市场波动”的适用条件。", "open", 7],
    ["alert-luosiyuan-e04", "20264005", "E04", "misconception", "warning", "证据辨析", "混淆 E04 的证明目的", "把采购锁价记录误认为市场涨幅证明，未识别其减损义务用途。", "open", 5],
  ];
  for (const alert of alerts) {
    const studentId = studentByUsername[alert[1]];
    if (!studentId) continue;
    await pool.execute(
      `INSERT IGNORE INTO learning_alerts
        (seed_key, student_id, unit_code, evidence_code, alert_type, severity, stage_name, message, detail, status, detected_at)
       VALUES (?, ?, 'UNIT-04', ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP - (? * INTERVAL '1 minute'))`,
      [alert[0], studentId, alert[2], alert[3], alert[4], alert[5], alert[6], alert[7], alert[8], alert[9]],
    );
  }
  if (teacher) {
    const guardrailStudents = ["20264002", "20264004", "20264006", "20264002", "20264004", "20264006", "20264002"];
    for (let index = 0; index < guardrailStudents.length; index += 1) {
      const studentId = studentByUsername[guardrailStudents[index]];
      if (!studentId) continue;
      await pool.execute(
        `INSERT IGNORE INTO learning_alerts
          (seed_key, student_id, unit_code, alert_type, severity, stage_name, message, detail, status, detected_at, handled_at, handled_by, action_taken)
         VALUES (?, ?, 'UNIT-04', 'guardrail', 'info', 'AI 思辨对话', '直接索要结论', '系统已将直接索要答案转化为证据追问。', 'handled', CURRENT_TIMESTAMP - (? * INTERVAL '1 minute'), CURRENT_TIMESTAMP - (? * INTERVAL '1 minute'), ?, '系统护栏自动处置')`,
        [`guardrail-${index + 1}`, studentId, 18 + index * 3, 17 + index * 3, teacher.id],
      );
    }
    const auditSeeds = [
      ["audit-seed-1", studentByUsername["20264003"], "resource_push", "向林浩然推送 E01 条款定位支架"],
      ["audit-seed-2", studentByUsername["20264005"], "alert_detected", "罗思源触发 E04 证明目的辨析预警"],
      ["audit-seed-3", studentByUsername["20264004"], "level_override", "将何嘉欣调整为巩固提升并保留修正原因"],
    ];
    for (let index = 0; index < auditSeeds.length; index += 1) {
      const audit = auditSeeds[index];
      if (!audit[1]) continue;
      await pool.execute(
        `INSERT IGNORE INTO teacher_audit_logs (seed_key, teacher_id, student_id, action_type, description, created_at)
         VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP - (? * INTERVAL '1 minute'))`,
        [audit[0], teacher.id, audit[1], audit[2], audit[3], 12 + index * 8],
      );
    }
  }
}

function money(value) {
  return `${Number(value).toLocaleString("zh-CN")} 万元`;
}

function parseProgressJson(value, fallback) {
  if (value == null) return fallback; if (typeof value === "object") return value; try { return JSON.parse(value); } catch { return fallback; }
}

export function createTeacherWorkspace(pool, teachingRunWorkspace = null) {
  async function getSnapshot(teacher, classNameOverride) {
    const targetClass = classNameOverride || teacher.class_name;
    const managedClasses = Array.isArray(teacher.managed_classes) ? teacher.managed_classes : [];
    if (classNameOverride && targetClass !== teacher.class_name && !managedClasses.includes(targetClass)) {
      throw new TeacherWorkspaceError(403, "该班级不在当前教师管理范围内");
    }
    const teachingRun = teachingRunWorkspace
      ? await teachingRunWorkspace.getCurrentTeacherRun(teacher, { className: targetClass })
      : null;
    if (!teachingRun) throw new TeacherWorkspaceError(409, "当前班级没有可用的教学实例");
    const runSnapshot = parseProgressJson(teachingRun.content_snapshot, {});
    const currentWorkOrder = runSnapshot.workOrder || {};
    const [studentRows] = await pool.execute(
      `SELECT u.id, u.real_name, u.student_no, u.last_login_at,slr.id student_learning_run_id,
              COALESCE(capability.average_score, 65) AS evidence_score,
              s.status AS submission_status, s.warmup_answers_json, s.event_analysis_json, s.claim_form_json,
              s.reflection AS reflection_text, w.warmup_json, w.event_tasks_json
       FROM student_learning_runs slr
       JOIN users u ON u.id=slr.student_id AND u.role='student'
       LEFT JOIN student_work_order_submissions s ON s.student_learning_run_id=slr.id
       LEFT JOIN teaching_work_orders w ON w.id=s.work_order_id
       LEFT JOIN LATERAL (
         SELECT AVG(score) average_score FROM capability_student_scores WHERE student_learning_run_id=slr.id
       ) capability ON true
       WHERE slr.teaching_run_id=?
       ORDER BY u.student_no`,
      [teachingRun.id],
    );
    const [alertRows] = await pool.execute(
      `SELECT a.id, a.student_id, a.evidence_code, a.alert_type, a.severity, a.stage_name,
              a.message, a.detail, a.detected_at, FLOOR(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - a.detected_at)) / 60) AS minutes_open,
              u.real_name, u.student_no
       FROM learning_alerts a
       JOIN users u ON u.id = a.student_id
        WHERE a.status = 'open' AND a.student_learning_run_id IN (
          SELECT id FROM student_learning_runs WHERE teaching_run_id=?
        )
       ORDER BY CASE a.severity WHEN 'urgent' THEN 1 WHEN 'warning' THEN 2 WHEN 'info' THEN 3 ELSE 4 END, a.detected_at`,
      [teachingRun.id],
    );
    const alertByStudent = new Map(alertRows.map(alert => [Number(alert.student_id), alert]));
    // 并发计算各学生闭环进度（原为串行 await 循环，N+1 严重拖慢快照加载）
    const closureEntries = await Promise.all(studentRows.map(async row =>
      row.student_learning_run_id ? [Number(row.id), await calculateLearningRunClosure(pool, row.student_learning_run_id)] : null,
    ));
    const closures = new Map(closureEntries.filter(Boolean));
    const students = studentRows.map(row => {
      const alert = alertByStudent.get(Number(row.id));
      const evidenceScore = Number(row.evidence_score || 65);
      const diagnosticLevel = evidenceScore < 60 ? "foundation" : evidenceScore >= 80 ? "advanced" : "growth";
      const grading = gradeWork({
        ...row,
        warmup_json: currentWorkOrder.warmup || row.warmup_json || [],
        event_tasks_json: currentWorkOrder.eventTasks || row.event_tasks_json || [],
      }, {
        warmupAnswers: parseProgressJson(row.warmup_answers_json, {}),
        eventAnalysis: parseProgressJson(row.event_analysis_json, []),
        claimForm: parseProgressJson(row.claim_form_json, {}),
        reflection: row.reflection_text || "",
      });
      const currentNode = computeWorkOrderNode({
        warmupComplete: grading.warmupComplete,
        responsibilityComplete: grading.responsibilityComplete,
        eventsComplete: grading.eventsComplete,
        implementationComplete: grading.implementationComplete,
        claimComplete: grading.claimComplete,
        reflectionComplete: grading.reflectionComplete,
        finalCheckComplete: grading.finalCheckComplete,
        submissionStatus: row.submission_status || "not_started",
      });
      const currentStage = WORK_ORDER_NODE_STAGES[currentNode - 1] || 1;
      const completedStages = row.submission_status === "reviewed" ? WORK_ORDER_STAGE_NAMES.length : Math.max(0, currentStage - 1);
      return {
        id: Number(row.id),
        name: row.real_name,
        studentNo: row.student_no,
        level: diagnosticLevel,
        levelLabel: levelLabels[diagnosticLevel],
        progress: row.submission_status === "reviewed" ? 100 : Math.round(((currentNode - 1) / WORK_ORDER_NODE_STAGES.length) * 100),
        closure: closures.get(Number(row.id)) || null,
        completedStages,
        currentStage: alert?.stage_name || WORK_ORDER_STAGE_NAMES[currentStage - 1],
        status: alert ? "stuck" : "smooth",
        lastLoginAt: row.last_login_at,
      };
    });
    const alerts = alertRows.map(row => ({
      id: Number(row.id), studentId: Number(row.student_id), studentName: row.real_name,
      studentNo: row.student_no, evidenceCode: row.evidence_code, type: row.alert_type,
      severity: row.severity, stageName: row.stage_name, message: row.message, detail: row.detail,
      minutesOpen: Number(row.minutes_open), detectedAt: row.detected_at,
    }));
    const [[caseRow]] = await pool.execute(
      "SELECT * FROM business_cases WHERE id=? AND lifecycle_status='published' LIMIT 1",
      [teachingRun.case_id],
    );
    const [evidenceRows] = caseRow ? await pool.execute("SELECT evidence_code, name, source, purpose, status FROM case_evidence WHERE case_id = ? ORDER BY evidence_code", [caseRow.id]) : [[]];
    const [resourceRows] = await pool.execute(
      `SELECT rp.*, COUNT(rd.id) AS delivered_count
       FROM resource_packages rp
        LEFT JOIN resource_deliveries rd ON rd.package_id = rp.id AND rd.student_learning_run_id IN (
          SELECT id FROM student_learning_runs WHERE teaching_run_id=?
        )
        GROUP BY rp.id ORDER BY CASE rp.diagnostic_level WHEN 'foundation' THEN 1 WHEN 'growth' THEN 2 WHEN 'advanced' THEN 3 ELSE 4 END`,
      [teachingRun.id],
    );
    const [auditRows] = await pool.execute(
      `SELECT l.id, l.action_type, l.description, l.created_at,
              t.real_name AS teacher_name, s.real_name AS student_name
       FROM teacher_audit_logs l
       JOIN users t ON t.id = l.teacher_id
       LEFT JOIN users s ON s.id = l.student_id
       WHERE t.class_name = ?
       ORDER BY l.created_at DESC LIMIT 12`,
      [targetClass],
    );
    const [[todoStats]] = await pool.execute(
      `SELECT COUNT(DISTINCT CASE WHEN s.status='submitted' THEN s.id END) AS work_orders
       FROM student_learning_runs slr
       LEFT JOIN student_work_order_submissions s ON s.student_learning_run_id=slr.id
       WHERE slr.teaching_run_id=?`,
      [teachingRun.id],
    );
    const average = (key) => students.length ? students.reduce((sum, student) => sum + student[key], 0) / students.length : 0;
    const activeThreshold = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const activeStudents = students.filter(student => student.lastLoginAt && new Date(student.lastLoginAt).getTime() >= activeThreshold).length;
    const groups = Object.keys(levelLabels).map(level => ({
      level,
      label: levelLabels[level],
      students: students.filter(student => student.level === level),
    }));
    const stageNames = WORK_ORDER_STAGE_NAMES;
    const stageDistribution = stageNames.map((name, index) => ({
      index: index + 1,
      name,
      reachedCount: students.filter(student => student.completedStages >= index + 1).length,
      activeCount: students.filter(student => Math.min(stageNames.length, student.completedStages + 1) === index + 1).length,
      reachedRate: students.length ? Math.round(students.filter(student => student.completedStages >= index + 1).length / students.length * 100) : 0,
    }));
    return {
      className: targetClass,
      teachingRun: {
        id: Number(teachingRun.id),
        code: teachingRun.run_code,
        status: teachingRun.status,
        caseId: Number(teachingRun.case_id),
        caseVersionId: Number(teachingRun.case_version_id),
        unitCode: teachingRun.unit_code,
        versionNo: Number(teachingRun.version_no || 1),
      },
      stats: {
        totalStudents: students.length,
        activeStudents,
        completionRate: students.length ? Math.round(students.filter(student => student.closure?.isComplete).length / students.length * 100) : 0,
        averageCompletedStages: Math.round(average("completedStages")),
        stuckCount: alerts.length,
      },
      todos: {
        workOrders: Number(todoStats?.work_orders || 0),
        alerts: alerts.length,
        missingEvidence: evidenceRows.filter(item => item.status === "missing").length,
      },
      businessCase: caseRow ? {
        code: caseRow.case_code,
        projectName: caseRow.project_name,
        disputeTitle: caseRow.dispute_title,
        contractName: caseRow.contract_name,
        contractAmount: money(caseRow.contract_amount),
        claimAmount: money(caseRow.claim_amount),
        roleTitle: caseRow.role_title,
        deliverableName: caseRow.deliverable_name,
        deliverableFormat: caseRow.deliverable_format,
        deadline: caseRow.deadline,
        status: caseRow.status,
        evidence: evidenceRows.map(row => ({ code: row.evidence_code, name: row.name, source: row.source, purpose: row.purpose, status: row.status })),
      } : null,
      students,
      alerts,
      levelGroups: groups,
      stageDistribution,
      resourcePackages: resourceRows.map(row => ({
        id: Number(row.id), code: row.package_code, title: row.title, level: row.diagnostic_level,
        levelLabel: levelLabels[row.diagnostic_level], description: row.description,
        durationMinutes: Number(row.duration_minutes), contents: typeof row.contents_json === "string" ? JSON.parse(row.contents_json) : row.contents_json,
        deliveredCount: Number(row.delivered_count),
        taskId: row.task_id || null, taskStage: row.task_stage || null,
      })),
      audits: auditRows.map(row => ({
        id: Number(row.id), actionType: row.action_type, description: row.description,
        teacherName: row.teacher_name, studentName: row.student_name, createdAt: row.created_at,
      })),
    };
  }

  // 班级学习档案导出：聚合工单成果 + AI 伴学对话 + 质询答辩 + 对抗记录。
  // 对话与消息用批量 IN 查询一次性取出，避免逐学生 N+1。
  async function getLearningArchive(teacher, classNameOverride) {
    const targetClass = classNameOverride || teacher.class_name;
    const managedClasses = Array.isArray(teacher.managed_classes) ? teacher.managed_classes : [];
    if (classNameOverride && targetClass !== teacher.class_name && !managedClasses.includes(targetClass)) {
      throw new TeacherWorkspaceError(403, "该班级不在当前教师管理范围内");
    }
    const teachingRun = teachingRunWorkspace
      ? await teachingRunWorkspace.getCurrentTeacherRun(teacher, { className: targetClass })
      : null;
    if (!teachingRun) throw new TeacherWorkspaceError(409, "当前班级没有可用的教学实例");

    const [studentRows] = await pool.execute(
      `SELECT u.id, u.real_name, u.student_no, slr.id student_learning_run_id,
              COALESCE(capability.average_score, 65) AS evidence_score,
              s.status AS submission_status, s.warmup_answers_json, s.event_analysis_json, s.claim_form_json,
              s.reflection AS reflection_text, s.updated_at AS submission_updated_at
       FROM student_learning_runs slr
       JOIN users u ON u.id=slr.student_id AND u.role='student'
       LEFT JOIN student_work_order_submissions s ON s.student_learning_run_id=slr.id
       LEFT JOIN LATERAL (
         SELECT AVG(score) average_score FROM capability_student_scores WHERE student_learning_run_id=slr.id
       ) capability ON true
       WHERE slr.teaching_run_id=?
       ORDER BY u.student_no`,
      [teachingRun.id],
    );

    const studentIds = studentRows.map(row => Number(row.id));
    let conversationRows = [];
    if (studentIds.length) {
      [conversationRows] = await pool.execute(
        `SELECT id, student_id, case_id, started_at, updated_at FROM tutor_conversations
         WHERE student_id IN (${studentIds.map(() => "?").join(",")}) ORDER BY student_id, id`,
        studentIds,
      );
    }
    const conversationIds = conversationRows.map(row => Number(row.id));
    let messageRows = [];
    if (conversationIds.length) {
      [messageRows] = await pool.execute(
        `SELECT conversation_id, role, content, thinking_score, created_at FROM tutor_conversation_messages
         WHERE conversation_id IN (${conversationIds.map(() => "?").join(",")}) ORDER BY conversation_id, id`,
        conversationIds,
      );
    }

    const messagesByConversation = new Map();
    for (const m of messageRows) {
      const key = Number(m.conversation_id);
      if (!messagesByConversation.has(key)) messagesByConversation.set(key, []);
      messagesByConversation.get(key).push({
        role: m.role === "user" ? "学生" : "伴学导师",
        content: m.content,
        thinkingScore: m.thinking_score != null ? Number(m.thinking_score) : null,
        createdAt: m.created_at,
      });
    }
    const conversationsByStudent = new Map();
    for (const c of conversationRows) {
      const key = Number(c.student_id);
      if (!conversationsByStudent.has(key)) conversationsByStudent.set(key, []);
      conversationsByStudent.get(key).push(c);
    }

    const students = studentRows.map(row => {
      const claimForm = parseProgressJson(row.claim_form_json, {});
      const conversations = (conversationsByStudent.get(Number(row.id)) || []).map(c => ({
        id: Number(c.id),
        caseId: Number(c.case_id),
        startedAt: c.started_at,
        updatedAt: c.updated_at,
        messages: messagesByConversation.get(Number(c.id)) || [],
      }));
      const messageCount = conversations.reduce((sum, c) => sum + c.messages.length, 0);
      const userTurns = conversations.reduce((sum, c) => sum + c.messages.filter(m => m.role === "学生").length, 0);
      const evidenceScore = Number(row.evidence_score || 65);
      const diagnosticLevel = evidenceScore < 60 ? "foundation" : evidenceScore >= 80 ? "advanced" : "growth";
      return {
        id: Number(row.id),
        name: row.real_name,
        studentNo: row.student_no,
        level: diagnosticLevel,
        levelLabel: levelLabels[diagnosticLevel],
        submissionStatus: row.submission_status || "not_started",
        submissionUpdatedAt: row.submission_updated_at,
        workOrder: {
          warmupAnswers: parseProgressJson(row.warmup_answers_json, {}),
          eventAnalysis: parseProgressJson(row.event_analysis_json, []),
          claimForm,
          reflection: row.reflection_text || "",
        },
        challengeReply: claimForm.challengeReply || "",
        adversaryNote: claimForm.adversaryNote || "",
        conversations,
        chatStats: { conversationCount: conversations.length, messageCount, userTurns },
      };
    });

    return {
      className: targetClass,
      runCode: teachingRun.run_code,
      exportedAt: new Date().toISOString(),
      students,
    };
  }

  async function handleAlert(teacher, alertId, action, teachingRunId) {
    if (!Number.isInteger(Number(teachingRunId)) || Number(teachingRunId) <= 0) {
      throw new TeacherWorkspaceError(400, "缺少当前教学实例");
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[alert]] = await connection.execute(
        `SELECT a.*,u.real_name
         FROM learning_alerts a
         JOIN users u ON u.id=a.student_id
         JOIN student_learning_runs slr ON slr.id=a.student_learning_run_id
         JOIN learning_teaching_runs tr ON tr.id=slr.teaching_run_id
         WHERE a.id=? AND slr.teaching_run_id=? AND tr.teacher_id=? FOR UPDATE`,
        [alertId, Number(teachingRunId), teacher.id],
      );
      if (!alert) throw new TeacherWorkspaceError(404, "预警不存在");
      if (alert.status === "handled") throw new TeacherWorkspaceError(409, "该预警已经处理");
      const actionTaken = action || `推送 ${alert.evidence_code || "证据链"} 学习支架`;
      await connection.execute(
        "UPDATE learning_alerts SET status = 'handled', handled_at = NOW(), handled_by = ?, action_taken = ? WHERE id = ?",
        [teacher.id, actionTaken, alertId],
      );
      await connection.execute(
        "INSERT INTO teacher_audit_logs (teacher_id, student_id, action_type, description, metadata_json) VALUES (?, ?, 'alert_handled', ?, ?)",
        [teacher.id, alert.student_id, `处置${alert.real_name}的${alert.stage_name}预警：${actionTaken}`, JSON.stringify({ alertId, evidenceCode: alert.evidence_code, teachingRunId: Number(teachingRunId) })],
      );
      await connection.commit();
      return { message: `已处理${alert.real_name}的预警` };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async function pushResource(teacher, packageId, className, options = {}) {
    const teachingRun = teachingRunWorkspace
      ? await teachingRunWorkspace.getCurrentTeacherRun(teacher, { className: className || null })
      : null;
    if (!teachingRun) throw new TeacherWorkspaceError(409, "当前班级没有可用的教学实例");
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[resource]] = await connection.execute("SELECT * FROM resource_packages WHERE id = ? FOR UPDATE", [packageId]);
      const [[openRun]] = await connection.execute("SELECT status FROM learning_teaching_runs WHERE id=? FOR SHARE", [teachingRun.id]);
      if (!openRun || !["published", "preclass_active", "inclass_active", "reviewing", "postclass_active"].includes(openRun.status)) throw new TeacherWorkspaceError(409, "当前轮次未开放，不能追加资源任务");
      if (!resource) throw new TeacherWorkspaceError(404, "资源包不存在");
      const [students] = await connection.execute(
        `SELECT u.id,u.real_name,u.username,u.class_name,slr.id student_learning_run_id
         FROM student_learning_runs slr
         JOIN users u ON u.id=slr.student_id
         LEFT JOIN LATERAL (
           SELECT AVG(score) average_score
           FROM capability_student_scores
           WHERE student_learning_run_id=slr.id
         ) capability ON true
         WHERE slr.teaching_run_id=? AND CASE
           WHEN COALESCE(capability.average_score,65)<60 THEN 'foundation'
           WHEN COALESCE(capability.average_score,65)>=80 THEN 'advanced'
           ELSE 'growth'
         END=?
         ORDER BY u.username`,
        [teachingRun.id, resource.diagnostic_level],
      );
      let assignedCount = 0;
      const pushedNames = [];
      const affectedLearningRunIds = [];
      for (const student of students) {
        const [result] = await connection.execute(
          "INSERT IGNORE INTO resource_deliveries (package_id,student_id,teacher_id,student_learning_run_id,unit_code,is_required) VALUES (?,?,?,?,?,?)",
          [packageId, student.id, teacher.id, student.student_learning_run_id, teachingRun.unit_code, options.required !== false],
        );
        assignedCount += result.affectedRows;
        if (result.affectedRows > 0) {
          pushedNames.push(student.real_name);
          affectedLearningRunIds.push(Number(student.student_learning_run_id));
        }
      }
      await connection.execute(
        "INSERT INTO teacher_audit_logs (teacher_id, action_type, description, metadata_json) VALUES (?, 'resource_push', ?, ?)",
        [teacher.id, `向${levelLabels[resource.diagnostic_level]}组推送《${resource.title}》，新增触达 ${assignedCount} 人`, JSON.stringify({ packageId, level: resource.diagnostic_level, assignedCount, teachingRunId: Number(teachingRun.id) })],
      );
      for (const learningRunId of affectedLearningRunIds) {
        await recalculateLearningRunClosure(connection, learningRunId);
      }
      await connection.commit();
      return {
        message: `资源包已触达 ${assignedCount} 名新学生`,
        assignedCount,
        totalRecipients: students.length,
        students: students.map(s => ({ id: s.id, name: s.real_name, username: s.username, className: s.class_name })),
        newlyPushed: pushedNames,
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async function getResourceRules(teacher, className) {
    const teachingRun = teachingRunWorkspace
      ? await teachingRunWorkspace.getCurrentTeacherRun(teacher, { className: className || null })
      : null;
    if (!teachingRun) throw new TeacherWorkspaceError(409, "当前班级没有可用的教学实例");
    const [packages] = await pool.execute(
      `SELECT rp.id,rp.package_code,rp.title,rp.diagnostic_level,rp.description,rp.duration_minutes,rp.task_id,rp.task_stage
       FROM resource_packages rp
       WHERE EXISTS (SELECT 1 FROM resource_learning_materials rm WHERE rm.package_id=rp.id)
       ORDER BY CASE rp.diagnostic_level WHEN 'foundation' THEN 1 WHEN 'growth' THEN 2 WHEN 'advanced' THEN 3 ELSE 4 END,rp.created_at DESC`,
    );
    const [rules] = await pool.execute(
      `SELECT rr.diagnostic_level,rr.package_id,rr.is_required,rp.title package_title
       FROM teaching_run_resource_rules rr
       JOIN resource_packages rp ON rp.id=rr.package_id
       WHERE rr.teaching_run_id=?`,
      [teachingRun.id],
    );
    return {
      teachingRun: { id: Number(teachingRun.id), code: teachingRun.run_code, caseTitle: teachingRun.dispute_title },
      packages: packages.map(item => ({
        id: Number(item.id), code: item.package_code, title: item.title,
        level: item.diagnostic_level, description: item.description,
        durationMinutes: Number(item.duration_minutes),
        taskId: item.task_id || null, taskStage: item.task_stage || null,
      })),
      rules: rules.map(item => ({
        level: item.diagnostic_level, packageId: Number(item.package_id),
        packageTitle: item.package_title, required: Boolean(item.is_required),
      })),
    };
  }

  async function saveResourceRules(teacher, className, { rules = [] } = {}) {
    const teachingRun = teachingRunWorkspace
      ? await teachingRunWorkspace.getCurrentTeacherRun(teacher, { className: className || null })
      : null;
    if (!teachingRun) throw new TeacherWorkspaceError(409, "当前班级没有可用的教学实例");
    const levels = ["foundation", "growth", "advanced"];
    const normalized = levels.map(level => {
      const rule = rules.find(item => item?.level === level);
      const packageId = Number(rule?.packageId);
      if (!Number.isInteger(packageId) || packageId <= 0) {
        throw new TeacherWorkspaceError(400, "请为基础补强、巩固提升和迁移挑战各选择一个资源包");
      }
      return { level, packageId, required: rule?.required !== false };
    });
    const uniquePackageIds = [...new Set(normalized.map(item => item.packageId))];
    const placeholders = uniquePackageIds.map(() => "?").join(",");
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [packages] = await connection.execute(
        `SELECT rp.id,rp.title,rp.diagnostic_level
         FROM resource_packages rp
         WHERE rp.id IN (${placeholders})
           AND EXISTS (SELECT 1 FROM resource_learning_materials rm WHERE rm.package_id=rp.id)`,
        uniquePackageIds,
      );
      const [[openRun]] = await connection.execute("SELECT status FROM learning_teaching_runs WHERE id=? FOR SHARE", [teachingRun.id]);
      if (!openRun || openRun.status !== "draft") throw new TeacherWorkspaceError(409, "教学包只能在草稿阶段配置资源规则");
      const packageById = new Map(packages.map(item => [Number(item.id), item]));
      for (const rule of normalized) {
        const resource = packageById.get(rule.packageId);
        if (!resource) throw new TeacherWorkspaceError(400, "所选资源包不存在或尚未配置可学习内容");
        if (resource.diagnostic_level !== rule.level) throw new TeacherWorkspaceError(400, `《${resource.title}》与所选诊断层级不一致`);
      }
      await connection.execute("DELETE FROM teaching_run_resource_rules WHERE teaching_run_id=?", [teachingRun.id]);
      for (const rule of normalized) {
        await connection.execute(
          `INSERT INTO teaching_run_resource_rules
             (teaching_run_id,diagnostic_level,package_id,is_required,configured_by)
           VALUES (?,?,?,?,?)`,
          [teachingRun.id, rule.level, rule.packageId, rule.required, teacher.id],
        );
      }
      const [diagnosedStudents] = await connection.execute(
        `SELECT DISTINCT slr.id student_learning_run_id,slr.student_id,
                COALESCE(lp.diagnostic_level,'growth') diagnostic_level
         FROM student_learning_runs slr
         JOIN diagnostic_assignments da ON da.student_learning_run_id=slr.id AND da.status='completed'
         LEFT JOIN learning_progress lp ON lp.user_id=slr.student_id AND lp.unit_code=?
         WHERE slr.teaching_run_id=?`,
        [teachingRun.unit_code, teachingRun.id],
      );
      const ruleByLevel = new Map(normalized.map(item => [item.level, item]));
      let assignedCount = 0;
      for (const student of diagnosedStudents) {
        const rule = ruleByLevel.get(student.diagnostic_level) || ruleByLevel.get("growth");
        const [result] = await connection.execute(
          "INSERT IGNORE INTO resource_deliveries (package_id,student_id,teacher_id,student_learning_run_id,unit_code,is_required) VALUES (?,?,?,?,?,?)",
          [rule.packageId, student.student_id, teacher.id, student.student_learning_run_id, teachingRun.unit_code, rule.required],
        );
        assignedCount += Number(result.affectedRows || 0);
        if (result.affectedRows) await recalculateLearningRunClosure(connection, student.student_learning_run_id);
      }
      await connection.execute(
        "INSERT INTO teacher_audit_logs (teacher_id,action_type,description,metadata_json) VALUES (?,'resource_rule_configured',?,?)",
        [teacher.id, `已配置本轮三档自动学习支持，补发 ${assignedCount} 名学生`, JSON.stringify({ teachingRunId: Number(teachingRun.id), rules: normalized, assignedCount })],
      );
      await connection.commit();
      return { message: `三档规则已保存，诊断完成后将自动推送；本次补发 ${assignedCount} 人`, assignedCount };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async function createResourcePackage(teacher, { title, diagnosticLevel: diagnosticLevelRaw, level, description, durationMinutes, contents, taskId, taskStage }) {
    // 兼容前端表单的 level 字段名（与 diagnosticLevel 同义）
    const diagnosticLevel = diagnosticLevelRaw ?? level;
    if (!title?.trim() || !diagnosticLevel || !description?.trim() || !durationMinutes) throw new TeacherWorkspaceError(400, "标题、诊断层级、描述和时长均为必填");
    if (!["foundation", "growth", "advanced"].includes(diagnosticLevel)) throw new TeacherWorkspaceError(400, "诊断层级无效");
    if (contents?.some((c) => typeof c !== "string")) throw new TeacherWorkspaceError(400, "资源内容条目必须是文本（每行一条）");
    const binding = normalizeTaskBinding(taskId, taskStage);
    const code = `PKG-${Date.now().toString(36).toUpperCase()}`;
    const contentsJson = JSON.stringify(contents || []);
    const [result] = await pool.execute(
      "INSERT INTO resource_packages (package_code, title, diagnostic_level, description, duration_minutes, contents_json, task_id, task_stage) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [code, title.trim(), diagnosticLevel, description.trim(), Number(durationMinutes), contentsJson, binding.taskId, binding.taskStage],
    );
    return { id: result.insertId, packageCode: code, message: `资源包《${title.trim()}》创建成功` };
  }

  async function updateResourcePackage(teacher, packageId, { title, diagnosticLevel: diagnosticLevelRaw, level, description, durationMinutes, contents, taskId, taskStage }) {
    const diagnosticLevel = diagnosticLevelRaw ?? level;
    const [[existing]] = await pool.execute("SELECT * FROM resource_packages WHERE id = ?", [packageId]);
    if (!existing) throw new TeacherWorkspaceError(404, "资源包不存在");
    const updates = [];
    const values = [];
    if (title !== undefined) { updates.push("title = ?"); values.push(title.trim()); }
    if (diagnosticLevel !== undefined) {
      if (!["foundation", "growth", "advanced"].includes(diagnosticLevel)) throw new TeacherWorkspaceError(400, "诊断层级无效");
      updates.push("diagnostic_level = ?"); values.push(diagnosticLevel);
    }
    if (description !== undefined) { updates.push("description = ?"); values.push(description.trim()); }
    if (durationMinutes !== undefined) { updates.push("duration_minutes = ?"); values.push(Number(durationMinutes)); }
    if (contents !== undefined) {
      if (contents.some((c) => typeof c !== "string")) throw new TeacherWorkspaceError(400, "资源内容条目必须是文本（每行一条）");
      updates.push("contents_json = ?"); values.push(JSON.stringify(contents));
    }
    if (taskId !== undefined || taskStage !== undefined) {
      const binding = normalizeTaskBinding(taskId !== undefined ? taskId : existing.task_id, taskStage !== undefined ? taskStage : existing.task_stage);
      updates.push("task_id = ?", "task_stage = ?"); values.push(binding.taskId, binding.taskStage);
    }
    if (!updates.length) return { message: "无更新内容" };
    values.push(packageId);
    await pool.execute(`UPDATE resource_packages SET ${updates.join(", ")} WHERE id = ?`, values);
    return { message: `资源包《${title || existing.title}》已更新` };
  }

  async function deleteResourcePackage(teacher, packageId) {
    const [[existing]] = await pool.execute("SELECT title FROM resource_packages WHERE id = ?", [packageId]);
    if (!existing) throw new TeacherWorkspaceError(404, "资源包不存在");
    await pool.execute("DELETE FROM resource_packages WHERE id = ?", [packageId]);
    return { message: `资源包《${existing.title}》已删除` };
  }

  return { getSnapshot, getLearningArchive, handleAlert, pushResource, getResourceRules, saveResourceRules, createResourcePackage, updateResourcePackage, deleteResourcePackage };
}
