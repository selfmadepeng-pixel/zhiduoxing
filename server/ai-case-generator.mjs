import { createAIClient, AIClientError, parseAiJson } from "./ai-client.mjs";

export class CaseGenerationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function cleanText(value, fallback = "") {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function cleanList(value, limit) {
  return Array.isArray(value) ? value.slice(0, limit) : [];
}

export function createCaseGenerator(config = {}) {
  const client = config.client || createAIClient(config);

  async function generate({ topic, focus }) {
    if (!client.configured) throw new CaseGenerationError(503, "AI 服务尚未完成配置");
    const prompt = `请联网检索近期工程建设、招投标、工程合同或造价管理领域的热点争议，并生成一个适合高职/本科工程管理课程的完整业务案例。
教师关注主题：${cleanText(topic, "近期工程合同与造价争议")}
教学侧重点：${cleanText(focus, "证据链、合同风险分配与多方协商")}
必须基于可核验的公开热点进行教学化改编，不得照搬真实主体名称，不得虚构法律条文编号或裁判结论。事实不确定处标注“待教师核验”。
只输出合法 JSON，结构严格为：
{"hotTopic":"热点来源概括","projectName":"虚构项目名","disputeTitle":"争议标题","contractName":"合同名称","contractAmount":数字,"claimAmount":数字,"roleTitle":"学生岗位","background":"不少于220字的项目背景与争议经过","deliverableName":"岗位成果名称","deliverableFormat":"成果格式","status":"当前业务状态","learningObjectives":["目标1","目标2","目标3"],"parties":[{"role":"角色","name":"虚构主体名","stance":"立场与利益诉求"}],"events":[{"date":"MM.DD","title":"事件名","detail":"不少于35字的事实细节"}],"evidence":[{"code":"E01","name":"材料名","source":"材料来源","purpose":"证明目的","status":"verified或review或missing"}],"tasks":["研判任务1","研判任务2","研判任务3"],"sourceNotes":["公开热点线索或来源说明"]}
数组要求：参与方3个、事件4至6个、证据4至6份、任务3个。金额单位为万元。`;
    let response;
    try {
      response = await client.complete({
        messages: [
          { role: "system", content: "你是工程管理专业的案例教研专家。你必须联网核验热点并输出可解析的 JSON。" },
          { role: "user", content: prompt },
        ],
        userId: "teacher-case-generator",
        enableSearch: true,
        temperature: 0.55,
        responseFormat: { type: "json_object" },
        timeoutMs: 90000,
      });
    } catch (error) {
      if (error instanceof AIClientError) {
        console.error("AI case generation failed", { status: error.status, provider: client.provider, details: error.details });
        throw new CaseGenerationError(error.status, error.message);
      }
      throw error;
    }
    let result;
    try {
      result = parseAiJson(response.content || "", "AI案例生成");
    } catch {
      throw new CaseGenerationError(502, "AI 返回的案例结构不完整，请重新生成");
    }
    const parties = cleanList(result.parties, 4).filter(item => item?.role && item?.name && item?.stance);
    const events = cleanList(result.events, 6).filter(item => item?.date && item?.title && item?.detail);
    const evidence = cleanList(result.evidence, 6).filter(item => item?.name && item?.source && item?.purpose)
      .map((item, index) => ({ ...item, code: `E${String(index + 1).padStart(2, "0")}`, status: ["verified", "review", "missing"].includes(item.status) ? item.status : "review" }));
    if (cleanText(result.background).length < 120 || parties.length < 2 || events.length < 3 || evidence.length < 3) {
      throw new CaseGenerationError(502, "AI 生成的案例信息量不足，请调整主题后重试");
    }
    return {
      hotTopic: cleanText(result.hotTopic, cleanText(topic)), projectName: cleanText(result.projectName, "热点工程项目"),
      disputeTitle: cleanText(result.disputeTitle, "工程合同争议"), contractName: cleanText(result.contractName, "建设工程施工合同"),
      contractAmount: Math.max(1, Number(result.contractAmount) || 1000), claimAmount: Math.max(0, Number(result.claimAmount) || 50),
      roleTitle: cleanText(result.roleTitle, "项目合约专员"), background: cleanText(result.background),
      deliverableName: cleanText(result.deliverableName, "工程争议研判意见"), deliverableFormat: cleanText(result.deliverableFormat, "一页研判单 + 5 分钟汇报"),
      status: cleanText(result.status, "待形成专业研判"), learningObjectives: cleanList(result.learningObjectives, 4).map(String),
      parties, events, evidence, tasks: cleanList(result.tasks, 4).map(String), sourceNotes: cleanList(result.sourceNotes, 5).map(String),
      model: response.model,
    };
  }

  return { generate, configured: client.configured, provider: client.provider };
}
