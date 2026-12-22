import { enrollStudent, resolveEnrollmentClass } from "./student-enrollment.mjs";
import crypto from "node:crypto";

export class AdminWorkspaceError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function createAdminWorkspace(pool, { hashPassword, actorName = "admin" }) {
  const makeCredentials = password => {
    const salt = crypto.randomBytes(16).toString("hex");
    return { salt, hash: hashPassword(password, salt) };
  };

  const normalizeManagedClasses = source => {
    if (!Array.isArray(source)) throw new AdminWorkspaceError(400, "负责班级必须是数组");
    const classes = [...new Set(source.map(item => String(item || "").trim()).filter(Boolean))];
    if (classes.length > 20 || classes.some(item => item.length > 120)) {
      throw new AdminWorkspaceError(400, "负责班级数量或名称长度超出限制");
    }
    return classes;
  };

  async function resolveClasses(connection, source, byId = false) {
    if (!Array.isArray(source) || source.length > 20) throw new AdminWorkspaceError(400, "负责班级必须是最多 20 项的数组");
    const values = byId ? [...new Set(source)] : normalizeManagedClasses(source);
    if (byId && values.some(id => typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0)) throw new AdminWorkspaceError(400, "班级编号无效");
    const result = [];
    for (const value of values) {
      const [rows] = await connection.execute(
        `SELECT id,name FROM teaching_classes WHERE ${byId ? "id" : "name"}=? AND status='active' FOR SHARE`, [value]);
      if (!rows.length) throw new AdminWorkspaceError(400, "目标班级不存在或已停用，请先建立班级");
      if (rows.length !== 1) throw new AdminWorkspaceError(409, "存在同名不同学年的班级，请通过班级选择器指定编号");
      result.push(rows[0]);
    }
    return result;
  }

  async function replaceTeacherClassAssignments(connection, teacherId, classes) {
    const [previous] = await connection.execute("SELECT class_id FROM class_memberships WHERE user_id=? AND member_role='teacher' AND left_at IS NULL", [teacherId]);
    const classIds = classes.map(item => Number(item.id));
    await connection.execute(
      `UPDATE class_memberships SET left_at=CURRENT_TIMESTAMP WHERE user_id=? AND member_role='teacher' AND left_at IS NULL${classIds.length ? ` AND class_id NOT IN (${classIds.map(() => "?").join(",")})` : ""}`,
      [teacherId, ...classIds],
    );
    for (const teachingClass of classes) {
      await connection.execute(
        `INSERT INTO class_memberships (class_id,user_id,member_role,joined_at,left_at)
         VALUES (?,?,'teacher',CURRENT_TIMESTAMP,NULL)
         ON CONFLICT (class_id,user_id,member_role)
         DO UPDATE SET joined_at=CURRENT_TIMESTAMP,left_at=NULL WHERE class_memberships.left_at IS NOT NULL`,
        [teachingClass.id, teacherId],
      );
    }
    const managedClasses = [...new Set(classes.map(item => item.name))];
    await connection.query("UPDATE users SET class_name=$1,managed_classes=$2::TEXT[] WHERE id=$3", [managedClasses[0] || "", managedClasses, teacherId]);
    await connection.execute("INSERT INTO admin_change_logs (actor_name,operation,target_type,target_id,detail) VALUES (?,'teacher_classes','teacher',?,?::jsonb)",
      [actorName, teacherId, JSON.stringify({ before: previous.map(item => Number(item.class_id)), after: classIds })]);
    return managedClasses;
  }

  async function listPeople() {
    const [rows] = await pool.execute(`SELECT id,username,real_name,role,student_no,class_name,managed_classes,last_login_at,created_at
      FROM users WHERE role IN ('teacher','student') ORDER BY role DESC,class_name,COALESCE(student_no,username)`);
    const people = rows.map(row => ({
      id:Number(row.id), username:row.username, name:row.real_name, role:row.role,
      studentNo:row.student_no, className:row.class_name,
      managedClasses:Array.isArray(row.managed_classes)?row.managed_classes:[],
      lastLoginAt:row.last_login_at, createdAt:row.created_at,
    }));
    const teachers = people.filter(item => item.role === "teacher");
    const students = people.filter(item => item.role === "student");
    const [classRows] = await pool.execute("SELECT id,name,school_year,status FROM teaching_classes ORDER BY name,id");
    const [memberships] = await pool.execute("SELECT class_id,user_id FROM class_memberships WHERE member_role='teacher' AND left_at IS NULL");
    teachers.forEach(teacher => { teacher.managedClassIds = memberships.filter(item => Number(item.user_id) === teacher.id).map(item => Number(item.class_id)); });
    const [studentMemberships] = await pool.execute("SELECT class_id,user_id FROM class_memberships WHERE member_role='student' AND left_at IS NULL");
    students.forEach(student => { const own = studentMemberships.filter(item => Number(item.user_id) === student.id); student.classId = own.length === 1 ? Number(own[0].class_id) : null; });
    return { teachers, students, classDirectory: classRows.map(row => ({ id: Number(row.id), name: row.name, schoolYear: row.school_year, status: row.status })), classes:[...new Set(classRows.map(item => item.name))], summary:{ teacherCount:teachers.length, studentCount:students.length, classCount:classRows.length } };
  }

