export class TutorWorkspaceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function parseJson(value) {
  if (!value) return [];
  if (typeof value !== "string") return Array.isArray(value) ? value : [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseObject(value) {
  if (!value) return undefined;
  if (typeof value === "object") return value;
  try { return JSON.parse(value); } catch { return undefined; }
}

function formatMoney(value) {
  return `${Number(value || 0).toLocaleString("zh-CN")} 万元`;
}

const CHALLENGE_GATE_NAMES = {
  responsibility: "责任与程序研判",
  calculation: "工期与费用计算",
  deliverable: "成果形成（索赔申请书）",
};

function greetingFor(context) {
  const firstTask = context.tasks[0] || "梳理事实、条款与证据之间的关系";
  return `你好，${context.studentName}。我们将围绕《${context.project}》中的“${context.disputeTitle}”开展研判。你现在是${context.role}，首要任务是${firstTask}。先说说你目前的初步判断，以及最想优先核验哪一项证据？`;
}

export function classifyTutorTopic(message) {
  const text = String(message || "");
  if (/通知|时限|程序|逾期|28天/i.test(text)) return "程序与时限";
  if (/工期|关键线路|延误|重叠|天数/i.test(text)) return "工期计算";
  if (/费用|金额|单价|费率|成本/i.test(text)) return "费用计算";
  if (/证据|签证|日志|函件|材料/i.test(text)) return "证据组织";
  if (/申请书|报告|成果|提交|表述/i.test(text)) return "成果表达";
  if (/责任|索赔|成立|合同|条款/i.test(text)) return "责任与依据";
  return "案例理解";
}

export function createTutorWorkspace(pool, tutorService, teachingRunWorkspace = null) {
  async function loadCurrentContext(student) {
    if (teachingRunWorkspace) {
      const learningRun = await teachingRunWorkspace.requireCurrentStudentRun(student);
      const data = parseObject(learningRun.case_snapshot) || {};
      const [[draftRow]] = await pool.execute(
        `SELECT event_analysis_json,claim_form_json FROM student_work_order_submissions
         WHERE student_id=? AND student_learning_run_id=? ORDER BY updated_at DESC,id DESC LIMIT 1`,
        [student.id, learningRun.id],
      );
      return {
        caseId: Number(learningRun.case_id),
        caseVersionId: Number(learningRun.case_version_id),
        caseCode: data.caseCode || learningRun.case_code,
        unitCode: data.unitCode || learningRun.unit_code,
        studentLearningRunId: Number(learningRun.id),
        currentStage: learningRun.current_stage_code || "responsibility_procedure",
        draft: {
          eventAnalysis: parseObject(draftRow?.event_analysis_json) || [],
          claimForm: parseObject(draftRow?.claim_form_json) || {},
        },
        studentName: student.real_name,
        project: data.projectName || learningRun.project_name,
        disputeTitle: data.disputeTitle || learningRun.dispute_title,
        hotTopic: data.hotTopic || "当前业务案例",
        background: data.background || learningRun.background || "教师尚未补充案例背景。",
        role: data.roleTitle || learningRun.role_title,
        contract: data.contractName || "",
        contractAmount: formatMoney(data.contractAmount),
        claimAmount: formatMoney(data.claimAmount),
        deliverable: { name: data.deliverableName || learningRun.deliverable_name, format: data.deliverableFormat || "" },
        learningObjectives: data.learningObjectives || [],
        tasks: data.tasks || [],
        parties: data.parties || [],
        events: data.events || [],
        evidence: data.evidence || [],
      };
    }
    const [[row]] = await pool.execute(
      `SELECT c.* FROM student_case_selections s
       JOIN business_cases c ON c.id=s.case_id
       WHERE s.student_id=? AND c.lifecycle_status='published'
       LIMIT 1`,
      [student.id],
    );
    if (!row) throw new TutorWorkspaceError(404, "教师尚未发布可用于伴学的业务案例");
    const [evidenceRows] = await pool.execute(
      "SELECT evidence_code,name,source,purpose,status FROM case_evidence WHERE case_id=? ORDER BY evidence_code",
      [row.id],
    );
    return {
      caseId: Number(row.id),
      caseVersionId: null,
      caseCode: row.case_code,
      unitCode: row.unit_code,
      studentName: student.real_name,
      currentStage: "responsibility_procedure",
      draft: {},
      project: row.project_name,
      disputeTitle: row.dispute_title,
      hotTopic: row.hot_topic || "当前业务案例",
      background: row.background || "教师尚未补充案例背景。",
      role: row.role_title,
      contract: row.contract_name,
      contractAmount: formatMoney(row.contract_amount),
      claimAmount: formatMoney(row.claim_amount),
      deliverable: { name: row.deliverable_name, format: row.deliverable_format },
      learningObjectives: parseJson(row.learning_objectives_json),
      tasks: parseJson(row.tasks_json),
      parties: parseJson(row.parties_json),
      events: parseJson(row.events_json),
      evidence: evidenceRows.map(item => ({
        code: item.evidence_code,
        name: item.name,
        source: item.source,
        purpose: item.purpose,
        status: item.status,
      })),
    };
  }

  async function ensureConversation(student, context) {
    const [[existing]] = await pool.execute(
      `SELECT id FROM tutor_conversations
       WHERE student_id=? AND case_id=? ${context.studentLearningRunId ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"} AND conversation_status='active'
       ORDER BY updated_at DESC,id DESC LIMIT 1`,
      context.studentLearningRunId ? [student.id, context.caseId, context.studentLearningRunId] : [student.id, context.caseId],
    );
    if (existing) return Number(existing.id);

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [result] = await connection.execute(
        "INSERT INTO tutor_conversations (student_id,case_id,unit_code,student_learning_run_id) VALUES (?,?,?,?)",
        [student.id, context.caseId, context.unitCode, context.studentLearningRunId || null],
      );
      await connection.execute(
        "INSERT INTO tutor_conversation_messages (conversation_id,role,content) VALUES (?,'assistant',?)",
        [result.insertId, greetingFor(context)],
      );
      await connection.commit();
      return Number(result.insertId);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async function conversationState(conversationId, context) {
    const [messages] = await pool.execute(
      `SELECT id,role,content,topic_label,created_at
       FROM tutor_conversation_messages WHERE conversation_id=? ORDER BY id`,
      [conversationId],
    );
    const [[stats]] = await pool.execute(
      `SELECT COUNT(CASE WHEN m.role='user' THEN 1 END) AS turn_count, COUNT(m.id) AS message_count
       FROM tutor_conversations c LEFT JOIN tutor_conversation_messages m ON m.conversation_id=c.id
       WHERE c.id=?`,
      [conversationId],
    );
    const turnCount = Number(stats.turn_count || 0);
    const topicCounts = new Map();
    for (const message of messages) {
      if (message.role !== "user" || !message.topic_label) continue;
      topicCounts.set(message.topic_label, (topicCounts.get(message.topic_label) || 0) + 1);
    }
    return {
      session: {
        id: conversationId,
        turnCount,
        messageCount: Number(stats.message_count || 0),
        memoryTurns: Math.min(turnCount, 6),
        topics: [...topicCounts.entries()].map(([label, count]) => ({ label, count })),
        context,
        messages: messages.map(message => ({
          id: Number(message.id),
          role: message.role === "assistant" ? "ai" : "user",
          text: message.content,
          topic: message.topic_label || undefined,
          createdAt: message.created_at,
        })),
      },
    };
  }

  async function getSession(student) {
    const context = await loadCurrentContext(student);
    const conversationId = await ensureConversation(student, context);
    return conversationState(conversationId, context);
  }

  async function sendMessage(student, input) {
    const message = String(input?.message || "").trim();
    if (!message) throw new TutorWorkspaceError(400, "请先输入你的判断或问题");
    if (message.length > 2000) throw new TutorWorkspaceError(400, "单次输入不能超过 2000 个字符");

    const context = await loadCurrentContext(student);
    const conversationId = await ensureConversation(student, context);
    const [recentRows] = await pool.execute(
      `SELECT role,content FROM tutor_conversation_messages
       WHERE conversation_id=? ORDER BY id DESC LIMIT 11`,
      [conversationId],
    );
    const messages = recentRows.reverse().map(item => ({ role: item.role, content: item.content }));
    messages.push({ role: "user", content: message });
    const result = await tutorService.chat(messages, context);
    const topic = classifyTutorTopic(message);
    return persistTurn(conversationId, message, topic, result.reply, result);
  }

  // 事务落库一轮对话（学生消息 + AI 回复），返回 turnCount/messageId 等元数据
  async function persistTurn(conversationId, message, topic, reply, result = {}) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(
        "INSERT INTO tutor_conversation_messages (conversation_id,role,content,topic_label) VALUES (?,'user',?,?)",
        [conversationId, message, topic],
      );
      const [assistantResult] = await connection.execute(
        "INSERT INTO tutor_conversation_messages (conversation_id,role,content) VALUES (?,'assistant',?)",
        [conversationId, reply],
      );
      await connection.execute("UPDATE tutor_conversations SET updated_at=NOW() WHERE id=?", [conversationId]);
      await connection.commit();
      const [[countRow]] = await pool.execute(
        "SELECT COUNT(*) AS turn_count FROM tutor_conversation_messages WHERE conversation_id=? AND role='user'",
        [conversationId],
      );
      const turnCount = Number(countRow.turn_count || 0);
      return {
        ...result,
        reply,
        messageId: Number(assistantResult.insertId),
        turnCount,
        memoryTurns: Math.min(turnCount, 6),
        topic,
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  // 流式伴学：onDelta 逐块回调 AI 增量（SSE 打字机），完整回复生成后事务落库
  async function sendMessageStream(student, input, onDelta) {
    const message = String(input?.message || "").trim();
    if (!message) throw new TutorWorkspaceError(400, "请先输入你的判断或问题");
    if (message.length > 2000) throw new TutorWorkspaceError(400, "单次输入不能超过 2000 个字符");

    const context = await loadCurrentContext(student);
    const conversationId = await ensureConversation(student, context);
    const [recentRows] = await pool.execute(
      `SELECT role,content FROM tutor_conversation_messages
       WHERE conversation_id=? ORDER BY id DESC LIMIT 11`,
      [conversationId],
    );
    const messages = recentRows.reverse().map(item => ({ role: item.role, content: item.content }));
    messages.push({ role: "user", content: message });
    const result = await tutorService.chatStream(messages, context, onDelta);
    const topic = classifyTutorTopic(message);
    return persistTurn(conversationId, message, topic, result.reply, result);
  }

  async function sendChallenge(student, body) {
    const gate = String(body?.gate || "").trim();
    if (!CHALLENGE_GATE_NAMES[gate]) throw new TutorWorkspaceError(400, "质询的关卡不正确");
    const draftSummary = String(body?.draftSummary || "").trim();
    const question = String(body?.question || "").trim();
    const studentReply = String(body?.studentReply || "").trim();
    if (studentReply && studentReply.length > 1000) throw new TutorWorkspaceError(400, "答辩内容不能超过 1000 个字符");
    const context = await loadCurrentContext(student);
    const result = await tutorService.challenge(context, {
      id: gate,
      name: CHALLENGE_GATE_NAMES[gate],
      draftSummary,
      question,
      studentReply,
    });
    return { reply: result.reply, gate, mode: studentReply ? "review" : "ask", model: result.model };
  }

  async function sendAdversary(student, body) {
    const claimSummary = String(body?.claimSummary || "").trim();
    const attack = String(body?.attack || "").trim();
    const studentDefense = String(body?.studentDefense || "").trim();
    if (studentDefense && studentDefense.length > 1000) throw new TutorWorkspaceError(400, "应对内容不能超过 1000 个字符");
    if (!studentDefense && !claimSummary) throw new TutorWorkspaceError(400, "请先形成你的索赔主张，再进行对抗演练");
    const context = await loadCurrentContext(student);
    const result = await tutorService.adversary(context, {
      claimSummary,
      attack,
      studentDefense,
    });
    const passed = studentDefense ? /无法驳回|难以攻破|守住了|难以撼动|站得住/.test(result.reply) : false;
    return { reply: result.reply, mode: studentDefense ? "assess" : "attack", passed, model: result.model };
  }

  return { getSession, sendMessage, sendMessageStream, sendChallenge, sendAdversary };
}
