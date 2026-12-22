/**
 * 学生招投标实训学情：落库（学生端）与查询（教师端）。
 * 补齐"学生做任务 → 教师看学情"链路：学生的智能体对话、进度、成果持久化，
 * 教师端按工单模块（任务）查看本班学生学情与单个学生辅导过程。
 */

import { getBiddingTask } from "./bidding-tasks.mjs";

// 学生端：记录一次智能体对话（学生消息 + AI 回复），并刷新进度快照。
export async function recordBiddingChat(pool, { userId, className, taskId, studentMessage, aiReply, draft }) {
  const text = String(studentMessage || "").trim();
  if (!text) return;
  await pool.execute(
    `INSERT INTO bidding_task_messages (user_id, task_id, role, content) VALUES (?, ?, 'user', ?)`,
    [userId, taskId, text]
  );
  if (aiReply) {
    await pool.execute(
      `INSERT INTO bidding_task_messages (user_id, task_id, role, content) VALUES (?, ?, 'assistant', ?)`,
      [userId, taskId, String(aiReply)]
    );
  }
  await pool.execute(
    `INSERT INTO bidding_task_progress (user_id, task_id, class_name, message_count, last_student_message, last_ai_reply, draft, last_active_at)
     VALUES (?, ?, ?, 1, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT (user_id, task_id) DO UPDATE SET
       message_count = bidding_task_progress.message_count + 1,
       last_student_message = EXCLUDED.last_student_message,
       last_ai_reply = EXCLUDED.last_ai_reply,
       -- 已提交成果的对话仍记录（复盘场景），但草稿快照不再覆盖，保持审核内容一致
       draft = CASE WHEN bidding_task_progress.status = 'submitted'
         THEN bidding_task_progress.draft
         ELSE COALESCE(EXCLUDED.draft, bidding_task_progress.draft) END,
       class_name = COALESCE(NULLIF(EXCLUDED.class_name, ''), bidding_task_progress.class_name),
       last_active_at = CURRENT_TIMESTAMP`,
    [userId, taskId, className || null, text, aiReply ? String(aiReply) : null, draft ? String(draft) : null]
  );
}

// 学生端：保存步骤作答草稿（自动保存；不改提交状态，status 保持原值）。
// stepsCompleted = 学生已填写的步骤数，供两端按步骤粒度统计。
// 已提交（submitted）的成果锁定：DO UPDATE 的 WHERE 使整次写入被忽略，防止审核期间草稿被篡改；
// 教师打回后 status 回 in_progress，学生可继续修改并重交。
export async function saveBiddingDraft(pool, { userId, className, taskId, draft, stepsCompleted = 0 }) {
  await pool.execute(
    `INSERT INTO bidding_task_progress (user_id, task_id, class_name, status, draft, steps_completed, last_active_at)
     VALUES (?, ?, ?, 'in_progress', ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT (user_id, task_id) DO UPDATE SET
       draft = COALESCE(EXCLUDED.draft, bidding_task_progress.draft),
       steps_completed = GREATEST(EXCLUDED.steps_completed, bidding_task_progress.steps_completed),
       class_name = COALESCE(NULLIF(EXCLUDED.class_name, ''), bidding_task_progress.class_name),
       last_active_at = CURRENT_TIMESTAMP
     WHERE bidding_task_progress.status <> 'submitted'`,
    [userId, taskId, className || null, draft ? String(draft) : null, Math.max(0, Math.min(99, Number(stepsCompleted) || 0))]
  );
}

// 学生端：标记任务成果提交（学生在工单内完成任务）。重新提交时重置审核状态为待审核。
// class_name 必须写入：绕过自动保存直接提交时也会产生进度行，缺失会导致教师端按班级统计/审核查询遗漏该生。
export async function submitBiddingTask(pool, { userId, className, taskId, draft, stepsCompleted = 0 }) {
  await pool.execute(
    `INSERT INTO bidding_task_progress (user_id, task_id, class_name, status, draft, steps_completed, last_active_at)
     VALUES (?, ?, ?, 'submitted', ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT (user_id, task_id) DO UPDATE SET
       status = 'submitted', draft = COALESCE(EXCLUDED.draft, bidding_task_progress.draft),
       steps_completed = GREATEST(EXCLUDED.steps_completed, bidding_task_progress.steps_completed),
       class_name = COALESCE(NULLIF(EXCLUDED.class_name, ''), bidding_task_progress.class_name),
       review_status = 'pending', last_active_at = CURRENT_TIMESTAMP`,
    [userId, taskId, className || null, draft ? String(draft) : null, Math.max(0, Math.min(99, Number(stepsCompleted) || 0))]
  );
}

