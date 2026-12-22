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
import { databaseStartupPolicy } from "./runtime-policy.mjs";
import { createStudentImportService, StudentImportError } from "./student-import-service.mjs";
import { createAdminWorkspace, AdminWorkspaceError } from "./admin-workspace.mjs";
import { createAdminAuth } from "./admin-auth.mjs";
import { createBriefingWorkspace, BriefingWorkspaceError } from "./briefing-workspace.mjs";
import { createAIGradingService, AIGradingError } from "./ai-grading-service.mjs";
import { TeacherClassScopeError, requireTeacherClassId, requireTeacherWriteContext, resolveTeacherReadContext, teacherManagedClasses, requireTeacherClass, teacherForClass, requireTeacherStudentAccess, requireTeacherTeachingRunAccess } from "./teacher-class-scope.mjs";

const developmentMode = process.argv.includes("--dev");

const config = {
  apiPort: Number(process.env.PORT || process.env.API_PORT || 5000),
  origin: process.env.APP_ORIGIN || "http://localhost:3000",
  sessionHours: Number(process.env.SESSION_TTL_HOURS || 12),
  demoMode: process.env.DEMO_MODE === "true",
  seedDemoData: process.env.SEED_DEMO_DATA === "true",
  databasePolicy: databaseStartupPolicy(),
  adminUsername: process.env.ADMIN_USERNAME || "admin",
  adminPassword: process.env.ADMIN_PASSWORD || "",
  adminSessionHours: Number(process.env.ADMIN_SESSION_TTL_HOURS || 8),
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

function publicUser(row) {
  return {
    id: Number(row.id),
    username: row.username,
    realName: row.real_name,
    role: row.role,
    studentNo: row.student_no,
    className: row.class_name,
    avatarColor: row.avatar_color,
    managedClasses: Array.isArray(row.managed_classes) ? row.managed_classes : [],
  };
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

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (req.method === "OPTIONS") return json(res, 204, {});

    // Non-API routes: handle with Next.js custom server
    if (!url.pathname.startsWith("/api")) {
      if ((url.pathname === "/admin" || url.pathname.startsWith("/admin/")) && !isLocalAdminRequest(req)) {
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
      if (!isLocalAdminRequest(req)) return json(res, 403, { message: "管理员接口仅允许从服务器本机访问" });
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
      const { username = "", password = "", role = "" } = await readBody(req);
      if (!username || !password || !["student", "teacher"].includes(role)) {
        return json(res, 400, { message: "请完整填写账号、密码并选择身份" });
      }
      const [rows] = await pool.execute("SELECT * FROM users WHERE username = ? AND role = ? LIMIT 1", [String(username).trim(), role]);
      if (!rows.length) return json(res, 401, { message: "账号、密码或身份不匹配" });
      const user = rows[0];
      const actual = Buffer.from(hashPassword(String(password), user.password_salt), "hex");
      const expected = Buffer.from(user.password_hash, "hex");
      if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
        return json(res, 401, { message: "账号、密码或身份不匹配" });
      }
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
      let result = await diagnosticWorkspace.getStudentPostclassExercise(user);
      if (result.exercise?.completed && !result.exercise.support && Number(result.exercise.score || 0) < 80) {
        const details = result.exercise.questions.map(question => ({
          questionId: question.id,
          correct: Boolean(question.correct),
          knowledgePoint: question.knowledgePoint,
        }));
        try {
          await recommendationService.generateFromPostclass(user.id, { id: result.exercise.id, score: result.exercise.score, details });
          result = await diagnosticWorkspace.getStudentPostclassExercise(user);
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
      return json(res, 200, await tutorWorkspace.sendMessage(user, await readBody(req)));
    }

    if (req.method === "GET" && url.pathname === "/api/teacher/snapshot") {
      const user = await currentUser(req);
      if (!user) return json(res, 401, { message: "请先登录" });
      if (user.role !== "teacher") return json(res, 403, { message: "仅教师可访问" });
      const targetClass = requireTeacherClass(user, url.searchParams.get("class") || "");
      return json(res, 200, await teacherWorkspace.getSnapshot(user, targetClass));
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
      return json(res, 403, { message: "学生账号与入班由管理员统一维护" });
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
