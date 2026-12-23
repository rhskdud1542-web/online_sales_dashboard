"use client";

import { useState } from "react";
import { differenceInCalendarDays } from "date-fns";
import { ChevronDown } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { alignProfitTrends, hasProfitData, profitDifference, profitMeasureLabels, profitReadiness, type ProfitAnalysis, type ProfitMeasure } from "@/lib/operations/profit-comparison";
import type { ProfitMetric } from "@/lib/operations/profit";
import { formatWon } from "@/lib/utils";
import { Select } from "@/components/ui/select";
import { Badge, Field } from "./ui";

const measures = Object.keys(profitMeasureLabels) as ProfitMeasure[];
const money = (value: number) => formatWon(Math.round(value));
function display(value: number | null, measure: ProfitMeasure) { return value === null ? "-" : measure === "rate" ? `${value.toFixed(1)}%` : money(value); }
function costMissing(metric: ProfitMetric) { return metric.missing.some(issue => issue.endsWith("미입력")); }
function valueLabel(metric: ProfitMetric, measure: ProfitMeasure) { return measure === "cost" && metric.cost === 0 && costMissing(metric) ? "미입력" : display(metric[measure], measure); }
function periodDays(analysis: ProfitAnalysis) { return differenceInCalendarDays(new Date(`${analysis.range.to}T00:00:00`), new Date(`${analysis.range.from}T00:00:00`)) + 1; }

export function ProfitSummary({ current, previous }: { current: ProfitAnalysis; previous: ProfitAnalysis | null }) {
  const available = previous !== null && hasProfitData(previous);
  const provisional = current.summary.provisional || !!previous?.summary.provisional;
  return <section aria-label="수익 요약 비교" className="mb-6">
    <div className="mb-3 flex flex-wrap items-center gap-3"><h2 className="font-semibold">수익 요약</h2>{provisional && <span className="text-xs text-amber-800">잠정 수익 포함</span>}{previous && periodDays(current) !== periodDays(previous) && <Badge tone="amber">기간 길이 다름 · 기간 합계 비교</Badge>}</div>
    <div className="overflow-x-auto border-y bg-white"><table className="w-full min-w-[1120px] table-fixed text-sm">
      <thead className="border-b bg-gray-50"><tr><th scope="col" className="w-56 px-4 py-3 text-left font-medium text-gray-500">기간</th>{measures.map(measure => <th scope="col" key={measure} className="px-4 py-3 text-right font-medium text-gray-500">{provisional && ["margin", "rate"].includes(measure) ? "잠정 " : ""}{profitMeasureLabels[measure]}</th>)}</tr></thead>
      <tbody className="divide-y">
        {([current, ...(previous ? [previous] : [])]).map((analysis, index) => <tr key={index} aria-label={index ? "비교 기간 수익 요약" : "조회 기간 수익 요약"}>
          <th scope="row" className="px-4 py-4 text-left align-top font-normal"><span className="block text-sm font-semibold text-gray-700">{index ? "비교 기간" : "조회 기간"}</span><span className="mt-1 block text-xs text-gray-500">{analysis.range.from} ~ {analysis.range.to}</span><span className="mt-1 block text-xs text-gray-400">{periodDays(analysis)}일</span></th>
          {measures.map(measure => <td key={measure} className="px-4 py-4 text-right align-top"><p className="break-words text-xl font-bold tabular-nums text-gray-900">{index && !available ? "자료 없음" : valueLabel(analysis.summary, measure)}</p></td>)}
        </tr>)}
        {previous && available && <tr aria-label="기간 비교 결과" className="bg-gray-50/70"><th scope="row" className="px-4 py-4 text-left align-top"><span className="block font-semibold text-gray-700">기간 비교 결과</span><span className="mt-1 block text-xs font-normal text-gray-500">조회 기간 − 비교 기간</span></th>{measures.map(measure => {
        const missingCost = measure === "cost" && (current.summary.cost === 0 && costMissing(current.summary) || previous.summary.cost === 0 && costMissing(previous.summary));
        const difference = !missingCost ? profitDifference(current.summary, previous.summary, measure) : null;
        const delta = difference?.amount;
        const changeColor = delta == null || delta === 0 ? "text-gray-600" : delta > 0 ? "text-red-600" : "text-blue-600";
        return <td className="px-4 py-4 text-right align-top" key={measure}>
          {delta != null ? <>
            <p className={`break-words text-xl font-bold tabular-nums ${changeColor}`}>{delta > 0 ? "+" : ""}{measure === "rate" ? `${delta.toFixed(1)}%p` : money(delta)}</p>
            {measure !== "rate" && <p aria-label="증감률" className="mt-1">{difference?.percent == null ? <span className="text-xs text-gray-500">비교 기준 0원 · 계산 불가</span> : <span className={`text-base font-bold tabular-nums ${changeColor}`}>{difference.percent > 0 ? "+" : ""}{difference.percent.toFixed(1)}%</span>}</p>}
          </> : <p className="text-sm font-medium text-gray-500">{missingCost ? "비용 입력 후 비교" : "-"}</p>}
        </td>;
      })}</tr>}
      </tbody>
    </table></div>
  </section>;
}