// 学生端：保存成果附件元数据（对象存储 key + 文件名 + 大小；不改提交状态）。
// 已提交成果同样锁定附件，防止审核期间被换文件；打回后（in_progress）可重新上传。
export async function saveBiddingAttachment(pool, { userId, className, taskId, key, name, size }) {
  await pool.execute(
    `INSERT INTO bidding_task_progress (user_id, task_id, class_name, status, attachment_key, attachment_name, attachment_size, last_active_at)
     VALUES (?, ?, ?, 'in_progress', ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT (user_id, task_id) DO UPDATE SET
       attachment_key = EXCLUDED.attachment_key,
       attachment_name = EXCLUDED.attachment_name,
       attachment_size = EXCLUDED.attachment_size,
       class_name = COALESCE(NULLIF(EXCLUDED.class_name, ''), bidding_task_progress.class_name),
       last_active_at = CURRENT_TIMESTAMP
     WHERE bidding_task_progress.status <> 'submitted'`,
    [userId, taskId, className || null, key, name, Math.max(0, Number(size) || 0)]
  );
}

// 学生端：读取自己某任务的附件元数据（提交校验与回显用）。
export async function getBiddingAttachment(pool, { userId, taskId }) {
  const [rows] = await pool.execute(
    `SELECT attachment_key, attachment_name, attachment_size FROM bidding_task_progress WHERE user_id = ? AND task_id = ?`,
    [userId, taskId]
  );
  const row = rows[0];
  if (!row || !row.attachment_key) return null;
  return { key: row.attachment_key, name: row.attachment_name, size: Number(row.attachment_size || 0) };
}

// 与学生端 isStepFilled 同构：按步骤形态判定（表格任一格 / 勾选任一项 / 填空任一空 / 文本非空）。
function stepFilled(step, answer = {}) {
  if (!answer || typeof answer !== "object") return false;
  if (step.table) return Array.isArray(answer.table) && answer.table.some(v => String(v || "").trim().length > 0);
  if (Array.isArray(step.checklist) && step.checklist.length) return Array.isArray(answer.checks) && answer.checks.some(Boolean);
  if (String(step.body || "").includes("____")) return Array.isArray(answer.blanks) && answer.blanks.some(v => String(v || "").trim().length > 0);
  return String(answer.text || "").trim().length > 0;
}

// 提交前服务端兜底校验：所有步骤均已填写 + 要求附件的任务必须已上传附件。
// 与前端校验同规则（防绕过前端直接调接口）；返回 { ok, missingSteps, attachmentMissing }。
export function validateBiddingSubmission(task, draftText, attachmentKey) {
  let draft = {};
  if (typeof draftText === "string" && draftText.trim()) {
    try { draft = JSON.parse(draftText); } catch { draft = {}; }
  } else if (draftText && typeof draftText === "object") {
    draft = draftText;
  }
  const missingSteps = [];
  // 草稿键为步骤索引（学生端 stepInputs 的 Record<index, StepInput> 序列化而来）
  (task?.steps || []).forEach((step, index) => {
    if (!stepFilled(step, draft[index])) missingSteps.push(step.title || `第${index + 1}步`);
  });
  const attachmentMissing = Boolean(task?.attachmentRequired) && !attachmentKey;
  return { ok: missingSteps.length === 0 && !attachmentMissing, missingSteps, attachmentMissing };
}

