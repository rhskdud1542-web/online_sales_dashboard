"use client";

import { useEffect, useState } from "react";
import { addMonths, format } from "date-fns";
import { ChevronLeft, ChevronRight, RefreshCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { LoadingState } from "@/components/loading-state";
import { channelLabels } from "@/lib/sales/columns";
import { channelCodes } from "@/lib/types";
import type { buildDailySales } from "@/lib/sales/daily-sales";
import { formatWon } from "@/lib/utils";

type Monthly = ReturnType<typeof buildDailySales>;
type Detail = { total: number; netSales: number; page: number; rows: Array<{ id: string; channelName: string; orderNo: string | null; sourceItemId: string | null; productName: string; optionName: string | null; quantity: number | string; paidAmount: number; cancelRefund: number; netSales: number; status: string | null; excluded: boolean; manuallyAdjusted: boolean }> };
const currentMonth = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date()).slice(0, 7);

export default function DailySalesPage() {
  const [month, setMonth] = useState(currentMonth);
  const [data, setData] = useState<Monthly | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState<{ date: string; channel: string } | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailError, setDetailError] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("month");
    if (requested && /^\d{4}-(0[1-9]|1[0-2])$/.test(requested)) setMonth(requested);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setSelected(null); setDetail(null);
    fetch(`/api/daily-sales?month=${encodeURIComponent(month)}`, { signal: controller.signal, cache: "no-store" }).then(async response => {
      const body = await response.json(); if (!response.ok) throw new Error(body.error); setData(body);
    }).catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "매출을 불러오지 못했습니다."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [month, refresh]);
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController(); setDetail(null); setDetailError("");
    const query = new URLSearchParams({ month, date: selected.date, channel: selected.channel, page: String(page) });
    fetch(`/api/daily-sales?${query}`, { signal: controller.signal, cache: "no-store" }).then(async response => {
      const body = await response.json(); if (!response.ok) throw new Error(body.error); setDetail(body);
    }).catch(err => { if (!controller.signal.aborted) setDetailError(err instanceof Error ? err.message : "주문을 불러오지 못했습니다."); });
    return () => controller.abort();
  }, [month, selected, page, refresh]);
  function open(date: string, channel = "") { setSelected({ date, channel }); setPage(1); }
  function moveMonth(offset: number) {
    const value = /^\d{4}-\d{2}$/.test(month) ? month : currentMonth();
    setMonth(format(addMonths(new Date(`${value}-01T00:00:00`), offset), "yyyy-MM"));
  }
  const weekday = (date: string) => new Intl.DateTimeFormat("ko-KR", { weekday: "short" }).format(new Date(`${date}T00:00:00`));
  return <div className="p-4 lg:p-8">
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">일별 매출 상세</h1><Button variant="outline" onClick={() => setRefresh(value => value + 1)}><RefreshCcw className="h-4 w-4" />새로고침</Button></div>
    <div className="mb-5 flex flex-wrap items-end gap-2 border-y py-4">
      <Button variant="outline" size="icon" title="이전 달" aria-label="이전 달" onClick={() => moveMonth(-1)}><ChevronLeft className="h-4 w-4" /></Button>
      <label className="space-y-1 text-xs">조회 월<Input type="month" min="1900-01" value={month} onChange={e => setMonth(e.target.value)} className="w-44" /></label>
      <Button variant="outline" size="icon" title="다음 달" aria-label="다음 달" onClick={() => moveMonth(1)}><ChevronRight className="h-4 w-4" /></Button>
      <Button variant="outline" onClick={() => setMonth(currentMonth())}>이번 달</Button>
    </div>
    {loading ? <LoadingState /> : error ? <p role="alert" className="text-red-700">{error}</p> : data && <>
      <dl className="mb-5 grid gap-4 border-b pb-5 sm:grid-cols-3"><div><dt className="text-xs text-gray-500">월 매출 합계</dt><dd className="mt-2 text-2xl font-bold tabular-nums">{formatWon(data.total)}</dd></div><div><dt className="text-xs text-gray-500">월 주문 건수</dt><dd className="mt-2 text-2xl font-bold">{data.orderCount.toLocaleString("ko-KR")}건</dd></div><div><dt className="text-xs text-gray-500">매출 기준 기간</dt><dd className="mt-2 text-sm font-medium">{data.range.from} ~ {data.range.to}</dd></div></dl>
      <div className="overflow-x-auto"><Table className="min-w-[1080px] tabular-nums"><thead><tr><Th className="sticky left-0 z-10 bg-gray-50">날짜</Th>{channelCodes.map(code => <Th key={code} className="whitespace-nowrap text-right">{channelLabels[code]}</Th>)}<Th className="text-right">일 합계</Th><Th className="text-right">주문</Th></tr></thead><tbody>
        {data.rows.map(row => <tr key={row.date}><Td className="sticky left-0 z-10 whitespace-nowrap bg-white"><button className="text-blue-700 hover:underline" onClick={() => open(row.date)}>{row.date.slice(5)} ({weekday(row.date)})</button></Td>
          {channelCodes.map(code => <Td key={code} className="text-right"><button className={`whitespace-nowrap hover:underline ${row.channels[code] ? "text-blue-700" : "text-gray-300"}`} aria-label={`${row.date} ${channelLabels[code]} 주문 보기`} onClick={() => open(row.date, code)}>{row.channels[code] === 0 ? "-" : formatWon(row.channels[code])}</button></Td>)}
          <Td className="whitespace-nowrap text-right font-semibold"><button className={`hover:underline ${row.total === 0 ? "text-gray-300" : ""}`} onClick={() => open(row.date)}>{row.total === 0 ? "-" : formatWon(row.total)}</button></Td><Td className={`text-right ${row.orderCount === 0 ? "text-gray-300" : ""}`}>{row.orderCount || "-"}</Td></tr>)}
      </tbody><tfoot><tr className="border-t-2 bg-gray-50 font-semibold"><Td className="sticky left-0 z-10 bg-gray-50">월 합계</Td>{channelCodes.map(code => <Td key={code} className="whitespace-nowrap text-right">{data.channelTotals[code] === 0 ? "-" : formatWon(data.channelTotals[code])}</Td>)}<Td className="whitespace-nowrap text-right">{data.total === 0 ? "-" : formatWon(data.total)}</Td><Td className="text-right">{data.orderCount || "-"}</Td></tr></tfoot></Table></div>
      {selected && <section className="mt-7 border-t pt-5" aria-label="선택 매출 주문 상세"><div className="mb-4 flex items-center justify-between gap-3"><h2 className="font-semibold">{selected.date} · {selected.channel ? channelLabels[selected.channel as keyof typeof channelLabels] : "전체 플랫폼"}</h2><Button size="icon" variant="ghost" aria-label="주문 상세 닫기" onClick={() => setSelected(null)}><X className="h-4 w-4" /></Button></div>
        {detailError ? <p role="alert" className="text-red-700">{detailError}</p> : !detail ? <LoadingState /> : <>
          <p className="mb-3 text-sm">상품주문 {detail.total}행 · 매출 합계 <strong>{formatWon(detail.netSales)}</strong></p>
          <div className="overflow-x-auto"><Table><thead><tr><Th>플랫폼</Th><Th>주문번호 / 상품주문번호</Th><Th>상품·옵션</Th><Th>수량</Th><Th>결제금액</Th><Th>취소·환불</Th><Th>매출 반영액</Th><Th>상태</Th></tr></thead><tbody>{detail.rows.length ? detail.rows.map(row => <tr key={row.id}><Td>{row.channelName}</Td><Td>{row.orderNo ?? "-"}{row.sourceItemId && <span className="block text-xs text-gray-500">{row.sourceItemId}</span>}</Td><Td className="min-w-48">{row.productName}<span className="block text-xs text-gray-500">{row.optionName}</span></Td><Td>{row.quantity}</Td><Td className="whitespace-nowrap">{formatWon(row.paidAmount)}</Td><Td className="whitespace-nowrap">{formatWon(row.cancelRefund)}</Td><Td className="whitespace-nowrap font-medium">{formatWon(row.netSales)}</Td><Td>{row.status ?? "-"}{row.excluded && <span className="block text-xs text-red-700">매출 제외</span>}{row.manuallyAdjusted && <span className="block text-xs text-blue-700">직접 수정 반영</span>}</Td></tr>) : <tr><Td colSpan={8} className="py-5 text-center text-gray-500">등록된 주문이 없습니다.</Td></tr>}</tbody></Table></div>
          <div className="mt-3 flex items-center justify-between text-sm"><span>{page} / {Math.max(1, Math.ceil(detail.total / 50))}페이지</span><div className="flex gap-2"><Button size="icon" variant="outline" title="이전 주문" aria-label="이전 주문" disabled={page <= 1} onClick={() => setPage(value => value - 1)}><ChevronLeft className="h-4 w-4" /></Button><Button size="icon" variant="outline" title="다음 주문" aria-label="다음 주문" disabled={page * 50 >= detail.total} onClick={() => setPage(value => value + 1)}><ChevronRight className="h-4 w-4" /></Button></div></div>
        </>}
      </section>}
    </>}
  </div>;
}
