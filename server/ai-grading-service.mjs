import { AIClientError, createAIClient, parseAiJson } from "./ai-client.mjs";

export class AIGradingError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const claimFields = ["eventOverview", "claimBasis", "timeCalculation", "costCalculation", "evidenceList", "claimRequest"];
const claimLabels = { eventOverview: "事件概述", claimBasis: "索赔依据", timeCalculation: "工期计算", costCalculation: "费用计算", evidenceList: "证据清单", claimRequest: "索赔请求" };
const clamp = (value, min, max) => Math.min(max, Math.max(min, Number(value) || 0));

export function buildRuleBasedReview(submission) {
  const claimForm = submission?.claimForm || {};
  const completedFields = claimFields.filter(field => String(claimForm[field] || "").trim().length >= 8);
  const missing = claimFields.filter(field => !completedFields.includes(field)).map(field => claimLabels[field]);
  const warmup = clamp(submission?.warmupScore, 0, 100);
  const knowledgeScore = clamp(Math.round(warmup * 0.22 + completedFields.length * 1.3), 0, 30);
  const timeAccurate = Number(submission?.timeClaimDays) === 9;
  const costAccurate = Number(submission?.costClaimAmount) === 3600;
  const abilityScore = clamp(Math.round(completedFields.length / claimFields.length * 34 + (timeAccurate ? 8 : 3) + (costAccurate ? 8 : 3)), 0, 50);
  const reflectionLength = String(submission?.reflection || "").replace(/\s+/g, "").length;
  const qualityScore = clamp(reflectionLength >= 35 ? 18 : reflectionLength >= 15 ? 14 : reflectionLength ? 10 : 6, 0, 20);
  const strengths = [completedFields.length === claimFields.length ? "申请书六项结构完整" : "已形成主要申请内容", timeAccurate && costAccurate ? "工期与费用结果和参考口径一致" : "已提交工期费用主张"];
  const risks = [!timeAccurate ? "工期主张需核对关键线路与共同延误" : "", !costAccurate ? "费用主张需核对数量、单价和费率" : "", missing.length ? `${missing.join("、")}仍需补充` : ""].filter(Boolean);
  return {
    knowledgeScore, abilityScore, qualityScore,
    comment: `${strengths.join("；")}。${risks.length ? `建议教师重点核对：${risks.join("；")}。` : "建议教师结合原始证据再核对事实与条款对应关系。"}`,
    strengths, risks, source: "rule", model: null, requiresTeacherReview: true,
  };
}

function normalizeSuggestion(value, fallback, model) {
  if (!value || typeof value !== "object") return fallback;
  return {
    knowledgeScore: clamp(value.knowledgeScore, 0, 30),
    abilityScore: clamp(value.abilityScore, 0, 50),
    qualityScore: clamp(value.qualityScore, 0, 20),
    comment: String(value.comment || fallback.comment).trim().slice(0, 1000),
    strengths: Array.isArray(value.strengths) ? value.strengths.map(String).slice(0, 4) : fallback.strengths,
    risks: Array.isArray(value.risks) ? value.risks.map(String).slice(0, 4) : fallback.risks,
    source: "ai", model, requiresTeacherReview: true,
  };
}

export function createAIGradingService(config = {}) {
  const client = config.client || createAIClient(config);
  return {
    configured: client.configured,
    async suggest({ submission, caseContext }) {
      const fallback = buildRuleBasedReview(submission);
      if (!client.configured) return fallback;
      try {
        const result = await client.complete({
          messages: [
            { role: "system", content: "你是工程索赔课程助教，只能依据给定案例、学生成果和量规提出批改建议。不得替教师作最终决定。输出严格JSON，不要Markdown。" },
            { role: "user", content: `请按知识掌握0-30、岗位能力0-50、职业素养0-20给出建议分，并指出2项优点和最多3项风险。重点核对事实-条款-证据链、工期费用计算和职业诚信。返回 {"knowledgeScore":0,"abilityScore":0,"qualityScore":0,"comment":"","strengths":[],"risks":[]}。案例：${JSON.stringify(caseContext || {})}；学生成果：${JSON.stringify(submission || {})}` },
          ],
          userId: `teacher-ai-review-${submission?.id || "draft"}`,
          responseFormat: { type: "json_object" },
          temperature: 0.2,
          timeoutMs: 60000,
        });
        return normalizeSuggestion(parseAiJson(result.content, "AI批阅"), fallback, result.model);
      } catch (error) {
        if (error instanceof SyntaxError) throw new AIGradingError(502, "AI 批改建议格式异常，请重试");
        if (error instanceof AIClientError) throw new AIGradingError(error.status, error.message);
        throw error;
      }
    },
  };
}
