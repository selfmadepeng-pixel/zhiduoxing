import { LLMClient, Config, APIError } from "coze-coding-dev-sdk";

export class AIClientError extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function compactUserId(value) {
  const normalized = String(value || "zhiduoxing-user").replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 64);
  return normalized || "zhiduoxing-user";
}

function mergedCozePrompt(messages) {
  return messages.map(message => {
    const label = message.role === "system" ? "系统任务与约束" : message.role === "assistant" ? "既往助教回应" : "用户输入";
    return `【${label}】\n${String(message.content || "").trim()}`;
  }).filter(block => block.trim()).join("\n\n");
}

function parseCozeStream(text) {
  let eventName = "";
  let deltaReply = "";
  let completedReply = "";
  let usage = null;
  let remoteError = null;

  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
      continue;
    }
    if (!line.startsWith("data:")) continue;
    const rawData = line.slice(5).trim();
    if (!rawData || rawData === "[DONE]") continue;
    let data;
    try {
      data = JSON.parse(rawData);
    } catch {
      continue;
    }
    if (eventName === "conversation.message.delta" && data?.role === "assistant" && (!data.type || data.type === "answer")) {
      deltaReply += data.content || "";
    }
    if (eventName === "conversation.message.completed" && data?.role === "assistant" && (!data.type || data.type === "answer")) {
      completedReply = data.content || completedReply;
    }
    if (eventName === "conversation.chat.completed") {
      usage = data?.usage ? {
        promptTokens: Number(data.usage.input_count || 0),
        completionTokens: Number(data.usage.output_count || 0),
        totalTokens: Number(data.usage.token_count || 0),
      } : null;
      if (data?.last_error?.code) remoteError = data.last_error;
    }
    if (eventName === "conversation.chat.failed" || eventName === "error") {
      remoteError = data?.last_error || data;
    }
  }

  if (remoteError) {
    throw new AIClientError(502, "Coze 智能体调用失败", { code: remoteError.code, message: remoteError.msg });
  }
  const content = (deltaReply || completedReply).trim();
  if (!content) throw new AIClientError(502, "Coze 智能体没有返回有效内容");
  return { content, usage };
}

