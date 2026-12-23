"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight, RefreshCcw, Plus } from "lucide-react";
import { ManualClaimEditor, type ClaimOrder } from "@/components/manual-claim-editor";
import type { ManualClaim } from "@/lib/sales/manual-claims";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, Td, Th } from "@/components/ui/table";
import { LoadingState } from "@/components/loading-state";
import { channelLabels } from "@/lib/sales/columns";
import { channelCodes } from "@/lib/types";
import { claimStageLabels, claimTypeLabels, type ClaimStage, type ClaimType } from "@/lib/sales/claims";
import { formatWon } from "@/lib/utils";

type Row = { id: string; date: string; channelName: string; orderNo: string | null; sourceItemId: string | null; productName: string; originalProductName: string; optionName: string | null; quantity: number | string; paidAmount: number; cancelAmount: number; refundAmount: number; netSales: number; orderStatus: string | null; type: ClaimType; stage: ClaimStage; uploadId: string; fileName: string; rawRow: Record<string, unknown>; manualClaim: ManualClaim | null };
type Data = { rows: Row[]; total: number; months: { key: string; label: string; total: number; page: number; rows: Row[] }[]; summary: { pending: number; exchangeCompleted: number; completed: number; review: number; cancelRefund: number; netSales: number } };
const stageColors: Record<ClaimStage, string> = { pending: "bg-amber-50 text-amber-800", exchange_completed: "bg-emerald-50 text-emerald-700", completed: "bg-gray-100 text-gray-600", review: "bg-amber-50 text-amber-800", withdrawn: "bg-gray-100 text-gray-600" };

