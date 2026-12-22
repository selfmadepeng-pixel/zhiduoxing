import assert from "node:assert/strict";
import test from "node:test";
import { buildBriefingScript, createBriefingWorkspace } from "../server/briefing-workspace.mjs";

test("buildBriefingScript binds the current case role and deliverable", () => {
  const script = buildBriefingScript({
    projectName: "南环快速路工程",
    disputeTitle: "主材价格异常波动",
    roleTitle: "造价争议调解员",
    deliverableName: "风险分担意见书",
  });
  assert.match(script, /南环快速路工程/);
  assert.match(script, /主材价格异常波动/);
  assert.match(script, /造价争议调解员/);
  assert.match(script, /风险分担意见书/);
});

test("generated briefing is frozen only after teacher approval", async () => {
  const state = {
    row: {
      id: 9, teaching_run_id: 7, case_version_id: 3,
      script: "项目经理呼叫。南环快速路工程出现主材价格争议，请完成本轮风险分担意见书并提交。",
      script_hash: "hash", voice_id: "zh_female_xiaohe_uranus_bigtts", speech_rate: 0,
      audio_format: "mp3", storage_provider: null, storage_key: null, mime_type: null,
      audio_size: null, duration_seconds: null, status: "draft", version_no: 1,
      last_error: null, generated_at: null, approved_at: null,
    },
  };
  const pool = {
    async execute(sql, params) {
      if (sql.includes("FROM learning_teaching_runs tr")) return [[{
        id: 7, status: "draft", teacher_id: 2, case_version_id: 3,
        case_snapshot: { projectName: "南环快速路工程" },
      }]];
      if (sql.startsWith("INSERT INTO teaching_run_briefings")) return [{ affectedRows: 0 }];
      if (sql.includes("status='approved' LIMIT 1")) return [state.row.status === "approved" ? [{ ...state.row }] : []];
      if (sql.includes("SELECT id,status,storage_provider")) return [[{ ...state.row }]];
      if (sql.includes("SELECT * FROM teaching_run_briefings WHERE teaching_run_id")) return [[{ ...state.row }]];
      if (sql.includes("SET status='generating'")) state.row.status = "generating";
      if (sql.includes("SET status='ready'")) {
        state.row.status = "ready";
        [state.row.storage_provider, state.row.storage_key, state.row.mime_type, state.row.audio_size] = params;
      }
      if (sql.includes("SET status='approved'")) {
        state.row.status = "approved";
        state.row.approved_at = new Date();
      }
      if (sql.includes("storage_provider=NULL")) {
        state.row.storage_provider = null;
        state.row.storage_key = null;
        state.row.mime_type = null;
        state.row.audio_size = null;
      }
      return [{ affectedRows: 1 }];
    },
  };
  const audioBuffer = Buffer.from("generated-audio");
  const workspace = createBriefingWorkspace(pool, {
    synthesize: async ({ teachingRunId, script }) => {
      assert.equal(teachingRunId, 7);
      assert.match(script, /主材价格争议/);
      return { buffer: audioBuffer, reportedSize: audioBuffer.length };
    },
    store: async ({ teachingRunId, versionNo, buffer }) => {
      assert.equal(teachingRunId, 7);
      assert.equal(versionNo, 1);
      assert.equal(buffer, audioBuffer);
      return { provider: "s3", key: "runs/7/briefing-v1.mp3", mimeType: "audio/mpeg" };
    },
    readStoredAudio: async ({ provider, key }) => {
      assert.equal(provider, "s3");
      assert.equal(key, "runs/7/briefing-v1.mp3");
      return audioBuffer;
    },
  });
  const teacher = { id: 2 };

  const generated = await workspace.generateTeacherBriefing(teacher, 7);
  assert.equal(generated.briefing.status, "ready");
  assert.equal(await workspace.getApprovedBriefing(7), null);

  const approved = await workspace.approveTeacherBriefing(teacher, 7);
  assert.equal(approved.briefing.status, "approved");
  assert.equal((await workspace.getApprovedBriefing(7)).audioUrl, "/api/briefings/audio/9");
  assert.equal((await workspace.readAudio(9)).buffer, audioBuffer);

  const textOnly = await workspace.approveTextBriefing(teacher, 7);
  assert.equal(textOnly.briefing.status, "approved");
  assert.equal(textOnly.briefing.deliveryMode, "text");
  assert.equal(textOnly.briefing.audioUrl, "");
  assert.match(textOnly.message, /文字预告/);
});

test("teacher API exposes an explicit text-only briefing approval", async () => {
  const api = await import("node:fs/promises").then(fs => fs.readFile(new URL("../server/index.mjs", import.meta.url), "utf8"));
  assert.match(api, /briefing\\\/approve-text/);
  assert.match(api, /approveTextBriefing/);
});
