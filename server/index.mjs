import { StudentEnrollmentError } from "./student-enrollment.mjs";
import { createAdminClassDirectory } from "./admin-class-directory.mjs";
import http from "node:http";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPostgresPool } from "./postgres.mjs";
import { runMigrations } from "../db/migrate.mjs";
import {
  createTeacherWorkspace,
  seedTeacherWorkspace,
  TeacherWorkspaceError,
} from "./teacher-workspace.mjs";
import { createTutor, TutorServiceError } from "./ai-tutor.mjs";
import { createCaseGenerator, CaseGenerationError } from "./ai-case-generator.mjs";
import { createCaseWorkspace, seedCaseWorkspace, seedCaseRecommendations, CaseWorkspaceError } from "./case-workspace.mjs";
import { createQuestionGenerator, QuestionGenerationError } from "./ai-question-generator.mjs";
import { createDiagnosticWorkspace, seedDiagnostics, DiagnosticWorkspaceError } from "./diagnostic-workspace.mjs";
import { createResourceWorkspace, seedResourceLearning, ResourceWorkspaceError } from "./resource-workspace.mjs";
import { createRecommendationService, seedResourceTransferTasks } from "./resource-recommendation-service.mjs";
import { createResourceLearningService } from "./resource-learning-service.mjs";
import { createResourceEffectService } from "./resource-effect-service.mjs";
import { createTutorWorkspace, TutorWorkspaceError } from "./tutor-workspace.mjs";
import { createWorkOrderWorkspace, seedWorkOrder, WorkOrderWorkspaceError } from "./work-order-workspace.mjs";
import { createCapabilityWorkspace, seedCapabilities, CapabilityWorkspaceError } from "./capability-workspace.mjs";
import { createWrongQuestionWorkspace, seedWrongQuestions, WrongQuestionWorkspaceError } from "./wrong-question-workspace.mjs";
import { createTeachingRunWorkspace, ensureLegacyTeachingRuns, TeachingRunWorkspaceError } from "./teaching-run-workspace.mjs";
import { createSessionContextService } from "./session-context.mjs";
import { adminRemoteAccessPolicy, databaseStartupPolicy } from "./runtime-policy.mjs";
import { createStudentImportService, StudentImportError } from "./student-import-service.mjs";
import { createAdminWorkspace, AdminWorkspaceError } from "./admin-workspace.mjs";
import { createAdminAuth } from "./admin-auth.mjs";
import { createBriefingWorkspace, BriefingWorkspaceError } from "./briefing-workspace.mjs";
import { createAIGradingService, AIGradingError } from "./ai-grading-service.mjs";
import { createAIClient } from "./ai-client.mjs";
import { BIDDING_TASKS, getBiddingTask, publicTask } from "./bidding-tasks.mjs";
import { listStudentBiddingTasks, listTeacherBiddingTasks, assignBiddingTask, revokeBiddingTask } from "./bidding-assignment-service.mjs";
import { recordBiddingChat, listBiddingTaskProgressByClass, listBiddingOverviewByClass, getBiddingStudentMessages, getBiddingTaskStats, submitBiddingTask, saveBiddingDraft, saveBiddingAttachment, getBiddingAttachment, validateBiddingSubmission, reviewBiddingSubmission, listBiddingReviewQueue, getBiddingClassStats, listBiddingCapabilitiesByClass } from "./bidding-progress-service.mjs";
import { storeBiddingAttachment, biddingAttachmentUrl, BiddingAttachmentError } from "./bidding-attachment-service.mjs";
import { createTeacherStudentService, TeacherStudentError } from "./teacher-student-service.mjs";
import { chatWithBiddingTutorStream, BiddingTutorError } from "./bidding-tutor.mjs";
import { TeacherClassScopeError, requireTeacherClassId, requireTeacherWriteContext, resolveTeacherReadContext, teacherManagedClasses, requireTeacherClass, teacherForClass, requireTeacherStudentAccess, requireTeacherTeachingRunAccess } from "./teacher-class-scope.mjs";

const developmentMode = process.argv.includes("--dev");
// 不内置任何默认口令：未显式配置 ADMIN_PASSWORD 时为本次进程生成随机强口令。
// 仅在首次创建 admin 账号时生效（已有 admin 不重置密码）；口令打印到启动日志，请登录后立即修改。
if (!process.env.ADMIN_PASSWORD) {
  process.env.ADMIN_PASSWORD = `Zdx@${crypto.randomBytes(12).toString("base64url")}`;
  console.warn(`[Auth] 未配置 ADMIN_PASSWORD，本次管理员初始密码（仅首次创建 admin 生效）: ${process.env.ADMIN_PASSWORD}`);
}
const adminRemotePolicy = adminRemoteAccessPolicy();
if (!adminRemotePolicy.configured) throw new Error(adminRemotePolicy.reason);

const config = {
  apiPort: Number(process.env.PORT || process.env.API_PORT || 5000),
  origin: process.env.APP_ORIGIN || "http://localhost:3000",
  sessionHours: Number(process.env.SESSION_TTL_HOURS || 12),
  demoMode: process.env.DEMO_MODE === "true",
  seedDemoData: process.env.SEED_DEMO_DATA === "true",
  databasePolicy: databaseStartupPolicy(),
  adminUsername: process.env.ADMIN_USERNAME || "admin",
  // 由启动逻辑保证非空：未配置时已生成随机强口令（不硬编码默认值）
  adminPassword: process.env.ADMIN_PASSWORD || "",
  adminSessionHours: Number(process.env.ADMIN_SESSION_TTL_HOURS || 8),
  adminRemoteAccess: adminRemotePolicy.enabled,
  // 教师端总管理账号（拥有账号管理子集能力），可用 SUPER_TEACHERS 环境变量覆盖
  superTeachers: String(process.env.SUPER_TEACHERS || "T001,admin").split(",").map(item => item.trim()).filter(Boolean),
};

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

let pool = null;

async function seedUser({ username, password, realName, role, studentNo, color }) {
  const [existing] = await pool.execute("SELECT id FROM users WHERE username = ? LIMIT 1", [username]);
  if (existing.length) return existing[0].id;
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = hashPassword(password, salt);
  const [result] = await pool.execute(
    "INSERT INTO users (username, password_hash, password_salt, real_name, role, student_no, avatar_color) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id",
    [username, hash, salt, realName, role, studentNo, color],
  );
  return result.insertId;
}

// 管理端账号映射到教师端：确保 users 表存在管理员对应的教师记录，供会话/班级上下文使用
async function ensureAdminTeacherUser() {
  const [existing] = await pool.execute("SELECT * FROM users WHERE username = ? AND role = 'teacher' LIMIT 1", [config.adminUsername]);
  if (existing.length) return existing[0];
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = hashPassword(config.adminPassword, salt);
  await pool.execute(
    "INSERT INTO users (username, password_hash, password_salt, real_name, role, avatar_color) VALUES (?, ?, ?, ?, 'teacher', ?)",
    [config.adminUsername, hash, salt, "系统管理员", "#0d3047"],
  );
  const [created] = await pool.execute("SELECT * FROM users WHERE username = ? AND role = 'teacher' LIMIT 1", [config.adminUsername]);
  return created[0];
}

// 识别管理端账号映射的教师身份（管理员可访问所有班级）
function isAdminTeacherUser(user) {
  if (!user || user.role !== "teacher") return false;
  const adminName = String(config.adminUsername || "admin").trim().toLowerCase();
  return String(user.username || "").trim().toLowerCase() === adminName;
}

// 管理员教师同步班级范围：加入所有 active 班级的教师成员，并填充 managed_classes。
// 让管理员正常使用教师工作台（查看/管理所有班级），新班级在下次请求时自动纳入。
async function syncAdminTeacherScope(user) {
  const [classRows] = await pool.execute("SELECT id, name FROM teaching_classes WHERE status='active' ORDER BY name");
  if (!classRows.length) return;
  await pool.execute(
    `INSERT INTO class_memberships (class_id,user_id,member_role,joined_at,left_at)
     SELECT c.id, ?, 'teacher', CURRENT_TIMESTAMP, NULL
     FROM teaching_classes c
     WHERE c.status='active'
     ON CONFLICT (class_id,user_id,member_role)
     DO UPDATE SET joined_at=CURRENT_TIMESTAMP, left_at=NULL WHERE class_memberships.left_at IS NOT NULL`,
    [user.id],
  );
  const names = classRows.map((row) => row.name);
  user.managed_classes = names;
  if (!user.class_name) user.class_name = names[0];
}

try {
  pool = createPostgresPool();
  await runMigrations(pool);
  await ensureLegacyTeachingRuns(pool);
  if (config.seedDemoData) {
    const studentId = await seedUser({ username: "20264001", password: "student123", realName: "陈雨桐", role: "student", studentNo: "20264001", color: "#2C5CFF" });
    await seedUser({ username: "T001", password: "teacher123", realName: "张老师", role: "teacher", studentNo: null, color: "#F16922" });
    await pool.execute("UPDATE users SET managed_classes = ARRAY['工程管理 2401 班', '工程管理 2402班'] WHERE username = 'T001' AND managed_classes = '{}'");
    await pool.execute(
      "INSERT INTO learning_progress (user_id, unit_code, diagnostic_level, progress_percent, thinking_score, completed_stages, wrong_count) VALUES (?, 'UNIT-04', 'growth', 68, 4.2, 2, 3) ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)",
      [studentId],
    );
    await seedTeacherWorkspace(pool);
    await seedCaseWorkspace(pool);
    await seedDiagnostics(pool);
    await seedResourceLearning(pool);
    await seedResourceTransferTasks(pool);
    await seedWorkOrder(pool);
    await seedCaseRecommendations(pool);
    await seedCapabilities(pool);
    await seedWrongQuestions(pool);
    await ensureLegacyTeachingRuns(pool);
    await pool.query("UPDATE learning_progress SET completed_stages=8 WHERE progress_percent=100 AND completed_stages<8");
  }
  console.log("[DB] PostgreSQL connected successfully");
} catch (dbErr) {
  if (pool) try { await pool.end?.(); } catch {}
  pool = null;
  if (!config.databasePolicy.allowDegradedStart) throw dbErr;
  console.warn(`[DB] Degraded preview mode: ${dbErr.message}`);
}

