"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { RefreshCcw, FileText } from "lucide-react";
import { Area, AreaChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PlatformShareChart } from "@/components/platform-share-chart";
import { DashboardKpi } from "@/components/dashboard-kpi";
import { kpiTrendPoints, type KpiWeekChange } from "@/lib/sales/dashboard-kpis";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { resolveDateRange, type DateRange, type PeriodPreset } from "@/lib/sales/date-range";
import { matchesNovemberNaverSettlement } from "@/lib/sales/settlement-reference";
import { Table, Td, Th } from "@/components/ui/table";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { LoadingState } from "@/components/loading-state";
import { channelLabels } from "@/lib/sales/columns";
import { channelCodes } from "@/lib/types";
import { formatWon } from "@/lib/utils";

type Meta = {
  channels: { id: string; code: string; name: string }[];
  products: { id: string; name: string; category: string | null }[];
};
type Analytics = {
  range: DateRange;
  kpi: { netSales: number; orderCount: number; quantity: number; yesterdaySales: number };
  trend: Array<Record<string, number | string | null>>;
  yesterdayTrend: Array<Record<string, number | string | null>>;
  yesterdayTrendRange: DateRange;
  weeklyComparison?: { range: DateRange; yesterdayRange: DateRange; netSales: KpiWeekChange; orders: KpiWeekChange; yesterdaySales: KpiWeekChange };
  monthlyTrend: Array<Record<string, number | string | null>>;
  monthlyTrendRange: DateRange;
  channels: Array<Record<string, number | string | null>>;
  products: Array<Record<string, number | string | null>>;
  daily: Array<Record<string, number | string | null>>;
  naverNovemberAdjustment?: { count: number; amount: number } | null;
};
const periodOptions = [
  ["today", "오늘"], ["yesterday", "어제"], ["last7", "최근 7일"], ["thisWeek", "이번 주"],
  ["lastWeek", "지난주"], ["thisMonth", "이번 달"], ["lastMonth", "지난달"],
  ["last3Months", "최근 3개월"], ["year", "올해"], ["custom", "직접 선택"]
];