// 教师端：某任务本班学生进度列表（含学生信息与成果附件），按最近活跃排序。
export async function listBiddingTaskProgressByClass(pool, { className, taskId }) {
  const [rows] = await pool.execute(
    `SELECT p.user_id, u.real_name, u.student_no, u.avatar_color, p.status, p.message_count, p.steps_completed,
            p.last_student_message, p.last_ai_reply, p.draft, p.started_at, p.last_active_at,
            p.attachment_key, p.attachment_name, p.attachment_size,
            p.teacher_score, p.teacher_comment, p.review_status, p.reviewed_at
     FROM bidding_task_progress p JOIN users u ON u.id = p.user_id
     WHERE p.class_name = ? AND p.task_id = ?
     ORDER BY p.last_active_at DESC`,
    [className, taskId]
  );
  return rows.map(r => ({
    userId: r.user_id,
    realName: r.real_name,
    studentNo: r.student_no,
    avatarColor: r.avatar_color,
    status: r.status,
    messageCount: r.message_count,
    stepsCompleted: r.steps_completed,
    lastStudentMessage: r.last_student_message,
    lastAiReply: r.last_ai_reply,
    draft: r.draft,
    startedAt: r.started_at,
    lastActiveAt: r.last_active_at,
    attachmentName: r.attachment_name || null,
    attachmentSize: r.attachment_key ? Number(r.attachment_size || 0) : null,
    teacherScore: r.teacher_score === null || r.teacher_score === undefined ? null : Number(r.teacher_score),
    teacherComment: r.teacher_comment || null,
    reviewStatus: r.review_status || "pending",
    reviewedAt: r.reviewed_at || null,
  }));
}

// 教师端：某班三任务整体学情概览（每个任务的参与学生数/提交数/总对话轮次/平均步骤完成数）。
export async function listBiddingOverviewByClass(pool, className) {
  const [rows] = await pool.execute(
    `SELECT task_id,
            COUNT(*)::int AS engaged,
            COUNT(*) FILTER (WHERE status = 'submitted')::int AS submitted,
            COALESCE(SUM(message_count), 0)::int AS total_messages,
            COALESCE(ROUND(AVG(steps_completed)), 0)::int AS avg_steps_completed,
            MAX(last_active_at) AS last_active_at
     FROM bidding_task_progress WHERE class_name = ? GROUP BY task_id`,
    [className]
  );
  return rows.map(r => ({
    taskId: r.task_id,
    engaged: r.engaged,
    submitted: r.submitted,
    totalMessages: r.total_messages,
    avgStepsCompleted: r.avg_steps_completed,
    lastActiveAt: r.last_active_at,
  }));
}

// 教师端：单个学生某任务的完整对话流水（辅导过程回看）。
export async function getBiddingStudentMessages(pool, { userId, taskId }) {
  const [rows] = await pool.execute(
    `SELECT role, content, created_at FROM bidding_task_messages
     WHERE user_id = ? AND task_id = ? ORDER BY id ASC`,
    [userId, taskId]
  );
  return rows.map(r => ({ role: r.role, content: r.content, createdAt: r.created_at }));
}

// 草稿中某步骤是否已填写（与学生端 isStepFilled 判定保持一致：任一字段有有效内容即算已填）。
function draftStepFilled(draftText, index) {
  if (!draftText) return false;
  try {
    const parsed = JSON.parse(draftText);
    const input = parsed?.[index];
    if (!input || typeof input !== "object") return false;
    if (Array.isArray(input.table) && input.table.some(v => String(v || "").trim())) return true;
    if (Array.isArray(input.checks) && input.checks.some(Boolean)) return true;
    if (Array.isArray(input.blanks) && input.blanks.some(v => String(v || "").trim())) return true;
    if (Array.isArray(input.review) && input.review.some(v => String(v || "").trim())) return true;
    return Boolean(String(input.text || "").trim());
  } catch { return false; }
}

