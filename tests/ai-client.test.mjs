import assert from "node:assert/strict";
import test from "node:test";
import { createAIClient } from "../server/ai-client.mjs";

test("Coze provider sends a server-side bot request and parses streamed output", { concurrency: false }, async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url, options, body: JSON.parse(options.body) };
    return new Response([
      "event:conversation.message.delta",
      'data:{"role":"assistant","type":"answer","content":"先核验"}',
      "",
      "event:conversation.message.delta",
      'data:{"role":"assistant","type":"answer","content":"合同条款。"}',
      "",
      "event:conversation.chat.completed",
      'data:{"usage":{"input_count":12,"output_count":8,"token_count":20},"last_error":{"code":0,"msg":""}}',
      "",
    ].join("\n"), { status: 200, headers: { "content-type": "text/event-stream" } });
  };

  try {
    const client = createAIClient({ provider: "coze", cozeToken: "secret", cozeBotId: "bot-123" });
    const result = await client.complete({ messages: [{ role: "system", content: "启发式引导" }, { role: "user", content: "如何判断？" }], userId: "student-1" });
    assert.equal(result.content, "先核验合同条款。");
    assert.equal(result.provider, "coze");
    assert.equal(result.usage.totalTokens, 20);
    assert.equal(captured.url, "https://api.coze.cn/v3/chat");
    assert.equal(captured.options.headers.Authorization, "Bearer secret");
    assert.equal(captured.body.bot_id, "bot-123");
    assert.equal(captured.body.auto_save_history, false);
    assert.match(captured.body.additional_messages[0].content, /系统任务与约束/);
    assert.match(captured.body.additional_messages[0].content, /如何判断/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("compatible provider remains available for local development", { concurrency: false }, async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    model: "local-model",
    choices: [{ message: { content: "继续列出证据。" } }],
    usage: { prompt_tokens: 5, completion_tokens: 4, total_tokens: 9 },
  }), { status: 200, headers: { "content-type": "application/json" } });

  try {
    const client = createAIClient({ provider: "compatible", apiKey: "secret", baseUrl: "https://model.example/v1", model: "local-model" });
    const result = await client.complete({ messages: [{ role: "user", content: "下一步？" }] });
    assert.equal(result.content, "继续列出证据。");
    assert.equal(result.provider, "compatible");
    assert.equal(result.usage.totalTokens, 9);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