export default function ClaimsPage() {
  const [filters, setFilters] = useState({ from: "", to: "", channel: "", type: "", stage: "", search: "" });
  const [query, setQuery] = useState("");
  const [monthPages, setMonthPages] = useState<Record<string, number>>({});
  const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>({});
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [editor, setEditor] = useState(false);
  const [selected, setSelected] = useState<ClaimOrder | null>(null);
  const [notice, setNotice] = useState("");
  const invalid = !!filters.from && !!filters.to && filters.from > filters.to;
  function filter(key: keyof typeof filters, value: string) { setFilters(current => ({ ...current, [key]: value })); }
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    const params = new URLSearchParams(query);
    params.set('group', 'month');
    Object.entries(monthPages).forEach(([month, page]) => params.set('monthPage.' + month, String(page)));
    fetch(`/api/claims?${params}`, { signal: controller.signal, cache: "no-store" }).then(async response => {
      const body = await response.json(); if (!response.ok) throw new Error(body.error); setData(body);
    }).catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "조회하지 못했습니다."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, monthPages, refresh]);
  return <div className="mx-auto max-w-7xl p-4 lg:p-8">
    <div className="mb-3 flex justify-end"><Button onClick={() => { setSelected(null); setEditor(true); setNotice(""); }}><Plus className="h-4 w-4" />기존 주문 처리 등록</Button></div>
    {notice && <p role="status" className="mb-4 text-sm text-emerald-700">{notice}</p>}
    {editor && <ManualClaimEditor key={selected?.id ?? "new"} initial={selected} onClose={() => setEditor(false)} onSaved={() => { setEditor(false); setNotice("처리 내역을 저장했습니다. 완료된 확정 환불금액만 매출에 반영됩니다."); setRefresh(value => value + 1); }} />}
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">취소·교환·반품</h1><Button variant="outline" onClick={() => setRefresh(value => value + 1)}><RefreshCcw className="h-4 w-4" />새로고침</Button></div>
    <form className="mb-5 grid items-end gap-3 border-y py-4 sm:grid-cols-2 xl:grid-cols-4" onSubmit={event => { event.preventDefault(); if (!invalid) { setQuery(new URLSearchParams(filters).toString()); setMonthPages({}); setRefresh(value => value + 1); } }}>
      <label className="space-y-1 text-xs">매출 기준 시작일<Input type="date" value={filters.from} onChange={e => filter("from", e.target.value)} /></label>
      <label className="space-y-1 text-xs">매출 기준 종료일<Input type="date" value={filters.to} onChange={e => filter("to", e.target.value)} /></label>
      <label className="space-y-1 text-xs">플랫폼<Select value={filters.channel} onChange={e => filter("channel", e.target.value)}><option value="">전체 플랫폼</option>{channelCodes.map(code => <option key={code} value={code}>{channelLabels[code]}</option>)}</Select></label>
      <label className="space-y-1 text-xs">유형<Select value={filters.type} onChange={e => filter("type", e.target.value)}><option value="">전체 유형</option>{Object.entries(claimTypeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></label>
      <label className="space-y-1 text-xs">처리 상태<Select value={filters.stage} onChange={e => filter("stage", e.target.value)}><option value="">전체 상태</option>{Object.entries(claimStageLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></label>
      <label className="space-y-1 text-xs sm:col-span-2">주문·수취인 검색<Input value={filters.search} onChange={e => filter("search", e.target.value)} placeholder="주문번호·수령인·수취인명·상품명" /></label>
      <div className="flex gap-2"><Button type="submit" disabled={invalid}>조회</Button><Button type="button" variant="outline" onClick={() => { setFilters({ from: "", to: "", channel: "", type: "", stage: "", search: "" }); setQuery(""); setMonthPages({}); }}>초기화</Button></div>
    </form>
    {invalid && <p role="alert" className="mb-4 text-sm text-red-700">종료일은 시작일보다 빠를 수 없습니다.</p>}
    {loading ? <LoadingState /> : error ? <p role="alert" className="text-red-700">{error}</p> : data && <>
      <dl className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[["요청·처리 중", data.summary.pending], ["교환 완료", data.summary.exchangeCompleted], ["취소·반품·환불 완료", data.summary.completed], ["상태 확인 필요", data.summary.review]].map(([label, value]) => <div key={label} className="rounded-md border bg-white p-4"><dt className="text-xs text-gray-500">{label}</dt><dd className="mt-2 text-2xl font-bold">{value}건</dd></div>)}</dl>
      <div className="mb-5 flex flex-wrap gap-x-8 gap-y-2 border-y py-3 text-sm"><p>상품주문 <strong>{data.total}건</strong></p><p>현재 취소·환불 반영액 <strong>{formatWon(data.summary.cancelRefund)}</strong></p><p>현재 매출 반영액 <strong>{formatWon(data.summary.netSales)}</strong></p></div>
      {data.months.map(month => <section key={month.key} className="min-w-0 border-b" aria-label={month.label + ' 취소·교환·반품'}>
        <h2><button type="button" aria-expanded={!!expandedMonths[month.key]} aria-controls={'claims-month-' + month.key} onClick={() => setExpandedMonths(current => ({ ...current, [month.key]: !current[month.key] }))} className="flex w-full items-center justify-between gap-3 py-4 text-left hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"><span className="flex items-center gap-2"><span className="text-sm font-semibold">{month.label}</span><span className="text-xs tabular-nums text-gray-500">{month.total}건</span></span><ChevronDown className={'h-4 w-4 shrink-0 transition-transform ' + (expandedMonths[month.key] ? 'rotate-180' : '')} /></button></h2>
        {expandedMonths[month.key] && <div id={'claims-month-' + month.key}>
      <div className="overflow-x-auto"><Table><thead><tr><Th>매출 기준일</Th><Th>플랫폼</Th><Th>주문번호</Th><Th>상품·옵션</Th><Th>유형</Th><Th>처리 상태</Th><Th>결제금액</Th><Th>취소·환불 반영액</Th><Th>현재 매출 반영액</Th></tr></thead><tbody>
        {month.rows.length ? month.rows.map(row => <tr key={row.id}><Td className="whitespace-nowrap">{row.date}</Td><Td>{row.channelName}</Td><Td><span className="block"><span className="mr-2 text-xs text-gray-500">주문번호</span>{row.orderNo ?? "-"}</span>{row.sourceItemId && <span className="block text-xs text-gray-500"><span className="mr-2">상품주문번호</span>{row.sourceItemId}</span>}</Td><Td className="min-w-56 max-w-96 break-words"><span className="font-medium">{row.productName}</span>{row.optionName && <p className="mt-1 text-xs text-gray-500">{row.optionName}</p>}<details className="mt-2 text-xs"><summary className="cursor-pointer text-blue-700">원본 상세</summary><p className="mt-2">원본 상품명: {row.originalProductName}</p><p className="mt-1">수량: {row.quantity}</p><p className="mt-1">취소 반영액: {formatWon(row.cancelAmount)}</p><p className="mt-1">환불 반영액: {formatWon(row.refundAmount)}</p><p className="mt-2 break-all">{row.fileName}</p><Link className="mt-2 inline-block text-blue-700 underline" href="/uploads">업로드 내역</Link><dl className="mt-3 space-y-2">{Object.entries(row.rawRow).map(([key, value]) => <div key={key} className="border-t pt-1"><dt className="text-gray-500">{key}</dt><dd className="whitespace-pre-wrap break-words">{String(value ?? "") || "-"}</dd></div>)}</dl></details></Td><Td>{claimTypeLabels[row.type]}</Td><Td className="min-w-40"><span className={`inline-block rounded px-2 py-1 text-xs font-medium ${stageColors[row.stage]}`}>{claimStageLabels[row.stage]}</span><p className="mt-1 text-xs text-gray-500">원본: {row.orderStatus ?? "상태 없음"}</p></Td><Td className="whitespace-nowrap">{formatWon(row.paidAmount)}</Td><Td className="whitespace-nowrap">{formatWon(row.cancelAmount + row.refundAmount)}</Td><Td className="whitespace-nowrap font-medium">{formatWon(row.netSales)}</Td></tr>) : <tr><Td colSpan={9} className="py-10 text-center text-gray-500">해당하는 취소·교환·반품 주문이 없습니다.</Td></tr>}
      </tbody></Table></div>
      {month.rows.some(row => row.manualClaim) && <section className="mt-6 border-t pt-4"><h2 className="mb-3 font-semibold">직접 등록한 처리 내역 · 수정 이력</h2>{month.rows.filter(row => row.manualClaim).map(row => <details key={row.id} className="border-b py-3"><summary className="cursor-pointer text-sm">{row.orderNo} · {row.productName} · {claimStageLabels[row.stage]}</summary><Button variant="outline" className="my-3" onClick={() => { setSelected(row); setEditor(true); }}>처리 내역 수정</Button><div className="space-y-2 text-sm">{[...(row.manualClaim?.history ?? [])].reverse().map(change => <div key={change.revision} className="border-t py-2"><p>{new Date(change.savedAt).toLocaleString("ko-KR")} · {claimTypeLabels[change.type]} · {change.state === "pending" ? "처리 중" : change.state === "completed" ? "완료" : "철회·종결"}</p><p>요청일 {change.requestedDate} · 확정 취소·환불 합계 {formatWon(change.refundTotal)}</p><p className="break-words">{change.note}</p></div>)}</div></details>)}</section>}
      <div className="my-4 flex items-center justify-between text-sm"><span>{month.total}건 · {month.page} / {Math.max(1, Math.ceil(month.total / 50))}페이지</span>{month.total > 50 && <div className="flex gap-2"><Button size="icon" variant="outline" title="이전 페이지" aria-label={month.label + ' 이전 페이지'} disabled={month.page <= 1} onClick={() => setMonthPages(value => ({ ...value, [month.key]: month.page - 1 }))}><ChevronLeft className="h-4 w-4" /></Button><Button size="icon" variant="outline" title="다음 페이지" aria-label={month.label + ' 다음 페이지'} disabled={month.page * 50 >= month.total} onClick={() => setMonthPages(value => ({ ...value, [month.key]: month.page + 1 }))}><ChevronRight className="h-4 w-4" /></Button></div>}</div>
        </div>}
      </section>)}
      {!data.months.length && <p className="py-10 text-center text-sm text-gray-500">해당하는 취소·교환·반품 주문이 없습니다.</p>}
    </>}
  </div>;
}