// 教师端：单任务本班完整学情统计（对齐索赔轮次复盘的信息密度）——
// 班级规模/参与/提交/待跟进、步骤完成分布与卡点步骤、智能体使用、学生进度明细、发布信息。
export async function getBiddingTaskStats(pool, { className, taskId }) {
  const task = getBiddingTask(taskId);
  if (!task) return null;
  const [[countRow]] = await pool.execute(
    "SELECT COUNT(*)::int AS total FROM users WHERE role='student' AND class_name=?",
    [className]
  );
  // 分配状态：全班行(user_id=0)优先；仅定向发布时分母 = 定向学生数（否则按全班口径会拉低参与率，误导教学判断）
  const [assignRows] = await pool.execute(
    "SELECT user_id, status, assigned_at FROM bidding_task_assignments WHERE class_name=? AND task_id=? AND status='open'",
    [className, taskId]
  );
  const classAssign = assignRows.find(r => Number(r.user_id) === 0) || null;
  const targetedIds = [...new Set(assignRows.filter(r => Number(r.user_id) > 0).map(r => Number(r.user_id)))];
  const students = await listBiddingTaskProgressByClass(pool, { className, taskId });
  const scope = classAssign ? "class" : (targetedIds.length > 0 ? "students" : null);
  const totalStudents = scope === "class" ? Number(countRow?.total || 0)
    : scope === "students" ? targetedIds.length : 0;
  const engaged = students.length;
  const submitted = students.filter(s => s.status === "submitted").length;
  const totalMessages = students.reduce((sum, s) => sum + Number(s.messageCount || 0), 0);
  const stepsTotal = task.steps.length;
  // 步骤完成分布：解析每个学生草稿 JSON，统计各步骤已填人数（分母=已参与学生）
  const stepStats = task.steps.map((step, index) => ({
    index,
    order: step.order,
    title: step.title,
    filledCount: students.filter(s => draftStepFilled(s.draft, index)).length,
  }));
  // 卡点步骤：已参与学生中完成率最低的步骤（无人参与时不产出）
  const stuckStep = engaged > 0
    ? [...stepStats].sort((a, b) => (a.filledCount - b.filledCount) || (a.index - b.index))[0]
    : null;
  return {
    taskId,
    className,
    stepsTotal,
    totalStudents,
    engaged,
    submitted,
    inProgress: engaged - submitted,
    notStarted: Math.max(0, totalStudents - engaged),
    pendingTotal: Math.max(0, totalStudents - submitted),
    engagedRate: totalStudents ? Math.round((engaged / totalStudents) * 100) : 0,
    submitRate: totalStudents ? Math.round((submitted / totalStudents) * 100) : 0,
    totalMessages,
    avgMessages: engaged ? Math.round((totalMessages / engaged) * 10) / 10 : 0,
    avgStepsCompleted: engaged ? Math.round(students.reduce((sum, s) => sum + Number(s.stepsCompleted || 0), 0) / engaged * 10) / 10 : 0,
    lastActiveAt: students[0]?.lastActiveAt || null,
    assignment: scope
      ? { status: "open", assignedAt: (classAssign || assignRows[0])?.assigned_at || null, scope, assignedStudentCount: scope === "students" ? targetedIds.length : null }
      : null,
    stepStats,
    stuckStep,
    students: students.map(s => ({
      userId: s.userId, realName: s.realName, studentNo: s.studentNo, avatarColor: s.avatarColor,
      status: s.status, messageCount: s.messageCount, stepsCompleted: s.stepsCompleted,
      lastActiveAt: s.lastActiveAt,
      attachmentName: s.attachmentName, attachmentSize: s.attachmentSize,
    })),
  };
}

// ============ 教师端成果审核（本轮教学闭环）============

// 审核动作：approve=评分通过（reviewed）；return=退回重做（status 回 in_progress，学生可改后重新提交）。
export async function reviewBiddingSubmission(pool, { userId, taskId, score, comment, action }) {
  const safeScore = score === null || score === undefined ? null : Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  const text = String(comment || "").trim().slice(0, 500) || null;
  if (action === "return") {
    await pool.execute(
      `UPDATE bidding_task_progress SET status='in_progress', review_status='returned',
         teacher_score=?, teacher_comment=?, reviewed_at=CURRENT_TIMESTAMP
       WHERE user_id=? AND task_id=? AND status='submitted'`,
      [safeScore, text, userId, taskId]
    );
    return { status: "returned" };
  }
  await pool.execute(
    `UPDATE bidding_task_progress SET review_status='reviewed',
       teacher_score=?, teacher_comment=?, reviewed_at=CURRENT_TIMESTAMP
     WHERE user_id=? AND task_id=? AND status='submitted'`,
    [safeScore, text, userId, taskId]
  );
  return { status: "reviewed" };
}

// 教师端审核队列：该班该任务下有进度的学生（含审核字段），已提交优先、按活跃排序。
export async function listBiddingReviewQueue(pool, { className, taskId }) {
  const students = await listBiddingTaskProgressByClass(pool, { className, taskId });
  const order = { submitted: 0, in_progress: 1, not_started: 2 };
  return students.sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3));
}

