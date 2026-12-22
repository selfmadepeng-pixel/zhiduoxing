import { BIDDING_TASKS, getBiddingTask, publicTask } from "./bidding-tasks.mjs";

/**
 * 招投标实训任务的"教师发布 → 学生接收"链路。
 * 发布范围两种（bidding_task_assignments.user_id 维度，迁移 036）：
 *   - user_id = 0：全班发布（默认，与资源推送同构）
 *   - user_id > 0：定向发布给具体学生（用于分层教学/个别补强）
 * 学生可见 = 本班全班发布 OR 定向到本人的 open 分配，两者并集。
 * 阶段（课前/课中/课后）取自任务自带 stage（按工单设计：01课前→02课中→03课后）。
 */

// 学生：列出本班已发布（全班或定向到本人）的招投标任务，按工单递进 01→02→03 排序
export async function listStudentBiddingTasks(pool, studentClassName, userId) {
  const className = String(studentClassName || "").trim();
  if (!className) return [];
  const [rows] = await pool.execute(
    `SELECT task_id, stage, assigned_at FROM bidding_task_assignments
     WHERE class_name = ? AND status = 'open' AND (user_id = 0 OR user_id = ?)
     ORDER BY assigned_at ASC, id ASC`,
    [className, userId || 0]
  );
  // 带上当前学生的训练进度（对话轮次/状态/成果草稿/最近活跃），供"成果与成长"按工单统计
  const progressMap = new Map();
  if (userId) {
    const [progressRows] = await pool.execute(
      `SELECT task_id, status, message_count, last_active_at, steps_completed,
              attachment_name, attachment_size, draft,
              teacher_score, teacher_comment, review_status, reviewed_at
       FROM bidding_task_progress WHERE user_id = ?`,
      [userId]
    );
    for (const p of progressRows) progressMap.set(p.task_id, p);
  }
  const seen = new Set();
  return rows
    .map(r => {
      if (seen.has(r.task_id)) return null; // 全班+定向同时存在时去重
      seen.add(r.task_id);
      const task = getBiddingTask(r.task_id);
      if (!task) return null;
      const p = progressMap.get(r.task_id);
      return {
        ...publicTask(task),
        assignedAt: r.assigned_at,
        myProgress: p ? {
          status: p.status,
          messageCount: Number(p.message_count || 0),
          hasDraft: Boolean(p.draft && String(p.draft).trim()),
          draft: p.draft || null,
          stepsCompleted: Number(p.steps_completed || 0),
          stepsTotal: Array.isArray(task.steps) ? task.steps.length : 0,
          lastActiveAt: p.last_active_at,
          attachmentName: p.attachment_name || null,
          attachmentSize: p.attachment_name ? Number(p.attachment_size || 0) : null,
          teacherScore: p.teacher_score === null || p.teacher_score === undefined ? null : Number(p.teacher_score),
          teacherComment: p.teacher_comment || null,
          reviewStatus: p.review_status || "pending",
          reviewedAt: p.reviewed_at || null,
        } : null,
      };
    })
    .filter(Boolean)
    .sort((a, b) => String(a.code).localeCompare(String(b.code)));
}

// 教师：列出三任务概要 + 指定班级的分配状态（全班发布 + 定向学生名单）
export async function listTeacherBiddingTasks(pool, className) {
  const [rows] = await pool.execute(
    `SELECT a.task_id, a.user_id, a.assigned_at, u.real_name, u.student_no
     FROM bidding_task_assignments a
     LEFT JOIN users u ON u.id = a.user_id
     WHERE a.class_name = ? AND a.status = 'open'
     ORDER BY a.assigned_at ASC, a.id ASC`,
    [className]
  );
  const byTask = new Map();
  for (const r of rows) {
    const entry = byTask.get(r.task_id) || { assigned: false, assignedAt: null, assignedStudents: [] };
    if (Number(r.user_id) === 0) {
      entry.assigned = true;
      entry.assignedAt = r.assigned_at;
    } else {
      entry.assignedStudents.push({
        id: Number(r.user_id),
        realName: r.real_name || "",
        studentNo: r.student_no || "",
      });
    }
    byTask.set(r.task_id, entry);
  }
  return BIDDING_TASKS.map(t => {
    const entry = byTask.get(t.id);
    return {
      id: t.id,
      code: t.code,
      title: t.title,
      workQuestion: t.workQuestion,
      duration: t.duration,
      groupSize: t.groupSize,
      overview: t.overview,
      assigned: entry?.assigned ?? false,
      assignedAt: entry?.assignedAt ?? null,
      assignedStudents: entry?.assignedStudents ?? [],
    };
  });
}

// 教师：发布任务（幂等）。userIds 为空数组/缺省 = 全班发布（user_id=0）；否则逐生定向发布。
export async function assignBiddingTask(pool, { className, taskId, teacherId, userIds = [] }) {
  const task = getBiddingTask(taskId);
  if (!task) return { ok: false, error: "unknown_task" };
  const targets = Array.isArray(userIds) && userIds.length > 0
    ? userIds.map(Number).filter(n => Number.isFinite(n) && n > 0)
    : [0];
  for (const uid of targets) {
    // stage 列保留为历史兼容字段：工单改造为"课前/课中/课后"三阶段独立完整任务后，
    // 任务级阶段已废弃，统一写入 "full" 表示全程工单。
    await pool.execute(
      `INSERT INTO bidding_task_assignments (class_name, task_id, user_id, stage, status, assigned_by)
       VALUES (?, ?, ?, 'full', 'open', ?)
       ON CONFLICT (class_name, task_id, user_id)
       DO UPDATE SET status = 'open', stage = EXCLUDED.stage,
         assigned_by = EXCLUDED.assigned_by, assigned_at = CURRENT_TIMESTAMP`,
      [className, taskId, uid, teacherId]
    );
  }
  return { ok: true, assignedCount: targets.length };
}

// 教师：撤销发布。userIds 为空 = 撤销全班发布行；否则撤销指定学生的定向行（互不影响）。
export async function revokeBiddingTask(pool, { className, taskId, userIds = [] }) {
  const targets = Array.isArray(userIds) && userIds.length > 0
    ? userIds.map(Number).filter(n => Number.isFinite(n) && n > 0)
    : [0];
  let revoked = 0;
  for (const uid of targets) {
    const [result] = await pool.execute(
      `DELETE FROM bidding_task_assignments WHERE class_name = ? AND task_id = ? AND user_id = ?`,
      [className, taskId, uid]
    );
    revoked += Number(result?.affectedRows || 0);
  }
  return { ok: true, revoked };
}
