export function formatCompletedResourceStatus(status, score) {
  if (status !== "completed") return "";
  return typeof score === "number" && Number.isFinite(score)
    ? `✓ 已完成 · ${score}分`
    : "✓ 已完成 · 成绩待同步";
}