const teachingRunWorkspace = pool ? createTeachingRunWorkspace(pool) : null;
const briefingWorkspace = pool ? createBriefingWorkspace(pool) : null;
const teacherWorkspace = pool ? createTeacherWorkspace(pool, teachingRunWorkspace) : null;
const aiTutor = createTutor();
const biddingAiClient = createAIClient();
const aiGradingService = createAIGradingService();
const caseWorkspace = pool ? createCaseWorkspace(pool, createCaseGenerator(), teachingRunWorkspace) : null;
const diagnosticWorkspace = pool ? createDiagnosticWorkspace(pool, createQuestionGenerator(), teachingRunWorkspace) : null;
const resourceWorkspace = pool ? createResourceWorkspace(pool, teachingRunWorkspace) : null;
const recommendationService = pool ? createRecommendationService(pool) : null;
const resourceLearningService = pool ? createResourceLearningService(pool, teachingRunWorkspace) : null;
const resourceEffectService = pool ? createResourceEffectService(pool, teachingRunWorkspace) : null;
const tutorWorkspace = pool ? createTutorWorkspace(pool, aiTutor, teachingRunWorkspace) : null;
const capabilityWorkspace = pool ? createCapabilityWorkspace(pool, teachingRunWorkspace) : null;
const wrongQuestionWorkspace = pool ? createWrongQuestionWorkspace(pool, teachingRunWorkspace) : null;
const workOrderWorkspace = pool ? createWorkOrderWorkspace(pool, teachingRunWorkspace, briefingWorkspace, aiGradingService) : null;
const sessionContextService = pool ? createSessionContextService(pool, teachingRunWorkspace) : null;
const studentImportService = pool ? createStudentImportService(pool, { hashPassword, actorName: config.adminUsername }) : null;
const teacherStudentService = pool ? createTeacherStudentService(pool, { hashPassword }) : null;
const adminClassDirectory = pool ? createAdminClassDirectory(pool, config.adminUsername) : null;
const adminWorkspace = pool ? createAdminWorkspace(pool, { hashPassword, actorName: config.adminUsername }) : null;
const adminAuth = createAdminAuth({ username: config.adminUsername, password: config.adminPassword, sessionHours: config.adminSessionHours });
if (pool) try { await pool.execute("DELETE FROM sessions WHERE expires_at <= NOW()"); } catch {}

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Access-Control-Allow-Origin": config.origin,
    "Access-Control-Allow-Headers": "Content-Type, Authorization, Idempotency-Key",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Vary": "Origin",
  });
  res.end(body);
}

// SSE 流式响应：打开流 → 返回 writer；done(payload) 收尾关闭；失败时以 {error} 事件收尾
function openSse(res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
    "Access-Control-Allow-Origin": config.origin,
    "Vary": "Origin",
  });
  const write = (payload) => { res.write(`data: ${JSON.stringify(payload)}\n\n`); };
  return {
    delta: (text) => write({ delta: text }),
    done: (payload = {}) => { write({ done: true, ...payload }); res.end(); },
    fail: (message, status = 502) => { write({ error: String(message || "服务暂时不可用"), status }); res.end(); },
  };
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error("请求体过大");
    chunks.push(chunk);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}

