import { ResourceWorkspaceError } from "./resource-workspace.mjs";
import { recordWrongQuestions } from "./wrong-question-workspace.mjs";
import { recalculateStudentCapabilities } from "./capability-score-service.mjs";
import { recalculateLearningRunClosure } from "./learning-run-closure-service.mjs";

const PRACTICE_PASS_SCORE = 80;
const TRANSFER_PASS_SCORE = 70;
const MAX_TRANSFER_ATTEMPTS = 2;

const RESOURCE_CAPABILITY_BY_LEVEL = Object.freeze({
  foundation: "CLM-RULES",
  growth: "CLM-METHODS",
  advanced: "CLM-NEGOTIATE",
});

export function capabilityForResourceLevel(level) { return RESOURCE_CAPABILITY_BY_LEVEL[level] || "CLM-ANALYZE"; }

function parse(value, fallback) { if (value == null) return fallback; return typeof value === "string" ? JSON.parse(value) : value; }

export function createResourceLearningService(pool, teachingRunWorkspace = null) {
  async function requireDelivery(student, deliveryId) {
    const run = teachingRunWorkspace ? await teachingRunWorkspace.requireCurrentStudentRun(student) : null;
    const [rows] = await pool.query(
      `SELECT id FROM resource_deliveries WHERE id=? AND student_id=? ${run ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"}`,
      run ? [deliveryId, student.id, run.id] : [deliveryId, student.id],
    );
    if (rows.length === 0) throw new ResourceWorkspaceError(404, "资源学习任务不存在");
    return run;
  }

  async function getKnowledgeCheck(student, deliveryId, pointId) {
    await requireDelivery(student, deliveryId);
    const [result] = await pool.query(
      `SELECT rm.knowledge_json FROM resource_deliveries rd
       JOIN resource_learning_materials rm ON rm.package_id=rd.package_id
       WHERE rd.id=? AND rd.student_id=?`,
      [deliveryId, student.id],
    );
    if (result.length === 0) throw new ResourceWorkspaceError(404, "资源学习任务不存在");
    const knowledge = parse(result[0].knowledge_json, []);
    const point = knowledge.find(p => p.id === pointId);
    if (!point) throw new ResourceWorkspaceError(404, "知识点不存在");

    const checks = {
      "f-condition": { type: "single_choice", stem: "索赔计算之前必须同时核验哪四项？", options: ["非承包人原因+实际影响+合同权利+程序时效", "金额+日期+签字+盖章", "工期+费用+证据+请求", "业主+监理+承包人+仲裁"], correctIndex: 0, feedback: "索赔成立需同时满足四个条件。" },
      "f-notice": { type: "single_choice", stem: "索赔意向通知应在事件发生后多少天内提交？", options: ["7天", "14天", "28天", "60天"], correctIndex: 2, feedback: "28天内提交意向通知是程序节点。" },
      "f-evidence": { type: "single_choice", stem: "变更签证缺失时最专业的处理是？", options: ["事后编造", "放弃索赔", "用日志、影像、台班补强并披露缺口", "只提交金额"], correctIndex: 2, feedback: "间接证据补强但须如实披露缺口。" },
      "g-delay": { type: "single_choice", stem: "软弱夹层5天、暴雨3天、道路抢修1天，可索赔工期合计？", options: ["5天", "8天", "9天", "11天"], correctIndex: 2, feedback: "5+3+1=9天。" },
      "g-cost": { type: "single_choice", stem: "道路抢修20工日×100元×(1+35%)=?", options: ["2000元", "2700元", "3500元", "4700元"], correctIndex: 1, feedback: "20×100×1.35=2700元。" },
      "g-report": { type: "single_choice", stem: "索赔申请书最完整的字段组？", options: ["标题+姓名+日期", "事实+依据+工期+费用+证据+请求", "结论+页码+附件", "金额+签字+盖章"], correctIndex: 1, feedback: "六项字段形成可审核成果。" },
      "a-perspective": { type: "single_choice", stem: "仲裁者视角最关注？", options: ["团队口号", "事实+合同+程序+损失+证明力", "企业规模", "天气"], correctIndex: 1, feedback: "仲裁需全面审查证明力。" },
      "a-range": { type: "single_choice", stem: "谈判让步最专业的做法？", options: ["直接对半分", "让步绑定补证条件+复核机制", "回避缺口", "只听经理意见"], correctIndex: 1, feedback: "可执行让步须绑定条件。" },
      "a-transfer": { type: "single_choice", stem: "土建5.5月+安装6.2月合计？", options: ["9.0月", "10.7月", "11.7月", "12.7月"], correctIndex: 2, feedback: "5.5+6.2=11.7月。" },
    };
    const check = checks[pointId] || { type: "single_choice", stem: point.summary || "请确认理解", options: ["正确", "错误", "不确定", "部分正确"], correctIndex: 0, feedback: "已确认。" };
    return { pointId, pointTitle: point.title, check };
  }

  async function submitKnowledgeCheck(student, deliveryId, pointId, answer) {
    await requireDelivery(student, deliveryId);
    const client = await pool.getConnection();
    try {
      await client.query("BEGIN");
      await client.query("SELECT id FROM resource_deliveries WHERE id=? AND student_id=? FOR UPDATE", [deliveryId, student.id]);
      const [row] = await client.query(
        `SELECT rm.knowledge_json, lp.read_point_ids_json, rd.status
         FROM resource_deliveries rd
         JOIN resource_learning_materials rm ON rm.package_id=rd.package_id
         LEFT JOIN resource_learning_progress lp ON lp.delivery_id=rd.id
         WHERE rd.id=? AND rd.student_id=?`,
        [deliveryId, student.id],
      );
      if (row.length === 0) throw new ResourceWorkspaceError(404, "资源学习任务不存在");
      const knowledge = parse(row[0].knowledge_json, []);
      const point = knowledge.find(p => p.id === pointId);
      if (!point) throw new ResourceWorkspaceError(400, "知识点不存在");

      const { getKnowledgeCheck } = createResourceLearningService(pool, teachingRunWorkspace);
      const { check } = await getKnowledgeCheck(student, deliveryId, pointId);
      const passed = Number(answer) === check.correctIndex;
      if (!passed) { await client.query("ROLLBACK"); return { passed: false, feedback: check.feedback, pointId }; }

      const readIds = [...new Set([...parse(row[0].read_point_ids_json, []), pointId])];
      const status = row[0].status === "assigned" ? "learning" : row[0].status;
      await client.query(
        `INSERT INTO resource_learning_progress (delivery_id, read_point_ids_json, attempts, started_at)
         VALUES (?,?,0,NOW()) ON CONFLICT (delivery_id) DO UPDATE SET read_point_ids_json=?`,
        [deliveryId, JSON.stringify(readIds), JSON.stringify(readIds)],
      );
      if (row[0].status === "assigned") {
      if (!["assigned", "learning", "practice_failed"].includes(row[0].status)) {
        throw new ResourceWorkspaceError(409, `当前状态(${row[0].status})不可重复学习知识点`);
      }
        await client.query("UPDATE resource_deliveries SET status='learning' WHERE id=?", [deliveryId]);
      }
      await client.query("COMMIT");
      const completedPoints = readIds.length;
      const totalPoints = knowledge.length;
      const nextPoint = knowledge.find(p => !readIds.includes(p.id));
      return { passed: true, feedback: check.feedback, pointId, completedPoints, totalPoints, nextPointId: nextPoint?.id || null };
    } catch (error) {
      await client.query("ROLLBACK"); throw error;
    } finally { client.release(); }
  }

  async function submitPractice(student, deliveryId, answers) {
    const run = await requireDelivery(student, deliveryId);
    const client = await pool.getConnection();
    try {
      await client.query("BEGIN");
      await client.query("SELECT id FROM resource_deliveries WHERE id=? AND student_id=? FOR UPDATE", [deliveryId, student.id]);
      const [row] = await client.query(
        `SELECT rd.status, rp.title, rm.knowledge_json, rm.exercises_json, lp.read_point_ids_json
         FROM resource_deliveries rd
         JOIN resource_packages rp ON rp.id=rd.package_id
         JOIN resource_learning_materials rm ON rm.package_id=rd.package_id
         LEFT JOIN resource_learning_progress lp ON lp.delivery_id=rd.id
         WHERE rd.id=? AND rd.student_id=?`,
        [deliveryId, student.id],
      );
      if (row.length === 0) throw new ResourceWorkspaceError(404, "资源学习任务不存在");
      const data = row[0];
      const knowledge = parse(data.knowledge_json, []);
      const readIds = parse(data.read_point_ids_json, []);
      if (knowledge.some(p => !readIds.includes(p.id))) throw new ResourceWorkspaceError(409, "请先完成全部知识点检查");

      const exercises = parse(data.exercises_json, []);
      if (!Array.isArray(answers) || answers.length !== exercises.length) throw new ResourceWorkspaceError(400, "请完成全部练习题");

      let correct = 0;
      const details = exercises.map((exercise, index) => {
      if (!["learning", "practice_failed"].includes(data.status)) {
        throw new ResourceWorkspaceError(409, `当前状态(${data.status})不可提交即时练习`);
      }
        const ok = Number(answers[index]) === exercise.correctIndex;
        if (ok) correct += 1;
        return { exerciseId: exercise.id, correct: ok, correctIndex: exercise.correctIndex, explanation: exercise.explanation };
      });
      const score = Math.round(correct / exercises.length * 100);
      const passed = score >= PRACTICE_PASS_SCORE;
      const newStatus = passed ? "transfer_pending" : "practice_failed";

      await client.query(
        `INSERT INTO resource_learning_progress (delivery_id, read_point_ids_json, answers_json, score, attempts, started_at)
         VALUES (?,?,?,?,1,NOW()) ON CONFLICT (delivery_id) DO UPDATE SET answers_json=?, score=?, attempts=resource_learning_progress.attempts+1`,
        [deliveryId, JSON.stringify(readIds), JSON.stringify(answers), score, JSON.stringify(answers), score],
      );
      await client.query("UPDATE resource_deliveries SET status=? WHERE id=?", [newStatus, deliveryId]);
      await recordWrongQuestions(client, student.id, "resource", data.title,
        exercises.map((exercise, index) => ({
          sourceKey: `delivery-${deliveryId}-exercise-${exercise.id}`,
          stem: exercise.stem, options: exercise.options,
          correctIndex: exercise.correctIndex, studentAnswerIndex: Number(answers[index]),
          correct: Number(answers[index]) === exercise.correctIndex,
          explanation: exercise.explanation, tags: ["专属资源包"],
          errorReason: passed ? "已达标但仍有错题" : "知识点检查通过但练习未达标",
        })),
        { studentLearningRunId: run?.id || null, unitCode: run?.unit_code || "UNIT-04" },
      );
      await recalculateStudentCapabilities(client, student.id, { studentLearningRunId: run?.id || null });
      const closure = run ? await recalculateLearningRunClosure(client, run.id) : null;
      await client.query("COMMIT");
      return { score, correct, total: exercises.length, passed, closure, message: passed ? "即时练习达标，请完成迁移任务" : `暂未达标(需${PRACTICE_PASS_SCORE}分)，请复习后重试`, details };
    } catch (error) {
      await client.query("ROLLBACK"); throw error;
    } finally { client.release(); }
  }

  async function getTransferTask(student, deliveryId) {
    await requireDelivery(student, deliveryId);
    const [row] = await pool.query(
      `SELECT tt.id, tt.title, tt.scenario, tt.questions, tt.passing_score, tt.max_attempts,
              rp.title AS package_title, rd.status, lp.transfer_attempts
       FROM resource_deliveries rd
       JOIN resource_packages rp ON rp.id=rd.package_id
       LEFT JOIN resource_transfer_tasks tt ON tt.package_id=rp.id
       LEFT JOIN resource_learning_progress lp ON lp.delivery_id=rd.id
       WHERE rd.id=? AND rd.student_id=?`,
      [deliveryId, student.id],
    );
    if (row.length === 0) throw new ResourceWorkspaceError(404, "资源学习任务不存在");
    const data = row[0];
    if (!data.id) throw new ResourceWorkspaceError(404, "该资源包暂无迁移任务");
    if (data.status !== "transfer_pending" && data.status !== "remediation") {
      throw new ResourceWorkspaceError(409, `当前状态(${data.status})不可提交迁移任务`);
    }
    return {
      taskId: data.id, title: data.title, scenario: data.scenario,
      questions: parse(data.questions, []).map(q => ({ id: q.id, stem: q.stem, options: q.options })),
      passingScore: data.passing_score, maxAttempts: data.max_attempts,
      attempts: data.transfer_attempts || 0,
    };
  }

  async function submitTransferTask(student, deliveryId, answers) {
    const run = await requireDelivery(student, deliveryId);
    const client = await pool.getConnection();
    try {
      await client.query("BEGIN");
      await client.query("SELECT id FROM resource_deliveries WHERE id=? AND student_id=? FOR UPDATE", [deliveryId, student.id]);
      const [row] = await client.query(
        `SELECT rd.id, rd.status, rd.package_id, rp.title, rp.package_code, rp.diagnostic_level,
                tt.id AS task_id, tt.questions, tt.passing_score, tt.max_attempts,
                lp.transfer_attempts, lp.score AS practice_score
         FROM resource_deliveries rd
         JOIN resource_packages rp ON rp.id=rd.package_id
         LEFT JOIN resource_transfer_tasks tt ON tt.package_id=rp.id
         LEFT JOIN resource_learning_progress lp ON lp.delivery_id=rd.id
         WHERE rd.id=? AND rd.student_id=?`,
        [deliveryId, student.id],
      );
      if (row.length === 0) throw new ResourceWorkspaceError(404, "资源学习任务不存在");
      const data = row[0];
      if (!data.task_id) throw new ResourceWorkspaceError(404, "该资源包暂无迁移任务");
      if (data.status !== "transfer_pending" && data.status !== "remediation") {
        throw new ResourceWorkspaceError(409, `当前状态(${data.status})不可提交迁移任务`);
      }

      const questions = parse(data.questions, []);
      if (!Array.isArray(answers) || answers.length !== questions.length) throw new ResourceWorkspaceError(400, "请完成全部迁移题目");

      let correct = 0;
      const details = questions.map((q, i) => {
        const ok = Number(answers[i]) === q.correctIndex;
        if (ok) correct += 1;
        return { questionId: q.id, correct: ok, correctIndex: q.correctIndex, explanation: q.explanation };
      });
      const score = Math.round(correct / questions.length * 100);
      const passed = score >= data.passing_score;
      const currentAttempts = (data.transfer_attempts || 0) + 1;

      let newStatus;
      if (passed) {
        newStatus = "completed";
      } else if (currentAttempts >= data.max_attempts) {
        newStatus = "escalated";
      } else {
        newStatus = "remediation";
      }

      await client.query(
        `INSERT INTO resource_learning_progress (delivery_id, read_point_ids_json, transfer_attempts, started_at)
         VALUES (?,'[]',?,NOW()) ON CONFLICT (delivery_id) DO UPDATE SET transfer_attempts=?`,
        [deliveryId, currentAttempts, currentAttempts],
      );
      await client.query("UPDATE resource_deliveries SET status=?, completed_at=? WHERE id=?",
        [newStatus, passed ? new Date() : null, deliveryId]);

      if (passed) {
        const practiceScore = data.practice_score || 80;
        const transferScore = score;
        const evidenceScore = Math.round(practiceScore * 0.3 + transferScore * 0.7);

        const capabilityCode = capabilityForResourceLevel(data.diagnostic_level);
        const [capNode] = await client.query("SELECT capability_code FROM capability_nodes WHERE capability_code=? LIMIT 1", [capabilityCode]);
        if (capNode.length === 0) {
          throw new ResourceWorkspaceError(409, `资源包能力映射不存在：${capabilityCode}`);
        }

        const [existingEvidence] = await client.query(
          "SELECT id FROM resource_capability_evidence WHERE delivery_id=? AND package_version='v1'",
          [deliveryId],
        );
        if (existingEvidence.length === 0) {
          await client.query(
            `INSERT INTO resource_capability_evidence (student_id, student_learning_run_id, capability_code, delivery_id, package_id, package_version, baseline_score, practice_score, transfer_score, evidence_score)
             VALUES (?,?,?,?,?,'v1',?,?,?,?)`,
            [student.id, run?.id || null, capabilityCode, deliveryId, data.package_id, 0, practiceScore, transferScore, evidenceScore],
          );
        }

        if (passed) {
          await client.query(
            "UPDATE learning_progress SET progress_percent=GREATEST(progress_percent,24), completed_stages=GREATEST(completed_stages,2) WHERE user_id=? AND unit_code=?",
            [student.id, run?.unit_code || "UNIT-04"],
          );
          if (run) await client.query("UPDATE student_learning_runs SET completion_percent=GREATEST(completion_percent,45),current_stage_code='preclass_map' WHERE id=?", [run.id]);
        }
      }

      if (newStatus === "escalated") {
        const [studentInfo] = await client.query("SELECT real_name, username, class_name FROM users WHERE id=?", [student.id]);
        const [teacher] = await client.query(
          "SELECT id FROM users WHERE role='teacher' AND (? = ANY(managed_classes) OR class_name=?) LIMIT 1",
          [studentInfo[0].class_name, studentInfo[0].class_name],
        );
        if (teacher.length > 0) {
          await client.query(
            `INSERT INTO learning_alerts (student_id, student_learning_run_id, unit_code, severity, stage_name, evidence_code, alert_type, message, detail, status, detected_at)
             VALUES (?, ?, ?,'urgent','资源迁移任务',?,'resource_escalation',?,?,?,NOW())
             ON CONFLICT DO NOTHING`,
            [student.id, run?.id || null, run?.unit_code || "UNIT-04", data.package_code,
             `${studentInfo[0].real_name}连续两次迁移任务未达标`,
             `${studentInfo[0].real_name}连续两次迁移任务未达标(最高${score}分)，建议面批或更换资源包`,
             'open'],
          );
        }
      }

      if (!passed) {
        await recordWrongQuestions(client, student.id, "resource_transfer", data.title,
          questions.map((q, i) => ({
            sourceKey: `transfer-${deliveryId}-q-${q.id}`,
            stem: q.stem, options: q.options,
            correctIndex: q.correctIndex, studentAnswerIndex: Number(answers[i]),
            correct: Number(answers[i]) === q.correctIndex,
            explanation: q.explanation, tags: ["迁移任务"],
            errorReason: `迁移任务第${currentAttempts}次未达标`,
          })),
          { studentLearningRunId: run?.id || null, unitCode: run?.unit_code || "UNIT-04" },
        );
      }

      await recalculateStudentCapabilities(client, student.id, { studentLearningRunId: run?.id || null });
      const closure = run ? await recalculateLearningRunClosure(client, run.id) : null;
      await client.query("COMMIT");

      return {
        score, correct, total: questions.length, passed, attempts: currentAttempts,
        maxAttempts: data.max_attempts, status: newStatus, closure,
        message: passed ? "迁移任务达标，资源补强完成！能力画像已更新" :
                 newStatus === "escalated" ? "迁移任务连续未达标，已转教师干预" :
                 `迁移任务未达标，还剩${data.max_attempts - currentAttempts}次机会`,
        details,
      };
    } catch (error) {
      await client.query("ROLLBACK"); throw error;
    } finally { client.release(); }
  }

  return { getKnowledgeCheck, submitKnowledgeCheck, submitPractice, getTransferTask, submitTransferTask };
}
