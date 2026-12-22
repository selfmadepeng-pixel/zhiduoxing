import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_VOICE = "zh_female_xiaohe_uranus_bigtts";
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOCAL_AUDIO_ROOT = path.join(PROJECT_ROOT, "public", "audio", "briefings");
const EDITABLE_RUN_STATUSES = new Set(["draft"]);

export class BriefingWorkspaceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function parse(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === "object") return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function buildBriefingScript(caseSnapshot = {}) {
  const project = String(caseSnapshot.projectName || "当前工程项目").trim();
  const dispute = String(caseSnapshot.disputeTitle || "现场条件变化").trim();
  const role = String(caseSnapshot.roleTitle || "项目岗位人员").trim();
  const deliverable = String(caseSnapshot.deliverableName || "本轮岗位成果").trim();
  return `项目经理呼叫。${project}出现“${dispute}”争议。请你以${role}的身份，先判断任务入口，再完成${deliverable}。现场资料已经送达，准备好后开始任务。`;
}

export async function ensureBriefingDraft(db, { teachingRunId, caseVersionId, caseSnapshot }) {
  const script = buildBriefingScript(caseSnapshot);
  await db.execute(
    `INSERT INTO teaching_run_briefings
      (teaching_run_id,case_version_id,script,script_hash,voice_id,status)
     VALUES (?,?,?,?,?,'draft')
     ON CONFLICT (teaching_run_id) DO NOTHING`,
    [teachingRunId, caseVersionId, script, sha256(script), DEFAULT_VOICE],
  );
}

function publicBriefing(row) {
  if (!row) return null;
  const audioReady = ["ready", "approved"].includes(row.status) && Boolean(row.storage_key);
  return {
    id: Number(row.id),
    teachingRunId: Number(row.teaching_run_id),
    caseVersionId: Number(row.case_version_id),
    script: row.script,
    voiceId: row.voice_id,
    speechRate: Number(row.speech_rate),
    audioFormat: row.audio_format,
    durationSeconds: row.duration_seconds == null ? null : Number(row.duration_seconds),
    audioSize: row.audio_size == null ? null : Number(row.audio_size),
    status: row.status,
    deliveryMode: row.status === "approved" ? (row.storage_key ? "audio" : "text") : null,
    versionNo: Number(row.version_no),
    audioUrl: audioReady ? `/api/briefings/audio/${row.id}` : "",
    lastError: row.last_error || "",
    generatedAt: row.generated_at,
    approvedAt: row.approved_at,
  };
}

function normalizeSettings(input, current) {
  const script = String(input.script ?? current.script).replace(/\s+/g, " ").trim();
  if (script.length < 20 || script.length > 500) throw new BriefingWorkspaceError(400, "语音文案须为 20—500 字");
  const voiceId = String(input.voiceId ?? current.voice_id).trim();
  if (!/^[a-zA-Z0-9_-]{3,120}$/.test(voiceId)) throw new BriefingWorkspaceError(400, "音色编号格式不正确");
  const speechRate = Number(input.speechRate ?? current.speech_rate);
  if (!Number.isInteger(speechRate) || speechRate < -5 || speechRate > 5) throw new BriefingWorkspaceError(400, "语速须为 -5 到 5 的整数");
  const audioFormat = String(input.audioFormat ?? current.audio_format);
  if (!["mp3", "ogg_opus"].includes(audioFormat)) throw new BriefingWorkspaceError(400, "暂不支持该音频格式");
  return { script, voiceId, speechRate, audioFormat };
}

async function defaultSynthesize({ teachingRunId, script, voiceId, speechRate, audioFormat }) {
  const { TTSClient } = await import("coze-coding-dev-sdk");
  const response = await new TTSClient().synthesize({
    uid: `teaching-run-${teachingRunId}`,
    text: script,
    speaker: voiceId,
    audioFormat,
    sampleRate: 24000,
    speechRate,
    loudnessRate: 0,
  });
  if (!response?.audioUri) throw new Error("语音服务没有返回音频地址");
  const downloaded = await fetch(response.audioUri);
  if (!downloaded.ok) throw new Error(`音频下载失败（${downloaded.status}）`);
  const buffer = Buffer.from(await downloaded.arrayBuffer());
  if (!buffer.length || buffer.length > 20 * 1024 * 1024) throw new Error("生成的音频大小不合法");
  return { buffer, reportedSize: Number(response.audioSize || buffer.length) };
}