export function createAIClient(config = {}) {
  const cozeToken = config.cozeToken || process.env.COZE_API_TOKEN || "";
  const cozeBotId = config.cozeBotId || process.env.COZE_BOT_ID || "";
  const cozeBaseUrl = (config.cozeBaseUrl || process.env.COZE_API_BASE || "https://api.coze.cn").replace(/\/$/, "");
  const compatibleKey = config.apiKey || process.env.AI_API_KEY || "";
  const compatibleBaseUrl = (config.baseUrl || process.env.AI_BASE_URL || "").replace(/\/$/, "");
  const compatibleModel = config.model || process.env.AI_MODEL || "doubao-seed-2-0-lite-260215";
  const configuredProvider = String(config.provider || process.env.AI_PROVIDER || "sdk").toLowerCase();
  const provider = configuredProvider || (cozeToken && cozeBotId ? "coze" : "compatible");
  const configured = provider === "coze" ? Boolean(cozeToken && cozeBotId)
    : provider === "sdk" ? true
    : Boolean(compatibleKey && compatibleBaseUrl);
  const model = provider === "coze" ? "coze-agent" : provider === "sdk" ? compatibleModel : compatibleModel;

  let sdkClient = null;
  if (provider === "sdk") {
    try {
      sdkClient = new LLMClient(new Config());
    } catch (e) {
      console.error("[AI] Failed to initialize SDK client:", e.message);
    }
  }

  // AI 并发闸：限制同时在飞的 AI 请求数，超出的排队，避免高并发压垮 AI 服务/上游连接
  const AI_MAX_CONCURRENT = Math.max(1, Number(process.env.AI_MAX_CONCURRENT || 6));
  let aiInflight = 0;
  const aiWaitQueue = [];
  const acquireAiSlot = () => {
    if (aiInflight < AI_MAX_CONCURRENT) { aiInflight += 1; return Promise.resolve(); }
    return new Promise(resolve => aiWaitQueue.push(resolve));
  };
  const releaseAiSlot = () => {
    const next = aiWaitQueue.shift();
    if (next) next(); else aiInflight -= 1;
  };

  async function completeInternal({ messages, userId, temperature = 0.6, maxTokens, responseFormat, enableSearch = false, timeoutMs = 45000 }) {
    if (!Array.isArray(messages) || !messages.length) throw new AIClientError(400, "AI 请求内容不能为空");
    if (!configured) throw new AIClientError(503, "AI 服务尚未完成配置");

    if (provider === "sdk") {
      if (!sdkClient) throw new AIClientError(503, "AI SDK 客户端未初始化");
      try {
        const llmConfig = { model, temperature };
        if (responseFormat?.type === "json_object") {
          llmConfig.thinking = "disabled";
        }
        const response = await sdkClient.invoke(messages, llmConfig);
        const content = String(response.content || "").trim();
        if (!content) throw new AIClientError(502, "AI 服务没有返回有效内容");
        return { content, model, provider, usage: null };
      } catch (error) {
        if (error instanceof AIClientError) throw error;
        if (error instanceof APIError) {
          throw new AIClientError(502, `AI 服务请求失败（${error.statusCode}）`, { message: error.message });
        }
        const timedOut = error?.name === "AbortError" || error?.name === "TimeoutError";
        throw new AIClientError(502, timedOut ? "AI 思考超时，请稍后重试" : "暂时无法连接 AI 服务");
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      if (provider === "coze") {
        const response = await fetch(`${cozeBaseUrl}/v3/chat`, {
          method: "POST",
          headers: { Authorization: `Bearer ${cozeToken}`, "Content-Type": "application/json", Accept: "text/event-stream" },
          body: JSON.stringify({
            bot_id: cozeBotId,
            user_id: compactUserId(userId),
            stream: true,
            auto_save_history: false,
            additional_messages: [{ role: "user", content: mergedCozePrompt(messages), content_type: "text" }],
          }),
          signal: controller.signal,
        });
        const body = await response.text();
        if (!response.ok) {
          throw new AIClientError(502, `Coze 智能体请求失败（${response.status}）`, { response: body.slice(0, 500) });
        }
        return { ...parseCozeStream(body), model, provider };
      }

      const requestBody = { model: compatibleModel, messages, temperature };
      if (Number.isFinite(maxTokens)) requestBody.max_tokens = maxTokens;
      if (responseFormat) requestBody.response_format = responseFormat;
      if (enableSearch) requestBody.enable_search = true;
      const response = await fetch(`${compatibleBaseUrl}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${compatibleKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload) {
        throw new AIClientError(502, `兼容模型请求失败（${response.status}）`, {
          requestId: payload?.request_id || payload?.id,
          code: payload?.error?.code,
        });
      }
      const content = payload?.choices?.[0]?.message?.content?.trim();
      if (!content) throw new AIClientError(502, "AI 服务没有返回有效内容");
      return {
        content,
        model: payload.model || compatibleModel,
        provider,
        usage: payload.usage ? {
          promptTokens: Number(payload.usage.prompt_tokens || 0),
          completionTokens: Number(payload.usage.completion_tokens || 0),
          totalTokens: Number(payload.usage.total_tokens || 0),
        } : null,
      };
    } catch (error) {
      if (error instanceof AIClientError) throw error;
      const timedOut = error?.name === "AbortError" || error?.name === "TimeoutError";
      throw new AIClientError(502, timedOut ? "AI 思考超时，请稍后重试" : "暂时无法连接 AI 服务");
    } finally {
      clearTimeout(timer);
    }
  }

  // 限流入口：获取并发槽后才真正调用底层实现，结束（含异常）必释放
  async function complete(options) {
    await acquireAiSlot();
    try { return await completeInternal(options); }
    finally { releaseAiSlot(); }
  }

  // 流式输出：逐块 yield 文本增量（SSE/打字机场景使用）。
  // sdk provider 真流式（LLMClient.stream AsyncGenerator）；coze/compatible 回退为一次性聚合后整段 yield，保证调用方行为一致。
  // 并发槽在整个流生命周期内持有，流结束（含异常）才释放。
  async function* streamInternal({ messages, temperature = 0.6, timeoutMs = 45000 }) {
    if (!Array.isArray(messages) || !messages.length) throw new AIClientError(400, "AI 请求内容不能为空");
    if (!configured) throw new AIClientError(503, "AI 服务尚未完成配置");

    if (provider === "sdk") {
      if (!sdkClient) throw new AIClientError(503, "AI SDK 客户端未初始化");
      try {
        const stream = sdkClient.stream(messages, { model, temperature });
        let emitted = false;
        for await (const chunk of stream) {
          const text = chunk?.content != null ? String(chunk.content) : "";
          if (text) { emitted = true; yield text; }
        }
        if (!emitted) throw new AIClientError(502, "AI 服务没有返回有效内容");
        return;
      } catch (error) {
        if (error instanceof AIClientError) throw error;
        if (error instanceof APIError) {
          throw new AIClientError(502, `AI 服务请求失败（${error.statusCode}）`, { message: error.message });
        }
        const timedOut = error?.name === "AbortError" || error?.name === "TimeoutError";
        throw new AIClientError(502, timedOut ? "AI 思考超时，请稍后重试" : "暂时无法连接 AI 服务");
      }
    }

    // 非 sdk provider 回退：一次性完成后整段输出
    const result = await completeInternal({ messages, temperature, timeoutMs });
    if (result.content) yield result.content;
  }

  async function* stream(options) {
    await acquireAiSlot();
    try {
      for await (const chunk of streamInternal(options)) yield chunk;
    } finally { releaseAiSlot(); }
  }

  return { complete, stream, configured, model, provider };
}

export function parseAiJson(text, context = "AI") {
  const raw = String(text || "").trim();
  if (!raw) throw new Error(`${context}: 返回内容为空`);
  try {
    return JSON.parse(raw);
  } catch {
    // strip markdown fences
    const fenced = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    try {
      return JSON.parse(fenced);
    } catch {
      // bracket scan
      const first = fenced.search(/[\[{]/);
      const last = fenced.lastIndexOf("}");
      const lastBracket = Math.max(fenced.lastIndexOf("}"), fenced.lastIndexOf("]"));
      if (first >= 0 && lastBracket > first) {
        const candidate = fenced.slice(first, lastBracket + 1).replace(/,(\s*[}\]])/g, "$1");
        try {
          return JSON.parse(candidate);
        } catch {
          // fallthrough
        }
      }
      throw new Error(`${context}: 无法解析返回的 JSON`);
    }
  }
}