export default function DashboardPage() {
  const [period, setPeriod] = useState("last7");
  const [range, setRange] = useState(() => resolveDateRange("last7"));
  const [draftRange, setDraftRange] = useState(() => resolveDateRange("last7"));
  const rangeError = !draftRange.from || !draftRange.to ? "시작일과 종료일을 선택하세요." : draftRange.from > draftRange.to ? "종료일은 시작일보다 빠를 수 없습니다." : "";
  function selectDate(field: "from" | "to", value: string) {
    setPeriod("custom");
    setDraftRange(current => {
      const next = { ...current, [field]: value };
      if (next.from && next.to && next.from > next.to) {
        if (field === "from") next.to = value;
        else next.from = value;
      }
      return next;
    });
  }
  function selectPeriod(value: string) {
    setPeriod(value);
    if (value !== "custom") {
      const next = resolveDateRange(value as PeriodPreset);
      setDraftRange(next); setRange(next);
    }
  }
  const [channelId, setChannelId] = useState("");
  const [productId, setProductId] = useState("");
  const [status, setStatus] = useState("");
  const [region, setRegion] = useState("");
  const [meta, setMeta] = useState<Meta>({ channels: channelCodes.map(code => ({ id: code, code, name: channelLabels[code] })), products: [] });
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const showNovemberNaverSettlement = matchesNovemberNaverSettlement(range, { channelId, productId, status, region });
  const naverAdjustment = showNovemberNaverSettlement && !loading && !error ? data?.naverNovemberAdjustment : null;
  const platformRows = (data?.channels ?? []).filter(channel => Number(channel.netSales ?? 0) !== 0);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const from = params.get("from"), to = params.get("to");
    if (from && to && /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to) {
      setPeriod("custom"); setRange({ from, to }); setDraftRange({ from, to });
    }
  }, []);
  const query = useMemo(() => {
    const params = new URLSearchParams({ period: "custom", from: range.from, to: range.to });
    if (channelId) params.set("channelId", channelId);
    if (productId) params.set("productId", productId);
    if (status) params.set("status", status);
    if (region) params.set("region", region);
    return params.toString();
  }, [range, channelId, productId, status, region]);
  useEffect(() => {
    fetch("/api/meta").then(async res => {
      const body = await res.json();
      if (res.ok) setMeta({ channels: Array.isArray(body.channels) ? body.channels : [], products: Array.isArray(body.products) ? body.products : [] });
    }).catch(() => undefined);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    fetch(`/api/analytics?${query}`, { signal: controller.signal }).then(async res => {
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "매출을 불러오지 못했습니다.");
      setData(body);
    }).catch((err: Error) => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, refreshVersion]);

  return <div className="p-4 lg:p-8">
    <div className="mb-6 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
      <div><h1 className="text-2xl font-bold">Sales Dashboard</h1></div>
      <div className="flex flex-wrap gap-2"><Link href="/agenda/reports"><Button variant="outline"><FileText className="h-4 w-4" />주간보고서</Button></Link></div>
    </div>
    <div className="mb-5 space-y-3 border-y py-4">
      <form className="flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); if (!rangeError) { setRange({ ...draftRange }); setRefreshVersion(value => value + 1); } }}>
        <label className="min-w-40 space-y-1 text-xs font-medium">기간<Select aria-label="기간" value={period} onChange={event => selectPeriod(event.target.value)}>
          {periodOptions.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</Select></label>
        <label className="min-w-40 space-y-1 text-xs font-medium">시작일<Input type="date" required value={draftRange.from}
          onInput={event => selectDate("from", event.currentTarget.value)}
          onChange={event => selectDate("from", event.target.value)} /></label>
        <label className="min-w-40 space-y-1 text-xs font-medium">종료일<Input type="date" required value={draftRange.to}
          onInput={event => selectDate("to", event.currentTarget.value)}
          onChange={event => selectDate("to", event.target.value)} /></label>
        <Button type="submit" disabled={!!rangeError}>조회</Button><p className="py-2 text-sm text-slate-500">조회 기간 {range.from} ~ {range.to}</p>
      </form>
      {rangeError && <p role="alert" className="text-sm text-red-600">{rangeError}</p>}
      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Select value={channelId} onChange={event => setChannelId(event.target.value)}><option value="">전체 플랫폼</option>{meta.channels.map(channel => <option value={channel.id} key={channel.id}>{channel.name}</option>)}</Select>
        <Select value={productId} onChange={event => setProductId(event.target.value)}><option value="">전체 제품</option>{meta.products.map(product => <option value={product.id} key={product.id}>{product.name}</option>)}</Select>
        <Select value={status} onChange={event => setStatus(event.target.value)}><option value="">전체 주문상태</option><option value="발송대기">발송대기</option><option value="상품준비중">상품준비중</option><option value="배송 준비 중">배송 준비 중</option></Select>
        <Select value={region} onChange={event => setRegion(event.target.value)}><option value="">전체 지역</option>{["서울", "경기", "인천", "부산", "대구", "광주", "대전", "충북", "충남", "전북", "전남", "강원"].map(value => <option value={value} key={value}>{value}</option>)}</Select>
        <Button variant="outline" onClick={() => { selectPeriod("last7"); setChannelId(""); setProductId(""); setStatus(""); setRegion(""); }}><RefreshCcw className="h-4 w-4" />초기화</Button>
      </div>
    </div>
    {naverAdjustment && naverAdjustment.count > 0 && <section aria-labelledby="november-naver-settlement" className="mb-5 border-y bg-white px-4 py-3 sm:px-5">
      <h2 id="november-naver-settlement" className="text-sm font-semibold">11월 네이버 미등록 주문 · {naverAdjustment.count}건</h2>
      <p className="mt-1 text-xs text-slate-600">별도 확인 금액 {formatWon(naverAdjustment.amount)} · 현재 매출 합계에는 미포함</p>
    </section>}
    {loading ? <LoadingState /> : error ? <div><ErrorState message={error} /><Button className="mt-3" variant="outline" onClick={() => setRefreshVersion(value => value + 1)}><RefreshCcw className="h-4 w-4" />다시 조회</Button></div> : !data || !data.trend.length ? <EmptyState title="매출 데이터가 없습니다" description="업로드 페이지에서 원본 주문 파일을 등록하면 대시보드가 자동으로 채워집니다." /> : <div className="space-y-5">
      <section aria-label="매출 요약" className="grid divide-y border-y bg-white md:grid-cols-2 md:divide-x md:divide-y-0">
        <DashboardKpi title="순매출" value={formatWon(data.kpi.netSales)} period={`선택 기간 ${data.range.from} ~ ${data.range.to}`} trendPeriod="선택 기간 일별 순매출" points={kpiTrendPoints(data.trend, "netSales")} weekChange={data.weeklyComparison?.netSales} comparisonPeriod={data.weeklyComparison ? `${data.weeklyComparison.range.from} ~ ${data.weeklyComparison.range.to}` : undefined} unit="won" />
        <DashboardKpi title="주문 건수" value={`${data.kpi.orderCount.toLocaleString("ko-KR")}건`} period={`선택 기간 ${data.range.from} ~ ${data.range.to}`} trendPeriod="선택 기간 일별 주문 건수" points={kpiTrendPoints(data.trend, "orderCount")} weekChange={data.weeklyComparison?.orders} comparisonPeriod={data.weeklyComparison ? `${data.weeklyComparison.range.from} ~ ${data.weeklyComparison.range.to}` : undefined} unit="orders" />
      </section>
      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <Card className="min-w-0"><CardHeader><CardTitle>일별 매출 추이 · {Number(data.monthlyTrendRange.from.slice(0, 4))}년 {Number(data.monthlyTrendRange.from.slice(5, 7))}월</CardTitle></CardHeader><CardContent className="overflow-x-auto"><div className="h-80 min-w-[840px]"><ResponsiveContainer width="100%" height="100%"><AreaChart data={data.monthlyTrend}>
          <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" interval={0} tickFormatter={value => `${Number(String(value).slice(-2))}`} tick={{ fontSize: 11 }} /><YAxis tickFormatter={value => `${Math.round(Number(value) / 10000)}만`} tick={{ fontSize: 12 }} />
          <Tooltip formatter={value => typeof value === "number" ? value.toLocaleString("ko-KR") : value} /><Legend /><Area type="monotone" dataKey="netSales" name="순매출" stroke="#1d4ed8" fill="#bfdbfe" />
        </AreaChart></ResponsiveContainer></div></CardContent></Card>
        <Card className="min-w-0"><CardHeader><CardTitle>플랫폼별 비중</CardTitle></CardHeader><CardContent><PlatformShareChart channels={data.channels} /></CardContent></Card>
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)]">
        <Card className="flex h-[304px] min-w-0 flex-col"><CardHeader className="shrink-0"><CardTitle>플랫폼별 상세</CardTitle></CardHeader><CardContent className="min-h-0 flex-1 overflow-auto p-0"><Table>
          <thead className="bg-slate-50"><tr><Th>플랫폼</Th><Th className="text-right">순매출</Th><Th className="text-right">매출 비중</Th></tr></thead>
          <tbody className="[&_td]:border-0 [&_td]:py-2.5">{platformRows.map(channel => {
            const params = new URLSearchParams({ from: data.range.from, to: data.range.to, channel: String(channel.channelId) });
            if (productId) params.set("productId", productId);
            if (status) params.set("status", status);
            if (region) params.set("region", region);
            const href = `/profit?${params}`;
            return <tr key={String(channel.channelId)}><Td><Link className="font-medium hover:underline" href={href}>{String(channel.channelName)}</Link></Td><Td className="whitespace-nowrap text-right tabular-nums">{formatWon(Number(channel.netSales))}</Td>
              <Td className="text-right tabular-nums">{Number(channel.share ?? 0).toFixed(1)}%</Td></tr>;
          })}</tbody>
        </Table></CardContent></Card>
        <Card className="flex h-[304px] min-w-0 flex-col"><CardHeader className="shrink-0"><CardTitle>제품 TOP 5</CardTitle></CardHeader><CardContent className="min-h-0 flex-1 overflow-auto p-0"><Table>
          <thead className="bg-slate-50"><tr><Th>순위</Th><Th>제품명</Th><Th className="text-right">순매출</Th><Th className="text-right">매출 비중</Th></tr></thead>
          <tbody className="[&_td]:border-0 [&_td]:py-2.5">{data.products.slice(0, 5).map((product, index) => <tr key={String(product.productName)}><Td>{index + 1}</Td>
            <Td><Link className="font-medium text-blue-700 hover:underline" href={`/products/${product.productId ?? "unknown"}?name=${encodeURIComponent(String(product.productName))}`}>{String(product.productName)}</Link></Td>
            <Td className="whitespace-nowrap text-right tabular-nums">{formatWon(Number(product.netSales))}</Td><Td className="text-right tabular-nums" title="선택 기간·필터의 전체 순매출 대비">{Number(product.share ?? 0).toFixed(1)}%</Td></tr>)}</tbody>
        </Table></CardContent></Card>
      </div>
      <Link className="inline-block text-sm font-medium text-blue-700 underline underline-offset-4" href={`/daily-sales?month=${data.range.to.slice(0, 7)}`}>일별·플랫폼별 매출 상세 보기</Link>
    </div>}
  </div>;
}
