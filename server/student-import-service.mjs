import { enrollStudent, resolveEnrollmentClass, StudentEnrollmentError } from "./student-enrollment.mjs";
import crypto from "node:crypto";

export class StudentImportError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function normalizeStudent(row, defaultClassName, sourceIndex) {
  const studentNo = String(row?.studentNo ?? row?.学号 ?? "").trim();
  const name = String(row?.name ?? row?.姓名 ?? "").trim();
  const className = String(row?.className ?? row?.班级 ?? "").trim() || defaultClassName;
  const password = String(row?.password ?? row?.密码 ?? "").trim();
  return { studentNo, name, className, classId: row?.classId, password, schoolYear: String(row?.schoolYear ?? row?.学年 ?? "").trim(), sourceIndex };
}

export function createStudentImportService(pool, options = {}) {
  const hashPassword = options.hashPassword;
  const randomSalt = options.randomSalt || (() => crypto.randomBytes(16).toString("hex"));
  if (typeof hashPassword !== "function") throw new TypeError("hashPassword is required");

  async function importStudentRows(actor, rows, unrestricted = false) {
    if (!Array.isArray(rows) || rows.length === 0) throw new StudentImportError(400, "没有可导入的学生数据");
    if (rows.length > 500) throw new StudentImportError(400, "单次最多导入 500 名学生");

    const defaultClassName = unrestricted ? "" : String(actor?.class_name || "").trim();
    const allowedClasses = unrestricted ? null : new Set([...(Array.isArray(actor?.managed_classes) ? actor.managed_classes : []), actor?.class_name].map(value => String(value || "").trim()).filter(Boolean));
    const seen = new Set();
    const candidates = [];
    const skipped = [];
    for (const [sourceIndex, raw] of rows.entries()) {
      const item = normalizeStudent(raw, defaultClassName, sourceIndex);
      // 检索定位规则：学号与姓名至少填一项；新学生（检索不到）必须学号+姓名齐全（学号是登录账号）
      const noValid = (!item.studentNo && !item.name)
        || (item.studentNo && !/^[A-Za-z0-9_-]{4,30}$/.test(item.studentNo))
        || item.name.length > 50
        || (!item.classId && item.className.length < 1)
        || item.className.length > 120;
      // 文件内去重键：有学号按学号，无学号按姓名
      const dedupKey = item.studentNo ? `no:${item.studentNo}` : `name:${item.name}`;
      if (noValid) {
        skipped.push({ ...item, reason: "学号、姓名或班级格式无效（学号与姓名至少填一项）" });
      } else if (allowedClasses && !item.classId && !allowedClasses.has(item.className)) {
        skipped.push({ ...item, reason: "无权导入该班级" });
      } else if (seen.has(dedupKey)) {
        skipped.push({ ...item, reason: item.studentNo ? "文件内学号重复" : "文件内姓名重复" });
      } else {
        seen.add(dedupKey);
        candidates.push(item);
      }
    }

    const inserted = [];
    const transferred = [];
    if (candidates.length) {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        for (const item of candidates) {
          // 检索定位：优先按学号；无学号时按姓名精确匹配（仅唯一匹配才定位，重名需补学号）
          let existing = [];
          if (item.studentNo) {
            [existing] = await connection.execute("SELECT id, class_name, real_name, username FROM users WHERE username = ? LIMIT 1", [item.studentNo]);
          } else {
            const [byName] = await connection.execute("SELECT id, class_name, real_name, username FROM users WHERE real_name = ? AND role = 'student'", [item.name]);
            if (byName.length > 1) { skipped.push({ ...item, reason: `姓名「${item.name}」存在 ${byName.length} 名重名学生，请补充学号定位` }); continue; }
            if (!byName.length) { skipped.push({ ...item, reason: "未检索到该姓名学生；新学生必须提供学号（登录账号）" }); continue; }
            existing = byName;
            item.studentNo = String(byName[0].username || "");
          }
          if (existing.length) {
            if (!item.name) item.name = String(existing[0].real_name || "");
            // 已定位学生：已在目标班 → 跳过；不在目标班且教师端导入 → 转入目标班
            const currentClass = String(existing[0].class_name || "").trim();
            let target = null;
            try { target = await resolveEnrollmentClass(connection, item, unrestricted ? null : actor); }
            catch (error) { if (error instanceof StudentEnrollmentError) { skipped.push({ ...item, reason: error.message }); continue; } throw error; }
            if (!unrestricted && target && currentClass !== String(target.name).trim()) {
              await connection.execute("UPDATE users SET class_name=? WHERE id=?", [target.name, existing[0].id]);
              await connection.execute("INSERT IGNORE INTO learning_progress (user_id, unit_code, diagnostic_level) VALUES (?, 'UNIT-04', 'growth')", [existing[0].id]);
              await enrollStudent(connection, existing[0].id, target, `teacher:${actor.id}`);
              transferred.push({ ...item, classId: Number(target.id), className: target.name, fromClass: currentClass || "(未分班)" });
            } else {
              skipped.push({ ...item, reason: currentClass === String(target?.name || "").trim() ? "已在本班" : "学号已存在" });
            }
            continue;
          }
          // 未检索到：新建学生，学号与姓名缺一不可
          if (!item.name) { skipped.push({ ...item, reason: "新学生必须同时提供姓名" }); continue; }
          let target;
          try { target = await resolveEnrollmentClass(connection, item, unrestricted ? null : actor); }
          catch (error) { if (error instanceof StudentEnrollmentError) { skipped.push({ ...item, reason: error.message }); continue; } throw error; }
          item.classId = Number(target.id); item.className = target.name;
          const salt = randomSalt();
          // 密码策略：显式传入的 password 优先；统一默认初始密码 123456
          const rawPassword = item.password || "123456";
          const hash = hashPassword(rawPassword, salt);
          const [result] = await connection.execute(
            "INSERT INTO users (username, password_hash, password_salt, real_name, role, student_no, class_name) VALUES (?, ?, ?, ?, 'student', ?, ?)",
            [item.studentNo, hash, salt, item.name, item.studentNo, item.className],
          );
          await connection.execute("INSERT IGNORE INTO learning_progress (user_id, unit_code, diagnostic_level) VALUES (?, 'UNIT-04', 'growth')", [result.insertId]);
          await enrollStudent(connection, result.insertId, target, unrestricted ? (options.actorName || "admin") : `teacher:${actor.id}`);
          inserted.push(item);
        }
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    }

    const orderedSkipped = skipped
      .sort((left, right) => left.sourceIndex - right.sourceIndex)
      .map(({ sourceIndex, ...item }) => item);
    const imported = inserted.map(({ sourceIndex, ...item }) => item);
    const moved = transferred.map(({ sourceIndex, ...item }) => item);
    return {
      insertedCount: imported.length,
      transferredCount: moved.length,
      skippedCount: orderedSkipped.length,
      total: rows.length,
      inserted: imported,
      transferred: moved,
      skipped: orderedSkipped,
      message: `成功导入 ${imported.length} 名${moved.length ? `，转入 ${moved.length} 名` : ""}，跳过 ${orderedSkipped.length} 名`,
    };
  }

  const importStudents = (teacher, rows) => importStudentRows(teacher, rows, false);
  const importStudentsAsAdmin = rows => importStudentRows(null, rows, true);
  return { importStudents, importStudentsAsAdmin };
}
