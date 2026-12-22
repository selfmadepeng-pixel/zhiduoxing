const CAPABILITY_CODES = [
  "CLM-RULES", "CLM-METHODS", "CLM-ANALYZE", "CLM-TIME",
  "CLM-COST", "CLM-REPORT", "CLM-NEGOTIATE", "CLM-ETHICS",
];

const FORMULA_VERSION = "claim-capability-v2-no-ai-score";
const BASE_WEIGHTS = {
  "CLM-RULES": { diagnosis: 0.6, warmup: 0.4, adjustment: "mastery_bonus-open_penalty" },
  "CLM-METHODS": { diagnosis: 0.2, eventTime: 0.4, eventCost: 0.4, adjustment: "mastery_bonus-open_penalty" },
  "CLM-ANALYZE": { diagnosis: 0.3, warmup: 0.25, eventOverall: 0.45, adjustment: "resource_completion_bonus" },
  "CLM-TIME": { eventTime: 0.7, formCalculation: 0.2, teacherAbility: 0.1 },
  "CLM-COST": { eventCost: 0.7, formCalculation: 0.2, teacherAbility: 0.1 },
  "CLM-REPORT": { formCompleteness: 0.6, submitted: 0.2, teacherQuality: 0.2 },
  "CLM-NEGOTIATE": { teacherAbility: 1 },
  "CLM-ETHICS": { teacherQuality: 1 },
};
function parse(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function normalizeScoreRows(rows) {
  return rows.map(row => ({
    capabilityCode: row.capability_code,
    score: Number(row.score),
    evidenceSummary: parse(row.evidence_summary, {}),
    updatedAt: row.updated_at || null,
  }));
}

async function readPersistedScores(pool, studentId, options = {}) {
  const runId = options.studentLearningRunId || null;
  const [rows] = await pool.execute(
    `SELECT capability_code,score,evidence_summary,updated_at FROM capability_student_scores
     WHERE student_id=? ${runId ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"}
     ORDER BY capability_code`,
    runId ? [studentId, runId] : [studentId],
  );
  return normalizeScoreRows(rows);
}

function hasCompleteScoreSet(rows) {
  const codes = new Set(rows.map(row => row.capabilityCode));
  return CAPABILITY_CODES.every(code => codes.has(code));
}
function clamp(value) {
  return Math.max(0, Math.min(100, Math.round(Number(value || 0))));
}

export function recalculateWithIntervention(baseScore, approvedScore) {
  const base = clamp(baseScore);
  if (approvedScore === null || approvedScore === undefined) return base;
  const remediated = clamp(base * .20 + clamp(approvedScore) * .80);
  return Math.max(base, remediated);
}
export function applyResourceEvidence(baseScore, evidenceScore) {
  const base = clamp(baseScore);
  if (evidenceScore === null || evidenceScore === undefined) return base;
  const evidenced = clamp(base * .70 + clamp(evidenceScore) * .30);
  return Math.max(base, evidenced);
}


export async function recalculateStudentCapabilities(pool, studentId, options = {}) {
  const runId = options.studentLearningRunId || null;
  const [[runContext]] = runId ? await pool.execute(
    `SELECT c.unit_code FROM student_learning_runs slr
     JOIN learning_teaching_runs tr ON tr.id=slr.teaching_run_id
     JOIN learning_teaching_run_cases trc ON trc.teaching_run_id=tr.id AND trc.case_role='primary'
     JOIN business_case_versions cv ON cv.id=trc.case_version_id
     JOIN business_cases c ON c.id=cv.case_id
     WHERE slr.id=? AND slr.student_id=? LIMIT 1`,
    [runId, studentId],
  ) : [[null]];
  const unitCode = runContext?.unit_code || options.unitCode || "UNIT-04";
  const [[progress]] = await pool.execute(
    "SELECT diagnostic_level, progress_percent, completed_stages, wrong_count FROM learning_progress WHERE user_id=? AND unit_code=? LIMIT 1",
    [studentId, unitCode],
  );
  const [[submission]] = await pool.execute(
    `SELECT s.*, r.knowledge_score, r.ability_score, r.quality_score, r.total_score, r.comment
     FROM student_work_order_submissions s
     LEFT JOIN work_order_reviews r ON r.submission_id=s.id AND s.status='reviewed'
     WHERE s.student_id=? ${runId ? "AND s.student_learning_run_id=?" : "AND s.student_learning_run_id IS NULL"}
     ORDER BY s.updated_at DESC, s.id DESC LIMIT 1`,
    runId ? [studentId, runId] : [studentId],
  );
  const [wrongQuestions] = await pool.execute(
    `SELECT status, COUNT(*) as cnt FROM student_wrong_questions WHERE student_id=? ${runId ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"} GROUP BY status`,
    runId ? [studentId, runId] : [studentId],
  );
  const masteredCount = wrongQuestions.find(w => w.status === "mastered")?.cnt || 0;
  const openCount = wrongQuestions.find(w => w.status === "open")?.cnt || 0;

  const [[tutorStats]] = await pool.execute(
    `SELECT COUNT(CASE WHEN m.role='user' THEN 1 END) turn_count
     FROM tutor_conversations c LEFT JOIN tutor_conversation_messages m ON m.conversation_id=c.id
     WHERE c.student_id=? ${runId ? "AND c.student_learning_run_id=?" : "AND c.student_learning_run_id IS NULL"}`,
    runId ? [studentId, runId] : [studentId],
  );

  const [resourceStats] = await pool.execute(
    `SELECT MAX(lp.score) best_score, COUNT(CASE WHEN rd.status='completed' THEN 1 END) completed_count
     FROM resource_deliveries rd LEFT JOIN resource_learning_progress lp ON lp.delivery_id=rd.id
     WHERE rd.student_id=? ${runId ? "AND rd.student_learning_run_id=?" : "AND rd.student_learning_run_id IS NULL"}`,
    runId ? [studentId, runId] : [studentId],
  );
  const [resourceEvidence] = await pool.execute(
    `SELECT DISTINCT ON (capability_code) id, capability_code, evidence_score
     FROM resource_capability_evidence
     WHERE student_id=? ${runId ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"}
     ORDER BY capability_code, evidence_score DESC, id DESC`,
    runId ? [studentId, runId] : [studentId],
  );
  const resourceEvidenceByCapability = new Map(resourceEvidence.map(item => [item.capability_code, Number(item.evidence_score)]));
  const resourceEvidenceRefByCapability = new Map(resourceEvidence.map(item => [item.capability_code, Number(item.id)]));
  const eventAnalysis = parse(submission?.event_analysis_json, []);
  const eventScore = scoreEventAnalysis(eventAnalysis);
  const claimForm = parse(submission?.claim_form_json, {});
  const warmupAnswers = parse(submission?.warmup_answers_json, {});
  const warmupScore = Object.keys(warmupAnswers).length > 0
    ? Math.round(Object.entries(warmupAnswers).filter(([k, v]) => {
        const expected = expectedEvents.get(k) || { claimable: false };
        return Boolean(v?.claimable) === expected.claimable;
      }).length / Math.max(Object.keys(warmupAnswers).length, 1) * 100)
    : 0;
  const reviewed = submission?.status === "reviewed";
  const formFields = ["eventOverview", "claimBasis", "timeCalculation", "costCalculation", "evidenceList", "claimRequest"];
  const completeFields = formFields.filter(f => String(claimForm[f] || "").trim().length > 0).length;
  const formCompleteness = Math.round(completeFields / 6 * 100);

  const diagLevel = progress?.diagnostic_level || "growth";
  const diagScoreMap = { foundation: 40, growth: 65, advanced: 90 };
  const diagScore = diagScoreMap[diagLevel] || 50;

  const masteryBonus = Math.min(masteredCount * 8, 24);
  const wrongPenalty = Math.min(openCount * 5, 20);
  const resourceBonus = resourceStats[0]?.completed_count > 0 ? 8 : 0;

  const reviewScores = reviewed ? {
    knowledge: Number(submission.knowledge_score || 0),
    ability: Number(submission.ability_score || 0),
    quality: Number(submission.quality_score || 0),
  } : { knowledge: 0, ability: 0, quality: 0 };

  const scores = {
    "CLM-RULES": clamp(diagScore * 0.6 + warmupScore * 0.4 + masteryBonus - wrongPenalty),
    "CLM-METHODS": clamp(diagScore * 0.2 + eventScore.time * 0.4 + eventScore.cost * 0.4 + masteryBonus - wrongPenalty),
    "CLM-ANALYZE": clamp(diagScore * 0.3 + warmupScore * 0.25 + eventScore.overall * 0.45 + resourceBonus),
    "CLM-TIME": clamp(eventScore.time * 0.7 + (formCompleteness >= 50 ? 20 : 0) + (reviewed ? reviewScores.ability * 0.1 : 0)),
    "CLM-COST": clamp(eventScore.cost * 0.7 + (formCompleteness >= 50 ? 20 : 0) + (reviewed ? reviewScores.ability * 0.1 : 0)),
    "CLM-REPORT": clamp(formCompleteness * 0.6 + (submission?.status === "submitted" || reviewed ? 20 : 0) + (reviewed ? reviewScores.quality * 0.2 : 0)),
    "CLM-NEGOTIATE": clamp(reviewed ? reviewScores.ability * 2 : 0),
    "CLM-ETHICS": clamp(reviewed ? reviewScores.quality * 5 : 0),
  };

  const [interventionSubs] = await pool.execute(
    `SELECT s.intervention_id, s.score, ci.capability_code FROM capability_intervention_submissions s
     JOIN capability_interventions ci ON ci.id=s.intervention_id
     WHERE s.student_id=? AND s.status='approved' ${runId ? "AND ci.student_learning_run_id=?" : "AND ci.student_learning_run_id IS NULL"}`,
    runId ? [studentId, runId] : [studentId],
  );
  const approvedByCap = new Map();
  const approvedRefByCap = new Map();
  for (const sub of interventionSubs) {
    const score = Number(sub.score);
    if (!approvedByCap.has(sub.capability_code) || score > approvedByCap.get(sub.capability_code)) {
      approvedByCap.set(sub.capability_code, score);
      approvedRefByCap.set(sub.capability_code, Number(sub.intervention_id));
    }
  }
  for (const [code, baseScore] of Object.entries(scores)) {
    const scoreWithResource = applyResourceEvidence(baseScore, resourceEvidenceByCapability.get(code) ?? null);
    const finalScore = recalculateWithIntervention(scoreWithResource, approvedByCap.get(code) ?? null);
    const summary = JSON.stringify({
      formulaVersion: FORMULA_VERSION,
      capabilityCode: code,
      weights: {
        base: BASE_WEIGHTS[code],
        resourceEvidence: { base: 0.7, evidence: 0.3, applied: resourceEvidenceByCapability.has(code) },
        remediation: { previous: 0.2, approvedEvidence: 0.8, applied: approvedByCap.has(code) },
      },
      evidenceRefs: [
        progress ? `learning_progress:${unitCode}` : null,
        submission?.id ? `work_order_submission:${submission.id}` : null,
        resourceEvidenceByCapability.has(code) ? `resource_capability_evidence:${resourceEvidenceRefByCapability.get(code)}` : null,
        approvedByCap.has(code) ? `capability_intervention:${approvedRefByCap.get(code)}` : null,
      ].filter(Boolean),
      base: Math.round(baseScore),
      final: Math.round(finalScore),
      resourceEvidence: resourceEvidenceByCapability.get(code) ?? null,
      sources: {
        diag: diagScore, warmup: warmupScore, eventTime: eventScore.time, eventCost: eventScore.cost,
        form: formCompleteness, mastery: masteredCount,
        open: openCount, resource: resourceStats[0]?.completed_count || 0,
        aiUsageCount: Number(tutorStats?.turn_count || 0),
        reviewed, remediation: approvedByCap.has(code),
      },
    });
    const [[existingScore]] = await pool.execute(
      `SELECT id FROM capability_student_scores WHERE student_id=? ${runId ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"} AND capability_code=? LIMIT 1`,
      runId ? [studentId, runId, code] : [studentId, code],
    );
    if (existingScore) {
      await pool.execute(
        "UPDATE capability_student_scores SET score=?,evidence_summary=?,updated_at=NOW() WHERE id=?",
        [Math.round(finalScore), summary, existingScore.id],
      );
    } else {
      await pool.execute(
        "INSERT INTO capability_student_scores (student_id,student_learning_run_id,capability_code,score,evidence_summary,updated_at) VALUES (?,?,?,?,?,NOW())",
        [studentId, runId, code, Math.round(finalScore), summary],
      );
    }
    const [[node]] = await pool.execute("SELECT target_score FROM capability_nodes WHERE capability_code=?", [code]);
    await pool.execute(
      `INSERT INTO capability_score_history
        (student_id,student_learning_run_id,snapshot_key,capability_code,score,target_score,formula_version,evidence_summary)
       VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT (student_id,snapshot_key,capability_code) DO UPDATE SET
         score=EXCLUDED.score,target_score=EXCLUDED.target_score,formula_version=EXCLUDED.formula_version,
         evidence_summary=EXCLUDED.evidence_summary,student_learning_run_id=EXCLUDED.student_learning_run_id,recorded_at=NOW()`,
      [studentId, runId, runId ? `learning-run:${runId}:latest` : "legacy:latest", code, Math.round(finalScore), Number(node?.target_score || 80), FORMULA_VERSION, summary],
    );
  }

  const [allScores] = await pool.execute(
    `SELECT capability_code,score,evidence_summary,updated_at FROM capability_student_scores
     WHERE student_id=? ${runId ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"} ORDER BY capability_code`,
    runId ? [studentId, runId] : [studentId],
  );
  return normalizeScoreRows(allScores);
}

const expectedEvents = new Map([
  ["event-1", { claimable: false, days: 0, cost: 0 }],
  ["event-2", { claimable: true, days: 5, cost: 0 }],
  ["event-3", { claimable: true, days: 3, cost: 0 }],
  ["event-4", { claimable: true, days: 1, cost: 0 }],
  ["event-5", { claimable: false, days: 0, cost: 0 }],
  ["event-6", { claimable: true, days: 0, cost: 2700 }],
  ["event-7", { claimable: true, days: 0, cost: 900 }],
]);

export function scoreEventAnalysis(analysis) {
  const answers = new Map((Array.isArray(analysis) ? analysis : []).map(item => [item.id, item]));
  let correct = 0;
  for (const [id, expected] of expectedEvents) {
    const answer = answers.get(id);
    if (answer && Boolean(answer.claimable) === expected.claimable && Number(answer.days || 0) === expected.days && Number(answer.cost || 0) === expected.cost) correct += 1;
  }
  const timeIds = ["event-2", "event-3", "event-4"];
  const costIds = ["event-6", "event-7"];
  const timeCorrect = timeIds.filter(id => {
    const answer = answers.get(id); const expected = expectedEvents.get(id);
    return answer && Boolean(answer.claimable) === expected.claimable && Number(answer.days || 0) === expected.days;
  }).length;
  const costCorrect = costIds.filter(id => {
    const answer = answers.get(id); const expected = expectedEvents.get(id);
    return answer && Boolean(answer.claimable) === expected.claimable && Number(answer.cost || 0) === expected.cost;
  }).length;
  return {
    started: answers.size > 0,
    overall: Math.round(correct / expectedEvents.size * 100),
    time: Math.round(timeCorrect / timeIds.length * 100),
    cost: Math.round(costCorrect / costIds.length * 100),
  };
}

async function recalculateAtomically(pool, studentId, options = {}) {
  if (typeof pool.getConnection !== "function") return recalculateStudentCapabilities(pool, studentId, options);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const scores = await recalculateStudentCapabilities(connection, studentId, options);
    await connection.commit();
    return scores;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function ensureStudentCapabilityScores(pool, studentId, options = {}) {
  const stored = await readPersistedScores(pool, studentId, options);
  if (hasCompleteScoreSet(stored)) return stored;
  return recalculateAtomically(pool, studentId, options);
}

export async function backfillMissingCapabilityScores(pool, { studentIds = null } = {}) {
  const ids = studentIds || (await pool.execute("SELECT id FROM users WHERE role='student' ORDER BY id"))[0].map(row => Number(row.id));
  const result = { scanned: ids.length, recalculated: 0, unchanged: 0 };
  for (const studentId of ids) {
    const stored = await readPersistedScores(pool, studentId);
    if (hasCompleteScoreSet(stored)) {
      result.unchanged += 1;
      continue;
    }
    await recalculateAtomically(pool, studentId);
    result.recalculated += 1;
  }
  return result;
}
