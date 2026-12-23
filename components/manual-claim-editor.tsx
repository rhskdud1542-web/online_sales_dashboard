"use client";
import { useState } from "react";
import { ChevronLeft, ChevronRight, Search, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, Td, Th } from "@/components/ui/table";
import { formatWon } from "@/lib/utils";
import type { ManualClaim } from "@/lib/sales/manual-claims";

export type ClaimOrder = { id: string; date: string; channelName: string; orderNo: string | null; recipientName?: string; sourceItemId?: string | null; productName: string; optionName: string | null; quantity: number | string; paidAmount: number; netSales: number; manualClaim: ManualClaim | null };
export function ManualClaimEditor({ initial, onSaved, onClose }: { initial?: ClaimOrder | null; onSaved: () => void; onClose: () => void }) {
  const [search, setSearch] = useState("");
  const [orders, setOrders] = useState<ClaimOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [searched, setSearched] = useState("");
  const [selected, setSelected] = useState<ClaimOrder | null>(initial ?? null);
  const [type, setType] = useState(initial?.manualClaim?.type ?? "cancel");
  const [state, setState] = useState(initial?.manualClaim?.state ?? "pending");
  const [date, setDate] = useState(initial?.manualClaim?.requestedDate ?? new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date()));
  const [amount, setAmount] = useState(String(initial?.manualClaim?.refundTotal ?? 0));
  const [note, setNote] = useState(initial?.manualClaim?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function select(row: ClaimOrder) { setSelected(row); setType(row.manualClaim?.type ?? "cancel"); setState(row.manualClaim?.state ?? "pending"); setDate(row.manualClaim?.requestedDate ?? new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date())); setAmount(String(row.manualClaim?.refundTotal ?? 0)); setNote(row.manualClaim?.note ?? ""); }
  async function find(value: string, nextPage: number) {
    if (!value.trim()) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/claims?${new URLSearchParams({ mode: "orders", search: value.trim(), page: String(nextPage) })}`, { cache: "no-store" });
      const body = await response.json(); if (!response.ok) throw new Error(body.error);
      setOrders(body.orders); setTotal(body.total); setPage(nextPage); setSearched(value.trim());
    } catch (err) { setError(err instanceof Error ? err.message : "주문을 검색하지 못했습니다."); } finally { setBusy(false); }
  }
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (!selected || busy) return;
    const refundTotal = state === "completed" && type !== "exchange" ? Number(amount) : 0;
    if (!Number.isSafeInteger(refundTotal) || refundTotal < 0 || refundTotal > selected.paidAmount || !note.trim()) { setError("확정 환불금액 합계와 메모를 확인하세요."); return; }
    if (!window.confirm(`${selected.orderNo ?? selected.id} · ${selected.productName}\n${state === "completed" && type !== "exchange" ? `확정 취소·환불 합계 ${formatWon(refundTotal)} 반영` : "추가 매출 차감 없음"}\n저장할까요?`)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/claims", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemId: selected.id, type, state, requestedDate: date, refundTotal, note, expectedRevision: selected.manualClaim?.revision ?? 0 }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error);
      onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : "저장하지 못했습니다."); } finally { setBusy(false); }
  }
  return <section className="mb-6 border-y py-5" aria-label="취소·교환·반품 등록"><div className="mb-4 flex justify-between"><h2 className="font-semibold">기존 주문 처리 등록</h2><Button variant="ghost" size="icon" aria-label="처리 등록 닫기" disabled={busy} onClick={onClose}><X className="h-4 w-4" /></Button></div>
    {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
    {!initial && <><form className="mb-4 flex gap-2" onSubmit={e => { e.preventDefault(); void find(search, 1); }}><Input aria-label="등록할 주문 검색" placeholder="주문번호·수령인·수취인명·상품명 검색" value={search} onChange={e => setSearch(e.target.value)} /><Button disabled={busy || !search.trim()}><Search className="h-4 w-4" />검색</Button></form>
      {searched && <><div className="mb-3 overflow-x-auto"><Table>
        <thead><tr><Th>날짜</Th><Th>플랫폼</Th><Th>주문번호</Th><Th>수취인</Th><Th>상품·옵션</Th><Th>수량</Th><Th>결제금액</Th><Th>선택</Th></tr></thead>
        <tbody>{orders.length ? orders.map(row => <tr key={row.id}>
          <Td>{row.date}</Td><Td>{row.channelName}</Td><Td className="min-w-52"><div><span className="mr-2 text-xs text-gray-500">주문번호</span><span className="break-all">{row.orderNo ?? "-"}</span></div>{row.sourceItemId && <div className="mt-1 text-xs"><span className="mr-2 text-gray-500">상품주문번호</span><span className="break-all">{row.sourceItemId}</span></div>}</Td>
          <Td>{row.recipientName || "미기재"}</Td><Td>{row.productName}<span className="block text-xs text-gray-500">{row.optionName}</span></Td><Td>{row.quantity}</Td><Td>{formatWon(row.paidAmount)}</Td>
          <Td><Button variant={selected?.id === row.id ? "default" : "outline"} disabled={busy} onClick={() => select(row)}>{selected?.id === row.id ? "선택됨" : "선택"}</Button></Td>
        </tr>) : <tr><Td colSpan={8}>검색 결과가 없습니다.</Td></tr>}</tbody></Table></div>
        <div className="mb-4 flex items-center gap-3 text-sm"><span>{total}건 · {page}페이지</span><Button size="icon" variant="outline" title="이전 검색 결과" aria-label="이전 검색 결과" disabled={page <= 1 || busy} onClick={() => void find(searched, page - 1)}><ChevronLeft className="h-4 w-4" /></Button><Button size="icon" variant="outline" title="다음 검색 결과" aria-label="다음 검색 결과" disabled={page * 20 >= total || busy} onClick={() => void find(searched, page + 1)}><ChevronRight className="h-4 w-4" /></Button></div></>}
    </>}
    {selected && <form onSubmit={save}><p className="mb-4 break-words text-sm font-medium">{selected.date} · {selected.channelName} · {selected.orderNo} · {selected.productName} · 결제 {formatWon(selected.paidAmount)}</p><fieldset disabled={busy} className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <label className="space-y-1 text-sm">처리 유형<Select value={type} onChange={e => setType(e.target.value as typeof type)}><option value="cancel">취소</option><option value="exchange">교환</option><option value="return">반품</option></Select></label>
      <label className="space-y-1 text-sm">처리 상태<Select value={state} onChange={e => setState(e.target.value as typeof state)}><option value="pending">요청·처리 중</option><option value="completed">완료</option><option value="withdrawn">철회·종결</option></Select></label>
      <label className="space-y-1 text-sm">요청일<Input required type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      {state === "completed" && type !== "exchange" && <label className="space-y-1 text-sm">확정 취소·환불금액 누적 합계 (원)<Input required type="number" min="0" max={selected.paidAmount} step="1" value={amount} onChange={e => setAmount(e.target.value)} /></label>}
      <label className="space-y-1 text-sm sm:col-span-2">처리 메모<Input required maxLength={2000} value={note} onChange={e => setNote(e.target.value)} /></label><div><Button type="submit"><Save className="h-4 w-4" />{busy ? "저장 중" : "처리 내역 저장"}</Button></div>
    </fieldset></form>}
  </section>;
}
