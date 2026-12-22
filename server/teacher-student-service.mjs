import crypto from "node:crypto";
import { requireTeacherClass, requireTeacherStudentClassAccess } from "./teacher-class-scope.mjs";
import { enrollStudent, resolveEnrollmentClass } from "./student-enrollment.mjs";

export class TeacherStudentError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function createTeacherStudentService(pool, { hashPassword }) {
  const makeCredentials = password => {
    const salt = crypto.randomBytes(16).toString("hex");
    return { salt, hash: hashPassword(password, salt) };
  };

  const STUDENT_NO_PATTERN = /^[A-Za-z0-9_-]{4,30}$/;
  const assertStudentNo = value => { if (!STUDENT_NO_PATTERN.test(value)) throw new TeacherStudentError(400, "学号需为 4-30 位字母或数字"); };
  const assertName = value => { if (!value || value.length > 50) throw new TeacherStudentError(400, "请填写有效姓名（50 字以内）"); };

  // 本班学生列表（含学情摘要）
  async function listStudents(teacher, className) {
    const trimmed = String(className || "").trim();
    let whereClass; let params; let label;
    if (trimmed) {
      const targetClass = requireTeacherClass(teacher, trimmed);
      whereClass = "u.class_name=?";
      params = [targetClass];
      label = targetClass;
    } else {
      // 全部班级模式：返回教师名下所有班级（managed_classes）的学生
      const managed = Array.isArray(teacher.managed_classes) ? teacher.managed_classes.filter(Boolean) : [];
      if (!managed.length) throw new TeacherStudentError(403, "您尚未分配管理班级，请先新建班级");
      whereClass = `u.class_name IN (${managed.map(() => "?").join(",")})`;
      params = managed;
      label = "";
    }
    const [rows] = await pool.execute(
      `SELECT u.id, u.username, u.student_no, u.real_name, u.class_name, u.avatar_color, u.created_at,
              lp.diagnostic_level AS level,
              COALESCE(cm.status, 'active') AS membership_status,
              (SELECT COUNT(*) FROM bidding_task_progress bp WHERE bp.user_id=u.id) AS bidding_engaged,
              (SELECT COUNT(*) FROM bidding_task_progress bp WHERE bp.user_id=u.id AND bp.status='submitted') AS bidding_submitted,
              (SELECT COUNT(*) FROM student_work_order_submissions s WHERE s.student_id=u.id) AS work_order_submissions
       FROM users u
       LEFT JOIN learning_progress lp ON lp.user_id=u.id AND lp.unit_code='UNIT-04'
       LEFT JOIN teaching_classes tc ON tc.id = (SELECT MIN(id) FROM teaching_classes WHERE name=u.class_name AND status='active')
       LEFT JOIN class_memberships cm ON cm.user_id=u.id AND cm.class_id=tc.id AND cm.member_role='student' AND cm.left_at IS NULL
       WHERE u.role='student' AND ${whereClass}
       ORDER BY u.class_name, u.student_no`,
      params,
    );
    return { className: label, students: rows };
  }