type Point = ReturnType<typeof alignProfitTrends>[number];
export function ProfitReadiness({ current, previous, onCosts, onFees }: { current: ProfitAnalysis; previous: ProfitAnalysis | null; onCosts: () => void; onFees: () => void }) {
  const issues = profitReadiness(current, previous);
  if (!issues.length) return null;
  return <details className="group mb-5 border-l-4 border-amber-400 bg-amber-50" aria-label="수익 확인 사항"><summary className="flex cursor-pointer flex-wrap items-center gap-2 p-3 text-sm text-amber-900"><ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" /><span className="font-medium">미확인·주의 항목 {issues.length}개</span><span>{current.summary.provisional || previous?.summary.provisional ? "잠정 수익" : "반영 기준 확인"}</span></summary>
    <div className="px-4 pb-4"><ul className="divide-y divide-amber-200">{issues.map(row => <li className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm" key={row.issue}><span className="min-w-0 flex-1 break-words text-amber-950">{row.issue}</span><span className="text-xs text-amber-800">{[row.current ? "조회 기간" : "", row.previous ? "비교 기간" : ""].filter(Boolean).join(" · ")}</span></li>)}</ul><div className="mt-3 flex flex-wrap gap-4 text-sm"><a href="#cost-settings" onClick={onCosts} className="text-blue-700 underline">원가·비용 설정</a><a href="#fee-settlements" onClick={onFees} className="text-blue-700 underline">수수료·정산 관리</a></div></div>
  </details>;
}

function TrendTooltip({ active, payload, measure, comparing }: { active?: boolean; payload?: readonly { payload?: Point }[]; measure: ProfitMeasure; comparing: boolean }) {
  const point = payload?.find(row => row.payload)?.payload;
  if (!active || !point) return null;
  return <div className="max-w-72 rounded border bg-white p-3 text-sm shadow-sm"><p className="mb-2 font-semibold">{profitMeasureLabels[measure]}</p>
    <p className="text-blue-700">조회 {point.currentDate ?? "기간 밖"} · {display(point.current, measure)}</p>
    {comparing && <p className="mt-1 text-orange-700">비교 {point.previousDate ?? "기간 밖"} · {display(point.previous, measure)}</p>}
  </div>;
}

export function ProfitTrend({ current, previous, grain }: { current: ProfitAnalysis; previous: ProfitAnalysis | null; grain: string }) {
  const [measure, setMeasure] = useState<ProfitMeasure>("margin");
  const points = alignProfitTrends(current, previous, measure), unit = grain === "month" ? "개월차" : grain === "week" ? "주차" : "일차";
  const previousAvailable = previous !== null && hasProfitData(previous), days = periodDays(current), previousDays = previous ? periodDays(previous) : null;
  return <section className="mb-7 border-y py-5" aria-label="수익 추이 비교"><div className="mb-3 flex flex-wrap items-end justify-between gap-3"><h2 className="font-semibold">{previous ? "기간별 수익 비교" : "수익 추이"}</h2><Field label="그래프 항목"><Select value={measure} onChange={event => setMeasure(event.target.value as ProfitMeasure)}>{measures.map(key => <option key={key} value={key}>{profitMeasureLabels[key]}</option>)}</Select></Field></div>
    <div className="mb-4 space-y-1 text-xs text-gray-600"><p>조회 {current.range.from} ~ {current.range.to} · {days}일</p>{previous && <><p>비교 {previous.range.from} ~ {previous.range.to} · {previousDays}일</p><p>각 기간의 {grain === "day" ? "첫날" : "첫 집계 구간"}부터 순서대로 비교{days !== previousDays ? " · 기간 길이 다름" : ""}</p></>}
      {previous && !previousAvailable && <p>비교할 데이터가 없습니다.</p>}
    </div>
    <div className="h-80 w-full min-w-0"><ResponsiveContainer width="100%" height="100%"><LineChart data={points} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
      <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey={previous ? "index" : "currentDate"} tick={{ fontSize: 11 }} minTickGap={24} tickFormatter={value => previous ? `${value}${unit}` : String(value)} />
      <YAxis width={80} tick={{ fontSize: 11 }} tickFormatter={value => measure === "rate" ? `${value}%` : `${Math.round(Number(value) / 10000)}만`} />
      <Tooltip content={<TrendTooltip measure={measure} comparing={!!previous} />} /><Legend />
      <Line dataKey="current" name="조회 기간" stroke="#2563eb" strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
      {previousAvailable && <Line dataKey="previous" name="비교 기간" stroke="#ea580c" strokeWidth={2} strokeDasharray="6 4" dot={false} connectNulls={false} isAnimationActive={false} />}
    </LineChart></ResponsiveContainer></div>
    <div className="mt-3"><Badge tone={previous && (current.summary.provisional || previous.summary.provisional) ? "amber" : "gray"}>{previous ? "기간 순서 기준 비교" : "조회 기간만 표시"}</Badge></div>
  </section>;
}
