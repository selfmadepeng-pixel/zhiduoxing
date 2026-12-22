import { createAIClient, AIClientError, parseAiJson } from "./ai-client.mjs";

export class QuestionGenerationError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function validateQuestions(value, count, presentationType) {
  if (!value || !Array.isArray(value.questions) || value.questions.length < count) {
    throw new QuestionGenerationError(502, "AI 返回的题目结构不完整，请稍后重试");
  }
  return value.questions.slice(0, count).map((question, index) => {
    const options = Array.isArray(question.options) ? question.options.map(String).filter(Boolean).slice(0, 4) : [];
    const correctIndex = Number(question.correctIndex);
    const correctAnswers = Array.isArray(question.correctAnswers) ? [...new Set(question.correctAnswers.map(Number).filter(Number.isInteger))] : [];
    const numericAnswer = Number(question.numericAnswer);
    const expectedOptions = presentationType === "judgment" ? 2 : presentationType === "calculation" ? 0 : 4;
    const answerValid = presentationType === "calculation"
      ? Number.isFinite(numericAnswer)
      : presentationType === "multiple_choice"
        ? correctAnswers.length >= 2 && correctAnswers.every(item => item >= 0 && item < options.length)
        : presentationType === "evidence_order"
          ? options.length === 4
          : Number.isInteger(correctIndex) && correctIndex >= 0 && correctIndex < options.length;
    if (!String(question.stem || "").trim() || options.length !== expectedOptions || !answerValid) {
      throw new QuestionGenerationError(502, `AI 返回的第 ${index + 1} 题格式不正确`);
    }
    const difficulty = ["foundation", "growth", "advanced"].includes(question.difficulty) ? question.difficulty : "growth";
    return {
      stem: String(question.stem).trim(), options, correctIndex: Number.isInteger(correctIndex) ? correctIndex : 0, correctAnswers: presentationType === "evidence_order" ? [0, 1, 2, 3] : correctAnswers, difficulty,
      answerType: presentationType === "calculation" ? "calculation" : "single_choice",
      numericAnswer: presentationType === "calculation" ? numericAnswer : null,
      answerUnit: presentationType === "calculation" ? String(question.answerUnit || "").trim().slice(0, 40) : "",
      answerTolerance: presentationType === "calculation" ? Math.max(0, Number(question.answerTolerance ?? 0.01) || 0) : 0.01,
      explanation: String(question.explanation || "请结合案例事实、合同条款与证据目的复核。 ").trim(),
      tags: Array.isArray(question.tags) ? question.tags.map(String).slice(0, 4) : ["案例研判"],
      questionKind: question.questionKind === "transfer" ? "transfer" : "concept",
      knowledgePoint: String(question.knowledgePoint || "专业判断").trim().slice(0, 80),
    };
  });
}

export function balanceGeneratedAnswerPositions(questions, presentationType) {
  if (!["single_choice", "judgment", "multiple_choice"].includes(presentationType)) return questions;
  return questions.map((question, questionIndex) => {
    const optionCount = question.options.length;
    if (!optionCount) return question;
    const currentCorrect = Number.isInteger(question.correctIndex) ? question.correctIndex : 0;
    const shift = presentationType === "multiple_choice"
      ? questionIndex % optionCount
      : ((questionIndex % optionCount) - currentCorrect + optionCount) % optionCount;
    if (shift === 0) return question;
    const options = new Array(optionCount);
    question.options.forEach((option, optionIndex) => { options[(optionIndex + shift) % optionCount] = option; });
    return {
      ...question,
      options,
      correctIndex: (currentCorrect + shift) % optionCount,
      correctAnswers: question.correctAnswers.map(answer => (answer + shift) % optionCount).sort((a, b) => a - b),
    };
  });
}

export function createQuestionGenerator(config = {}) {
  const client = config.client || createAIClient(config);
  return {
    configured: client.configured,
    provider: client.provider,
    async generate(businessCase, requested = {}, existingStems = []) {
      if (!client.configured) throw new QuestionGenerationError(503, "AI 出题服务尚未配置");
      const count = Math.min(10, Math.max(1, Number(requested.count) || 5));
      const purposeLabels = { diagnosis: "课前诊断", gate: "课中关卡", remediation: "同源补强", transfer: "迁移挑战" };
      const typeLabels = { judgment: "判断题", single_choice: "单选题", multiple_choice: "多选题", calculation: "计算题", evidence_order: "证据排序题" };
      const purpose = purposeLabels[requested.purpose] || purposeLabels.diagnosis;
      const questionType = typeLabels[requested.questionType] || typeLabels.single_choice;
      const presentationType = Object.hasOwn(typeLabels, requested.questionType) ? requested.questionType : "single_choice";
      const knowledgePoint = String(requested.knowledgePoint || "索赔程序与证据").trim().slice(0, 80);
      const difficulty = ["foundation", "growth", "advanced"].includes(requested.difficulty) ? requested.difficulty : "混合难度";
      const isCommon = !businessCase;
      const scopeInstruction = isCommon
        ? "生成可跨案例复用的通用题。题干必须自足，不引用“本案例”“上述材料”等缺失上下文，也不得编造具体项目事实。"
        : "题目必须依据案例信息，考查事实识别、条款适用、证据目的和反方检验，不得编造标准答案之外的新事实。";
      const sourceInstruction = isCommon
        ? `围绕核心知识点“${knowledgePoint}”生成${count}道${purpose}通用题`
        : `基于以下已发布业务案例生成${count}道${purpose}题`;
      let response;
      try {
        response = await client.complete({
          messages: [
            { role: "system", content: `你是工程合同课程教研专家。请输出严格 JSON，禁止输出 Markdown。${scopeInstruction}` },
            { role: "user", content: `${sourceInstruction}。教师指定题型为“${questionType}”，核心知识点为“${knowledgePoint}”，难度为“${difficulty}”。严格按题型返回：判断题 options 仅2项并给 correctIndex；单选题 options 4项并给 correctIndex；多选题 options 4项并给 correctAnswers（至少2项）；计算题 options 为空并给 numericAnswer、answerUnit、answerTolerance；证据排序题 options 按正确顺序给4项。返回 JSON：{\"questions\":[{\"knowledgePoint\":\"\",\"questionKind\":\"concept|transfer\",\"stem\":\"\",\"options\":[],\"correctIndex\":0,\"correctAnswers\":[],\"numericAnswer\":null,\"answerUnit\":\"\",\"answerTolerance\":0.01,\"difficulty\":\"foundation|growth|advanced\",\"explanation\":\"\",\"tags\":[\"${questionType}\",\"${purpose}\"]}]}。${isCommon ? "" : `案例：${JSON.stringify(businessCase)}`}${existingStems.length ? `\n以下题目已存在于题库，请勿生成题干相同或高度相似的题目：\n${existingStems.slice(0, 40).map((s, i) => `${i + 1}. ${String(s).slice(0, 120)}`).join("\n")}` : ""}` },
          ],
          userId: "teacher-question-generator",
          responseFormat: { type: "json_object" },
          timeoutMs: 60000,
        });
      } catch (error) {
        if (error instanceof AIClientError) throw new QuestionGenerationError(error.status, error.message);
        throw error;
      }
      try { return balanceGeneratedAnswerPositions(validateQuestions(parseAiJson(response.content, "AI出题"), count, presentationType), presentationType); }
      catch (error) { if (error instanceof QuestionGenerationError) throw error; throw new QuestionGenerationError(502, "AI 返回内容无法解析，请重试"); }
    },
  };
}
