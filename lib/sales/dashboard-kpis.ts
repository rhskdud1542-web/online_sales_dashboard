export interface KpiTrendPoint { date: string; value: number }
export interface KpiWeekChange { rate: number | null; direction: "up" | "down" | "flat" | "unavailable"; reason: "no_data" | "zero_baseline" | null }

export function kpiWeekChange(current: number, previous: number | null): KpiWeekChange {
  if (previous === null || !Number.isFinite(current) || !Number.isFinite(previous)) return { rate: null, direction: "unavailable", reason: "no_data" };
  if (previous === 0) return { rate: null, direction: "unavailable", reason: "zero_baseline" };
  const rate = (current - previous) / Math.abs(previous) * 100;
  return { rate, direction: rate > 0 ? "up" : rate < 0 ? "down" : "flat", reason: null };
}

export function kpiTrendColor(change?: KpiWeekChange) {
  return change?.direction === "up" ? "#dc2626" : change?.direction === "down" ? "#2563eb" : "#94a3b8";
}

export function kpiTrendPoints(rows: Array<Record<string, number | string | null>>, field: "netSales" | "orderCount"): KpiTrendPoint[] {
  return rows.flatMap(row => {
    const raw = row[field];
    const value = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() ? Number(raw) : NaN;
    return typeof row.date === "string" && Number.isFinite(value) ? [{ date: row.date, value }] : [];
  });
}
