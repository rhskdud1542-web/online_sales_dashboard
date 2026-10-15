"use client";

import { useEffect, useMemo, useState } from "react";
import { addDays, format } from "date-fns";
import Link from "next/link";
import { Download, RefreshCcw } from "lucide-react";
import { Area, AreaChart, CartesianGrid, Cell, Legend, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { resolveDateRange, type DateRange, type PeriodPreset } from "@/lib/sales/date-range";
import { Table, Td, Th } from "@/components/ui/table";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { LoadingState } from "@/components/loading-state";
import { channelLabels } from "@/lib/sales/columns";
import { channelCodes } from "@/lib/types";
import { formatPercent, formatWon } from "@/lib/utils";

const colors = ["#1d4ed8", "#0f766e", "#9333ea", "#ea580c", "#be123c", "#475569"];
type Meta = {
  channels: { id: string; code: string; name: string }[];
  products: { id: string; name: string; category: string | null }[];
};
type Analytics = {
  range: DateRange;
  kpi: { netSales: number; orderCount: number; quantity: number; yesterdaySales: number };
  trend: Array<Record<string, number | string | null>>;
  monthlyTrend: Array<Record<string, number | string | null>>;
  monthlyTrendRange: DateRange;
  channels: Array<Record<string, number | string | null>>;
  products: Array<Record<string, number | string | null>>;
  cross: Array<Record<string, number | string | null>>;
  daily: Array<Record<string, number | string | null>>;
};
const periodOptions = [
  ["today", "오늘"], ["yesterday", "어제"], ["last7", "최근 7일"], ["thisWeek", "이번 주"],
  ["lastWeek", "지난주"], ["thisMonth", "이번 달"], ["lastMonth", "지난달"],
  ["last3Months", "최근 3개월"], ["year", "올해"], ["custom", "직접 선택"]
];
function KpiCard({ title, value, sub }: { title: string; value: string; sub?: string }) {
  return <Card><CardContent className="p-4">
    <h2 className="text-xs font-medium text-slate-500">{title}</h2>
    <p className="mt-2 break-words text-2xl font-bold tabular-nums">{value}</p>
    {sub && <p className="mt-2 text-xs text-slate-500">{sub}</p>}
  </CardContent></Card>;
}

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
      <div><h1 className="text-2xl font-bold">Sales Dashboard</h1>
        <p className="mt-1 text-sm text-slate-500">HOONJANG ONLINE</p></div>
      <div className="flex gap-2"><Link href="/upload"><Button>원본 업로드</Button></Link>
        <Link href={`/api/download?${query}`}><Button variant="outline"><Download className="h-4 w-4" />다운로드</Button></Link></div>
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
    {loading ? <LoadingState /> : error ? <div><ErrorState message={error} /><Button className="mt-3" variant="outline" onClick={() => setRefreshVersion(value => value + 1)}><RefreshCcw className="h-4 w-4" />다시 조회</Button></div> : !data || !data.trend.length ? <EmptyState title="매출 데이터가 없습니다" description="업로드 페이지에서 원본 주문 파일을 등록하면 대시보드가 자동으로 채워집니다." /> : <div className="space-y-5">
      <section aria-label="매출 요약" className="grid gap-3 md:grid-cols-3">
        <KpiCard title="선택 기간 매출" value={formatWon(data.kpi.netSales)} sub={`${data.range.from} ~ ${data.range.to}`} />
        <KpiCard title="전일 매출" value={formatWon(data.kpi.yesterdaySales)} sub={`기준일 ${format(addDays(new Date(`${data.range.to}T00:00:00`), -1), "yyyy-MM-dd")}`} />
        <KpiCard title="선택 기간 주문 건수" value={`${data.kpi.orderCount.toLocaleString("ko-KR")}건`} sub={`${data.range.from} ~ ${data.range.to}`} />
      </section>
      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <Card className="min-w-0"><CardHeader><CardTitle>일별 매출 추이 · {Number(data.monthlyTrendRange.from.slice(0, 4))}년 {Number(data.monthlyTrendRange.from.slice(5, 7))}월</CardTitle></CardHeader><CardContent className="overflow-x-auto"><div className="h-80 min-w-[840px]"><ResponsiveContainer width="100%" height="100%"><AreaChart data={data.monthlyTrend}>
          <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" interval={0} tickFormatter={value => `${Number(String(value).slice(-2))}`} tick={{ fontSize: 11 }} /><YAxis tickFormatter={value => `${Math.round(Number(value) / 10000)}만`} tick={{ fontSize: 12 }} />
          <Tooltip formatter={value => typeof value === "number" ? value.toLocaleString("ko-KR") : value} /><Legend /><Area type="monotone" dataKey="grossSales" name="총매출" stroke="#1d4ed8" fill="#bfdbfe" /><Line type="monotone" dataKey="netSales" name="순매출" stroke="#0f766e" />
        </AreaChart></ResponsiveContainer></div></CardContent></Card>
        <Card><CardHeader><CardTitle>플랫폼별 비중</CardTitle></CardHeader><CardContent className="h-80"><ResponsiveContainer width="100%" height="100%"><PieChart>
          <Pie data={data.channels} dataKey="grossSales" nameKey="channelName" innerRadius={70} outerRadius={110} paddingAngle={2}>{data.channels.map((_, index) => <Cell fill={colors[index % colors.length]} key={index} />)}</Pie>
          <Tooltip formatter={value => formatWon(Number(value))} /><Legend />
        </PieChart></ResponsiveContainer></CardContent></Card>
      </div>
      <div>
        <Card><CardHeader><CardTitle>제품 TOP 10</CardTitle></CardHeader><CardContent className="overflow-x-auto p-0"><Table>
          <thead><tr><Th>순위</Th><Th>제품명</Th><Th className="text-right">팩 수</Th><Th className="text-right">순매출</Th><Th className="text-right">평균단가</Th></tr></thead>
          <tbody>{data.products.slice(0, 10).map((product, index) => <tr key={String(product.productName)}><Td>{index + 1}</Td>
            <Td><Link className="font-medium text-blue-700 hover:underline" href={`/products/${product.productId ?? "unknown"}?name=${encodeURIComponent(String(product.productName))}`}>{String(product.productName)}</Link></Td>
            <Td className="text-right">{Number(product.packCount ?? product.quantity).toLocaleString("ko-KR")}</Td><Td className="text-right">{formatWon(Number(product.netSales))}</Td><Td className="text-right">{formatWon(Number(product.averageUnitPrice ?? 0))}</Td></tr>)}</tbody>
        </Table></CardContent></Card>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card><CardHeader><CardTitle>플랫폼별 상세</CardTitle></CardHeader><CardContent className="overflow-x-auto p-0"><Table>
          <thead><tr><Th>플랫폼</Th><Th className="text-right">순매출</Th><Th className="text-right">원본 수수료</Th><Th className="text-right">정산예정금액</Th><Th className="text-right">주문</Th><Th className="text-right">팩 수</Th><Th className="text-right">비중</Th></tr></thead>
          <tbody>{data.channels.map(channel => <tr key={String(channel.channelId)}><Td>{String(channel.channelName)}</Td><Td className="text-right">{formatWon(Number(channel.netSales))}</Td>
            <Td className="text-right">{channel.platformFee == null ? "자료 없음" : <>{formatWon(Number(channel.platformFee))}{channel.feeRowCount !== channel.activeRowCount && <span className="block text-xs text-gray-500">{Number(channel.feeRowCount)}/{Number(channel.activeRowCount)}행</span>}</>}</Td>
            <Td className="text-right">{channel.expectedSettlement == null ? "자료 없음" : <>{formatWon(Number(channel.expectedSettlement))}{channel.settlementRowCount !== channel.activeRowCount && <span className="block text-xs text-gray-500">{Number(channel.settlementRowCount)}/{Number(channel.activeRowCount)}행</span>}</>}</Td>
            <Td className="text-right">{Number(channel.orderCount).toLocaleString("ko-KR")}</Td><Td className="text-right">{Number(channel.packCount ?? channel.quantity).toLocaleString("ko-KR")}</Td><Td className="text-right">{formatPercent(channel.share as number | null)}</Td></tr>)}</tbody>
        </Table></CardContent></Card>
        <Card><CardHeader><CardTitle>플랫폼·제품 교차 분석</CardTitle></CardHeader><CardContent className="overflow-x-auto p-0"><Table>
          <thead><tr><Th>플랫폼</Th><Th>제품</Th><Th className="text-right">순매출</Th><Th className="text-right">팩 수</Th></tr></thead>
          <tbody>{data.cross.slice(0, 12).map((row, index) => <tr key={index}><Td>{String(row.channelName)}</Td><Td>{String(row.productName)}</Td><Td className="text-right">{formatWon(Number(row.netSales))}</Td><Td className="text-right">{Number(row.packCount ?? row.quantity).toLocaleString("ko-KR")}</Td></tr>)}</tbody>
        </Table></CardContent></Card>
      </div>
      <Link className="inline-block text-sm font-medium text-blue-700 underline underline-offset-4" href={`/daily-sales?month=${data.range.to.slice(0, 7)}`}>일별·플랫폼별 매출 상세 보기</Link>
    </div>}
  </div>;
}
