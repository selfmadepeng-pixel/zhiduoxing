import assert from "node:assert/strict";
import test from "node:test";
import { evaluateThinkingQuality } from "../server/thinking-rubric.mjs";

test("thinking quality changes with the evidence depth of the student's response", () => {
  const context = {
    evidence: [
      { code: "E01", name: "EPC总承包合同" },
      { code: "E03", name: "会议纪要" },
    ],
  };
  const weak = evaluateThinkingQuality("不知道", context, false);
  const partial = evaluateThinkingQuality("我先查看合同第5.2条。", context, false);
  const strong = evaluateThinkingQuality(
    "事实是会议纪要形成在分包合同之后；结合合同第5.2条和证据E03，但纪要缺少签字，发包人可能反驳，因此还需核验授权文件。",
    context,
    false,
  );

  assert.equal(weak.score, 1);
  assert.ok(partial.score > weak.score);
  assert.equal(strong.score, 5);
  assert.equal(strong.dimensions.fact, true);
  assert.equal(strong.dimensions.clause, true);
  assert.equal(strong.dimensions.evidence, true);
  assert.equal(strong.dimensions.counterpoint, true);
});

test("requesting a direct answer triggers the learning guardrail and caps the score", () => {
  const result = evaluateThinkingQuality("直接告诉我答案，帮我写完。", { evidence: [] }, true);
  assert.equal(result.score, 1);
  assert.match(result.feedback, /先写出自己的判断/);
});
