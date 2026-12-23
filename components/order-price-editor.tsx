"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Pencil, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { formatWon } from "@/lib/utils";
import type { PriceChange } from "@/lib/sales/price-corrections";

type Order = { id: string; date: string; orderNo: string | null; sourceItemId: string | null; quantity: number | string; paidAmount: number; originalPaidAmount: number; netSales: number; cancelAmount: number; refundAmount: number; orderStatus: string | null; isCancelled: boolean; revision: number; history: PriceChange[] };
type MissingOrder = { id: string; rowNumber: number; fileName: string; orderNo: string; message: string };
export function OrderPriceEditor({ channel, name, option }: { channel: string; name: string; option: string }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [missingOrders, setMissingOrders] = useState<MissingOrder[]>([]);
  const [missingSelected, setMissingSelected] = useState<MissingOrder | null>(null);
  const [missingAmount, setMissingAmount] = useState("");
  const [missingReason, setMissingReason] = useState("");
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<Order | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    const query = new URLSearchParams({ channel, name, option, page: String(page) });
    fetch(`/api/order-prices?${query}`, { signal: controller.signal, cache: "no-store" }).then(async response => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setOrders(body.orders); setTotal(body.total);
      setMissingOrders(body.errors ?? []);
    }).catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "주문을 불러오지 못했습니다."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [channel, name, option, page, refresh]);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!selected || saving || !amount.trim()) return;
    const paidAmount = Number(amount);
    if (!Number.isSafeInteger(paidAmount) || paidAmount < 0 || paidAmount > 100_000_000 || !reason.trim()) { setError("결제금액과 수정 사유를 확인하세요."); return; }
    if (!window.confirm(`${selected.date} · 주문 ${selected.orderNo ?? selected.id}\n결제금액 ${formatWon(selected.paidAmount)} → ${formatWon(paidAmount)}\n이 주문 상품의 매출금액을 수정할까요?`)) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/order-prices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemId: selected.id, paidAmount, reason, expectedRevision: selected.revision }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setSelected(null); setNotice("주문 금액을 수정했습니다. 대시보드 재조회 시 반영됩니다."); setRefresh(value => value + 1);
    } catch (err) { setError(err instanceof Error ? err.message : "수정하지 못했습니다."); }
    finally { setSaving(false); }
  }
  async function registerMissing(event: React.FormEvent) {
    event.preventDefault();
    if (!missingSelected || saving || !missingAmount.trim()) return;
    const paidAmount = Number(missingAmount);
    if (!Number.isSafeInteger(paidAmount) || paidAmount < 0 || paidAmount > 100_000_000 || !missingReason.trim()) { setError("결제금액 합계와 등록 사유를 확인하세요."); return; }
    if (!window.confirm(`${missingSelected.fileName} · ${missingSelected.rowNumber}행\n결제금액 합계 ${formatWon(paidAmount)}으로 등록할까요?`)) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/order-prices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ errorId: missingSelected.id, paidAmount, reason: missingReason }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setMissingSelected(null);
      setNotice(body.recovered.insertedRows > 0 ? "오류행을 매출로 등록했습니다. 대시보드 재조회 시 반영됩니다." : "이미 등록된 주문이라 중복 제외했습니다.");
      setRefresh(value => value + 1);
    } catch (err) { setError(err instanceof Error ? err.message : "등록하지 못했습니다."); }
    finally { setSaving(false); }
  }
  return <section className="mt-6 border-t pt-5" aria-label="주문별 매출금액 수정">
    <h3 className="mb-3 font-semibold">주문별 매출금액</h3>
    {error && <p role="alert" className="my-3 text-sm text-red-700">{error}<Button variant="ghost" onClick={() => setRefresh(value => value + 1)}>다시 불러오기</Button></p>}
    {notice && <p role="status" className="my-3 text-sm text-emerald-700">{notice}</p>}
    {!loading && missingOrders.length > 0 && <section className="mb-5 border-y py-4" aria-label="미등록 오류행">
      <h4 className="mb-3 text-sm font-semibold text-amber-800">미등록 오류행 {missingOrders.length}건</h4>
      <div className="space-y-3">{missingOrders.map(row => <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 border-b pb-3"><div className="min-w-0 text-sm"><p className="break-all">{row.fileName} · {row.rowNumber}행</p><p>{row.orderNo || "주문번호 없음"}</p><p className="text-xs text-red-700">{row.message}</p></div><Button type="button" variant="outline" disabled={saving} onClick={() => { setMissingSelected(row); setMissingAmount(""); setMissingReason(""); setSelected(null); setError(""); }}>금액 입력·등록</Button></div>)}</div>
      {missingSelected && <form onSubmit={registerMissing} className="mt-4"><fieldset disabled={saving} className="grid items-end gap-3 sm:grid-cols-[200px_minmax(0,1fr)_auto]">
        <label className="space-y-1 text-sm">등록 결제금액 합계 (원)<Input required type="number" min="0" max="100000000" step="1" value={missingAmount} onChange={e => setMissingAmount(e.target.value)} /></label>
        <label className="space-y-1 text-sm">등록 사유<Input required maxLength={1000} value={missingReason} onChange={e => setMissingReason(e.target.value)} /></label>
        <Button type="submit"><Save className="h-4 w-4" />{saving ? "등록 중" : `${missingSelected.rowNumber}행 매출 등록`}</Button>
      </fieldset></form>}
    </section>}
    {selected && <form onSubmit={save} className="mb-5 border-y py-4"><fieldset disabled={saving}>
      <div className="mb-3 flex items-center justify-between gap-3"><h4 className="break-all text-sm font-semibold">{selected.date} · {selected.orderNo ?? "주문번호 없음"}{selected.sourceItemId ? ` · 상품주문 ${selected.sourceItemId}` : ""}</h4><Button type="button" variant="ghost" size="icon" aria-label="금액 수정 닫기" onClick={() => setSelected(null)}><X className="h-4 w-4" /></Button></div>
      <dl className="mb-4 flex flex-wrap gap-5 text-sm"><div><dt className="text-xs text-gray-500">원본 금액</dt><dd>{formatWon(selected.originalPaidAmount)}</dd></div><div><dt className="text-xs text-gray-500">현재 결제금액</dt><dd>{formatWon(selected.paidAmount)}</dd></div><div><dt className="text-xs text-gray-500">수량</dt><dd>{selected.quantity}</dd></div><div><dt className="text-xs text-gray-500">취소·환불금액</dt><dd>{formatWon(selected.cancelAmount + selected.refundAmount)}</dd></div></dl>
      <div className="grid items-end gap-3 sm:grid-cols-[200px_minmax(0,1fr)_auto]">
        <label className="space-y-1 text-sm">수정 결제금액 합계 (원)<Input required type="number" min="0" max="100000000" step="1" value={amount} onChange={e => setAmount(e.target.value)} /></label>
        <label className="space-y-1 text-sm">수정 사유<Input required maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} /></label>
        <Button type="submit"><Save className="h-4 w-4" />{saving ? "저장 중" : "금액 저장"}</Button>
      </div>
    </fieldset></form>}
    {loading ? <p role="status" className="py-6 text-sm text-gray-500">주문 불러오는 중</p> : <div className="overflow-x-auto"><Table><thead><tr><Th>날짜</Th><Th>주문번호 / 상품주문번호</Th><Th>수량</Th><Th>원본 금액</Th><Th>현재 결제금액</Th><Th>순매출</Th><Th>상태</Th><Th>수정</Th></tr></thead><tbody>
      {orders.length ? orders.map(row => <tr key={row.id}><Td className="whitespace-nowrap">{row.date}</Td><Td><span className="block">{row.orderNo ?? "-"}</span>{row.sourceItemId && <span className="block text-xs text-gray-500">{row.sourceItemId}</span>}{row.history.length > 0 && <details className="mt-2 text-xs"><summary className="cursor-pointer text-blue-700">금액 변경 이력 {row.history.length}건</summary>{[...row.history].reverse().map(change => <div key={change.revision} className="mt-2 min-w-52 border-t py-2"><p>{new Date(change.savedAt).toLocaleString("ko-KR")}</p><p>{formatWon(change.before)} → {formatWon(change.after)}</p><p className="max-w-80 whitespace-pre-wrap break-words">{change.reason}</p></div>)}</details>}</Td><Td>{row.quantity}</Td><Td>{formatWon(row.originalPaidAmount)}</Td><Td>{formatWon(row.paidAmount)}</Td><Td>{formatWon(row.netSales)}</Td><Td>{row.orderStatus ?? "-"}{row.isCancelled && <span className="block text-xs text-red-700">매출 제외</span>}</Td><Td><Button type="button" size="icon" variant="ghost" title="주문 금액 수정" aria-label={`${row.orderNo ?? row.id} 금액 수정`} disabled={saving} onClick={() => { setSelected(row); setAmount(String(row.paidAmount)); setReason(""); setError(""); setNotice(""); }}><Pencil className="h-4 w-4" /></Button></Td></tr>) : <tr><Td colSpan={8} className="py-6 text-center text-gray-500">등록된 주문이 없습니다.</Td></tr>}
    </tbody></Table></div>}
    <div className="mt-3 flex items-center justify-between gap-2 text-sm"><span>{total.toLocaleString("ko-KR")}건 · {page}/{Math.max(1, Math.ceil(total / 30))}페이지</span><div className="flex gap-1"><Button type="button" size="icon" variant="outline" title="이전 페이지" aria-label="이전 주문 페이지" disabled={page <= 1 || loading || saving} onClick={() => { setPage(value => value - 1); setSelected(null); }}><ChevronLeft className="h-4 w-4" /></Button><Button type="button" size="icon" variant="outline" title="다음 페이지" aria-label="다음 주문 페이지" disabled={page * 30 >= total || loading || saving} onClick={() => { setPage(value => value + 1); setSelected(null); }}><ChevronRight className="h-4 w-4" /></Button></div></div>
  </section>;
}
