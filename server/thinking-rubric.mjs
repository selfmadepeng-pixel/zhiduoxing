function includesEvidenceReference(text, context) {
  if (/\bE\d{1,3}\b/i.test(text) || /证据|材料|会议纪要|扫描件|签字|函件|记录|文件|发票|通知书/.test(text)) return true;
  return Array.isArray(context?.evidence) && context.evidence.some(item => {
    const code = String(item?.code || "").trim();
    const name = String(item?.name || "").trim();
    return (code && text.includes(code)) || (name.length >= 4 && text.includes(name));
  });
}

export function evaluateThinkingQuality(input, context = {}, guardrailTriggered = false) {
  const text = String(input || "").trim();
  const dimensions = {
    fact: /\d|事实|发生|形成|签订|时间|金额|之后|之前|实际|已经|\bfact\b|\bafter\b|\bbefore\b/i.test(text),
    clause: /合同|条款|第.{0,8}条|GF-?\d|\bcontract\b|\bclause\b/i.test(text),
    evidence: includesEvidenceReference(text, context),
    counterpoint: /但是|但|然而|反方|相对方|可能|不足|缺少|缺失|不能|是否|还需|仍需|风险|反驳|核验|\bbut\b|\bmissing\b|\bcounterparty\b|\brebut\b|\bverify\b/i.test(text),
  };

  if (guardrailTriggered) {
    return { score: 1, dimensions, feedback: "请先写出自己的判断，再补充依据。" };
  }

  const score = 1 + Object.values(dimensions).filter(Boolean).length;
  if (score === 5) return { score, dimensions, feedback: "事实、条款、证据与反方检验已形成完整链条。" };
  const missing = [
    ["fact", "可核验事实"],
    ["clause", "合同条款"],
    ["evidence", "证据编号或材料"],
    ["counterpoint", "反方观点或证据缺口"],
  ].filter(([key]) => !dimensions[key]).map(([, label]) => label);
  return { score, dimensions, feedback: `下一步补充：${missing.slice(0, 2).join("、")}。` };
}
