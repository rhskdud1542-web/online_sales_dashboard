"use client";

import { useEffect, useState } from "react";
import { History, Pencil, Plus, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, Td, Th } from "@/components/ui/table";
import { LoadingState } from "@/components/loading-state";
import { channelCodes, type ChannelCode } from "@/lib/types";
import { channelLabels } from "@/lib/sales/columns";
import { formatWon } from "@/lib/utils";
import type { FeeRecord } from "@/lib/sales/fee-store";

type Draft = { id?: string; revision?: number; channelCode: ChannelCode; from: string; to: string; fee: string; settlement: string; settlementDate: string; note: string };
function emptyDraft(): Draft {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
  return { channelCode: "naver", from: today.slice(0, 8) + "01", to: today, fee: "", settlement: "", settlementDate: "", note: "" };
}
const money = (value: number | null) => value === null ? "미확인" : formatWon(value);
const timestamp = (value: string) => new Date(value).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });

export function FeeManagement({ onSaved, embedded = false }: { onSaved: () => void; embedded?: boolean }) {
  const [records, setRecords] = useState<FeeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editor, setEditor] = useState<Draft | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [channel, setChannel] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  async function load() {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/fees", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setRecords(body.records);
    } catch (err) { setError(err instanceof Error ? err.message : "내역을 불러오지 못했습니다."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setEditor(current => current ? { ...current, [key]: value } : current);
  }
  function edit(record: FeeRecord) {
    setEditor({ ...record, fee: String(record.fee), settlement: record.settlement === null ? "" : String(record.settlement), settlementDate: record.settlementDate ?? "" });
    setNotice(""); setError("");
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!editor || saving) return;
    if (!editor.fee.trim()) { setError("확정 수수료를 입력하세요. 실제 0원인 경우 0을 입력하세요."); return; }
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/fees", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        ...editor, fee: Number(editor.fee), settlement: editor.settlement.trim() === "" ? null : Number(editor.settlement), settlementDate: editor.settlementDate || null
      }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setRecords(current => [...current.filter(row => row.id !== body.record.id), body.record]);
      setEditor(null); setNotice("확정 내역을 저장했습니다.");
      onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : "저장하지 못했습니다."); }
    finally { setSaving(false); }
  }
  const invalidRange = !!from && !!to && from > to;
  const visible = records.filter(row => (!channel || row.channelCode === channel) && (!from || row.from >= from) && (!to || row.to <= to))
    .sort((a, b) => b.to.localeCompare(a.to) || b.updatedAt.localeCompare(a.updatedAt));
  const feeTotal = visible.length ? visible.reduce((sum, row) => sum + row.fee, 0) : null;
  const settled = visible.filter(row => row.settlement !== null);
  const settlementTotal = settled.length ? settled.reduce((sum, row) => sum + (row.settlement ?? 0), 0) : null;
  const history = records.find(row => row.id === historyId);

  return <section id={embedded ? undefined : "fee-settlements"} aria-label="수수료·정산 관리" className={embedded ? "py-5" : "mt-8 scroll-mt-6 border-t pt-5"}>
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">{embedded ? "확정 수수료·정산 내역" : "수수료·정산 관리"}</h2>
      <Button disabled={loading || saving} onClick={() => { setEditor(emptyDraft()); setError(""); setNotice(""); }}><Plus className="h-4 w-4" />확정 내역 등록</Button></div>
    <div className="mb-5 flex flex-wrap items-end gap-3 border-y py-4">
      <label className="w-48 space-y-1 text-xs">정산 플랫폼<Select value={channel} onChange={e => setChannel(e.target.value)}><option value="">전체 플랫폼</option>{channelCodes.map(code => <option key={code} value={code}>{channelLabels[code]}</option>)}</Select></label>
      <label className="space-y-1 text-xs">정산 내역 조회 시작일<Input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
      <label className="space-y-1 text-xs">정산 내역 조회 종료일<Input type="date" value={to} onChange={e => setTo(e.target.value)} /></label>
      <Button variant="outline" onClick={() => { setChannel(""); setFrom(""); setTo(""); }}>정산 필터 초기화</Button>
    </div>
    {invalidRange && <p role="alert" className="mb-4 text-sm text-red-700">대상 기간을 확인하세요.</p>}
    {error && <div role="alert" className="mb-4 border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}<Button variant="ghost" onClick={() => void load()}>다시 불러오기</Button></div>}
    {notice && <p role="status" className="mb-4 text-sm text-emerald-700">{notice}</p>}
    {editor && <section className="mb-6 border-y py-5" aria-label="확정 내역 입력">
      <div className="mb-4 flex items-center justify-between"><h2 className="font-semibold">{editor.id ? "확정 내역 수정" : "확정 내역 등록"}</h2><Button variant="ghost" size="icon" aria-label="입력 닫기" disabled={saving} onClick={() => setEditor(null)}><X className="h-4 w-4" /></Button></div>
      <form onSubmit={save}><fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label className="space-y-1 text-sm">판매 플랫폼<Select value={editor.channelCode} onChange={e => update("channelCode", e.target.value as ChannelCode)}>{channelCodes.map(code => <option key={code} value={code}>{channelLabels[code]}</option>)}</Select></label>
        <label className="space-y-1 text-sm">기간 시작일<Input required type="date" value={editor.from} onChange={e => update("from", e.target.value)} /></label>
        <label className="space-y-1 text-sm">기간 종료일<Input required type="date" value={editor.to} onChange={e => update("to", e.target.value)} /></label>
        <label className="space-y-1 text-sm">확정 수수료 (원)<Input required type="number" min="0" max="1000000000000" step="1" value={editor.fee} onChange={e => update("fee", e.target.value)} /></label>
        <label className="space-y-1 text-sm">실제 정산금액 (원)<Input type="number" step="1" placeholder="미확인" value={editor.settlement} onChange={e => update("settlement", e.target.value)} /></label>
        <label className="space-y-1 text-sm">정산일<Input type="date" value={editor.settlementDate} onChange={e => update("settlementDate", e.target.value)} /></label>
        <label className="space-y-1 text-sm sm:col-span-2 lg:col-span-3">메모<Input maxLength={2000} value={editor.note} onChange={e => update("note", e.target.value)} /></label>
        <div><Button type="submit"><Save className="h-4 w-4" />{saving ? "저장 중" : "저장"}</Button></div>
      </fieldset></form>
    </section>}
    {loading ? <LoadingState /> : !invalidRange && <>
      <dl className="mb-6 grid gap-3 sm:grid-cols-3">
        {[['확정 수수료 합계', money(feeTotal)], ['확인된 정산금액 합계', money(settlementTotal)], ['정산금액 미확인', `${visible.length - settled.length}건`]].map(([label, value]) => <div key={label} className="rounded-md border bg-white p-4"><dt className="text-xs text-gray-500">{label}</dt><dd className="mt-2 break-words text-2xl font-bold tabular-nums">{value}</dd></div>)}
      </dl>
      <section className="mb-6" aria-label="플랫폼별 확인 상태"><h2 className="mb-3 font-semibold">플랫폼별 확정 내역</h2><div className="overflow-x-auto"><Table><thead><tr><Th>플랫폼</Th><Th>확정 수수료</Th><Th>실제 정산금액</Th><Th>등록 내역</Th></tr></thead><tbody>
        {channelCodes.filter(code => !channel || code === channel).map(code => { const rows = visible.filter(row => row.channelCode === code); const known = rows.filter(row => row.settlement !== null); return <tr key={code}><Td>{channelLabels[code]}</Td><Td>{money(rows.length ? rows.reduce((sum, row) => sum + row.fee, 0) : null)}</Td><Td>{money(known.length ? known.reduce((sum, row) => sum + (row.settlement ?? 0), 0) : null)}{known.length > 0 && known.length < rows.length && <span className="ml-2 text-xs text-amber-700">일부 미확인</span>}</Td><Td>{rows.length}건</Td></tr>; })}
      </tbody></Table></div></section>
      <section><h2 className="mb-3 font-semibold">기간별 내역</h2><div className="overflow-x-auto"><Table><thead><tr><Th>대상 기간</Th><Th>플랫폼</Th><Th>확정 수수료</Th><Th>실제 정산금액</Th><Th>정산일</Th><Th>메모</Th><Th>수정 일시</Th><Th>관리</Th></tr></thead><tbody>
        {visible.length ? visible.map(row => <tr key={row.id}><Td className="whitespace-nowrap">{row.from} ~ {row.to}</Td><Td>{channelLabels[row.channelCode]}</Td><Td>{money(row.fee)}</Td><Td>{money(row.settlement)}</Td><Td>{row.settlementDate ?? "미확인"}</Td><Td className="max-w-64 break-words">{row.note || "-"}</Td><Td className="whitespace-nowrap">{timestamp(row.updatedAt)}</Td><Td><div className="flex gap-1"><Button size="icon" variant="ghost" title="수정" aria-label={`${channelLabels[row.channelCode]} ${row.from} 수정`} onClick={() => edit(row)}><Pencil className="h-4 w-4" /></Button><Button size="icon" variant="ghost" title="변경 이력" aria-label={`${channelLabels[row.channelCode]} ${row.from} 변경 이력`} onClick={() => setHistoryId(historyId === row.id ? null : row.id)}><History className="h-4 w-4" /></Button></div></Td></tr>) : <tr><Td colSpan={8} className="py-8 text-center text-gray-500">등록된 확정 내역이 없습니다.</Td></tr>}
      </tbody></Table></div></section>
      {history && <section className="mt-6 border-t pt-5" aria-label="변경 이력"><div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">변경 이력 · {channelLabels[history.channelCode]}</h2><Button variant="ghost" size="icon" aria-label="이력 닫기" onClick={() => setHistoryId(null)}><X className="h-4 w-4" /></Button></div><div className="overflow-x-auto"><Table><thead><tr><Th>버전</Th><Th>저장 일시</Th><Th>플랫폼</Th><Th>대상 기간</Th><Th>수수료</Th><Th>정산금액</Th><Th>정산일</Th><Th>메모</Th></tr></thead><tbody>{[...history.history].reverse().map(row => <tr key={row.revision}><Td>{row.revision}</Td><Td>{timestamp(row.savedAt)}</Td><Td>{channelLabels[row.channelCode]}</Td><Td className="whitespace-nowrap">{row.from} ~ {row.to}</Td><Td>{money(row.fee)}</Td><Td>{money(row.settlement)}</Td><Td>{row.settlementDate ?? "미확인"}</Td><Td className="max-w-64 break-words">{row.note || "-"}</Td></tr>)}</tbody></Table></div></section>}
    </>}
  </section>;
}
