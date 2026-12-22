import crypto from "node:crypto";
import { AdminWorkspaceError } from "./admin-workspace.mjs";

export function createAdminClassDirectory(pool, actorName) {
  async function listClasses() {
    const [rows] = await pool.execute(`SELECT tc.*,
      (SELECT COUNT(*) FROM class_memberships cm WHERE cm.class_id=tc.id AND cm.member_role='student' AND cm.left_at IS NULL) student_count,
      (SELECT COUNT(*) FROM class_memberships cm WHERE cm.class_id=tc.id AND cm.member_role='teacher' AND cm.left_at IS NULL) teacher_count
      FROM teaching_classes tc ORDER BY tc.school_year DESC,tc.name,tc.id`);
    return { classes: rows.map(row => ({ id: Number(row.id), code: row.class_code, name: row.name,
      schoolYear: row.school_year, status: row.status, studentCount: Number(row.student_count), teacherCount: Number(row.teacher_count) })) };
  }

  async function createClass(body) {
    const name = String(body?.name || "").trim();
    const schoolYear = String(body?.schoolYear || "").trim();
    if (!name || name.length > 120 || !schoolYear || schoolYear.length > 20) {
      throw new AdminWorkspaceError(400, "请填写班级名称（最多 120 字）和学年（最多 20 字）");
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [created] = await connection.execute(
        "INSERT INTO teaching_classes (class_code,name,school_year,status) VALUES (?,?,?,'active') RETURNING id",
        [`CLASS-${crypto.randomUUID()}`, name, schoolYear],
      );
      const id = Number(created.insertId);
      await connection.execute(
        "INSERT INTO admin_change_logs (actor_name,operation,target_type,target_id,detail) VALUES (?,'create_class','class',?,?::jsonb)",
        [actorName, id, JSON.stringify({ name, schoolYear })],
      );
      await connection.commit();
      return { message: "班级已创建，可继续绑定教师和导入学生", classId: id };
    } catch (error) {
      await connection.rollback();
      if (error.code === "23505") throw new AdminWorkspaceError(409, "该学年已存在同名班级");
      throw error;
    } finally { connection.release(); }
  }
  // 批量启用/停用班级
  async function batchSetStatus(classIds, status) {
    const ids = (Array.isArray(classIds) ? classIds : []).map(Number).filter(value => Number.isSafeInteger(value) && value > 0);
    if (!ids.length) throw new AdminWorkspaceError(400, "请选择要操作的班级");
    if (!["active", "archived"].includes(status)) throw new AdminWorkspaceError(400, "状态仅支持 active / archived");
    const placeholders = ids.map(() => "?").join(",");
    const [result] = await pool.execute(`UPDATE teaching_classes SET status=? WHERE id IN (${placeholders})`, [status, ...ids]);
    const updated = Number(result.affectedRows ?? result.rowCount ?? 0);
    return { message: status === "active" ? `已启用 ${updated} 个班级` : `已停用 ${updated} 个班级`, updated };
  }

  return { listClasses, createClass, batchSetStatus };
}
