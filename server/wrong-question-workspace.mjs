export class WrongQuestionWorkspaceError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

import { recalculateStudentCapabilities } from "./capability-score-service.mjs";
import { recalculateLearningRunClosure } from "./learning-run-closure-service.mjs";

function parse(value, fallback = []) {
  if (value == null) return fallback;
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

const seededWrongQuestions = [
  {
    key: "seed-claim-notice", sourceTitle: "工单 5.2.2 · 课前诊断", tag: "索赔程序",
    question: "承包人发现可索赔事件后，按照工单中的程序时钟，首先应在多少天内提交索赔意向通知？",
    options: ["7 天", "14 天", "28 天", "56 天"], correctIndex: 2, studentAnswerIndex: 1,
    explanation: "工单把 28 天设为第一道程序门槛：先提交索赔意向通知，再持续留存同期记录。",
    reason: "把过程记录周期误当成索赔意向通知时限。",
    variants: [
      { stem: "事件发生后第 30 天才首次提交索赔意向，首先应审查哪一项？", options: ["费用金额", "程序是否逾期", "企业资质", "发票税率"], correctIndex: 1, explanation: "应先核验是否跨过 28 天程序时限，再进入实体判断。" },
      { stem: "关于 28 天索赔程序，最专业的处理顺序是？", options: ["先算钱再找条款", "口头说明即可", "通知—记录—报告—复核", "只提交最终报告"], correctIndex: 2, explanation: "程序闭环应留下通知、同期记录、正式报告和复核证据。" },
    ],
  },
  {
    key: "seed-claim-days", sourceTitle: "专属资源包 · 工期费用计算", tag: "工期计算",
    question: "软弱夹层 5 天、异常暴雨 3 天、道路抢修 1 天，且均经责任与关键线路核验，可索赔工期合计为多少？",
    options: ["5 天", "8 天", "9 天", "11 天"], correctIndex: 2, studentAnswerIndex: 3,
    explanation: "三个符合条件且不重叠的事件合计为 5 + 3 + 1 = 9 天。",
    reason: "未排除重复影响，直接把所有停工天数叠加。",
    variants: [
      { stem: "设计变更 4 天与停电 2 天均影响关键线路且不重叠，可索赔工期为？", options: ["2 天", "4 天", "6 天", "8 天"], correctIndex: 2, explanation: "两项影响经核验后不重叠，4 + 2 = 6 天。" },
      { stem: "两个事件各影响关键线路 5 天，其中 3 天完全重叠，合计影响为？", options: ["5 天", "7 天", "8 天", "10 天"], correctIndex: 1, explanation: "需要扣除 3 天重叠影响，5 + 5 - 3 = 7 天。" },
    ],
  },
  {
    key: "seed-evidence-purpose", sourceTitle: "案例题库 · 证据链", tag: "证据目的",
    question: "变更签证缺失时，现场日志、影像和往来函件最适合共同证明什么？",
    options: ["企业利润水平", "变更事实、发生时间与指令关联", "合同已经无效", "对方必然同意金额"], correctIndex: 1, studentAnswerIndex: 3,
    explanation: "间接证据用于补强变更事实链，但不能单独替代金额计算或对方合意。",
    reason: "把证据能够证明的范围扩大成对索赔金额的当然认可。",
    variants: [
      { stem: "采购锁价记录最主要用于检验哪一项？", options: ["项目名称", "合理采购与减损义务", "合同签署日期", "工程地点"], correctIndex: 1, explanation: "锁价与询价记录用于判断当事人是否采取合理措施控制损失。" },
      { stem: "官方价格指数可以直接证明承包人的实际采购成本吗？", options: ["可以，二者完全相同", "不可以，它主要证明市场变化", "可以，不需要发票", "只要上涨就可以"], correctIndex: 1, explanation: "指数证明市场趋势，实际成本仍需采购合同、发票和付款记录。" },
    ],
  },
];

function buildFallbackVariants(item) {
  const tag = String(item.tags?.[0] || "专业判断");
  if (tag.includes("程序") || tag.includes("时限")) return [
    { questionType:"single_choice", stem:"索赔事件发生后第 30 天才首次通知，审查人员应先核验什么？", options:["费用金额","是否超过通知时限","企业资质","发票税率"], correctIndex:1, explanation:"应先核验程序是否跨过通知时限，再进入实体判断。" },
    { questionType:"evidence_order", stem:"请选择正确的索赔程序证据顺序。", options:["通知→同期记录→正式报告→复核","计算→结论→通知→记录","口头说明→最终报告→补通知","先结算→再补全部程序"], correctIndex:0, explanation:"通知、同期记录、正式报告和复核构成可追溯程序链。" },
  ];
  if (tag.includes("工期") || tag.includes("延误")) return [
    { questionType:"calculation", stem:"设计变更影响关键线路 4 天，停电影响 2 天且不重叠，可索赔工期为？", options:["2 天","4 天","6 天","8 天"], correctIndex:2, explanation:"两项影响不重叠，4 + 2 = 6 天。" },
    { questionType:"single_choice", stem:"两个事件各影响关键线路 5 天，其中 3 天重叠，合计影响为？", options:["5 天","7 天","8 天","10 天"], correctIndex:1, explanation:"需要扣除重叠的 3 天，5 + 5 - 3 = 7 天。" },
  ];
  if (tag.includes("费用") || tag.includes("计算")) return [
    { questionType:"calculation", stem:"抢修投入 12 工日，单价 150 元/工日，综合费率 20%，费用为？", options:["1800 元","2160 元","2250 元","2700 元"], correctIndex:1, explanation:"12 × 150 ×（1 + 20%）= 2160 元。" },
    { questionType:"single_choice", stem:"费用计算结果要具备可复核性，最少还应标明什么？", options:["汇报人姓名","数量、单价、费率与凭证来源","页面颜色","企业排名"], correctIndex:1, explanation:"计算必须能回到数量、单价、费率和证据来源。" },
  ];
  return [
    { questionType:"single_choice", stem:`在新的争议事实中复核“${tag}”，最先应确认哪类边界？`, options:["事实、责任与合同依据","汇报排版","企业规模","项目宣传口径"], correctIndex:0, explanation:"同一方法迁移到新场景时，仍要先确认事实、责任和合同依据。" },
    { questionType:"evidence_order", stem:"把证据审查步骤排成正确顺序。", options:["事实→规则→证据→结论","结论→金额→事实→规则","金额→结论→证据→事实","证据→结论→规则→事实"], correctIndex:0, explanation:"先识别事实，再匹配规则和证据，最后形成结论。" },
  ];
}

export async function seedWrongQuestions(pool) {
  const [[student]] = await pool.query("SELECT id FROM users WHERE username='20264001' AND role='student' LIMIT 1");
  if (!student) return;
  for (const item of seededWrongQuestions) {
    await pool.execute(
      `INSERT IGNORE INTO student_wrong_questions
       (student_id,source_type,source_key,source_title,question_text,options_json,correct_index,student_answer_index,explanation,tags_json,error_reason,wrong_count,variants_json,status,last_wrong_at)
       VALUES (?,'manual',?,?,?,?,?,?,?,?,?,1,?,'open',CURRENT_TIMESTAMP - INTERVAL '2 day')
      `,
      [student.id, item.key, item.sourceTitle, item.question, JSON.stringify(item.options), item.correctIndex, item.studentAnswerIndex, item.explanation, JSON.stringify([item.tag]), item.reason, JSON.stringify(item.variants)],
    );
  }
  const [[count]] = await pool.execute("SELECT COUNT(*) total FROM student_wrong_questions WHERE student_id=? AND status='open'", [student.id]);
  await pool.execute("UPDATE learning_progress SET wrong_count=? WHERE user_id=? AND unit_code='UNIT-04'", [Number(count.total), student.id]);
}

export async function recordWrongQuestions(pool, studentId, sourceType, sourceTitle, questions, options = {}) {
  const learningRunId = options.studentLearningRunId || null;
  const unitCode = options.unitCode || "UNIT-04";
  for (const item of questions) {
    if (item.correct) continue;
    const variants = Array.isArray(item.variants) && item.variants.length ? item.variants : buildFallbackVariants(item);
    const sourceKey = String(item.sourceKey);
    const params = learningRunId
      ? [studentId, learningRunId, sourceType, sourceKey]
      : [studentId, sourceType, sourceKey];
    const [[existing]] = await pool.execute(
      `SELECT id FROM student_wrong_questions WHERE student_id=? ${learningRunId ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"} AND source_type=? AND source_key=? LIMIT 1`,
      params,
    );
    if (existing) {
      await pool.execute(
        `UPDATE student_wrong_questions SET student_answer_index=?,explanation=?,error_reason=?,wrong_count=wrong_count+1,
           variants_json=?,status='open',mastered_at=NULL,resolution_status='open',resolution_note=NULL,
           resolved_by=NULL,resolved_at=NULL,practice_attempts=0,teacher_attention_at=NULL,last_wrong_at=NOW() WHERE id=?`,
        [Number(item.studentAnswerIndex), item.explanation, item.errorReason || "需要重新核验证据与判断依据。", JSON.stringify(variants), existing.id],
      );
    } else {
      await pool.execute(
        `INSERT INTO student_wrong_questions
         (student_id,student_learning_run_id,source_type,source_key,source_title,question_text,options_json,correct_index,student_answer_index,explanation,tags_json,error_reason,wrong_count,variants_json,status,last_wrong_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,?,'open',NOW())`,
        [studentId, learningRunId, sourceType, sourceKey, sourceTitle, item.stem, JSON.stringify(item.options), Number(item.correctIndex), Number(item.studentAnswerIndex), item.explanation, JSON.stringify(item.tags || ["待归因"]), item.errorReason || "需要重新核验证据与判断依据。", JSON.stringify(variants)],
      );
    }
  }
  const [[count]] = await pool.execute(
    `SELECT COUNT(*) total FROM student_wrong_questions WHERE student_id=? AND status='open' ${learningRunId ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"}`,
    learningRunId ? [studentId, learningRunId] : [studentId],
  );
  await pool.execute("UPDATE learning_progress SET wrong_count=? WHERE user_id=? AND unit_code=?", [Number(count.total), studentId, unitCode]);
}

function formatRow(row) {
  return {
    id: Number(row.id), sourceType: row.source_type, sourceTitle: row.source_title,
    stem: row.question_text, options: parse(row.options_json), correctIndex: Number(row.correct_index),
    studentAnswerIndex: row.student_answer_index == null ? null : Number(row.student_answer_index),
    explanation: row.explanation, tags: parse(row.tags_json), errorReason: row.error_reason,
    wrongCount: Number(row.wrong_count), variants: parse(row.variants_json), status: row.status,
    practiceAttempts:Number(row.practice_attempts||0),teacherAttentionAt:row.teacher_attention_at,
    resolutionStatus: row.resolution_status || (row.status === "mastered" ? "achieved" : "open"),
    resolutionNote: row.resolution_note || null, resolvedAt: row.resolved_at || null,
    lastWrongAt: row.last_wrong_at, masteredAt: row.mastered_at,
  };
}

export function createWrongQuestionWorkspace(pool, teachingRunWorkspace = null) {
  async function currentRun(student) {
    return teachingRunWorkspace ? teachingRunWorkspace.requireCurrentStudentRun(student) : null;
  }

  async function list(student) {
    const run = await currentRun(student);
    const [rows] = await pool.execute(
      `SELECT * FROM student_wrong_questions WHERE student_id=? ${run ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"} ORDER BY status='open' DESC,last_wrong_at DESC,id DESC`,
      run ? [student.id, run.id] : [student.id],
    );
    return { wrongQuestions: rows.map(formatRow), openCount: rows.filter(row => row.status === "open" && !["achieved", "carry_forward"].includes(row.resolution_status)).length };
  }
  async function getPractice(student, id) {
    const run = await currentRun(student);
    const [[row]] = await pool.execute(`SELECT * FROM student_wrong_questions WHERE id=? AND student_id=? ${run ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"}`, run ? [id, student.id, run.id] : [id, student.id]);
    if (!row) throw new WrongQuestionWorkspaceError(404, "错题不存在或已不属于当前学生");
    const item = formatRow(row);
    if(item.resolutionStatus!=="open")throw new WrongQuestionWorkspaceError(409,"该错题已经完成巩固");
    if(item.practiceAttempts>=2)throw new WrongQuestionWorkspaceError(409,"两次练习已结束，请回到错题页查看原题、答案与解析");
    const typeLabels={single_choice:"单选判断",calculation:"计算题",evidence_order:"证据排序"};
    return { practice: { wrongQuestionId: item.id, sourceTitle: item.sourceTitle, tag: item.tags[0] || "同源重练", attempt:item.practiceAttempts+1,maxAttempts:2,questions: item.variants.map((variant, index) => {const questionType=variant.questionType||"single_choice";return { id: index + 1, questionType, stem:`【${typeLabels[questionType]}】${variant.stem}`, options: variant.options }}) } };
  }
  async function submitPractice(student, id, body) {
    const run = await currentRun(student);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[row]] = await connection.execute(`SELECT * FROM student_wrong_questions WHERE id=? AND student_id=? ${run ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"} FOR UPDATE`, run ? [id, student.id, run.id] : [id, student.id]);
      if (!row) throw new WrongQuestionWorkspaceError(404, "错题不存在或已不属于当前学生");
      if((row.resolution_status||"open")!=="open")throw new WrongQuestionWorkspaceError(409,"该错题已经完成巩固");
      if(Number(row.practice_attempts||0)>=2)throw new WrongQuestionWorkspaceError(409,"两次练习已结束，请回到错题页查看原题、答案与解析");
      const variants = parse(row.variants_json);
      const answers = Array.isArray(body.answers) ? body.answers.map(Number) : [];
      if (!variants.length || answers.length !== variants.length) throw new WrongQuestionWorkspaceError(400, "请完成全部同源题后再提交");
      const details = variants.map((variant, index) => ({ questionId: index + 1, correct: answers[index] === Number(variant.correctIndex), correctIndex: Number(variant.correctIndex), explanation: variant.explanation }));
      const correct = details.filter(item => item.correct).length;
      const score = Math.round(correct / variants.length * 100);
      const attempt=Number(row.practice_attempts||0)+1;
      if (score === 100) await connection.execute("UPDATE student_wrong_questions SET status='mastered',practice_attempts=?,mastered_at=NOW(),resolution_status='achieved',resolution_note='学生同源重练通过',resolved_at=NOW() WHERE id=? AND student_id=?", [attempt,id, student.id]);
      else await connection.execute("UPDATE student_wrong_questions SET practice_attempts=?,resolution_status='open',teacher_attention_at=NULL WHERE id=? AND student_id=?",[attempt,id,student.id]);
      const selfReview=score<100&&attempt>=2;
      const [[count]] = await connection.execute(`SELECT COUNT(*) total FROM student_wrong_questions WHERE student_id=? AND status='open' AND COALESCE(resolution_status,'open')='open' ${run ? "AND student_learning_run_id=?" : "AND student_learning_run_id IS NULL"}`, run ? [student.id, run.id] : [student.id]);
      await connection.execute("UPDATE learning_progress SET wrong_count=? WHERE user_id=? AND unit_code=?", [Number(count.total), student.id, run?.unit_code || "UNIT-04"]);
      await recalculateStudentCapabilities(connection, student.id, { studentLearningRunId: run?.id || null });
      const closure = run ? await recalculateLearningRunClosure(connection, run.id) : null;
      await connection.commit();
      return { score, correct, total: variants.length, mastered: score === 100,attempt,maxAttempts:2,selfReview, details, closure, message: score === 100 ? "同源重练全部正确，错题已销题，能力分已更新" : selfReview?"两次练习已结束，请回到错题页对照原题、答案和解析自行回顾":`本次 ${score} 分，请根据解析完成最后一次练习` };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  return { list, getPractice, submitPractice };
}