async function defaultStore({ teachingRunId, versionNo, audioFormat, buffer }) {
  const extension = audioFormat === "ogg_opus" ? "ogg" : "mp3";
  const mimeType = audioFormat === "ogg_opus" ? "audio/ogg" : "audio/mpeg";
  const fileName = `teaching-run-${teachingRunId}/briefing-v${versionNo}.${extension}`;
  if (process.env.COZE_BUCKET_ENDPOINT_URL && process.env.COZE_BUCKET_NAME) {
    const { S3Storage } = await import("coze-coding-dev-sdk");
    const storage = new S3Storage();
    const key = await storage.uploadFile({ fileContent: buffer, fileName, contentType: mimeType });
    return { provider: "s3", key, mimeType };
  }
  const absolutePath = path.join(LOCAL_AUDIO_ROOT, fileName);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, buffer);
  return { provider: "local", key: fileName.replaceAll("\\", "/"), mimeType };
}

async function defaultReadStoredAudio({ provider, key }) {
  if (provider === "s3") {
    const { S3Storage } = await import("coze-coding-dev-sdk");
    return new S3Storage().readFile({ fileKey: key });
  }
  const absolutePath = path.resolve(LOCAL_AUDIO_ROOT, key);
  const safeRoot = `${path.resolve(LOCAL_AUDIO_ROOT)}${path.sep}`;
  if (!absolutePath.startsWith(safeRoot)) throw new BriefingWorkspaceError(404, "音频不存在");
  return fs.readFile(absolutePath);
}