// 课堂总览：本班招投标三工单进度统计（参与/进行中/已提交/已审核 + 发布状态）。
export async function getBiddingClassStats(pool, className) {
  const [assignRows] = await pool.execute(
    "SELECT task_id, COUNT(*)::int AS assignments FROM bidding_task_assignments WHERE class_name=? AND status='open' GROUP BY task_id",
    [className]
  );
  const published = new Map(assignRows.map(r => [r.task_id, r.assignments > 0]));
  const [rows] = await pool.execute(
    `SELECT task_id,
            COUNT(*)::int AS engaged,
            COUNT(*) FILTER (WHERE status='in_progress')::int AS in_progress,
            COUNT(*) FILTER (WHERE status='submitted')::int AS submitted,
            COUNT(*) FILTER (WHERE review_status='reviewed')::int AS reviewed,
            COUNT(*) FILTER (WHERE review_status='returned')::int AS returned,
            COALESCE(ROUND(AVG(teacher_score) FILTER (WHERE teacher_score IS NOT NULL)), 0)::int AS avg_score
     FROM bidding_task_progress WHERE class_name=? GROUP BY task_id`,
    [className]
  );
  const byTask = new Map(rows.map(r => [r.task_id, r]));
  return ["bid-decision", "unbalanced-pricing", "commercial-bid"].map(taskId => {
    const row = byTask.get(taskId);
    return {
      taskId,
      published: published.get(taskId) === true,
      engaged: row ? Number(row.engaged) : 0,
      inProgress: row ? Number(row.in_progress) : 0,
      submitted: row ? Number(row.submitted) : 0,
      reviewed: row ? Number(row.reviewed) : 0,
      returned: row ? Number(row.returned) : 0,
      avgScore: row ? Number(row.avg_score) : null,
    };
  });
}

// 能力分析：本班学生招投标三维能力分（每工单一维，0-100）。
// 口径：步骤完成度 40% + 提交 20% + 教师评分 40%（无评分时前两维归一化到 50 分制折算）。
export async function listBiddingCapabilitiesByClass(pool, className) {
  const { BIDDING_TASKS } = await import("./bidding-tasks.mjs");
  const stepsTotal = Object.fromEntries(BIDDING_TASKS.map(t => [t.id, t.steps.length]));
  const [rows] = await pool.execute(
    `SELECT p.user_id, u.real_name, u.student_no, u.avatar_color, p.task_id, p.status, p.steps_completed, p.teacher_score, p.review_status
     FROM bidding_task_progress p JOIN users u ON u.id = p.user_id
     WHERE p.class_name = ? ORDER BY p.user_id`,
    [className]
  );
  const DIMENSIONS = [
    { taskId: "bid-decision", code: "BID-DECIDE", label: "投标决策判断" },
    { taskId: "unbalanced-pricing", code: "BID-PRICING", label: "报价策略测算" },
    { taskId: "commercial-bid", code: "BID-DOCUMENT", label: "商务标编制" },
  ];
  const byStudent = new Map();
  for (const row of rows) {
    const sid = Number(row.user_id);
    if (!byStudent.has(sid)) byStudent.set(sid, { userId: sid, realName: row.real_name, studentNo: row.student_no, avatarColor: row.avatar_color, dimensions: {} });
    const total = stepsTotal[row.task_id] || 1;
    const stepScore = Math.min(1, Number(row.steps_completed || 0) / total) * 40;
    const submitScore = row.status === "submitted" ? 20 : 0;
    const teacherScore = row.teacher_score === null || row.teacher_score === undefined ? null : (Number(row.teacher_score) / 100) * 40;
    // 未审核时按 50 分制折算（步骤+提交占 60 分映射到 100），已审核按完整口径
    const score = teacherScore === null
      ? Math.round(((stepScore + submitScore) / 60) * 100)
      : Math.round(stepScore + submitScore + teacherScore);
    byStudent.get(sid).dimensions[row.task_id] = { score: Math.max(0, Math.min(100, score)), status: row.status, reviewStatus: row.review_status };
  }
  return {
    dimensions: DIMENSIONS,
    students: [...byStudent.values()],
  };
}