  async function importTeachers(rows) {
    if (!Array.isArray(rows) || !rows.length) throw new AdminWorkspaceError(400,"没有可导入的教师数据");
    if (rows.length > 200) throw new AdminWorkspaceError(400,"单次最多导入 200 名教师");
    const seen = new Set(); const valid=[]; const skipped=[];
    rows.forEach((raw,index)=>{
      const teacherNo=String(raw.teacherNo??raw.工号??"").trim();
      const name=String(raw.name??raw.姓名??"").trim();
      const sourceClasses=raw.managedClasses??raw.负责班级??raw.className??raw.班级??[];
      const managedClasses=(Array.isArray(sourceClasses)?sourceClasses:String(sourceClasses).split(/[、,，;；]/)).map(item=>String(item).trim()).filter(Boolean);
      const initialPassword=String(raw.initialPassword??raw.初始密码??"teacher123").trim()||"teacher123";
      const item={teacherNo,name,managedClasses:[...new Set(managedClasses)],initialPassword,index};
      if(!/^[A-Za-z0-9_-]{2,30}$/.test(teacherNo)||!name||name.length>50||initialPassword.length<6) skipped.push({...item,reason:"工号、姓名、负责班级或初始密码格式无效"});
      else if(seen.has(teacherNo)) skipped.push({...item,reason:"导入名单内工号重复"});
      else {seen.add(teacherNo);valid.push(item);}
    });
    const inserted=[]; const connection=await pool.getConnection();
    try{
      await connection.beginTransaction();
      for(const item of valid){
        const [existing]=await connection.execute("SELECT id FROM users WHERE username=? LIMIT 1",[item.teacherNo]);
        if(existing.length){skipped.push({...item,reason:"工号已存在"});continue;}
        let classes;
        try { classes = await resolveClasses(connection, item.managedClasses); }
        catch (error) { if (error instanceof AdminWorkspaceError) { skipped.push({...item,reason:error.message}); continue; } throw error; }
        const credentials=makeCredentials(item.initialPassword);
        const [created] = await connection.query(`INSERT INTO users (username,password_hash,password_salt,real_name,role,class_name,managed_classes,avatar_color)
          VALUES ($1,$2,$3,$4,'teacher',$5,$6::TEXT[],'#F16922')`,[item.teacherNo,credentials.hash,credentials.salt,item.name,item.managedClasses[0] || "",item.managedClasses]);
        await replaceTeacherClassAssignments(connection, created.insertId, classes);
        inserted.push(item);
      }
      await connection.commit();
    }catch(error){await connection.rollback();throw error;}finally{connection.release();}
    return { insertedCount:inserted.length, skippedCount:skipped.length, inserted:inserted.map(({index,...item})=>item), skipped:skipped.sort((a,b)=>a.index-b.index).map(({index,initialPassword,...item})=>item), message:`成功导入 ${inserted.length} 名教师，跳过 ${skipped.length} 名` };
  }

  async function updateTeacherClasses(id, body) {
    const teacherId = Number(id);
    if (!Number.isInteger(teacherId) || teacherId <= 0) throw new AdminWorkspaceError(400, "教师编号无效");
    const byId = Object.hasOwn(body || {}, "classIds");
    const requested = byId ? body.classIds : normalizeManagedClasses(body?.managedClasses);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [teachers] = await connection.execute("SELECT id FROM users WHERE id=? AND role='teacher' LIMIT 1 FOR UPDATE", [teacherId]);
      if (!teachers.length) throw new AdminWorkspaceError(404, "教师账号不存在");
      const classes = await resolveClasses(connection, requested, byId);
      const managedClasses = await replaceTeacherClassAssignments(connection, teacherId, classes);
      await connection.commit();
      return {
        message: managedClasses.length ? "教师负责班级已更新" : "教师班级权限已清空",
        teacherId,
        classIds: classes.map(item => Number(item.id)),
        managedClasses,
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async function updateStudent(id, body) {
    const studentId = Number(id);
    const studentNo = String(body?.studentNo || "").trim();
    const name = String(body?.name || "").trim();
    if (!Number.isSafeInteger(studentId) || studentId <= 0 || !/^[A-Za-z0-9_-]{4,30}$/.test(studentNo) || !name || name.length > 50) throw new AdminWorkspaceError(400, "请填写有效的学号和姓名");
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[student]] = await connection.execute("SELECT id FROM users WHERE id=? AND role='student' FOR UPDATE", [studentId]);
      if (!student) throw new AdminWorkspaceError(404, "学生账号不存在");
      const target = await resolveEnrollmentClass(connection, body);
      const [existing] = await connection.execute("SELECT id FROM users WHERE username=? AND id<>? LIMIT 1", [studentNo, studentId]);
      if (existing.length) throw new AdminWorkspaceError(409, "该学号已被其他账号使用");
      await connection.execute("UPDATE users SET username=?,student_no=?,real_name=?,class_name=? WHERE id=?", [studentNo,studentNo,name,target.name,studentId]);
      await enrollStudent(connection, studentId, target, actorName);
      await connection.commit();
      return { message: "学生信息与班级关系已更新，历史轮次保留原归属" };
    } catch (error) {
      await connection.rollback();
      if (error.code === "23505") throw new AdminWorkspaceError(409, "该学号已被其他账号使用");
      throw error;
    } finally { connection.release(); }
  }