// 二进制上传体读取（招投标成果附件等文件上传用），上限 20MB
async function readRawBody(req, maxBytes = 20 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      const error = new Error("文件过大，最大支持 20MB");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function isSuperTeacher(user) {
  return Boolean(user) && user.role === "teacher" && config.superTeachers.includes(String(user.username || ""));
}

function requireSuperTeacher(user) {
  if (!isSuperTeacher(user)) throw new AdminWorkspaceError(403, "该账号没有总管理权限");
}

function publicUser(row) {
  const user = {
    id: Number(row.id),
    username: row.username,
    realName: row.real_name,
    role: row.role,
    studentNo: row.student_no,
    className: row.class_name,
    avatarColor: row.avatar_color,
    managedClasses: Array.isArray(row.managed_classes) ? row.managed_classes : [],
  };
  if (user.role === "teacher") user.isSuper = config.superTeachers.includes(String(user.username || ""));
  return user;
}

async function currentUser(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return null;
  const tokenHash = crypto.createHash("sha256").update(header.slice(7)).digest("hex");
  const [rows] = await pool.execute(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > NOW() LIMIT 1`,
    [tokenHash],
  );
  const user = rows[0] || null;
  // 超管教师（含 admin 映射教师）自动同步全部 active 班级范围：
  // 学生管理/账号与班级按 managed_classes 取数，同步后超管可见全部学生，与总账号统计口径一致
  if (isAdminTeacherUser(user) || isSuperTeacher(user)) {
    try {
      await syncAdminTeacherScope(user);
    } catch (scopeError) {
      console.warn("[Auth] 管理员教师班级范围同步失败:", scopeError?.message || scopeError);
    }
  }
  const requestUrl = new URL(req.url, "http://localhost");
  if (user?.role === "teacher" && requestUrl.pathname.startsWith("/api/teacher/")
      && ["class", "classId", "runId"].some(key => requestUrl.searchParams.has(key))) {
    const scoped = await resolveTeacherReadContext(pool, user, requestUrl.searchParams);
    return req.method === "GET" ? scoped : requireTeacherWriteContext(pool, scoped, requestUrl.pathname);
  }
  return user;
}

function isLocalAdminRequest(req) {
  const address = String(req.socket?.remoteAddress || "");
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function isAllowedAdminRequest(req) {
  return config.adminRemoteAccess || isLocalAdminRequest(req);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (req.method === "OPTIONS") return json(res, 204, {});

    // Non-API routes: handle with Next.js custom server
    if (!url.pathname.startsWith("/api")) {
      if ((url.pathname === "/admin" || url.pathname.startsWith("/admin/")) && !isAllowedAdminRequest(req)) {
        res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("管理员页面仅允许从服务器本机访问");
      }
      if (nextHandler) return nextHandler(req, res);
      res.writeHead(404, { "Content-Type": "text/plain" });
      return res.end("Not found");
    }

    if (req.method === "GET" && url.pathname === "/api/health") {
      if (!pool) return json(res, config.databasePolicy.missingDatabaseHealthStatus, { ok: config.databasePolicy.allowDegradedStart, database: "not_configured", degraded: true, aiConfigured: aiTutor.configured, aiProvider: aiTutor.provider });
      await pool.query("SELECT 1");
      return json(res, 200, { ok: true, database: "connected", aiConfigured: aiTutor.configured, aiProvider: aiTutor.provider });
    }

    if (!pool) {
      return json(res, 503, { message: "数据库未连接，请配置 DATABASE_URL 或 PGDATABASE_URL 环境变量" });
    }

    const briefingAudioMatch = url.pathname.match(/^\/api\/briefings\/audio\/(\d+)$/);
    if (req.method === "GET" && briefingAudioMatch) {
      const audio = await briefingWorkspace.readAudio(Number(briefingAudioMatch[1]));
      res.writeHead(200, {
        "Content-Type": audio.mimeType,
        "Content-Length": audio.buffer.length,
        "Cache-Control": "private, max-age=3600",
        "Accept-Ranges": "bytes",
      });
      return res.end(audio.buffer);
    }

    if (url.pathname.startsWith("/api/admin/")) {
      if (!isAllowedAdminRequest(req)) return json(res, 403, { message: "管理员接口未开放远程访问" });
      if (req.method === "POST" && url.pathname === "/api/admin/auth/login") {
        const { username = "", password = "" } = await readBody(req);
        const session = adminAuth.login(username, password);
        return session ? json(res, 200, session) : json(res, 401, { message: "管理员账号或密码错误" });
      }
      if (req.method === "GET" && url.pathname === "/api/admin/auth/me") {
        return adminAuth.authenticate(req) ? json(res, 200, { authenticated: true, username: config.adminUsername }) : json(res, 401, { message: "管理员登录已过期" });
      }
      if (req.method === "POST" && url.pathname === "/api/admin/auth/logout") {
        adminAuth.logout(req);
        return json(res, 200, { ok: true });
      }
      if (!adminAuth.authenticate(req)) return json(res, 401, { message: "请先登录管理员账号" });
      if (req.method === "GET" && url.pathname === "/api/admin/classes") return json(res, 200, await adminClassDirectory.listClasses());
      if (req.method === "POST" && url.pathname === "/api/admin/classes") return json(res, 200, await adminClassDirectory.createClass(await readBody(req)));
      if (req.method === "GET" && url.pathname === "/api/admin/people") return json(res, 200, await adminWorkspace.listPeople());
      if (req.method === "POST" && url.pathname === "/api/admin/teachers/import") {
        const { teachers = [] } = await readBody(req);
        return json(res, 200, await adminWorkspace.importTeachers(teachers));
      }
      const adminTeacherClassesMatch = url.pathname.match(/^\/api\/admin\/teachers\/(\d+)\/classes$/);
      if (req.method === "POST" && adminTeacherClassesMatch) {
        return json(res, 200, await adminWorkspace.updateTeacherClasses(Number(adminTeacherClassesMatch[1]), await readBody(req)));
      }
      if (req.method === "POST" && url.pathname === "/api/admin/students/import") {
        const { students = [] } = await readBody(req);
        return json(res, 200, await studentImportService.importStudentsAsAdmin(students));
      }
      const adminTeacherResetMatch = url.pathname.match(/^\/api\/admin\/teachers\/(\d+)\/reset-password$/);
      if (req.method === "POST" && adminTeacherResetMatch) return json(res, 200, await adminWorkspace.resetTeacherPassword(Number(adminTeacherResetMatch[1])));
      const adminStudentUpdateMatch = url.pathname.match(/^\/api\/admin\/students\/(\d+)\/update$/);
      if (req.method === "POST" && adminStudentUpdateMatch) return json(res, 200, await adminWorkspace.updateStudent(Number(adminStudentUpdateMatch[1]), await readBody(req)));
      const adminStudentResetMatch = url.pathname.match(/^\/api\/admin\/students\/(\d+)\/reset-password$/);
      if (req.method === "POST" && adminStudentResetMatch) return json(res, 200, await adminWorkspace.resetStudentPassword(Number(adminStudentResetMatch[1])));
      return json(res, 404, { message: "管理员接口不存在" });
    }

    if (req.method === "POST" && url.pathname === "/api/auth/login") {
      const { username = "", password = "" } = await readBody(req);
      if (!username || !password) {
        return json(res, 400, { message: "请填写账号和密码" });
      }
      const uname = String(username).trim();
      // 单一登录入口：按账号自动识别身份（学生/教师/管理员），无需选择角色
      const isAdminLogin = uname === config.adminUsername && String(password) === config.adminPassword;
      const [rows] = await pool.execute("SELECT * FROM users WHERE username = ? LIMIT 1", [uname]);
      let user = rows[0];
      if (!user && isAdminLogin) user = await ensureAdminTeacherUser();
      if (!user) return json(res, 401, { message: "账号或密码错误" });
      if (!isAdminLogin) {
        const actual = Buffer.from(hashPassword(String(password), user.password_salt), "hex");
        const expected = Buffer.from(user.password_hash, "hex");
        if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
          return json(res, 401, { message: "账号或密码错误" });
        }
      }
      // 管理员教师登录即同步班级范围，让登录响应直接带全量 managedClasses
      if (isAdminTeacherUser(user)) {
        try { await syncAdminTeacherScope(user); } catch (scopeError) { console.warn("[Auth] 管理员教师班级范围同步失败:", scopeError?.message || scopeError); }
      }
      // 学生注册审核已下线：注册即直接加入班级（active），无需教师审核
      const token = crypto.randomBytes(32).toString("base64url");
      const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
      const expiresAt = new Date(Date.now() + config.sessionHours * 60 * 60 * 1000);
      await pool.execute("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)", [tokenHash, user.id, expiresAt]);
      await pool.execute("UPDATE users SET last_login_at = NOW() WHERE id = ?", [user.id]);
      return json(res, 200, { token, user: publicUser(user) });
    }

    if (req.method === "GET" && url.pathname === "/api/auth/me") {
      const user = await currentUser(req);
      return user ? json(res, 200, { user: publicUser(user) }) : json(res, 401, { message: "登录已过期，请重新登录" });
    }

    if (req.method === "POST" && url.pathname === "/api/auth/logout") {
      const header = req.headers.authorization || "";
      if (header.startsWith("Bearer ")) {
        const tokenHash = crypto.createHash("sha256").update(header.slice(7)).digest("hex");
        await pool.execute("DELETE FROM sessions WHERE token_hash = ?", [tokenHash]);
      }
      return json(res, 200, { ok: true });
    }

    if (req.method === "GET" && url.pathname === "/api/student/session-context") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可访问" });
      return json(res, 200, await sessionContextService.getSessionContext(user));
    }

    if (req.method === "GET" && url.pathname === "/api/student/current-run") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可访问" });
      return json(res, 200, await sessionContextService.getSessionContext(user));
    }

    if (req.method === "GET" && url.pathname === "/api/student/dashboard") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可访问" });
      const [rows] = await pool.execute("SELECT * FROM learning_progress WHERE user_id = ? AND unit_code = 'UNIT-04' LIMIT 1", [user.id]);
      return json(res, 200, { user: publicUser(user), progress: rows[0] || null });
    }

    if (req.method === "GET" && url.pathname === "/api/student/capabilities") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可查看能力画像" });
      return json(res, 200, await capabilityWorkspace.getStudentProfile(user));
    }

    const studentInterventionMatch = url.pathname.match(/^\/api\/student\/capabilities\/interventions\/(\d+)\/submit$/);
    if (req.method === "POST" && studentInterventionMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可提交再次取证" });
      return json(res, 410, { message: "补救再次取证流程已停用，请在成长画像中回顾本轮证据" });
    }

    if (req.method === "GET" && url.pathname === "/api/student/wrong-questions") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可查看错题本" });
      return json(res, 200, await wrongQuestionWorkspace.list(user));
    }

    const wrongPracticeMatch = url.pathname.match(/^\/api\/student\/wrong-questions\/(\d+)\/practice$/);
    if (req.method === "GET" && wrongPracticeMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可进行同源重练" });
      return json(res, 200, await wrongQuestionWorkspace.getPractice(user, Number(wrongPracticeMatch[1])));
    }
    if (req.method === "POST" && wrongPracticeMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可提交同源重练" });
      return json(res, 200, await wrongQuestionWorkspace.submitPractice(user, Number(wrongPracticeMatch[1]), await readBody(req)));
    }

    if (req.method === "POST" && url.pathname === "/api/student/progress/milestone") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可更新学习进度" });
      const { stage = 0 } = await readBody(req);
      const targets = { 1: 12, 2: 24, 3: 36, 4: 49, 5: 62, 6: 75, 7: 90, 8: 100 };
      const stageNumber = Number(stage);
      if (!Object.hasOwn(targets, stageNumber)) return json(res, 400, { message: "学习关卡无效" });
      await pool.execute("UPDATE learning_progress SET progress_percent=GREATEST(progress_percent,?),completed_stages=GREATEST(completed_stages,?) WHERE user_id=? AND unit_code='UNIT-04'", [targets[stageNumber], stageNumber, user.id]);
      const [[progress]] = await pool.execute("SELECT progress_percent,completed_stages FROM learning_progress WHERE user_id=? AND unit_code='UNIT-04'", [user.id]);
      return json(res, 200, { message: "关卡进度已保存", progress });
    }

    if (req.method === "GET" && url.pathname === "/api/student/case") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可访问" });
      return json(res, 200, await caseWorkspace.getStudentCase(user));
    }

    if (req.method === "GET" && url.pathname === "/api/student/cases") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可查看推荐案例" });
      return json(res, 200, await caseWorkspace.listStudentCases(user));
    }

    if (req.method === "GET" && url.pathname === "/api/student/work-order") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可访问任务工单" });
      return json(res, 200, await workOrderWorkspace.getStudentWorkOrder(user));
    }

    if (req.method === "POST" && url.pathname === "/api/student/work-order/save") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可保存任务工单" });
      return json(res, 200, await workOrderWorkspace.saveStudentWork(user, await readBody(req)));
    }

    if (req.method === "POST" && url.pathname === "/api/student/work-order/submit") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可提交任务工单" });
      return json(res, 200, await workOrderWorkspace.submitStudentWork(user, await readBody(req)));
    }

    if (req.method === "GET" && url.pathname === "/api/student/diagnosis") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可访问" });
      return json(res, 200, await diagnosticWorkspace.getStudentDiagnosis(user));
    }

    if (req.method === "GET" && url.pathname === "/api/student/postclass-exercise") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可访问课后练习" });
      let result = await diagnosticWorkspace.getStudentPostclassExercise(user, url.searchParams.get("paperId"));
      if (result.exercise?.completed && !result.exercise.support && Number(result.exercise.score || 0) < 80) {
        const details = result.exercise.questions.map(question => ({
          questionId: question.id,
          correct: Boolean(question.correct),
          knowledgePoint: question.knowledgePoint,
        }));
        try {
          await recommendationService.generateFromPostclass(user.id, { id: result.exercise.id, score: result.exercise.score, details });
          result = await diagnosticWorkspace.getStudentPostclassExercise(user, url.searchParams.get("paperId"));
        } catch (error) {
          console.error("历史课后智帮扶建议补建失败:", error.message);
        }
      }
      return json(res, 200, result);
    }

    const postclassSubmitMatch = url.pathname.match(/^\/api\/student\/postclass-exercise\/(\d+)\/submit$/);
    if (req.method === "POST" && postclassSubmitMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可提交课后练习" });
      const paperId = Number(postclassSubmitMatch[1]);
      const result = await diagnosticWorkspace.submitPostclassExercise(user, paperId, await readBody(req));
      try {
        await recommendationService.generateFromPostclass(user.id, { ...result, id: paperId });
      } catch (error) {
        console.error("课后智帮扶建议生成失败:", error.message);
      }
      return json(res, 200, result);
    }

    const diagnosisSubmitMatch = url.pathname.match(/^\/api\/student\/diagnosis\/(\d+)\/submit$/);
    if (req.method === "POST" && diagnosisSubmitMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可提交诊断" });
      const result = await diagnosticWorkspace.submitDiagnosis(user, Number(diagnosisSubmitMatch[1]), await readBody(req));
      try { await recommendationService.generateFromDiagnostic(user.id, { id: Number(diagnosisSubmitMatch[1]), details: result.details }); } catch (e) { console.error("推荐生成失败:", e.message); }
      return json(res, 200, result);
    }

    const diagnosisStartMatch = url.pathname.match(/^\/api\/student\/diagnosis\/(\d+)\/start$/);
    if (req.method === "POST" && diagnosisStartMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可开始诊断" });
      const result = await diagnosticWorkspace.startDiagnosis(user, Number(diagnosisStartMatch[1]));
      return json(res, 200, result);
    }

    if (req.method === "GET" && url.pathname === "/api/student/resources") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可访问" });
      return json(res, 200, await resourceWorkspace.listForStudent(user));
    }

    const resourceLearningMatch = url.pathname.match(/^\/api\/student\/resources\/(\d+)\/learning$/);
    if (req.method === "GET" && resourceLearningMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可学习资源包" });
      return json(res, 200, await resourceWorkspace.getLearningSession(user, Number(resourceLearningMatch[1])));
    }

    const resourceKnowledgeMatch = url.pathname.match(/^\/api\/student\/resources\/(\d+)\/knowledge\/([^/]+)$/);
    if (req.method === "POST" && resourceKnowledgeMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可记录知识学习" });
      return json(res, 200, await resourceWorkspace.recordKnowledge(user, Number(resourceKnowledgeMatch[1]), decodeURIComponent(resourceKnowledgeMatch[2])));
    }

    const resourcePracticeMatch = url.pathname.match(/^\/api\/student\/resources\/(\d+)\/practice$/);
    if (req.method === "POST" && resourcePracticeMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可提交巩固练习" });
      const { answers = [] } = await readBody(req);
      return json(res, 200, await resourceWorkspace.submitPractice(user, Number(resourcePracticeMatch[1]), answers));
    }

    const resourceCompleteMatch = url.pathname.match(/^\/api\/student\/resources\/(\d+)\/complete$/);
    if (req.method === "POST" && resourceCompleteMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可完成资源包" });
      return json(res, 200, await resourceWorkspace.complete(user, Number(resourceCompleteMatch[1])));
    }

    const knowledgeCheckMatch = url.pathname.match(/^\/api\/student\/resources\/(\d+)\/knowledge\/([^/]+)\/check$/);
    if (knowledgeCheckMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可进行知识检查" });
      const deliveryId = Number(knowledgeCheckMatch[1]);
      const pointId = decodeURIComponent(knowledgeCheckMatch[2]);
      if (req.method === "GET") {
        return json(res, 200, await resourceLearningService.getKnowledgeCheck(user, deliveryId, pointId));
      }
      if (req.method === "POST") {
        const { answer } = await readBody(req);
        return json(res, 200, await resourceLearningService.submitKnowledgeCheck(user, deliveryId, pointId, answer));
      }
    }

    const transferMatch = url.pathname.match(/^\/api\/student\/resources\/(\d+)\/transfer$/);
    if (transferMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可完成迁移任务" });
      const deliveryId = Number(transferMatch[1]);
      if (req.method === "GET") {
        return json(res, 200, await resourceLearningService.getTransferTask(user, deliveryId));
      }
      if (req.method === "POST") {
        const { answers = [] } = await readBody(req);
        return json(res, 200, await resourceLearningService.submitTransferTask(user, deliveryId, answers));
      }
    }

    const badgeMatch = url.pathname.match(/^\/api\/student\/badges\/([a-z0-9-]+)\/claim$/);
    if (req.method === "POST" && badgeMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可获得学习徽章" });
      return json(res, 200, await caseWorkspace.claimBadge(user, badgeMatch[1]));
    }

    if (req.method === "GET" && url.pathname === "/api/student/tutor/session") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可使用 AI 伴学" });
      return json(res, 200, await tutorWorkspace.getSession(user));
    }

    if (req.method === "POST" && url.pathname === "/api/student/tutor/chat") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可使用 AI 伴学" });
      // SSE 流式：AI 增量逐块推送（打字机渲染），完成后落库并发送 done（含 turnCount 等元数据）
      const sse = openSse(res);
      try {
        const result = await tutorWorkspace.sendMessageStream(user, await readBody(req), (delta) => sse.delta(delta));
        sse.done(result);
      } catch (error) {
        sse.fail(error?.status && error.status < 500 ? error.message : "AI 伴学服务暂时不可用", error?.status || 502);
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/student/tutor/challenge") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可使用 AI 伴学" });
      return json(res, 200, await tutorWorkspace.sendChallenge(user, await readBody(req)));
    }

    if (req.method === "POST" && url.pathname === "/api/student/tutor/adversary") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可使用 AI 伴学" });
      return json(res, 200, await tutorWorkspace.sendAdversary(user, await readBody(req)));
    }

    // 招投标任务模块：投标决策 / 不平衡报价 / 商务标编制（任务规则忠实工单，教师专用板块不下发学生）
    // 学生端只返回本班已由教师发布的任务，与教师端发布链路打通
    if (req.method === "GET" && url.pathname === "/api/student/bidding/tasks") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可访问" });
      const tasks = await listStudentBiddingTasks(pool, user.class_name, user.id);
      return json(res, 200, { tasks });
    }
    const biddingTaskMatch = url.pathname.match(/^\/api\/student\/bidding\/tasks\/([a-z-]+)$/);
    if (req.method === "GET" && biddingTaskMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可访问" });
      const tasks = await listStudentBiddingTasks(pool, user.class_name, user.id);
      const task = tasks.find(t => t.id === biddingTaskMatch[1]);
      if (!task) return json(res, 404, { message: "任务不存在或尚未发布到本班" });
      return json(res, 200, { task });
    }
    // 学生端：拉取自己某任务与专属智能体的完整对话历史（打开任务时恢复）
    if (req.method === "GET" && url.pathname === "/api/student/bidding/messages") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可访问" });
      const taskId = String(url.searchParams.get("taskId") || "");
      if (!getBiddingTask(taskId)) return json(res, 404, { message: "任务不存在" });
      return json(res, 200, { taskId, messages: await getBiddingStudentMessages(pool, { userId: user.id, taskId }) });
    }
    if (req.method === "POST" && url.pathname === "/api/student/bidding/chat") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可使用 AI 伴学" });
      const body = await readBody(req);
      // 与 upload/submit 一致：仅允许对本班已发布（全班或定向到本人）的任务发起核验，须在开启 SSE 前校验
      const [chatAssignRows] = await pool.execute(
        `SELECT 1 FROM bidding_task_assignments WHERE class_name = ? AND task_id = ? AND status = 'open' AND (user_id = 0 OR user_id = ?) LIMIT 1`,
        [user.class_name || "", String(body.taskId || ""), user.id]
      );
      if (!chatAssignRows.length) return json(res, 404, { message: "任务不存在或尚未发布" });
      // SSE 流式：AI 增量逐块推送；完整回复生成后落库学情（学生消息 + AI 回复 + 草稿快照）
      const sse = openSse(res);
      try {
        const result = await chatWithBiddingTutorStream(biddingAiClient, body.taskId, body.history, body.message, { draft: body.draft }, (delta) => sse.delta(delta));
        try {
          await recordBiddingChat(pool, { userId: user.id, className: user.class_name, taskId: String(body.taskId || ""), studentMessage: body.message, aiReply: result.reply, draft: body.draft });
        } catch (error) {
          console.warn("[bidding] 学情落库失败(不影响对话):", error?.message || error);
        }
        sse.done({ persona: result.persona });
      } catch (error) {
        sse.fail(error?.status && error.status < 500 ? error.message : "智能体响应失败，请稍后重试", error?.status || 502);
      }
      return;
    }

    // 学生端：上传招投标成果附件（Word/PDF → 对象存储；01 投标决策书 / 03 商务标文件必传）
    // 二进制体直传：文件内容放 body（application/octet-stream），taskId/fileName 走 query
    if (req.method === "POST" && url.pathname === "/api/student/bidding/upload") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可上传" });
      const taskId = String(url.searchParams.get("taskId") || "");
      const fileName = String(url.searchParams.get("fileName") || "");
      const task = getBiddingTask(taskId);
      if (!task) return json(res, 404, { message: "任务不存在" });
      // 仅允许上传到本班已发布（全班或定向到本人）的任务，防止向未发布任务挂附件
      const [assignRows] = await pool.execute(
        `SELECT 1 FROM bidding_task_assignments WHERE class_name = ? AND task_id = ? AND status = 'open' AND (user_id = 0 OR user_id = ?) LIMIT 1`,
        [user.class_name || "", taskId, user.id]
      );
      if (!assignRows.length) return json(res, 404, { message: "任务不存在或尚未发布" });
      try {
        const buffer = await readRawBody(req);
        const stored = await storeBiddingAttachment({ userId: user.id, taskId, fileName, buffer });
        await saveBiddingAttachment(pool, { userId: user.id, className: user.class_name, taskId, key: stored.key, name: stored.name, size: stored.size });
        console.log(`[bidding-upload] ok: user=${user.id} task=${taskId} name=${stored.name} size=${stored.size}`);
        return json(res, 200, { attachmentName: stored.name, attachmentSize: stored.size });
      } catch (error) {
        const status = error instanceof BiddingAttachmentError ? error.status : (error?.status || 500);
        // 诊断日志：生产排障依赖此行（路由错误默认静默），不记录文件内容等敏感数据
        console.error(`[bidding-upload] fail: user=${user.id} task=${taskId} file=${fileName} status=${status} err=${error instanceof Error ? error.message : String(error)}`);
        // 413 时请求体未读完（readRawBody 中途抛出），显式声明关闭连接，
        // 防止客户端连接池复用这条残留未消费数据的连接导致后续请求 ECONNRESET
        if (status === 413) res.setHeader("Connection", "close");
        return json(res, status, { message: error?.message || "附件上传失败，请稍后重试" });
      }
    }

    // 学生端：获取自己成果附件的签名下载地址（回显/下载已上传文件）
    if (req.method === "GET" && url.pathname === "/api/student/bidding/attachment-url") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可访问" });
      const taskId = String(url.searchParams.get("taskId") || "");
      const attachment = await getBiddingAttachment(pool, { userId: user.id, taskId });
      if (!attachment) return json(res, 404, { message: "尚未上传成果文件" });
      return json(res, 200, { url: await biddingAttachmentUrl(attachment.key), name: attachment.name, size: attachment.size });
    }

    // 学生端：工单绑定资源（教师推送给我的资源包中，绑定到该工单的部分，按阶段分组呈现）
    const biddingResourceMatch = url.pathname.match(/^\/api\/student\/bidding\/tasks\/([^/]+)\/resources$/);
    if (req.method === "GET" && biddingResourceMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可访问" });
      return json(res, 200, await resourceWorkspace.listTaskResources(user, decodeURIComponent(biddingResourceMatch[1])));
    }

    // 教师端：招投标成果审核队列（该班该任务全部有进度学生，已提交优先）
    if (req.method === "GET" && url.pathname === "/api/teacher/bidding/review-queue") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const className = requireTeacherClass(user, url.searchParams.get("class") || "");
      const taskId = String(url.searchParams.get("taskId") || "");
      const task = getBiddingTask(taskId);
      if (!task) return json(res, 404, { message: "任务不存在" });
      const queue = await listBiddingReviewQueue(pool, { className, taskId });
      return json(res, 200, { taskId, taskTitle: task.title, stepsTotal: task.steps.length, className, queue });
    }

    // 教师端：招投标成果审核（评分/评语；action=approve 通过 / return 退回重做）
    if (req.method === "POST" && url.pathname === "/api/teacher/bidding/review") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const body = await readBody(req);
      const className = requireTeacherClass(user, String(body?.className || ""));
      const taskId = String(body?.taskId || "");
      const studentId = Number(body?.userId || 0);
      const action = body?.action === "return" ? "return" : "approve";
      if (!getBiddingTask(taskId)) return json(res, 404, { message: "任务不存在" });
      if (!studentId) return json(res, 400, { message: "缺少学生参数" });
      if (action === "return" && !String(body?.comment || "").trim()) return json(res, 400, { message: "打回时必须填写退回原因，学生端会按此提示修改" });
      const score = body?.score === null || body?.score === undefined ? null : Number(body.score);
      if (score !== null && (Number.isNaN(score) || score < 0 || score > 100)) return json(res, 400, { message: "评分需在 0—100 之间" });
      // 归属校验：该生本班确有该任务进度且已提交
      const [rows] = await pool.execute(
        "SELECT status FROM bidding_task_progress WHERE user_id=? AND task_id=? AND class_name=? LIMIT 1",
        [studentId, taskId, className]
      );
      if (!rows.length) return json(res, 404, { message: "该学生在本班无此工单进度" });
      if (rows[0].status !== "submitted") return json(res, 409, { message: "该学生尚未提交成果，无法审核" });
      const result = await reviewBiddingSubmission(pool, { userId: studentId, taskId, score, comment: body?.comment, action });
      return json(res, 200, { ok: true, ...result, message: action === "return" ? "已退回，学生可修改后重新提交" : "审核完成" });
    }

    // 教师端：本班招投标三工单整体统计（课堂总览用：发布/参与/提交/审核/退回/均分）
    if (req.method === "GET" && url.pathname === "/api/teacher/bidding/class-stats") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const className = requireTeacherClass(user, url.searchParams.get("class") || "");
      return json(res, 200, { className, stats: await getBiddingClassStats(pool, className) });
    }

    // 教师端：本班学生招投标三维能力分（能力分析用）
    if (req.method === "GET" && url.pathname === "/api/teacher/bidding/capabilities") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const className = requireTeacherClass(user, url.searchParams.get("class") || "");
      return json(res, 200, { className, ...(await listBiddingCapabilitiesByClass(pool, className)) });
    }

    // 学生端：提交招投标任务成果（标记 status='submitted'，解锁下一关）
    // 服务端兜底校验：所有步骤均已填写；要求附件的任务（01/03）必须已上传成果文件
    if (req.method === "POST" && url.pathname === "/api/student/bidding/submit") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可提交" });
      const body = await readBody(req);
      const taskId = String(body.taskId || "");
      if (!taskId) return json(res, 400, { message: "缺少任务ID" });
      const task = getBiddingTask(taskId);
      if (!task) return json(res, 404, { message: "任务不存在" });
      // 发布校验：仅允许提交本班已发布（全班或定向到本人）的任务
      const [submitAssignRows] = await pool.execute(
        `SELECT 1 FROM bidding_task_assignments WHERE class_name = ? AND task_id = ? AND status = 'open' AND (user_id = 0 OR user_id = ?) LIMIT 1`,
        [user.class_name || "", taskId, user.id]
      );
      if (!submitAssignRows.length) return json(res, 404, { message: "任务不存在或尚未发布" });
      const attachment = await getBiddingAttachment(pool, { userId: user.id, taskId });
      const validation = validateBiddingSubmission(task, typeof body.draft === "string" ? body.draft : JSON.stringify(body.draft || {}), attachment?.key);
      if (!validation.ok) {
        const parts = [];
        if (validation.missingSteps.length) parts.push(`以下步骤还未填写：${validation.missingSteps.join("、")}`);
        if (validation.attachmentMissing) parts.push("请先上传成果文件（Word/PDF）");
        console.warn(`[bidding-submit] rejected: user=${user.id} task=${taskId} missingSteps=${validation.missingSteps.length} attachmentMissing=${Boolean(validation.attachmentMissing)}`);
        return json(res, 400, { message: parts.join("；"), missingSteps: validation.missingSteps, attachmentMissing: validation.attachmentMissing });
      }
      await submitBiddingTask(pool, { userId: user.id, className: user.class_name, taskId, draft: body.draft, stepsCompleted: body.stepsCompleted });
      return json(res, 200, { ok: true });
    }

    // 学生端：自动保存步骤作答草稿（不改提交状态；步骤完成度随作答实时同步两端统计）
    if (req.method === "POST" && url.pathname === "/api/student/bidding/save-draft") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可保存" });
      const body = await readBody(req);
      const taskId = String(body.taskId || "");
      if (!taskId) return json(res, 400, { message: "缺少任务ID" });
      // 与 upload/submit 一致：仅允许保存本班已发布（全班或定向到本人）任务的草稿
      const [draftAssignRows] = await pool.execute(
        `SELECT 1 FROM bidding_task_assignments WHERE class_name = ? AND task_id = ? AND status = 'open' AND (user_id = 0 OR user_id = ?) LIMIT 1`,
        [user.class_name || "", taskId, user.id]
      );
      if (!draftAssignRows.length) return json(res, 404, { message: "任务不存在或尚未发布" });
      await saveBiddingDraft(pool, { userId: user.id, className: user.class_name, taskId, draft: body.draft, stepsCompleted: body.stepsCompleted });
      return json(res, 200, { ok: true });
    }

    // 教师端：招投标实训任务发布管理（按班级发布/撤销，与资源推送同构）
    if (req.method === "GET" && url.pathname === "/api/teacher/bidding/tasks") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const className = requireTeacherClass(user, url.searchParams.get("class") || "");
      return json(res, 200, { tasks: await listTeacherBiddingTasks(pool, className), className });
    }
    // 教师端：单个招投标任务完整内容（含 teacherOnly 教师专用板块，供内容中心按工单查看/备课）
    if (req.method === "GET" && url.pathname.startsWith("/api/teacher/bidding/tasks/")) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const taskId = decodeURIComponent(url.pathname.split("/").pop() || "");
      const task = getBiddingTask(taskId);
      if (!task) return json(res, 404, { message: "任务不存在" });
      return json(res, 200, { task });
    }
    if (req.method === "POST" && url.pathname === "/api/teacher/bidding/assign") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const body = await readBody(req);
      const className = requireTeacherClass(user, body.className || url.searchParams.get("class") || "");
      const userIds = Array.isArray(body.userIds) ? body.userIds.map(Number).filter(n => Number.isFinite(n) && n > 0) : [];
      if (userIds.length > 0) {
        // 定向发布：校验所有学生都属于该班级（防跨班定向）
        const [stuRows] = await pool.execute(
          `SELECT id FROM users WHERE id = ANY(?::bigint[]) AND role = 'student' AND class_name = ?`,
          [userIds, className]
        );
        if (stuRows.length !== userIds.length) {
          return json(res, 400, { message: "所选学生中存在不属于该班级的学生，请刷新后重试" });
        }
      }
      const result = await assignBiddingTask(pool, { className, taskId: String(body.taskId || ""), teacherId: user.id, userIds });
      if (!result.ok) return json(res, 404, { message: "任务不存在" });
      return json(res, 200, { ok: true, tasks: await listTeacherBiddingTasks(pool, className) });
    }
    if (req.method === "POST" && url.pathname === "/api/teacher/bidding/revoke") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const body = await readBody(req);
      const className = requireTeacherClass(user, body.className || url.searchParams.get("class") || "");
      const userIds = Array.isArray(body.userIds) ? body.userIds.map(Number).filter(n => Number.isFinite(n) && n > 0) : [];
      await revokeBiddingTask(pool, { className, taskId: String(body.taskId || ""), userIds });
      return json(res, 200, { ok: true, tasks: await listTeacherBiddingTasks(pool, className) });
    }

    // 教师端：招投标工单学情（按工单模块查看本班学生进度/成果/辅导对话）
    if (req.method === "GET" && url.pathname === "/api/teacher/bidding/overview") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const className = requireTeacherClass(user, url.searchParams.get("class") || "");
      return json(res, 200, { overview: await listBiddingOverviewByClass(pool, className), className });
    }
    if (req.method === "GET" && url.pathname === "/api/teacher/bidding/progress") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const className = requireTeacherClass(user, url.searchParams.get("class") || "");
      const taskId = String(url.searchParams.get("taskId") || "");
      if (!getBiddingTask(taskId)) return json(res, 404, { message: "任务不存在" });
      const taskSteps = getBiddingTask(taskId).steps.length;
      const students = await listBiddingTaskProgressByClass(pool, { className, taskId });
      return json(res, 200, { taskId, stepsTotal: taskSteps, students: students.map(s => ({ ...s, stepsTotal: taskSteps })), className });
    }
    // 教师端：单任务本班完整学情统计（统计卡/步骤分布/卡点/学生明细，对齐索赔轮次复盘密度）
    if (req.method === "GET" && url.pathname === "/api/teacher/bidding/task-stats") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const className = requireTeacherClass(user, url.searchParams.get("class") || "");
      const taskId = String(url.searchParams.get("taskId") || "");
      if (!getBiddingTask(taskId)) return json(res, 404, { message: "任务不存在" });
      const stats = await getBiddingTaskStats(pool, { className, taskId });
      return json(res, 200, { stats });
    }
    if (req.method === "GET" && url.pathname === "/api/teacher/bidding/student-messages") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const taskId = String(url.searchParams.get("taskId") || "");
      const targetUserId = Number(url.searchParams.get("userId") || 0);
      if (!targetUserId) return json(res, 400, { message: "缺少学生参数" });
      // 班级归属校验：仅可查看本班（managed_classes 范围内）学生的辅导对话，防跨班越权读取
      const [targetRows] = await pool.execute("SELECT class_name FROM users WHERE id = ? AND role = 'student' LIMIT 1", [targetUserId]);
      if (!targetRows.length) return json(res, 404, { message: "学生不存在" });
      requireTeacherClass(user, targetRows[0].class_name || "");
      return json(res, 200, { userId: targetUserId, taskId, messages: await getBiddingStudentMessages(pool, { userId: targetUserId, taskId }) });
    }

    // 教师端：下载学生招投标成果附件（按 className 校验班级归属；返回签名 URL）
    if (req.method === "GET" && url.pathname === "/api/teacher/bidding/attachment-url") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const className = requireTeacherClass(user, String(url.searchParams.get("class") || url.searchParams.get("className") || ""));
      const taskId = String(url.searchParams.get("taskId") || "");
      const studentId = Number(url.searchParams.get("userId") || 0);
      if (!studentId) return json(res, 400, { message: "缺少学生参数" });
      // 防止越班读取：附件行的 class_name 必须与所声明班级一致
      const attachment = await getBiddingAttachment(pool, { userId: studentId, taskId });
      if (!attachment) return json(res, 404, { message: "该学生尚未上传成果文件" });
      const [ownRows] = await pool.execute(
        `SELECT 1 FROM bidding_task_progress WHERE user_id = ? AND task_id = ? AND class_name = ? LIMIT 1`,
        [studentId, taskId, className]
      );
      if (!ownRows.length) return json(res, 404, { message: "该学生尚未上传成果文件" });
      return json(res, 200, { url: await biddingAttachmentUrl(attachment.key), name: attachment.name, size: attachment.size });
    }

    // 教师端：学生全权管理（本班范围内，requireTeacherStudentAccess 校验归属）
    if (req.method === "GET" && url.pathname === "/api/teacher/students/list") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      return json(res, 200, await teacherStudentService.listStudents(user, url.searchParams.get("class") || ""));
    }
    if (req.method === "POST" && url.pathname === "/api/teacher/students/create") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      return json(res, 200, await teacherStudentService.createStudent(user, await readBody(req)));
    }
    if (req.method === "POST" && url.pathname === "/api/teacher/classes/create") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      return json(res, 200, await teacherStudentService.createClass(user, await readBody(req)));
    }
    // ===== 教师端总管理：账号管理子集（超管教师专用，能力对齐管理端） =====
    if (req.method === "GET" && url.pathname === "/api/teacher/admin/teachers") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      requireSuperTeacher(user);
      const people = await adminWorkspace.listPeople();
      return json(res, 200, { teachers: people.teachers, students: people.students, classDirectory: people.classDirectory, summary: people.summary });
    }
    if (req.method === "POST" && url.pathname === "/api/teacher/admin/teachers") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      requireSuperTeacher(user);
      const body = await readBody(req);
      // 批量模式：{ teachers: [{ teacherNo, name, managedClasses, initialPassword }] }
      if (Array.isArray(body?.teachers)) {
        const rows = body.teachers.map((item) => ({
          teacherNo: item?.teacherNo, name: item?.name,
          managedClasses: Array.isArray(item?.managedClasses) ? item.managedClasses : [],
          initialPassword: item?.initialPassword || "teacher123",
        }));
        const result = await adminWorkspace.importTeachers(rows);
        return json(res, 200, result);
      }
      const result = await adminWorkspace.importTeachers([{
        teacherNo: body?.teacherNo, name: body?.name,
        managedClasses: Array.isArray(body?.managedClasses) ? body.managedClasses : [],
        initialPassword: body?.initialPassword || "teacher123",
      }]);
      if (!result.insertedCount) {
        const reason = result.skipped[0]?.reason || "教师创建失败";
        throw new AdminWorkspaceError(reason.includes("已存在") ? 409 : 400, reason);
      }
      return json(res, 200, { message: `教师账号已创建（初始密码 ${result.inserted[0]?.initialPassword || "teacher123"}）` });
    }
    const teacherAdminMatch = url.pathname.match(/^\/api\/teacher\/admin\/teachers\/(\d+)\/(reset-password|classes)$/);
    if (req.method === "POST" && teacherAdminMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      requireSuperTeacher(user);
      const targetId = Number(teacherAdminMatch[1]);
      if (teacherAdminMatch[2] === "reset-password") {
        return json(res, 200, await adminWorkspace.resetTeacherPassword(targetId));
      }
      return json(res, 200, await adminWorkspace.updateTeacherClasses(targetId, await readBody(req)));
    }
    if (req.method === "GET" && url.pathname === "/api/teacher/admin/classes") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      requireSuperTeacher(user);
      return json(res, 200, await adminClassDirectory.listClasses());
    }
    if (req.method === "POST" && url.pathname === "/api/teacher/admin/classes") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      requireSuperTeacher(user);
      return json(res, 200, await adminClassDirectory.createClass(await readBody(req)));
    }
    // 超管：批量删除教师（跳过自己与 admin 主账号）
    if (req.method === "POST" && url.pathname === "/api/teacher/admin/teachers/batch-delete") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      requireSuperTeacher(user);
      const body = await readBody(req);
      return json(res, 200, await adminWorkspace.batchRemoveTeachers(body.teacherIds, user.id));
    }
    // 超管：批量删除学生（全校视野，无班级归属限制）
    if (req.method === "POST" && url.pathname === "/api/teacher/admin/students/batch-delete") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      requireSuperTeacher(user);
      const body = await readBody(req);
      return json(res, 200, await adminWorkspace.batchRemoveStudents(body.studentIds));
    }
    // 超管：批量启用/停用班级
    if (req.method === "POST" && url.pathname === "/api/teacher/admin/classes/batch-status") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      requireSuperTeacher(user);
      const body = await readBody(req);
      return json(res, 200, await adminClassDirectory.batchSetStatus(body.classIds, String(body?.status || "").trim()));
    }
    if (req.method === "POST" && url.pathname.match(/^\/api\/teacher\/admin\/classes\/\d+\/status$/)) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      requireSuperTeacher(user);
      const classId = Number(url.pathname.match(/^\/api\/teacher\/admin\/classes\/(\d+)\/status$/)?.[1]);
      const status = String((await readBody(req))?.status || "").trim();
      if (!["active", "archived"].includes(status)) return json(res, 400, { message: "状态仅支持 active / archived" });
      if (!Number.isInteger(classId) || classId <= 0) return json(res, 400, { message: "班级编号无效" });
      await pool.execute("UPDATE teaching_classes SET status=? WHERE id=?", [status, classId]);
      return json(res, 200, { message: status === "active" ? "班级已启用" : "班级已停用" });
    }
    if (req.method === "POST" && url.pathname === "/api/teacher/students/batch-approve") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const body = await readBody(req);
      return json(res, 200, await teacherStudentService.batchApprove(user, body.className || "", body.userIds));
    }
    // 教师端：批量审核（approve=批量通过 / reject=批量拒绝并强制下线）
    if (req.method === "POST" && url.pathname === "/api/teacher/students/batch-review") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const body = await readBody(req);
      return json(res, 200, await teacherStudentService.batchReview(user, body.className || "", body.userIds, body.decision));
    }
    // 教师端：单个学生注册审核（approve=通过 / reject=拒绝并强制下线）
    const studentReviewMatch = url.pathname.match(/^\/api\/teacher\/students\/(\d+)\/review$/);
    if (req.method === "POST" && studentReviewMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const body = await readBody(req);
      return json(res, 200, await teacherStudentService.reviewStudent(user, studentReviewMatch[1], body.decision));
    }
    if (req.method === "POST" && url.pathname === "/api/teacher/students/batch-update-class") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const body = await readBody(req);
      return json(res, 200, await teacherStudentService.batchUpdateClass(user, body.className || "", body.userIds, body.targetClass || ""));
    }
    // 教师端：批量移除学生（删除账号+会话+班级成员关系，历史轮次数据保留；单事务）
    if (req.method === "POST" && url.pathname === "/api/teacher/students/batch-delete") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const body = await readBody(req);
      return json(res, 200, await teacherStudentService.batchRemove(user, body.className || "", body.userIds));
    }
    const teacherStudentDetailMatch = url.pathname.match(/^\/api\/teacher\/students\/(\d+)\/detail$/);
    if (req.method === "GET" && teacherStudentDetailMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      return json(res, 200, await teacherStudentService.getStudentDetail(user, Number(teacherStudentDetailMatch[1])));
    }
    const teacherStudentResetMatch = url.pathname.match(/^\/api\/teacher\/students\/(\d+)\/reset-password$/);
    if (req.method === "POST" && teacherStudentResetMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const body = await readBody(req);
      return json(res, 200, await teacherStudentService.resetPassword(user, Number(teacherStudentResetMatch[1]), body.password));
    }
    const teacherStudentByIdMatch = url.pathname.match(/^\/api\/teacher\/students\/(\d+)$/);
    if (req.method === "PUT" && teacherStudentByIdMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      return json(res, 200, await teacherStudentService.updateStudent(user, Number(teacherStudentByIdMatch[1]), await readBody(req)));
    }
    if (req.method === "DELETE" && teacherStudentByIdMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      return json(res, 200, await teacherStudentService.removeStudent(user, Number(teacherStudentByIdMatch[1])));
    }

    if (req.method === "GET" && url.pathname === "/api/teacher/snapshot") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const targetClass = requireTeacherClass(user, url.searchParams.get("class") || "");
      return json(res, 200, await teacherWorkspace.getSnapshot(user, targetClass));
    }

    if (req.method === "GET" && url.pathname === "/api/teacher/learning-archive") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const targetClass = requireTeacherClass(user, url.searchParams.get("class") || "");
      return json(res, 200, await teacherWorkspace.getLearningArchive(user, targetClass));
    }

    if (req.method === "GET" && url.pathname === "/api/teacher/capabilities") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可查看班级能力闭环" });
      const targetClass = requireTeacherClass(user, url.searchParams.get("class") || "");
      return json(res, 200, await capabilityWorkspace.getTeacherOverview(teacherForClass(user, targetClass), targetClass));
    }

    if (req.method === "POST" && url.pathname === "/api/teacher/capabilities/interventions") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可创建能力补救任务" });
      return json(res, 410, { message: "教师补救任务流程已停用，能力缺口仅用于调整下一轮教学" });
    }

    const reviewInterventionMatch = url.pathname.match(/^\/api\/teacher\/capabilities\/interventions\/(\d+)\/review$/);
    if (req.method === "POST" && reviewInterventionMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可审核再次取证" });
      return json(res, 410, { message: "教师再次取证审核流程已停用，历史记录保持只读" });
    }

    if (req.method === "GET" && url.pathname === "/api/teacher/work-order") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可查看工单提交" });
      const teacher = teacherForClass(user, url.searchParams.get("class") || "");
      return json(res, 200, await workOrderWorkspace.getTeacherWorkOrder(teacher));
    }

    const workOrderReviewMatch = url.pathname.match(/^\/api\/teacher\/work-order\/submissions\/(\d+)\/review$/);
    if (req.method === "POST" && workOrderReviewMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可审核工单" });
      const teacher = teacherForClass(user, url.searchParams.get("class") || "");
      const [[submission]] = await pool.execute("SELECT s.student_id,slr.teaching_run_id FROM student_work_order_submissions s LEFT JOIN student_learning_runs slr ON slr.id=s.student_learning_run_id WHERE s.id=? LIMIT 1", [Number(workOrderReviewMatch[1])]);
      if (!submission) return json(res, 404, { message: "工单提交不存在" });
      if (user.selectedTeachingRunId && Number(submission.teaching_run_id) !== user.selectedTeachingRunId) return json(res, 409, { message: "成果不属于当前所选轮次" });
      await requireTeacherStudentAccess(pool, user, submission.student_id);
      return json(res, 200, await workOrderWorkspace.reviewSubmission(teacher, Number(workOrderReviewMatch[1]), await readBody(req)));
    }

    const workOrderReturnMatch = url.pathname.match(/^\/api\/teacher\/work-order\/submissions\/(\d+)\/return$/);
    if (req.method === "POST" && workOrderReturnMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可退回学生成果" });
      const teacher = teacherForClass(user, url.searchParams.get("class") || "");
      const [[submission]] = await pool.execute("SELECT s.student_id,s.lock_version,slr.teaching_run_id FROM student_work_order_submissions s LEFT JOIN student_learning_runs slr ON slr.id=s.student_learning_run_id WHERE s.id=? LIMIT 1", [Number(workOrderReturnMatch[1])]);
      if (!submission) return json(res, 404, { message: "工单提交不存在" });
      if (user.selectedTeachingRunId && Number(submission.teaching_run_id) !== user.selectedTeachingRunId) return json(res, 409, { message: "成果不属于当前所选轮次" });
      await requireTeacherStudentAccess(pool, user, submission.student_id);
      return json(res, 200, await workOrderWorkspace.returnSubmissionForRevision(teacher, Number(workOrderReturnMatch[1]), await readBody(req)));
    }

    const workOrderAiReviewMatch = url.pathname.match(/^\/api\/teacher\/work-order\/submissions\/(\d+)\/ai-review$/);
    if (req.method === "POST" && workOrderAiReviewMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可使用 AI 辅助批改" });
      const teacher = teacherForClass(user, url.searchParams.get("class") || "");
      const [[submission]] = await pool.execute("SELECT s.student_id,slr.teaching_run_id FROM student_work_order_submissions s LEFT JOIN student_learning_runs slr ON slr.id=s.student_learning_run_id WHERE s.id=? LIMIT 1", [Number(workOrderAiReviewMatch[1])]);
      if (!submission) return json(res, 404, { message: "工单提交不存在" });
      if (user.selectedTeachingRunId && Number(submission.teaching_run_id) !== user.selectedTeachingRunId) return json(res, 409, { message: "成果不属于当前所选轮次" });
      await requireTeacherStudentAccess(pool, user, submission.student_id);
      return json(res, 200, await workOrderWorkspace.suggestReview(teacher, Number(workOrderAiReviewMatch[1])));
    }

    if (req.method === "GET" && url.pathname === "/api/teacher/cases") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可管理业务案例" });
      return json(res, 200, await caseWorkspace.listCases(user));
    }

    if (req.method === "GET" && url.pathname === "/api/teacher/questions") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可管理诊断题库" });
      return json(res, 200, await diagnosticWorkspace.listQuestions(user));
    }

    if (req.method === "POST" && url.pathname === "/api/teacher/questions/manual") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可创建诊断题目" });
      return json(res, 201, await diagnosticWorkspace.createManualQuestion(user, await readBody(req)));
    }

    if (req.method === "POST" && url.pathname === "/api/teacher/questions/generate") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可生成诊断题目" });
      return json(res, 201, await diagnosticWorkspace.generateQuestions(user, await readBody(req)));
    }

    const approveQuestionMatch = url.pathname.match(/^\/api\/teacher\/questions\/(\d+)\/approve$/);
    if (req.method === "POST" && approveQuestionMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可审核诊断题目" });
      return json(res, 200, await diagnosticWorkspace.approveQuestion(user, Number(approveQuestionMatch[1])));
    }

    if (req.method === "POST" && url.pathname === "/api/teacher/diagnostics/publish") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可发布诊断卷" });
      return json(res, 201, await diagnosticWorkspace.publishPaper(user, await readBody(req)));
    }

    if (req.method === "POST" && url.pathname === "/api/teacher/postclass/publish") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可发布课后练习" });
      return json(res, 201, await diagnosticWorkspace.publishPostclassPaper(user, await readBody(req)));
    }

    if (req.method === "GET" && url.pathname === "/api/teacher/diagnostics/responses") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可查看诊断作答明细" });
      return json(res, 200, await diagnosticWorkspace.listResponses(teacherForClass(user), Number(url.searchParams.get("paperId") || 0)));
    }

    if (req.method === "POST" && url.pathname === "/api/teacher/cases/manual") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可创建业务案例" });
      return json(res, 201, await caseWorkspace.createManualCase(user, await readBody(req)));
    }

    if (req.method === "POST" && url.pathname === "/api/teacher/cases/generate") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可生成业务案例" });
      return json(res, 201, await caseWorkspace.generateHotCase(user, await readBody(req)));
    }

    const reviewCaseMatch = url.pathname.match(/^\/api\/teacher\/cases\/(\d+)\/review$/);
    if (req.method === "POST" && reviewCaseMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可审核业务案例" });
      const { decision = "", comment = "" } = await readBody(req);
      return json(res, 200, await caseWorkspace.reviewCase(user, Number(reviewCaseMatch[1]), String(decision), String(comment)));
    }

    const publishCaseMatch = url.pathname.match(/^\/api\/teacher\/cases\/(\d+)\/publish$/);
    if (req.method === "POST" && publishCaseMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可发布业务案例" });
      return json(res, 200, await caseWorkspace.publishCase(user, Number(publishCaseMatch[1])));
    }

    const updateCaseMatch = url.pathname.match(/^\/api\/teacher\/cases\/(\d+)$/);
    if (req.method === "PUT" && updateCaseMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可编辑业务案例" });
      return json(res, 200, await caseWorkspace.updateCase(user, Number(updateCaseMatch[1]), await readBody(req)));
    }

    if (req.method === "POST" && url.pathname === "/api/student/challenge/accept") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "student") return json(res, 403, { message: "仅学生可接受挑战" });
      return json(res, 200, await workOrderWorkspace.acceptChallenge(user, await readBody(req)));
    }

    if (req.method === "GET" && url.pathname === "/api/teacher/teaching-runs") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可管理教学实例" });
      const targetClass = requireTeacherClass(user, url.searchParams.get("class") || "");
      return json(res, 200, await teachingRunWorkspace.getTeacherRunWorkspace(user, { className: targetClass }));
    }

    if (req.method === "POST" && url.pathname === "/api/teacher/teaching-runs") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可创建教学实例" });
      return json(res, 201, await teachingRunWorkspace.createTeachingRun(user, await readBody(req), req.headers["idempotency-key"]));
    }

    const teachingRunBriefingMatch = url.pathname.match(/^\/api\/teacher\/teaching-runs\/(\d+)\/briefing$/);
    if (teachingRunBriefingMatch && ["GET", "POST"].includes(req.method)) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可管理任务语音" });
      const teachingRunId = Number(teachingRunBriefingMatch[1]);
      await requireTeacherTeachingRunAccess(pool, user, teachingRunId);
      if (req.method === "GET") return json(res, 200, await briefingWorkspace.getTeacherBriefing(user, teachingRunId));
      return json(res, 200, await briefingWorkspace.updateTeacherBriefing(user, teachingRunId, await readBody(req)));
    }

    const generateTeachingRunBriefingMatch = url.pathname.match(/^\/api\/teacher\/teaching-runs\/(\d+)\/briefing\/generate$/);
    if (req.method === "POST" && generateTeachingRunBriefingMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可生成任务语音" });
      const teachingRunId = Number(generateTeachingRunBriefingMatch[1]);
      await requireTeacherTeachingRunAccess(pool, user, teachingRunId);
      return json(res, 200, await briefingWorkspace.generateTeacherBriefing(user, teachingRunId));
    }

    const approveTeachingRunBriefingMatch = url.pathname.match(/^\/api\/teacher\/teaching-runs\/(\d+)\/briefing\/approve$/);
    if (req.method === "POST" && approveTeachingRunBriefingMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可确认任务语音" });
      const teachingRunId = Number(approveTeachingRunBriefingMatch[1]);
      await requireTeacherTeachingRunAccess(pool, user, teachingRunId);
      return json(res, 200, await briefingWorkspace.approveTeacherBriefing(user, teachingRunId));
    }

    const approveTextTeachingRunBriefingMatch = url.pathname.match(/^\/api\/teacher\/teaching-runs\/(\d+)\/briefing\/approve-text$/);
    if (req.method === "POST" && approveTextTeachingRunBriefingMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可确认任务预告" });
      const teachingRunId = Number(approveTextTeachingRunBriefingMatch[1]);
      await requireTeacherTeachingRunAccess(pool, user, teachingRunId);
      return json(res, 200, await briefingWorkspace.approveTextBriefing(user, teachingRunId));
    }

    const teachingRunActionMatch = url.pathname.match(/^\/api\/teacher\/teaching-runs\/(\d+)\/actions\/([a-z_]+)$/);
    if (req.method === "POST" && teachingRunActionMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可推进教学实例" });
      const teachingRunId = Number(teachingRunActionMatch[1]);
      await requireTeacherTeachingRunAccess(pool, user, teachingRunId);
      return json(res, 200, await teachingRunWorkspace.transitionTeachingRun(
        user, teachingRunId, teachingRunActionMatch[2], await readBody(req), req.headers["idempotency-key"],
      ));
    }

    const switchTeachingRunCaseMatch = url.pathname.match(/^\/api\/teacher\/teaching-runs\/(\d+)\/switch-case$/);
    if (req.method === "POST" && switchTeachingRunCaseMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可切换教学实例案例" });
      const { caseId } = await readBody(req);
      const teachingRunId = Number(switchTeachingRunCaseMatch[1]);
      await requireTeacherTeachingRunAccess(pool, user, teachingRunId);
      return json(res, 200, await teachingRunWorkspace.switchPrimaryCase(
        user,
        teachingRunId,
        Number(caseId),
        req.headers["idempotency-key"],
      ));
    }

    const recommendCaseMatch = url.pathname.match(/^\/api\/teacher\/cases\/(\d+)\/recommend$/);
    if (req.method === "POST" && recommendCaseMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可推荐业务案例" });
      return json(res, 200, await caseWorkspace.recommendCase(user, Number(recommendCaseMatch[1]), await readBody(req)));
    }

    const alertMatch = url.pathname.match(/^\/api\/teacher\/alerts\/(\d+)\/handle$/);
    if (req.method === "POST" && alertMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const { action = "", teachingRunId = null } = await readBody(req);
      await requireTeacherTeachingRunAccess(pool, user, Number(teachingRunId));
      return json(res, 200, await teacherWorkspace.handleAlert(user, Number(alertMatch[1]), String(action), Number(teachingRunId)));
    }

    const teacherWrongQuestionMatch = url.pathname.match(/^\/api\/teacher\/wrong-questions\/(\d+)\/resolve$/);
    if (req.method === "POST" && teacherWrongQuestionMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      return json(res, 410, { message: "教师错题接管已停用，学生可在课后提升中自行查看错题与解析" });
    }

    const resourceMatch = url.pathname.match(/^\/api\/teacher\/resources\/(\d+)\/push$/);
    if (req.method === "POST" && resourceMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const className = requireTeacherClass(user, url.searchParams.get("class") || "");
      return json(res, 200, await teacherWorkspace.pushResource(teacherForClass(user, className), Number(resourceMatch[1]), className, await readBody(req)));
    }

    const resourceByIdMatch = url.pathname.match(/^\/api\/teacher\/resources\/(\d+)$/);
    if (resourceByIdMatch && (req.method === "PUT" || req.method === "DELETE")) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      if (req.method === "PUT") {
        const body = await readBody(req);
        return json(res, 200, await teacherWorkspace.updateResourcePackage(user, Number(resourceByIdMatch[1]), body));
      }
      return json(res, 200, await teacherWorkspace.deleteResourcePackage(user, Number(resourceByIdMatch[1])));
    }

    if (req.method === "POST" && url.pathname === "/api/teacher/resources") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const body = await readBody(req);
      return json(res, 200, await teacherWorkspace.createResourcePackage(user, body));
    }

    if ((req.method === "GET" || req.method === "POST") && url.pathname === "/api/teacher/resource-rules") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const className = requireTeacherClass(user, url.searchParams.get("class") || "");
      const teacher = teacherForClass(user, className);
      if (req.method === "GET") return json(res, 200, await teacherWorkspace.getResourceRules(teacher, className));
      return json(res, 200, await teacherWorkspace.saveResourceRules(teacher, className, await readBody(req)));
    }

    if (req.method === "GET" && url.pathname === "/api/teacher/recommendations") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const className = requireTeacherClass(user, url.searchParams.get("class") || "");
      return json(res, 200, await recommendationService.listPending(teacherForClass(user, className), className));
    }

    const recConfirmMatch = url.pathname.match(/^\/api\/teacher\/recommendations\/(\d+)\/confirm$/);
    if (req.method === "POST" && recConfirmMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const body = await readBody(req);
      return json(res, 200, await recommendationService.confirm(user, Number(recConfirmMatch[1]), body));
    }

    const recDismissMatch = url.pathname.match(/^\/api\/teacher\/recommendations\/(\d+)\/dismiss$/);
    if (req.method === "POST" && recDismissMatch) {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const { reason } = await readBody(req);
      return json(res, 200, await recommendationService.dismiss(user, Number(recDismissMatch[1]), reason || ""));
    }

    if (req.method === "POST" && url.pathname === "/api/teacher/recommendations/batch-confirm") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const { ids = [], ...options } = await readBody(req);
      return json(res, 200, await recommendationService.batchConfirm(user, ids, options));
    }

    if (req.method === "GET" && url.pathname === "/api/teacher/resource-effects") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const className = requireTeacherClass(user, url.searchParams.get("class") || "");
      return json(res, 200, await resourceEffectService.getDeliveryStats(teacherForClass(user, className), className));
    }

    if (req.method === "GET" && url.pathname === "/api/classes") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user?.role === "teacher") {
        return json(res, 200, { classes: teacherManagedClasses(user) });
      }
      return json(res, 200, { classes: user.class_name ? [user.class_name] : [] });
    }

    if (req.method === "GET" && url.pathname === "/api/teacher/students/by-class") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const className = requireTeacherClass(user, url.searchParams.get("class") || "");
      const classId = await requireTeacherClassId(pool, user, className);
      const [students] = await pool.execute(
        "SELECT u.id,u.username,u.real_name,u.role,u.student_no,u.class_name,u.avatar_color FROM users u JOIN class_memberships cm ON cm.user_id=u.id AND cm.member_role='student' AND cm.left_at IS NULL WHERE u.role='student' AND cm.class_id=? ORDER BY u.student_no",
        [classId],
      );
      return json(res, 200, { students: students.map(publicUser) });
    }

    if (req.method === "POST" && url.pathname === "/api/teacher/students/import") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const { students = [] } = await readBody(req);
      return json(res, 200, await studentImportService.importStudents(user, students));
    }
    if (req.method === "POST" && url.pathname === "/api/auth/update-profile") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      const profileBody = await readBody(req);
      const { oldPassword = "", newPassword = "" } = profileBody;
      if (user.role === "student" && (Object.hasOwn(profileBody, "className") || Object.hasOwn(profileBody, "managedClasses"))) {
        return json(res, 403, { message: "学生的姓名、学号和班级由学校统一管理，不支持自行修改" });
      }
      if (user.role === "teacher" && Object.hasOwn(profileBody, "managedClasses")) {
        return json(res, 403, { message: "教师负责班级由管理员统一设置" });
      }
      if (newPassword) {
        const actual = Buffer.from(hashPassword(String(oldPassword), user.password_salt), "hex");
        const expected = Buffer.from(user.password_hash, "hex");
        if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
          return json(res, 400, { message: "原密码不正确" });
        }
        if (newPassword.length < 6) return json(res, 400, { message: "新密码至少 6 位" });
        const salt = crypto.randomBytes(16).toString("hex");
        const hash = hashPassword(String(newPassword), salt);
        await pool.execute("UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?", [hash, salt, user.id]);
        // 改密后使其他会话全部失效（保留当前会话，避免本端被强制退出）；旧密码泄露的会话随之失效
        const authHeader = req.headers.authorization || "";
        const currentTokenHash = authHeader.startsWith("Bearer ")
          ? crypto.createHash("sha256").update(authHeader.slice(7)).digest("hex")
          : "";
        await pool.execute("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?", [user.id, currentTokenHash]);
      }
      const [updated] = await pool.execute("SELECT * FROM users WHERE id = ? LIMIT 1", [user.id]);
      return json(res, 200, { user: publicUser(updated[0]) });
    }

    return json(res, 404, { message: "接口不存在" });
  } catch (error) {
    console.error(error);
    if (error instanceof TeacherWorkspaceError) return json(res, error.status, { message: error.message });
    if (error instanceof TutorServiceError) return json(res, error.status, { message: error.message });
    if (error instanceof CaseWorkspaceError) return json(res, error.status, { message: error.message });
    if (error instanceof CaseGenerationError) return json(res, error.status, { message: error.message });
    if (error instanceof QuestionGenerationError) return json(res, error.status, { message: error.message });
    if (error instanceof DiagnosticWorkspaceError) return json(res, error.status, { message: error.message });
    if (error instanceof ResourceWorkspaceError) return json(res, error.status, { message: error.message });
    if (error instanceof TutorWorkspaceError) return json(res, error.status, { message: error.message });
    if (error instanceof WorkOrderWorkspaceError) return json(res, error.status, { message: error.message });
    if (error instanceof CapabilityWorkspaceError) return json(res, error.status, { message: error.message });
    if (error instanceof WrongQuestionWorkspaceError) return json(res, error.status, { message: error.message });
    if (error instanceof StudentEnrollmentError) return json(res, error.status, { message: error.message });
    if (error instanceof StudentImportError) return json(res, error.status, { message: error.message });
    if (error instanceof AdminWorkspaceError) return json(res, error.status, { message: error.message });
    if (error instanceof TeachingRunWorkspaceError) return json(res, error.status, { message: error.message, ...(error.details || {}) });
    if (error instanceof BriefingWorkspaceError) return json(res, error.status, { message: error.message });
    if (error instanceof AIGradingError) return json(res, error.status, { message: error.message });
    if (error instanceof TeacherClassScopeError) return json(res, error.status, { message: error.message });
    if (error instanceof TeacherStudentError) return json(res, error.status, { message: error.message });
    if (error instanceof BiddingTutorError) return json(res, error.status, { message: error.message });
    return json(res, 500, { message: "服务暂时不可用，请稍后重试" });
  }
});

// --- Next.js custom server (single process, no child process) ---
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let nextHandler = null;

async function prepareNext() {
  const next = (await import("next")).default;
  const nextApp = next({ dev: developmentMode, hostname: "0.0.0.0", port: config.apiPort, dir: projectRoot });
  await nextApp.prepare();
  nextHandler = nextApp.getRequestHandler();
  // dev 模式 HMR 依赖 WebSocket 升级，custom server 必须显式转发
  const upgradeHandler = nextApp.getUpgradeHandler?.();
  if (upgradeHandler) {
    server.on("upgrade", (req, socket, head) => upgradeHandler(req, socket, head));
  }
  console.log(`[Web] Next.js prepared (${developmentMode ? "development" : "production"} custom server mode)`);
}

await prepareNext();

server.listen(config.apiPort, "0.0.0.0", () => {
  console.log(`智多星伴学服务已启动：http://0.0.0.0:${config.apiPort}`);
});
