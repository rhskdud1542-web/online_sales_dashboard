"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import { UploadErrorDetails, type UploadErrorDetail } from "@/components/upload-error-details";
import { LoadingState } from "@/components/loading-state";
import { Button } from "@/components/ui/button";
import { detectColumnMapping } from "@/lib/sales/columns";
import { selfmallPaymentReviewCode } from "@/lib/sales/selfmall";
import type { ChannelCode } from "@/lib/types";

export default function UploadErrorsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [data, setData] = useState<{ fileName: string; channel: ChannelCode; menus: string[]; errors: UploadErrorDetail[]; counts: { total: number; resolved: number; pending: number } } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/upload-errors/${encodeURIComponent(id)}?format=json`, { signal: controller.signal }).then(async response => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setData(body);
    }).catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "오류 내역을 불러오지 못했습니다."); });
    return () => controller.abort();
  }, [id, refresh]);
  const pendingOrders = new Map<string, number>();
  for (const row of data?.errors ?? []) {
    if (data?.channel !== 'selfmall' || row.code !== selfmallPaymentReviewCode || row.resolved || !row.rawRow) continue;
    const column = detectColumnMapping(Object.keys(row.rawRow), 'selfmall').orderDate;
    const orderNo = String(row.rawRow[column ?? ''] ?? '').trim();
    if (orderNo) pendingOrders.set(orderNo, (pendingOrders.get(orderNo) ?? 0) + 1);
  }
  async function confirmOrder(orderNo: string, action: 'points' | 'customer_cancelled') {
    const cancelled = action === 'customer_cancelled';
    const prompt = cancelled ? '카페24에서 고객 취소를 확인했나요? 이 주문은 매출에 반영하지 않습니다.' : '카페24에서 전액 적립금 결제 완료를 확인했나요? 확인하면 이 주문의 상품을 매출에 반영합니다.';
    if (saving || !window.confirm(`주문 ${orderNo}\n${prompt}`)) return;
    setSaving(true); setNotice("");
    try {
      const response = await fetch(`/api/upload-errors/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderNo, action, confirmed: true }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setNotice(cancelled ? `고객 취소 · 매출 제외 · ${body.resolvedRows}행 확인 완료` : body.insertedRows ? `적립금 결제 확인 완료 · ${body.insertedRows}행 반영` : '이미 등록된 주문입니다. 매출을 중복 반영하지 않았습니다.');
      setRefresh(value => value + 1);
    } catch (err) { setNotice(err instanceof Error ? err.message : '저장하지 못했습니다.'); }
    finally { setSaving(false); }
  }
  return <div className="mx-auto max-w-6xl p-4 lg:p-8"><Link className="text-sm text-blue-700 underline" href="/uploads">업로드 내역</Link><h1 className="mt-4 text-2xl font-bold">업로드 오류 상세</h1>
    {error ? <p role="alert" className="mt-5 text-red-700">{error}</p> : !data ? <LoadingState /> : <>
      <p className="mt-3 break-all text-sm">{data.fileName}</p>
      {notice && <p role="status" className="mt-3 text-sm">{notice}</p>}
      {pendingOrders.size > 0 && <section className="my-4 border-y py-3" aria-label="0원 주문 확인 필요"><h2 className="mb-2 text-sm font-semibold text-amber-800">0원 주문 확인 필요 · {pendingOrders.size}건</h2>{[...pendingOrders].map(([orderNo, count]) => <div key={orderNo} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><span className="break-all">{orderNo} · {count}행</span><div className="flex flex-wrap gap-2"><Button variant="outline" disabled={saving} onClick={() => void confirmOrder(orderNo, 'points')}>적립금 결제 완료로 반영</Button><Button variant="outline" disabled={saving} onClick={() => void confirmOrder(orderNo, 'customer_cancelled')}>고객 취소로 확인</Button></div></div>)}</section>}
      <div className="my-5 flex flex-wrap justify-between gap-3"><div className="flex flex-wrap gap-4 font-medium"><p>오류 기록 {data.counts.total}행</p><p className={data.counts.pending ? "text-red-700" : "text-gray-500"}>미해결 {data.counts.pending}행</p><p className="text-emerald-700">해결 완료 {data.counts.resolved}행</p></div><a className="inline-flex items-center gap-2 text-sm text-blue-700 underline" href={`/api/upload-errors/${encodeURIComponent(id)}`}><Download className="h-4 w-4" />오류 기록 다운로드</a></div>
      {data.errors.length ? <UploadErrorDetails errors={data.errors} channel={data.channel} uploadId={id} menus={data.menus} onSaved={() => { setNotice('오류 수정 완료 · 매출에 반영했습니다.'); setRefresh(value => value + 1); }} /> : <p className="text-sm text-gray-500">오류 데이터가 없습니다.</p>}
    </>}
  </div>;
}