  // 创建学生到本班
  async function createStudent(teacher, { className, studentNo, name, password }) {
    const targetClass = requireTeacherClass(teacher, className);
    studentNo = String(studentNo || "").trim();
    name = String(name || "").trim();
    password = String(password || "").trim() || "student123";
    assertStudentNo(studentNo); assertName(name);
    const credentials = makeCredentials(password);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [dup] = await connection.execute("SELECT id FROM users WHERE username=? LIMIT 1", [studentNo]);
      if (dup.length) throw new TeacherStudentError(409, "该学号已被使用");
      const [result] = await connection.execute(
        "INSERT INTO users (username, student_no, real_name, class_name, role, password_hash, password_salt) VALUES (?,?,?,?,'student',?,?)",
        [studentNo, studentNo, name, targetClass, credentials.hash, credentials.salt],
      );
      const studentId = result.insertId;
      await connection.execute("INSERT IGNORE INTO learning_progress (user_id, unit_code, diagnostic_level) VALUES (?, 'UNIT-04', 'growth')", [studentId]);
      const target = await resolveEnrollmentClass(connection, { className: targetClass });
      await enrollStudent(connection, studentId, target, teacher.real_name || teacher.username || "teacher");
      await connection.commit();
      return { id: studentId, studentNo, name, className: targetClass, initialPassword: password, message: "学生创建成功，已加入班级" };
    } catch (error) {
      await connection.rollback();
      if (error.code === "23505") throw new TeacherStudentError(409, "该学号已被使用");
      throw error;
    } finally { connection.release(); }
  }

  // 编辑学生（姓名/学号/班级，限本班学生）
  async function updateStudent(teacher, id, { studentNo, name, className }) {
    await requireTeacherStudentClassAccess(pool, teacher, id);
    studentNo = String(studentNo || "").trim();
    name = String(name || "").trim();
    assertStudentNo(studentNo); assertName(name);
    const targetClass = className ? requireTeacherClass(teacher, className) : null;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [dup] = await connection.execute("SELECT id FROM users WHERE username=? AND id<>? LIMIT 1", [studentNo, id]);
      if (dup.length) throw new TeacherStudentError(409, "该学号已被其他账号使用");
      if (targetClass) {
        await connection.execute("UPDATE users SET username=?, student_no=?, real_name=?, class_name=? WHERE id=?", [studentNo, studentNo, name, targetClass, id]);
        const target = await resolveEnrollmentClass(connection, { className: targetClass });
        await enrollStudent(connection, id, target, teacher.real_name || "teacher");
      } else {
        await connection.execute("UPDATE users SET username=?, student_no=?, real_name=? WHERE id=?", [studentNo, studentNo, name, id]);
      }
      await connection.commit();
      return { message: "学生信息已更新" };
    } catch (error) {
      await connection.rollback();
      if (error.code === "23505") throw new TeacherStudentError(409, "该学号已被其他账号使用");
      throw error;
    } finally { connection.release(); }
  }

  // 重置密码（限本班学生）
  async function resetPassword(teacher, id, password = "student123") {
    await requireTeacherStudentClassAccess(pool, teacher, id);
    const credentials = makeCredentials(password);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [result] = await connection.execute("UPDATE users SET password_hash=?, password_salt=? WHERE id=? AND role='student'", [credentials.hash, credentials.salt, id]);
      if (!result.affectedRows) throw new TeacherStudentError(404, "学生账号不存在");
      await connection.execute("DELETE FROM sessions WHERE user_id=?", [id]);
      await connection.commit();
      return { message: `密码已重置为 ${password}`, initialPassword: password };
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }

  // 移除学生（限本班学生，删除账号保留历史轮次数据）
  async function removeStudent(teacher, id) {
    await requireTeacherStudentClassAccess(pool, teacher, id);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute("DELETE FROM sessions WHERE user_id=?", [id]);
      await connection.execute("DELETE FROM class_memberships WHERE user_id=? AND member_role='student'", [id]);
      await connection.execute("DELETE FROM users WHERE id=? AND role='student'", [id]);
      await connection.commit();
      return { message: "学生已移除" };
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }

  // 批量移除学生（复用批量分组校验归属；单事务删除账号+会话+班级成员关系，保留历史轮次数据）
  async function batchRemove(teacher, className, userIds) {
    const idList = (Array.isArray(userIds) ? userIds : []).map(Number).filter(value => Number.isSafeInteger(value) && value > 0);
    if (!idList.length) throw new TeacherStudentError(400, "请选择要移除的学生");
    const groups = await groupIdsByClass(teacher, className, idList);
    const ids = [...groups.values()].flat();
    if (!ids.length) throw new TeacherStudentError(400, "请选择要移除的学生");
    const placeholders = ids.map(() => "?").join(",");
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(`DELETE FROM sessions WHERE user_id IN (${placeholders})`, ids);
      await connection.execute(`DELETE FROM class_memberships WHERE member_role='student' AND user_id IN (${placeholders})`, ids);
      const [result] = await connection.execute(`DELETE FROM users WHERE role='student' AND id IN (${placeholders})`, ids);
      await connection.commit();
      const removed = Number(result.affectedRows || 0);
      return { message: `已移除 ${removed} 名学生`, removed };
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }

  // 批量审核的班级分组：单班模式校验指定班级；空班级（全部模式）按学生实际班级分组并逐班校验归属
  async function groupIdsByClass(teacher, className, userIds) {
    const ids = (Array.isArray(userIds) ? userIds : []).map(Number).filter(value => Number.isSafeInteger(value) && value > 0);
    if (!ids.length) throw new TeacherStudentError(400, "请选择要审核的学生");
    const trimmed = String(className || "").trim();
    if (trimmed) {
      const targetClass = requireTeacherClass(teacher, trimmed);
      return new Map([[targetClass, ids]]);
    }
    const placeholders = ids.map(() => "?").join(",");
    const [rows] = await pool.execute(`SELECT id, class_name FROM users WHERE id IN (${placeholders}) AND role='student'`, ids);
    const managed = new Set(Array.isArray(teacher.managed_classes) ? teacher.managed_classes : []);
    const groups = new Map();
    for (const row of rows) {
      if (!managed.has(row.class_name)) throw new TeacherStudentError(403, `无权管理班级「${row.class_name}」的学生`);
      if (!groups.has(row.class_name)) groups.set(row.class_name, []);
      groups.get(row.class_name).push(row.id);
    }
    return groups;
  }

  // 批量审核通过（学生自助注册加入班级后为 pending，审核后变 active；支持单班或全部班级模式）
  async function batchApprove(teacher, className, userIds) {
    const groups = await groupIdsByClass(teacher, className, userIds);
    let approved = 0;
    for (const [targetClass, ids] of groups) {
      const [cls] = await pool.execute("SELECT id FROM teaching_classes WHERE name=? AND status='active' LIMIT 1", [targetClass]);
      if (!cls.length) continue;
      const placeholders = ids.map(() => "?").join(",");
      const [result] = await pool.execute(
        `UPDATE class_memberships SET status='active' WHERE class_id=? AND member_role='student' AND left_at IS NULL AND status='pending' AND user_id IN (${placeholders})`,
        [Number(cls[0].id), ...ids],
      );
      approved += Number(result.affectedRows || 0);
    }
    return { message: approved ? `已审核通过 ${approved} 名学生` : "所选学生均已是正常状态", approved };
  }

  // 审核单个学生（approve=通过 → active；reject=拒绝 → rejected 并强制下线）
  // 通过 requireTeacherStudentClassAccess 校验学生归属名下班级。
  async function reviewStudent(teacher, id, decision) {
    const studentId = Number(id);
    if (!Number.isSafeInteger(studentId) || studentId <= 0) throw new TeacherStudentError(400, "学生参数无效");
    const action = String(decision || "").trim();
    if (action !== "approve" && action !== "reject") throw new TeacherStudentError(400, "审核动作无效（approve/reject）");
    await requireTeacherStudentClassAccess(pool, teacher, studentId);
    const nextStatus = action === "approve" ? "active" : "rejected";
    const [result] = await pool.execute(
      `UPDATE class_memberships SET status=? WHERE user_id=? AND member_role='student' AND left_at IS NULL AND status='pending'`,
      [nextStatus, studentId],
    );
    if (!result.affectedRows) throw new TeacherStudentError(409, "该学生不处于待审核状态");
    if (action === "reject") {
      await pool.execute("DELETE FROM sessions WHERE user_id=?", [studentId]);
    }
    return { message: action === "approve" ? "已审核通过，学生可正常使用" : "已拒绝该注册申请，学生登录将被拦截", reviewed: 1, decision: action };
  }

  // 批量审核（approve/reject 统一入口；approve 与既有 batchApprove 行为一致；支持单班或全部班级模式）
  async function batchReview(teacher, className, userIds, decision) {
    const action = String(decision || "").trim();
    if (action === "approve") return batchApprove(teacher, className, userIds);
    if (action !== "reject") throw new TeacherStudentError(400, "审核动作无效（approve/reject）");
    const groups = await groupIdsByClass(teacher, className, userIds);
    let rejected = 0;
    const allIds = [];
    for (const [targetClass, ids] of groups) {
      const [cls] = await pool.execute("SELECT id FROM teaching_classes WHERE name=? AND status='active' LIMIT 1", [targetClass]);
      if (!cls.length) continue;
      const placeholders = ids.map(() => "?").join(",");
      const [result] = await pool.execute(
        `UPDATE class_memberships SET status='rejected' WHERE class_id=? AND member_role='student' AND left_at IS NULL AND status='pending' AND user_id IN (${placeholders})`,
        [Number(cls[0].id), ...ids],
      );
      rejected += Number(result.affectedRows || 0);
      allIds.push(...ids);
    }
    if (rejected && allIds.length) {
      const sessionPlaceholders = allIds.map(() => "?").join(",");
      await pool.execute(`DELETE FROM sessions WHERE user_id IN (${sessionPlaceholders})`, allIds);
    }
    return { message: rejected ? `已拒绝 ${rejected} 名学生的注册申请` : "所选学生均不处于待审核状态", rejected };
  }

  // 批量调整班级（单班模式校验源班级；空班级=全部模式，由 requireTeacherStudentClassAccess 逐生校验归属；教师操作直接为 active，无需再审）
  async function batchUpdateClass(teacher, className, userIds, targetClassName) {
    const trimmedSource = String(className || "").trim();
    const sourceClass = trimmedSource ? requireTeacherClass(teacher, trimmedSource) : "";
    const targetClass = requireTeacherClass(teacher, targetClassName);
    if (sourceClass && sourceClass === targetClass) throw new TeacherStudentError(400, "目标班级与当前班级相同");
    const ids = (Array.isArray(userIds) ? userIds : []).map(Number).filter(value => Number.isSafeInteger(value) && value > 0);
    if (!ids.length) throw new TeacherStudentError(400, "请选择要调整的学生");
    const target = await resolveEnrollmentClass(pool, { className: targetClass });
    const actorName = teacher.real_name || teacher.username || "teacher";
    let moved = 0;
    for (const id of ids) {
      await requireTeacherStudentClassAccess(pool, teacher, id);
      await pool.execute("UPDATE users SET class_name=? WHERE id=? AND role='student'", [targetClass, id]);
      await enrollStudent(pool, id, target, actorName, "active");
      moved += 1;
    }
    return { message: `已将 ${moved} 名学生调整到「${targetClass}」`, moved };
  }

  // 新建班级（教师自建，自动加入该教师的班级成员，出现在其班级列表）
  async function createClass(teacher, { name, schoolYear }) {
    name = String(name || "").trim();
    schoolYear = String(schoolYear || "").trim() || "2026";
    if (!name || name.length > 120) throw new TeacherStudentError(400, "请填写班级名称（120 字以内）");
    if (schoolYear.length > 20) throw new TeacherStudentError(400, "学年格式无效（20 字以内）");
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [dup] = await connection.execute("SELECT id FROM teaching_classes WHERE name=? AND status='active' LIMIT 1", [name]);
      if (dup.length) throw new TeacherStudentError(409, `已存在同名班级「${name}」，可在目标班级下拉中直接选择`);
      const [created] = await connection.execute(
        "INSERT INTO teaching_classes (class_code,name,school_year,status) VALUES (?,?,?,'active') RETURNING id",
        [`CLASS-${crypto.randomUUID()}`, name, schoolYear],
      );
      const classId = Number(created.insertId);
      await connection.execute(
        "INSERT INTO class_memberships (class_id,user_id,member_role,joined_at,left_at) VALUES (?,?,'teacher',CURRENT_TIMESTAMP,NULL) ON CONFLICT (class_id,user_id,member_role) DO UPDATE SET left_at=NULL,joined_at=CURRENT_TIMESTAMP",
        [classId, teacher.id],
      );
      await connection.execute(
        "UPDATE users SET managed_classes = array_append(managed_classes, ?) WHERE id = ? AND NOT (managed_classes @> ARRAY[?]::text[])",
        [name, teacher.id, name],
      );
      await connection.execute(
        "INSERT INTO admin_change_logs (actor_name,operation,target_type,target_id,detail) VALUES (?,'teacher_create_class','class',?,?::jsonb)",
        [teacher.real_name || teacher.username || "teacher", classId, JSON.stringify({ name, schoolYear })],
      );
      await connection.commit();
      return { message: `班级「${name}」已创建，可继续添加学生`, classId, name, schoolYear };
    } catch (error) {
      await connection.rollback();
      if (error.code === "23505") throw new TeacherStudentError(409, "该学年已存在同名班级");
      throw error;
    } finally { connection.release(); }
  }

  // 单个学生学情聚合（跨工单）
  async function getStudentDetail(teacher, id) {
    const base = await requireTeacherStudentClassAccess(pool, teacher, id);
    const [[profile]] = await pool.execute(
      "SELECT id, username, student_no, real_name, class_name, avatar_color, created_at FROM users WHERE id=?",
      [id],
    );
    // 学习进度总览（进度%/思维分/诊断分层/已完成阶段/错题数）
    const [[progress]] = await pool.execute(
      "SELECT diagnostic_level, progress_percent, thinking_score, completed_stages, wrong_count, updated_at FROM learning_progress WHERE user_id=? AND unit_code='UNIT-04' LIMIT 1",
      [id],
    );
    // 诊断成绩（最近一次诊断卷）
    const [[diagnostic]] = await pool.execute(
      `SELECT a.score, a.status, a.completed_at, p.title AS paper_title
       FROM diagnostic_assignments a JOIN diagnostic_papers p ON p.id=a.paper_id
       WHERE a.student_id=? AND p.paper_usage='diagnosis' ORDER BY a.completed_at DESC NULLS LAST, a.id DESC LIMIT 1`,
      [id],
    ).catch(() => [[]]);
    // 能力评分（六维，含名称/类别/目标分）
    const [capability] = await pool.execute(
      `SELECT s.capability_code AS code, COALESCE(n.capability_name, s.capability_code) AS name, n.category, s.score, n.target_score
       FROM capability_student_scores s LEFT JOIN capability_nodes n ON n.capability_code=s.capability_code
       WHERE s.student_id=? ORDER BY n.sort_order NULLS LAST, s.capability_code`,
      [id],
    ).catch(() => [[]]);
    // 错题统计 + 最近错题
    const [[wrongStat]] = await pool.execute(
      `SELECT COUNT(*) AS total,
              COUNT(*) FILTER (WHERE COALESCE(resolution_status,'pending')='pending') AS pending,
              COUNT(*) FILTER (WHERE resolution_status='resolved') AS resolved
       FROM student_wrong_questions WHERE student_id=?`,
      [id],
    ).catch(() => [[]]);
    const [wrongRecent] = await pool.execute(
      `SELECT source_title, wrong_count, COALESCE(resolution_status,'pending') AS resolution_status, last_wrong_at
       FROM student_wrong_questions WHERE student_id=? ORDER BY last_wrong_at DESC NULLS LAST, id DESC LIMIT 5`,
      [id],
    ).catch(() => [[]]);
    // 索赔工单提交（含热身分/完成度）
    const [workOrders] = await pool.execute(
      `SELECT id, status, completion_percent AS score, warmup_score, submitted_at FROM student_work_order_submissions WHERE student_id=? ORDER BY id DESC LIMIT 5`,
      [id],
    );
    // 招投标三任务进度（含成果草稿）
    const [bidding] = await pool.execute(
      `SELECT task_id, status, message_count, draft, last_student_message, last_active_at FROM bidding_task_progress WHERE user_id=? ORDER BY task_id`,
      [id],
    );
    // AI 导师对话统计 + 最近话题
    const [[tutorStat]] = await pool.execute(
      `SELECT COUNT(DISTINCT c.id) AS conversations, COUNT(m.id) AS messages
       FROM tutor_conversations c LEFT JOIN tutor_conversation_messages m ON m.conversation_id=c.id
       WHERE c.student_id=?`,
      [id],
    ).catch(() => [[]]);
    const [tutorTopics] = await pool.execute(
      `SELECT DISTINCT m.topic_label FROM tutor_conversation_messages m JOIN tutor_conversations c ON c.id=m.conversation_id
       WHERE c.student_id=? AND m.topic_label IS NOT NULL ORDER BY m.topic_label LIMIT 6`,
      [id],
    ).catch(() => [[]]);
    return {
      student: profile,
      className: base.class_name,
      progress,
      diagnostic,
      capability,
      wrongStat,
      wrongRecent,
      workOrders,
      bidding,
      tutorStat,
      tutorTopics: (tutorTopics || []).map((t) => t.topic_label).filter(Boolean),
    };
  }

  return { listStudents, createStudent, updateStudent, resetPassword, removeStudent, batchRemove, getStudentDetail, createClass, batchApprove, batchReview, reviewStudent, batchUpdateClass };
}