  async function resetAccountPassword(id, role, password, missingMessage) {
    const credentials=makeCredentials(password); const connection=await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [result]=await connection.execute("UPDATE users SET password_hash=?,password_salt=? WHERE id=? AND role=?",[credentials.hash,credentials.salt,Number(id),role]);
      if(!result.affectedRows) throw new AdminWorkspaceError(404,missingMessage);
      await connection.execute("DELETE FROM sessions WHERE user_id=?",[Number(id)]);
      await connection.commit();
      return {message:`密码已重置为 ${password}`,initialPassword:password};
    } catch(error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }

  const resetStudentPassword=id=>resetAccountPassword(id,"student","student123","学生账号不存在");
  const resetTeacherPassword=id=>resetAccountPassword(id,"teacher","teacher123","教师账号不存在");

  // 批量删除教师（超管）：删账号+会话+教师班级成员关系；跳过当前操作者与 admin 主账号
  async function batchRemoveTeachers(ids, actorId) {
    const idList = (Array.isArray(ids) ? ids : []).map(Number).filter(value => Number.isSafeInteger(value) && value > 0);
    if (!idList.length) throw new AdminWorkspaceError(400, "请选择要删除的教师");
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const placeholders = idList.map(() => "?").join(",");
      const [rows] = await connection.execute(`SELECT id, username FROM users WHERE id IN (${placeholders}) AND role='teacher' FOR UPDATE`, idList);
      const removable = rows.filter(row => Number(row.id) !== Number(actorId) && row.username !== "admin");
      const skipped = rows.length - removable.length;
      if (!removable.length) throw new AdminWorkspaceError(400, "所选账号不可删除（不能删除自己或主管理账号）");
      const targetIds = removable.map(row => row.id);
      const targetPlaceholders = targetIds.map(() => "?").join(",");
      await connection.execute(`DELETE FROM sessions WHERE user_id IN (${targetPlaceholders})`, targetIds);
      await connection.execute(`DELETE FROM class_memberships WHERE member_role='teacher' AND user_id IN (${targetPlaceholders})`, targetIds);
      await connection.execute(`DELETE FROM users WHERE role='teacher' AND id IN (${targetPlaceholders})`, targetIds);
      await connection.commit();
      return { message: `已删除 ${removable.length} 名教师${skipped ? `，跳过 ${skipped} 个不可删除账号` : ""}`, removed: removable.length, skipped };
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }

  // 批量删除学生（超管全校视野，无班级归属限制；历史轮次数据保留）
  async function batchRemoveStudents(ids) {
    const idList = (Array.isArray(ids) ? ids : []).map(Number).filter(value => Number.isSafeInteger(value) && value > 0);
    if (!idList.length) throw new AdminWorkspaceError(400, "请选择要删除的学生");
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const placeholders = idList.map(() => "?").join(",");
      await connection.execute(`DELETE FROM sessions WHERE user_id IN (${placeholders})`, idList);
      await connection.execute(`DELETE FROM class_memberships WHERE member_role='student' AND user_id IN (${placeholders})`, idList);
      const [result] = await connection.execute(`DELETE FROM users WHERE role='student' AND id IN (${placeholders})`, idList);
      await connection.commit();
      const removed = Number(result.affectedRows ?? result.rowCount ?? 0);
      return { message: `已移除 ${removed} 名学生`, removed };
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }

  return {listPeople,importTeachers,updateTeacherClasses,updateStudent,resetStudentPassword,resetTeacherPassword,batchRemoveTeachers,batchRemoveStudents};
}
