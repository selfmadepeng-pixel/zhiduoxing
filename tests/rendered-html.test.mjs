import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readAppSource } from "./helpers/app-source.mjs";
const schemaMigration = await readFile(new URL("../db/migrations/001_initial_schema.mjs", import.meta.url), "utf8");

test("server renders the Zhiduo Companion application shell", async () => {
  const [layout, page, server] = await Promise.all([
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readAppSource(),
    readFile(new URL("../server/index.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(layout, /智多星伴学｜AI 学习助教系统/);
  assert.match(page, /className="auth-loading"/);
  assert.match(page, /正在连接伴学空间/);
  assert.match(server, /nextApp\.prepare\(\)/);
  assert.match(server, /createServer/);
});

test("direct student, teacher, and login routes render on refresh", async () => {
  const [page, segments] = await Promise.all([
    readAppSource(),
    readFile(new URL("../app/[...segments]/page.tsx", import.meta.url), "utf8"),
  ]);
  for (const pathname of ["/login", "/student/tutor", "/student/profile", "/teacher/classroom", "/teacher/capabilities", "/teacher/cases", "/teacher/alerts"]) {
    assert.match(page, new RegExp(pathname.replaceAll("/", "\\/")), pathname);
  }
  assert.match(segments, /export \{ default \} from "\.\.\/page"/);
});

test("login stays role-aware without the removed cover mascot", async () => {
  const [page, styles] = await Promise.all([
    readAppSource(),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);

  assert.match(page, /\/api\/auth\/login/);
  assert.match(page, /进入\$\{role === "student" \? "学生" : "教师"\}工作台/);
  assert.doesNotMatch(page, /login-mascot|mentor-sprite|calculateGazeOffset|activeField/);
  assert.doesNotMatch(styles, /\.login-mascot|\.mascot-portrait|\.mascot-gaze/);
});

test("user-facing AI labels do not expose the cloud provider", async () => {
  const [page, tutor, caseGenerator] = await Promise.all([
    readAppSource(),
    readFile(new URL("../server/ai-tutor.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/ai-case-generator.mjs", import.meta.url), "utf8"),
  ]);

  assert.doesNotMatch(page, /阿里云|通义|百炼|DashScope/);
  assert.doesNotMatch(tutor, /阿里云|通义|百炼|DashScope/);
  assert.doesNotMatch(caseGenerator, /阿里云|通义|百炼|DashScope/);
  assert.match(page, /当前案例学习助手 · 按需使用/);
  assert.match(page, /系统将联网检索公开热点并进行教学化改编/);
});

test("application workflows are wired across frontend, API, providers, and persistence", async () => {
  const [page, api, workspace, tutor, aiClient, caseGenerator] = await Promise.all([
    readAppSource(),
    readFile(new URL("../server/index.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/teacher-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/ai-tutor.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/ai-client.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/ai-case-generator.mjs", import.meta.url), "utf8"),
  ]);

  assert.match(page, /\/api\/teacher\/snapshot/);
  assert.match(page, /\/api\/teacher\/alerts\/\$\{alertId\}\/handle/);
  assert.doesNotMatch(page, /\/api\/teacher\/students\/\$\{studentId\}\/level/);
  assert.match(page, /\/api\/teacher\/resources\/\$\{packageId\}\/push/);
  assert.match(page, /\/api\/student\/tutor\/chat/);
  assert.match(page, /\/api\/teacher\/cases\/generate/);
  assert.match(page, /\/api\/student\/challenge\/accept/);
  assert.doesNotMatch(page, /\/api\/student\/badges\/risk-scout\/claim/);
  assert.match(page, /"\/student\/tutor"/);
  assert.match(page, /"\/teacher\/classroom"/);
  assert.match(page, /window\.history\[mode === "push" \? "pushState" : "replaceState"\]/);
  assert.match(page, /addEventListener\("popstate"/);

  assert.match(api, /teacherWorkspace\.getSnapshot/);
  assert.match(api, /teacherWorkspace\.handleAlert/);
  assert.doesNotMatch(api, /teacherWorkspace\.changeLevel/);
  assert.match(api, /teacherWorkspace\.pushResource/);
  assert.match(api, /tutorWorkspace\.sendMessage/);
  assert.match(api, /caseWorkspace\.generateHotCase/);
  assert.match(api, /caseWorkspace\.publishCase/);

  assert.match(schemaMigration, /CREATE TABLE IF NOT EXISTS learning_alerts/);
  assert.match(schemaMigration, /CREATE TABLE IF NOT EXISTS resource_deliveries/);
  assert.match(schemaMigration, /CREATE TABLE IF NOT EXISTS teacher_audit_logs/);
  assert.match(workspace, /beginTransaction\(\)/);
  assert.match(aiClient, /\/v3\/chat/);
  assert.match(aiClient, /\/chat\/completions/);
  assert.match(aiClient, /COZE_API_TOKEN/);
  assert.match(aiClient, /AI_API_KEY/);
  assert.match(tutor, /苏格拉底式伴学/);
  assert.match(schemaMigration, /'draft','pending_review','approved','published','rejected'/);
  assert.match(schemaMigration, /CREATE TABLE IF NOT EXISTS case_assignments/);
  assert.match(schemaMigration, /CREATE TABLE IF NOT EXISTS student_badges/);
  assert.match(caseGenerator, /enableSearch: true/);
  assert.match(caseGenerator, /responseFormat: \{ type: "json_object" \}/);
});

test("workspace progress remains data-backed without old demo constants", async () => {
  const page = await readAppSource();
  assert.doesNotMatch(page, /<strong>3 \/ 5<\/strong>/);
  assert.doesNotMatch(page, /style=\{\{ width: "68%" \}\}/);
  assert.match(page, /\/api\/student\/session-context/);
  assert.match(page, /\/api\/teacher\/snapshot/);
  assert.doesNotMatch(await readFile(new URL("../app/page.tsx", import.meta.url), "utf8"), /sidebarProgress/);
  assert.match(page, /qisi:progress-updated/);
});

test("teacher and student shell uses top navigation without a permanent sidebar", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /<PrimaryNavigation/);
  assert.match(page, /<TeacherContextBar/);
  assert.doesNotMatch(page, /className="sidebar"|className="closure-spine"/);
});

test("AI tutor restores a run-isolated conversation, topics, and usage count without scoring", async () => {
  const [page, api, tutor, tutorWorkspace, topicMigration] = await Promise.all([
    readAppSource(),
    readFile(new URL("../server/index.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/ai-tutor.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/tutor-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../db/migrations/013_tutor_question_topics.mjs", import.meta.url), "utf8"),
  ]);

  assert.match(page, /\/api\/student\/tutor\/session/);
  assert.match(page, /turnCount/);
  assert.match(page, /背景介绍/);
  assert.doesNotMatch(page, /已关联最近 6 轮/);
  assert.match(api, /tutorWorkspace\.getSession/);
  assert.match(api, /tutorWorkspace\.sendMessage/);
  assert.match(schemaMigration, /CREATE TABLE IF NOT EXISTS tutor_conversations/);
  assert.match(schemaMigration, /CREATE TABLE IF NOT EXISTS tutor_conversation_messages/);
  assert.match(tutorWorkspace, /COUNT\(CASE WHEN m\.role='user' THEN 1 END\)/);
  assert.match(tutor, /buildSystemPrompt\(context\)/);
  assert.match(tutor, /context\.background/);
  assert.match(tutor, /context\.currentStage/);
  assert.match(tutor, /context\.draft/);
  assert.doesNotMatch(tutor, /evaluateThinkingQuality/);
  assert.match(tutorWorkspace, /student_learning_run_id=\?/);
  assert.match(tutorWorkspace, /topic_label/);
  assert.match(topicMigration, /ADD COLUMN IF NOT EXISTS topic_label/);
  assert.doesNotMatch(page, /scoreFeedback|思维质量/);
});

test("resource packages require knowledge learning and backend-scored practice", async () => {
  const [page, api, resourceWorkspace] = await Promise.all([
    readAppSource(),
    readFile(new URL("../server/index.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/resource-workspace.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(page, /function ResourceLearningDialog/);
  assert.match(page, /\/knowledge\/\$\{encodeURIComponent\(point\.id\)\}/);
  assert.match(page, /\/practice/);
  assert.match(page, /进入学习/);
  assert.doesNotMatch(page, />完成资源包<\/button>/);
  assert.match(api, /resourceWorkspace\.recordKnowledge/);
  assert.match(api, /resourceWorkspace\.submitPractice/);
  assert.match(schemaMigration, /CREATE TABLE IF NOT EXISTS resource_learning_progress/);
  assert.match(resourceWorkspace, /score>=60/);
  assert.match(resourceWorkspace, /请先完成全部知识点学习/);
});

test("work order 5.2.2 is persisted, calculated, submitted, and teacher-reviewed", async () => {
  const [page, api, workOrder] = await Promise.all([
    readAppSource(),
    readFile(new URL("../server/index.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/work-order-workspace.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(page, /四关任务航线/);
  assert.match(page, /\/api\/student\/work-order\/save/);
  assert.match(page, /\/api\/student\/work-order\/submit/);
  assert.match(page, /\/api\/teacher\/work-order\/submissions\/\$\{selectedId\}\/review/);
  assert.match(api, /workOrderWorkspace\.saveStudentWork/);
  assert.match(api, /workOrderWorkspace\.reviewSubmission/);
  assert.match(schemaMigration, /CREATE TABLE IF NOT EXISTS student_work_order_submissions/);
  assert.match(schemaMigration, /CREATE TABLE IF NOT EXISTS work_order_reviews/);
  assert.match(workOrder, /timeClaimDays/);
  assert.match(workOrder, /国外复杂项目合同索赔/);
  assert.match(workOrder, /costClaimAmount/);
  assert.match(workOrder, /20 × 100 ×（1 \+ 35%）= 2700/);
  assert.match(workOrder, /5 \+ 3 \+ 1 = 9/);
});

test("completed resource packages never render a null score", async () => {
  const [page, statusModule] = await Promise.all([
    readAppSource(),
    import(new URL("../app/resource-status.mjs", import.meta.url)),
  ]);
  assert.equal(statusModule.formatCompletedResourceStatus("completed", null), "✓ 已完成 · 成绩待同步");
  assert.equal(statusModule.formatCompletedResourceStatus("completed", 86), "✓ 已完成 · 86分");
  assert.match(page, /formatCompletedResourceStatus\((?:item|priority)\.status,\s*(?:item|priority)\.score\)/);
  assert.doesNotMatch(page, /`✓ 已完成 · \$\{item\.score\}分`/);
  assert.match(schemaMigration, /rd\.status='completed'[\s\S]*NOT EXISTS[\s\S]*lp\.score>=60/);
});

test("capability goals are calculated from persisted evidence while the teacher view stays read-only", async () => {
  const [page, capabilityView, api, capabilityWorkspace, capabilityScoreService, workOrder] = await Promise.all([
    readAppSource(),
    readFile(new URL("../app/teacher-views/capability-center.tsx", import.meta.url), "utf8"),
    readFile(new URL("../server/index.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/capability-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/capability-score-service.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/work-order-workspace.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(page, /"\/teacher\/capabilities"/);
  assert.match(page, /\/api\/student\/capabilities/);
  assert.match(capabilityView, /CAPABILITY EVIDENCE · 能力分析/);
  assert.match(capabilityView, /不创建补救任务，也不要求教师再次审核/);
  assert.doesNotMatch(capabilityView, /\/api\/teacher\/capabilities\/interventions/);
  assert.doesNotMatch(capabilityView, /提交再次取证|审核再次取证|能力闭环驾驶舱/);
  assert.match(api, /capabilityWorkspace\.getStudentProfile/);
  assert.match(api, /capabilityWorkspace\.getTeacherOverview/);
  assert.match(api, /补救再次取证流程已停用/);
  assert.match(api, /教师再次取证审核流程已停用/);
  assert.match(schemaMigration, /CREATE TABLE IF NOT EXISTS capability_nodes/);
  assert.match(schemaMigration, /CREATE TABLE IF NOT EXISTS capability_interventions/);
  assert.match(schemaMigration, /CREATE TABLE IF NOT EXISTS capability_intervention_submissions/);
  assert.match(capabilityScoreService, /recalculateWithIntervention/);
  assert.match(capabilityWorkspace, /ensureStudentCapabilityScores/);
  assert.match(capabilityWorkspace, /CLM-NEGOTIATE/);
  assert.match(capabilityWorkspace, /evidenceRule/);
  assert.match(workOrder, /学习成果 28 \+ 成果汇报 12 \+ 优化改进 10/);
});

test("phase navigation keeps teacher recommendations visible without letting students replace the current run", async () => {
  const [page, api, caseWorkspace] = await Promise.all([
    readAppSource(),
    readFile(new URL("../server/index.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/case-workspace.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(page, /studentNavGroups/);
  assert.match(page, /teacherNavGroups/);
  assert.match(page, /space-navigation/);
  assert.match(page, /当前主案例由教师发布的教学实例锁定/);
  assert.doesNotMatch(page, /\/api\/student\/cases\/\$\{id\}\/select/);
  assert.match(api, /caseWorkspace\.listStudentCases/);
  assert.doesNotMatch(api, /caseWorkspace\.selectStudentCase/);
  assert.match(api, /caseWorkspace\.recommendCase/);
  assert.doesNotMatch(caseWorkspace, /async function selectStudentCase/);
  assert.match(schemaMigration, /CREATE TABLE IF NOT EXISTS case_recommendations/);
});

test("wrong-question evidence remains available to analytics while student post-class uses teacher-published practice", async () => {
  const [postclassPage, api, wrongWorkspace, diagnosis, resources] = await Promise.all([
    readFile(new URL("../app/student-views/wrong-book.tsx", import.meta.url), "utf8"),
    readFile(new URL("../server/index.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/wrong-question-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/diagnostic-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/resource-workspace.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(postclassPage, /\/api\/student\/postclass-exercise/);
  assert.match(postclassPage, /postclass-immersive-workspace/);
  assert.match(postclassPage, /确认作答/);
  assert.match(postclassPage, /教师评价/);
  assert.doesNotMatch(postclassPage, /再练一次|同源重练/);
  assert.match(api, /wrongQuestionWorkspace\.getPractice/);
  assert.match(api, /wrongQuestionWorkspace\.submitPractice/);
  assert.match(schemaMigration, /CREATE TABLE IF NOT EXISTS student_wrong_questions/);
  assert.match(wrongWorkspace, /status='mastered'/);
  assert.match(diagnosis, /recordWrongQuestions/);
  assert.match(diagnosis, /submitPostclassExercise/);
  assert.match(resources, /recordWrongQuestions/);
});

test("question bank and published pre-class papers are separate teacher workspaces", async () => {
  const [page, diagnosticWorkspace] = await Promise.all([
    readAppSource(),
    readFile(new URL("../server/diagnostic-workspace.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(page, /案例题库/);
  assert.match(page, /课前诊断卷/);
  assert.match(page, /dg-paper-cards/);
  assert.match(diagnosticWorkspace, /papers: paperRows\.map/);
  assert.match(diagnosticWorkspace, /completed_count/);
});

test("teacher diagnosis publishes a 3-5 question quick paper and exposes raw response review", async () => {
  const [page, api, diagnosis, workspace, generator] = await Promise.all([
    readAppSource(),
    readFile(new URL("../server/index.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/diagnostic-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/teacher-workspace.mjs", import.meta.url), "utf8"),
    readFile(new URL("../server/ai-question-generator.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(page, /学生原始作答明细/);
  assert.match(page, /先修知识点/);
  assert.match(page, /selected\.length\s*<\s*3\s*\|\|\s*selected\.length\s*>\s*5/);
  assert.match(page, /已发试卷与作答分析/);
  assert.match(api, /diagnosticWorkspace\.listResponses/);
  assert.match(schemaMigration, /question_kind ENUM\('concept','transfer'\)/);
  assert.match(diagnosis, /课前诊断卷应选择3–5道已审核题目/);
  assert.match(diagnosis, /answers_json/);
  assert.match(workspace, /stageDistribution/);
  assert.match(generator, /生成\$\{count\}道\$\{purpose\}题/);
  assert.match(generator, /Number\(requested\.count\) \|\| 5/);
});

test("authenticated student and teacher workspaces use the larger readability baseline", async () => {
  const page = await readAppSource();
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(page, /app-shell learning-shell role-\$\{role\}/);
  assert.match(css, /\.app-shell\.role-student,\.app-shell\.role-teacher\{font-size:16px\}/);
  assert.match(css, /\.app-shell\.role-student small,\.app-shell\.role-teacher small\{font-size:12px!important/);
  assert.match(css, /\.space-navigation button/);
});
