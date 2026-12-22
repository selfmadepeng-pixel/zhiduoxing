import crypto from "node:crypto";
import { createPostgresPool } from "./postgres.mjs";
import { runMigrations } from "../db/migrate.mjs";
import { seedTeacherWorkspace } from "./teacher-workspace.mjs";
import { seedCaseWorkspace } from "./case-workspace.mjs";
import { seedWorkOrder } from "./work-order-workspace.mjs";

const pool = createPostgresPool({ max: 4 });

const teachers = [
  { username: "T002", realName: "李慧敏", color: "#8A5CF6", lastLoginDaysAgo: 1, managedClasses: ["工程管理 2401 班"], className: "工程管理 2401 班" },
  { username: "T003", realName: "王凯", color: "#16A085", lastLoginDaysAgo: 3, managedClasses: ["工程管理 2402班"], className: "工程管理 2402班" },
];

const students = [
  { no: "20264002", name: "周子航", level: "growth", progress: 71, thinking: 3.9, stages: 2, wrong: 2, color: "#4F7DF3", lastLoginDaysAgo: 1 },
  { no: "20264003", name: "林浩然", level: "foundation", progress: 48, thinking: 3.1, stages: 1, wrong: 5, color: "#F39C4A", lastLoginDaysAgo: 4 },
  { no: "20264004", name: "何嘉欣", level: "growth", progress: 76, thinking: 4.1, stages: 3, wrong: 2, color: "#A261D8", lastLoginDaysAgo: 0 },
  { no: "20264005", name: "罗思源", level: "foundation", progress: 31, thinking: 2.7, stages: 1, wrong: 6, color: "#E05D5D", lastLoginDaysAgo: 8 },
  { no: "20264006", name: "张可心", level: "advanced", progress: 90, thinking: 4.6, stages: 4, wrong: 0, color: "#2BAE8A", lastLoginDaysAgo: 0 },
  { no: "20264007", name: "苏婉宁", level: "advanced", progress: 82, thinking: 4.4, stages: 3, wrong: 1, color: "#5470C6", lastLoginDaysAgo: 1 },
  { no: "20264008", name: "孙奕辰", level: "growth", progress: 64, thinking: 3.7, stages: 2, wrong: 3, color: "#D48265", lastLoginDaysAgo: 2 },
  { no: "20264009", name: "赵清妍", level: "growth", progress: 72, thinking: 4.0, stages: 3, wrong: 2, color: "#91CC75", lastLoginDaysAgo: 1 },
  { no: "20264010", name: "吴承泽", level: "foundation", progress: 55, thinking: 3.4, stages: 2, wrong: 4, color: "#FAC858", lastLoginDaysAgo: 5 },
  { no: "20264011", name: "蒋梦琪", level: "advanced", progress: 87, thinking: 4.5, stages: 4, wrong: 1, color: "#73C0DE", lastLoginDaysAgo: 0 },
  { no: "20264012", name: "刘博文", level: "growth", progress: 69, thinking: 3.8, stages: 2, wrong: 3, color: "#3BA272", lastLoginDaysAgo: 2 },
  { no: "20264013", name: "许嘉禾", level: "growth", progress: 78, thinking: 4.2, stages: 3, wrong: 2, color: "#FC8452", lastLoginDaysAgo: 1 },
  { no: "20264014", name: "郑一鸣", level: "foundation", progress: 43, thinking: 3.0, stages: 1, wrong: 5, color: "#9A60B4", lastLoginDaysAgo: 6 },
  { no: "20264015", name: "程若曦", level: "advanced", progress: 93, thinking: 4.8, stages: 4, wrong: 0, color: "#EA7CCC", lastLoginDaysAgo: 0 },
  { no: "20264016", name: "冯宇轩", level: "growth", progress: 61, thinking: 3.6, stages: 2, wrong: 3, color: "#5B8FF9", lastLoginDaysAgo: 3 },
  { no: "20264017", name: "韩雨菲", level: "advanced", progress: 84, thinking: 4.3, stages: 3, wrong: 1, color: "#61DDAA", lastLoginDaysAgo: 1 },
  { no: "20264018", name: "唐嘉乐", level: "growth", progress: 73, thinking: 3.9, stages: 3, wrong: 2, color: "#65789B", lastLoginDaysAgo: 2 },
  { no: "20264019", name: "梁思成", level: "foundation", progress: 50, thinking: 3.2, stages: 1, wrong: 4, color: "#F6BD16", lastLoginDaysAgo: 5 },
  { no: "20264020", name: "宋安琪", level: "advanced", progress: 88, thinking: 4.5, stages: 4, wrong: 1, color: "#7262FD", lastLoginDaysAgo: 0 },
  { no: "20264021", name: "谢天宇", level: "growth", progress: 67, thinking: 3.7, stages: 2, wrong: 3, color: "#78D3F8", lastLoginDaysAgo: 2 },
  { no: "20264022", name: "魏书瑶", level: "advanced", progress: 80, thinking: 4.2, stages: 3, wrong: 1, color: "#9661BC", lastLoginDaysAgo: 1 },
  { no: "20264023", name: "方启航", level: "foundation", progress: 58, thinking: 3.5, stages: 2, wrong: 4, color: "#F6903D", lastLoginDaysAgo: 4 },
  { no: "20264024", name: "顾欣怡", level: "growth", progress: 75, thinking: 4.0, stages: 3, wrong: 2, color: "#008685", lastLoginDaysAgo: 1, className: "工程管理 2402班" },
];

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function daysAgo(days) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

