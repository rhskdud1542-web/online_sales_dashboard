import type { analyzeProfit, ProfitMetric } from "./profit";

export type ProfitAnalysis = ReturnType<typeof analyzeProfit>;
export type ProfitMeasure = "revenue" | "cost" | "margin" | "rate";
export const profitMeasureLabels: Record<ProfitMeasure, string> = { revenue: "매출액", cost: "비용", margin: "마진액", rate: "수익률" };
export function hasProfitData(analysis: ProfitAnalysis) { return analysis.summary.rows > 0 || analysis.summary.cost !== 0; }
export function profitReadiness(current: ProfitAnalysis, previous: ProfitAnalysis | null) {
  const issues = new Map<string, { issue: string; current: boolean; previous: boolean }>();
  for (const [analysis, period] of [[current, "current"], [previous, "previous"]] as const) {
    if (!analysis) continue;
    const messages = [...analysis.summary.missing, ...analysis.warnings];
    if (analysis.summary.provisional && !analysis.summary.missing.length) messages.push("기본 요율 등 잠정 비용 적용");
    for (const issue of messages) { const row = issues.get(issue) ?? { issue, current: false, previous: false }; row[period] = true; issues.set(issue, row); }
  }
  return [...issues.values()];
}
export function profitDifference(current: ProfitMetric, previous: ProfitMetric, measure: ProfitMeasure) {
  const a = current[measure], b = previous[measure];
  if (a === null || b === null) return { amount: null, percent: null };
  return { amount: a - b, percent: measure === "rate" || b === 0 ? null : (a - b) / Math.abs(b) * 100 };
}
export function alignProfitTrends(current: ProfitAnalysis, previous: ProfitAnalysis | null, measure: ProfitMeasure) {
  const previousAvailable = previous !== null && hasProfitData(previous);
  const value = (point: ProfitMetric | undefined) => !point || measure === "cost" && point.cost === 0 && point.missing.some(issue => issue.endsWith("미입력")) ? null : point[measure];
  return Array.from({ length: Math.max(current.trend.length, previous?.trend.length ?? 0) }, (_, index) => ({
    index: index + 1, currentDate: current.trend[index]?.date ?? null, previousDate: previous?.trend[index]?.date ?? null,
    current: value(current.trend[index]),
    previous: previousAvailable ? value(previous?.trend[index]) : null
  }));
}
