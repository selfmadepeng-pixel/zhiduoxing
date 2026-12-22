import { createAIClient, parseAiJson } from "./ai-client.mjs";

const unique = values => [...new Set(values.map(value => String(value || "").trim()).filter(Boolean))].slice(0, 3);
const cleanList = value => unique(Array.isArray(value) ? value : []);
const cleanText = (value, fallback, max = 180) => String(value || fallback).trim().slice(0, max);

export function buildFallbackLearningSummary({ score, caseTitle, questions = [], details = [] }) {
  const strengths = unique(questions.filter((_, index) => details[index]?.correct).map(question => question.knowledge_point || question.knowledgePoint));
  const reviewPoints = unique(questions.filter((_, index) => !details[index]?.correct).map(question => question.knowledge_point || question.knowledgePoint));
  const normalizedScore = Math.max(0, Math.min(100, Number(score) || 0));
  return {
    score: normalizedScore,
    overview: `你在“${caseTitle || "当前案例"}”课后练习中获得 ${normalizedScore} 分，已完成本轮知识核对。`,
    strengths: strengths.length ? strengths : ["已完成本轮案例练习"],
    reviewPoints,
    nextAction: reviewPoints.length ? `回看“${reviewPoints.join("、")}”相关错题解析，并用案例事实说明判断依据。` : "本轮判断较稳定，可以进入成长画像查看能力变化。",
    source: "rule",
  };
}

export function createLearningSummaryService(config = {}) {
  const client = config.client || createAIClient(config);
  return {
    async summarize(context) {
      const fallback = buildFallbackLearningSummary(context);
      if (!client.configured) return fallback;
      try {
        const learningEvidence = context.questions.map((question, index) => ({
          stem: question.stem,
          knowledgePoint: question.knowledge_point || question.knowledgePoint || "专业判断",
          correct: Boolean(context.details[index]?.correct),
        }));
        const response = await client.complete({
          messages: [
            { role: "system", content: "你是工程合同课程学习分析助手。只总结学生已经完成的练习，不重新出题、不修改成绩、不做空泛鼓励。输出严格 JSON。" },
            { role: "user", content: `根据当前案例和判分证据生成简短学习小结。返回 JSON：{"overview":"一句总体判断","strengths":["最多3项"],"reviewPoints":["最多3项"],"nextAction":"一条具体行动"}。案例：${context.caseTitle}；得分：${fallback.score}；逐题证据：${JSON.stringify(learningEvidence)}` },
          ],
          userId: `postclass-summary-${context.studentId || "student"}`,
          responseFormat: { type: "json_object" },
          temperature: 0.2,
          maxTokens: 400,
          timeoutMs: 12000,
        });
        const parsed = parseAiJson(response.content, "AI学习总结");
        return {
          score: fallback.score,
          overview: cleanText(parsed.overview, fallback.overview),
          strengths: cleanList(parsed.strengths).length ? cleanList(parsed.strengths) : fallback.strengths,
          reviewPoints: cleanList(parsed.reviewPoints),
          nextAction: cleanText(parsed.nextAction, fallback.nextAction),
          source: "ai",
        };
      } catch {
        return fallback;
      }
    },
  };
}