async function insertUser(connection, user) {
  const [existing] = await connection.execute(
    "SELECT id FROM users WHERE username = ? LIMIT 1",
    [user.username],
  );
  if (existing.length) return { id: existing[0].id, inserted: false };

  const salt = crypto.randomBytes(16).toString("hex");
  const passwordHash = hashPassword(user.password, salt);
  const className = user.className || "工程管理 2401 班";
  const [result] = await connection.execute(
    `INSERT INTO users
      (username, password_hash, password_salt, real_name, role, student_no, class_name, avatar_color, last_login_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      user.username,
      passwordHash,
      salt,
      user.realName,
      user.role,
      user.studentNo,
      className,
      user.color,
      daysAgo(user.lastLoginDaysAgo),
    ],
  );
  if (user.role === "teacher" && user.managedClasses?.length) {
    await connection.query(
      "UPDATE users SET managed_classes = $1::TEXT[] WHERE id = $2",
      [user.managedClasses, result.insertId],
    );
  }
  return { id: result.insertId, inserted: true };
}

const connection = await pool.getConnection();
let insertedUsers = 0;
let insertedProgress = 0;

try {
  await runMigrations(pool);
  await connection.beginTransaction();

  for (const teacher of teachers) {
    const result = await insertUser(connection, {
      ...teacher,
      password: "teacher123",
      role: "teacher",
      studentNo: null,
    });
    if (result.inserted) insertedUsers += 1;
  }

  for (const student of students) {
    const result = await insertUser(connection, {
      username: student.no,
      password: "student123",
      realName: student.name,
      role: "student",
      studentNo: student.no,
      color: student.color,
      lastLoginDaysAgo: student.lastLoginDaysAgo,
    });
    if (result.inserted) insertedUsers += 1;

    const [currentUnit] = await connection.execute(
      `INSERT IGNORE INTO learning_progress
        (user_id, unit_code, diagnostic_level, progress_percent, thinking_score, completed_stages, wrong_count)
       VALUES (?, 'UNIT-04', ?, ?, ?, ?, ?)`,
      [result.id, student.level, student.progress, student.thinking, student.stages, student.wrong],
    );
    insertedProgress += currentUnit.affectedRows;

    const previousThinking = Math.max(2.8, Number((student.thinking - 0.2).toFixed(1)));
    const [previousUnit] = await connection.execute(
      `INSERT IGNORE INTO learning_progress
        (user_id, unit_code, diagnostic_level, progress_percent, thinking_score, completed_stages, wrong_count)
       VALUES (?, 'UNIT-03', ?, 100, ?, 5, ?)`,
      [result.id, student.level, previousThinking, Math.min(2, student.wrong)],
    );
    insertedProgress += previousUnit.affectedRows;
  }

  await connection.commit();
  await seedTeacherWorkspace(pool);
  await seedCaseWorkspace(pool);
  await seedWorkOrder(pool);

  const [userCounts] = await connection.query(
    "SELECT role, COUNT(*) AS total FROM users GROUP BY role ORDER BY role",
  );
  const [progressSummary] = await connection.query(
    `SELECT
       COUNT(*) AS records,
       ROUND(AVG(progress_percent), 1) AS avg_progress,
       ROUND(AVG(thinking_score), 1) AS avg_thinking
     FROM learning_progress`,
  );
  const [levelDistribution] = await connection.query(
    `SELECT diagnostic_level, COUNT(*) AS total
     FROM learning_progress
     WHERE unit_code = 'UNIT-04'
     GROUP BY diagnostic_level
     ORDER BY diagnostic_level`,
  );

  console.log(JSON.stringify({
    insertedUsers,
    insertedProgress,
    users: userCounts,
    progress: progressSummary[0],
    unit04Levels: levelDistribution,
  }, null, 2));
} catch (error) {
  await connection.rollback();
  throw error;
} finally {
  connection.release();
  await pool.end();
}
