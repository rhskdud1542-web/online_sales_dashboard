"use client";

import { useId } from "react";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from "recharts";
import { kpiTrendColor, type KpiTrendPoint, type KpiWeekChange } from "@/lib/sales/dashboard-kpis";
import { formatWon } from "@/lib/utils";

export interface DashboardKpiProps {
  title: string;
  value: string;
  period: string;
  trendPeriod: string;
  points: KpiTrendPoint[];
  weekChange?: KpiWeekChange;
  comparisonLabel?: string;
  comparisonPeriod?: string;
  unit: "won" | "orders";
}

export function KpiTooltip({ active, payload, title, unit }: { active?: boolean; payload?: readonly { payload?: KpiTrendPoint }[]; title: string; unit: "won" | "orders" }) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return <div className="rounded border bg-white p-2 text-xs shadow-sm"><p className="text-slate-500">{point.date}</p><p className="mt-1 font-medium">{title} {unit === "orders" ? `${point.value.toLocaleString("ko-KR")}건` : formatWon(point.value)}</p></div>;
}

export function DashboardKpi({ title, value, period, trendPeriod, points, unit, weekChange, comparisonLabel = "전주 동일 기간 대비", comparisonPeriod }: DashboardKpiProps) {
  const fillId = `kpi-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const color = kpiTrendColor(weekChange);
  const Icon = weekChange?.direction === "up" ? ArrowUp : weekChange?.direction === "down" ? ArrowDown : Minus;
  const percent = weekChange?.rate == null ? weekChange?.reason === "zero_baseline" ? `전주 ${unit === "orders" ? "0건" : "0원"} · 증감률 계산 불가` : "비교 자료 없음" : `${Math.abs(weekChange.rate).toFixed(1)}%`;
  const { minimum, maximum } = points.reduce((range, point) => ({ minimum: Math.min(range.minimum, point.value), maximum: Math.max(range.maximum, point.value) }), { minimum: 0, maximum: 1 });
  return <article aria-label={title} className="min-w-0 px-5 py-5">
    <h2 className="text-sm font-medium text-slate-600">{title}</h2>
    <p className="mt-2 break-words text-3xl font-bold tabular-nums">{value}</p>
    <p className="mt-2 text-xs text-slate-500">{period.replace(/^(선택 기간|기준일)\s+/, "")}</p>
    <p className="mt-2 flex min-h-5 flex-wrap items-center gap-1 text-xs" title={comparisonPeriod ? `비교 기준 ${comparisonPeriod}` : undefined}><span className="text-slate-500">{comparisonLabel}</span><span className="inline-flex items-center gap-0.5 font-medium tabular-nums" style={{ color: weekChange?.direction === "up" ? "#dc2626" : weekChange?.direction === "down" ? "#2563eb" : "#64748b" }}><Icon aria-hidden="true" className="h-3 w-3" /><span>{weekChange?.rate != null && weekChange.rate > 0 ? "+" : weekChange?.rate != null && weekChange.rate < 0 ? "-" : ""}{percent}</span></span></p>
    <div role="img" aria-label={`${title} 추이 · ${trendPeriod}`} className="mt-4 h-[72px] w-full min-w-0">
      {points.length ? <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 72 }}><AreaChart data={points} margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
        <defs><linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={0.18} /><stop offset="100%" stopColor={color} stopOpacity={0.01} /></linearGradient></defs>
        <YAxis hide domain={[minimum, maximum]} />
        <Tooltip content={<KpiTooltip title={title} unit={unit} />} />
        <Area type="linear" dataKey="value" name={title} stroke={color} strokeWidth={1.8} fill={`url(#${fillId})`} dot={points.length === 1 ? { r: 3 } : false} activeDot={{ r: 3 }} isAnimationActive={false} />
      </AreaChart></ResponsiveContainer> : <p className="flex h-full items-center text-xs text-slate-400">추이 자료 없음</p>}
    </div>
    <p className="mt-2 text-xs text-slate-500">{trendPeriod}</p>
  </article>;
}