export function createBriefingWorkspace(pool, dependencies = {}) {
  const synthesize = dependencies.synthesize || defaultSynthesize;
  const store = dependencies.store || defaultStore;
  const readStoredAudio = dependencies.readStoredAudio || defaultReadStoredAudio;

  async function loadOwnedRun(teacher, teachingRunId) {
    const [[run]] = await pool.execute(
      `SELECT tr.id,tr.status,tr.teacher_id,cv.id case_version_id,cv.content_snapshot case_snapshot
      FROM learning_teaching_runs tr
      JOIN learning_teaching_run_cases trc ON trc.teaching_run_id=tr.id AND trc.case_role='primary'
      JOIN business_case_versions cv ON cv.id=trc.case_version_id
       JOIN class_memberships cm ON cm.class_id=tr.class_id AND cm.user_id=? AND cm.member_role='teacher' AND cm.left_at IS NULL
       WHERE tr.id=? LIMIT 1`,
      [teacher.id, teachingRunId],
    );
    if (!run) throw new BriefingWorkspaceError(404, "教学实例不存在");
    await ensureBriefingDraft(pool, {
      teachingRunId: Number(run.id),
      caseVersionId: Number(run.case_version_id),
      caseSnapshot: parse(run.case_snapshot, {}),
    });
    return run;
  }

  async function loadBriefing(teachingRunId) {
    const [[row]] = await pool.execute("SELECT * FROM teaching_run_briefings WHERE teaching_run_id=? LIMIT 1", [teachingRunId]);
    if (!row) throw new BriefingWorkspaceError(404, "教学实例尚未配置语音预告");
    return row;
  }

  async function getTeacherBriefing(teacher, teachingRunId) {
    const run = await loadOwnedRun(teacher, teachingRunId);
    const briefing = await loadBriefing(teachingRunId);
    return { briefing: publicBriefing(briefing), editable: EDITABLE_RUN_STATUSES.has(run.status), runStatus: run.status };
  }

  async function updateTeacherBriefing(teacher, teachingRunId, input = {}) {
    const run = await loadOwnedRun(teacher, teachingRunId);
    if (!EDITABLE_RUN_STATUSES.has(run.status)) throw new BriefingWorkspaceError(409, "已发布教学实例的语音已冻结，请创建新版本后调整");
    const current = await loadBriefing(teachingRunId);
    if (current.status === "generating") throw new BriefingWorkspaceError(409, "语音正在生成，请稍后再修改");
    const next = normalizeSettings(input, current);
    const changed = next.script !== current.script || next.voiceId !== current.voice_id
      || next.speechRate !== Number(current.speech_rate) || next.audioFormat !== current.audio_format;
    if (changed) await pool.execute(
      `UPDATE teaching_run_briefings SET script=?,script_hash=?,voice_id=?,speech_rate=?,audio_format=?,
       status=CASE WHEN storage_key IS NULL THEN 'draft' ELSE 'stale' END,last_error=NULL,
       approved_at=NULL,approved_by=NULL,version_no=version_no+1,updated_at=NOW() WHERE teaching_run_id=?`,
      [next.script, sha256(next.script), next.voiceId, next.speechRate, next.audioFormat, teachingRunId],
    );
    return { message: changed ? "语音文案已保存，请重新生成" : "语音文案无变化", briefing: publicBriefing(await loadBriefing(teachingRunId)) };
  }

  async function generateTeacherBriefing(teacher, teachingRunId) {
    const run = await loadOwnedRun(teacher, teachingRunId);
    if (!EDITABLE_RUN_STATUSES.has(run.status)) throw new BriefingWorkspaceError(409, "已发布教学实例的语音已冻结，请创建新版本后生成");
    const current = await loadBriefing(teachingRunId);
    if (current.status === "generating") throw new BriefingWorkspaceError(409, "语音正在生成，请稍后再试");
    const [claimed] = await pool.execute(
      "UPDATE teaching_run_briefings SET status='generating',last_error=NULL,updated_at=NOW() WHERE id=? AND status<>'generating'",
      [current.id],
    );
    if (!claimed?.affectedRows) throw new BriefingWorkspaceError(409, "语音正在生成，请稍后再试");
    try {
      const audio = await synthesize({
        teachingRunId: Number(teachingRunId), script: current.script, voiceId: current.voice_id,
        speechRate: Number(current.speech_rate), audioFormat: current.audio_format,
      });
      const stored = await store({
        teachingRunId: Number(teachingRunId), versionNo: Number(current.version_no),
        audioFormat: current.audio_format, buffer: audio.buffer,
      });
      await pool.execute(
        `UPDATE teaching_run_briefings SET status='ready',storage_provider=?,storage_key=?,mime_type=?,audio_size=?,
         generated_at=NOW(),last_error=NULL,updated_at=NOW() WHERE id=?`,
        [stored.provider, stored.key, stored.mimeType, Number(audio.reportedSize || audio.buffer.length), current.id],
      );
      return { message: "语音已生成，请试听后确认", briefing: publicBriefing(await loadBriefing(teachingRunId)) };
    } catch (error) {
      const message = String(error?.message || "语音生成失败").slice(0, 500);
      await pool.execute("UPDATE teaching_run_briefings SET status='failed',last_error=?,updated_at=NOW() WHERE id=?", [message, current.id]);
      throw new BriefingWorkspaceError(502, `语音生成失败：${message}。学生端仍可使用同版本文字预告。`);
    }
  }

  async function approveTeacherBriefing(teacher, teachingRunId) {
    const run = await loadOwnedRun(teacher, teachingRunId);
    if (!EDITABLE_RUN_STATUSES.has(run.status)) throw new BriefingWorkspaceError(409, "已发布教学实例的语音已冻结");
    const current = await loadBriefing(teachingRunId);
    if (current.status !== "ready" || !current.storage_key) throw new BriefingWorkspaceError(409, "请先生成并试听语音");
    await pool.execute(
      "UPDATE teaching_run_briefings SET status='approved',approved_by=?,approved_at=NOW(),updated_at=NOW() WHERE id=?",
      [teacher.id, current.id],
    );
    return { message: "语音预告已确认并将随教学实例发布", briefing: publicBriefing(await loadBriefing(teachingRunId)) };
  }

  async function approveTextBriefing(teacher, teachingRunId) {
    const run = await loadOwnedRun(teacher, teachingRunId);
    if (!EDITABLE_RUN_STATUSES.has(run.status)) throw new BriefingWorkspaceError(409, "已发布教学实例的任务预告已冻结");
    const current = await loadBriefing(teachingRunId);
    if (current.status === "generating") throw new BriefingWorkspaceError(409, "语音正在生成，请稍后再确认文字预告");
    if (String(current.script || "").trim().length < 20) throw new BriefingWorkspaceError(409, "请先完善任务预告文案");
    await pool.execute(
      `UPDATE teaching_run_briefings SET status='approved',storage_provider=NULL,storage_key=NULL,mime_type=NULL,
       audio_size=NULL,duration_seconds=NULL,generated_at=NULL,last_error=NULL,
       approved_by=?,approved_at=NOW(),updated_at=NOW() WHERE id=?`,
      [teacher.id, current.id],
    );
    return { message: "文字预告已确认并将随教学实例发布", briefing: publicBriefing(await loadBriefing(teachingRunId)) };
  }

  async function getApprovedBriefing(teachingRunId) {
    const [[row]] = await pool.execute(
      "SELECT * FROM teaching_run_briefings WHERE teaching_run_id=? AND status='approved' LIMIT 1",
      [teachingRunId],
    );
    return row ? publicBriefing(row) : null;
  }

  async function readAudio(briefingId) {
    const [[row]] = await pool.execute(
      `SELECT id,status,storage_provider,storage_key,mime_type FROM teaching_run_briefings
       WHERE id=? AND status IN ('ready','approved') LIMIT 1`,
      [briefingId],
    );
    if (!row?.storage_key) throw new BriefingWorkspaceError(404, "音频不存在");
    try {
      const buffer = await readStoredAudio({ provider: row.storage_provider, key: row.storage_key });
      return { buffer, mimeType: row.mime_type || "audio/mpeg" };
    } catch (error) {
      if (error instanceof BriefingWorkspaceError) throw error;
      throw new BriefingWorkspaceError(404, "音频不存在");
    }
  }

  return {
    getTeacherBriefing, updateTeacherBriefing, generateTeacherBriefing, approveTeacherBriefing,
    approveTextBriefing,
    getApprovedBriefing, readAudio,
  };
}
