"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, History, Pencil, Plus, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, Td, Th } from "@/components/ui/table";
import { LoadingState } from "@/components/loading-state";
import { OrderPriceEditor } from "@/components/order-price-editor";
import { channelLabels } from "@/lib/sales/columns";
import { channelCodes, type ChannelCode } from "@/lib/types";
import type { ProductMapping } from "@/lib/sales/products";

type Candidate = { channelCode: ChannelCode; originalName: string; optionName: string; productName: string; status: string; savedRows: number; errorRows: number };
type Data = { mappings: ProductMapping[]; history: ProductMapping[]; menus: string[]; candidates: Candidate[] };
type Draft = { channelCode: ChannelCode; originalName: string; optionName: string; productName: string; expectedUpdatedAt: string | null; editing: boolean };
const labels: Record<string, string> = { manual: "직접 연결", automatic: "자동 분류", unmapped: "미인식" };
export default function ProductMappingsPage() {
  const [data, setData] = useState<Data>({ mappings: [], history: [], menus: [], candidates: [] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [channel, setChannel] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [history, setHistory] = useState<Candidate | null>(null);
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [channel, status, search]);
  async function load(prefill = false) {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/product-mappings", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setData(body);
      if (prefill) {
        const params = new URLSearchParams(window.location.search);
        const code = params.get("channel") as ChannelCode;
        const name = params.get("name"), option = params.get("option") ?? "";
        if (channelCodes.includes(code) && name) {
          const existing = (body.mappings as ProductMapping[]).find(row => row.channelCode === code && row.originalName === name && row.optionName === option);
          setDraft({ channelCode: code, originalName: name, optionName: option, productName: existing?.productName ?? "", expectedUpdatedAt: existing?.updatedAt ?? null, editing: true });
        }
      }
    } catch (err) { setError(err instanceof Error ? err.message : "상품 목록을 불러오지 못했습니다."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(true); }, []);
  function edit(row: Candidate) {
    const mapping = data.mappings.find(item => item.channelCode === row.channelCode && item.originalName === row.originalName && item.optionName === row.optionName);
    setDraft({ channelCode: row.channelCode, originalName: row.originalName, optionName: row.optionName, productName: row.productName, expectedUpdatedAt: mapping?.updatedAt ?? null, editing: true });
    setError(""); setNotice("");
  }
  function update(key: keyof Draft, value: string) { setDraft(current => current ? { ...current, [key]: value } : current); }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!draft || saving) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/product-mappings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setDraft(null); setNotice("매핑을 저장했습니다. 새 업로드부터 적용됩니다. 오류로 제외된 파일은 다시 업로드해 주세요.");
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "저장하지 못했습니다."); }
    finally { setSaving(false); }
  }
  const sorted = useMemo(() => [...data.candidates].sort((a, b) => Number(b.status === "unmapped") - Number(a.status === "unmapped") || a.originalName.localeCompare(b.originalName, "ko")), [data.candidates]);
  const filtered = useMemo(() => sorted.filter(row => (!channel || row.channelCode === channel) && (!status || row.status === status) && `${row.originalName} ${row.optionName} ${row.productName}`.toLowerCase().includes(search.toLowerCase())), [sorted, channel, status, search]);
  const pages = Math.max(1, Math.ceil(filtered.length / 50)), currentPage = Math.min(page, pages);
  const visible = filtered.slice((currentPage - 1) * 50, currentPage * 50);
  const historyRows = history ? data.history.filter(row => row.channelCode === history.channelCode && row.originalName === history.originalName && row.optionName === history.optionName).slice().reverse() : [];
  return <div className="mx-auto max-w-7xl p-4 lg:p-8">
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">상품 매핑</h1><Button disabled={loading || saving} onClick={() => { setDraft({ channelCode: "naver", originalName: "", optionName: "", productName: "", expectedUpdatedAt: null, editing: false }); setError(""); setNotice(""); }}><Plus className="h-4 w-4" />매핑 등록</Button></div>
    <div className="mb-5 grid gap-3 border-y py-4 sm:grid-cols-3">
      <Select aria-label="플랫폼 필터" value={channel} onChange={e => setChannel(e.target.value)}><option value="">전체 플랫폼</option>{channelCodes.map(code => <option key={code} value={code}>{channelLabels[code]}</option>)}</Select>
      <Select aria-label="매핑 상태" value={status} onChange={e => setStatus(e.target.value)}><option value="">전체 상태</option>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select>
      <Input aria-label="상품 검색" placeholder="상품명·옵션 검색" value={search} onChange={e => setSearch(e.target.value)} />
    </div>
    {error && <div role="alert" className="mb-4 border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}<Button variant="ghost" onClick={() => void load()}>다시 불러오기</Button></div>}
    {notice && <p role="status" className="mb-4 text-sm text-emerald-700">{notice}</p>}
    {draft && <section className="mb-6 border-y py-5" aria-label="매핑 입력"><div className="mb-4 flex items-center justify-between"><h2 className="font-semibold">{draft.editing ? "매핑 수정" : "매핑 등록"}</h2><Button size="icon" variant="ghost" aria-label="입력 닫기" disabled={saving} onClick={() => setDraft(null)}><X className="h-4 w-4" /></Button></div>
      <form onSubmit={save}><fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1 text-sm">판매 플랫폼<Select disabled={draft.editing} value={draft.channelCode} onChange={e => update("channelCode", e.target.value)}>{channelCodes.map(code => <option key={code} value={code}>{channelLabels[code]}</option>)}</Select></label>
        <label className="space-y-1 text-sm">연결할 메뉴<Select required value={draft.productName} onChange={e => update("productName", e.target.value)}><option value="">메뉴 선택</option>{data.menus.map(name => <option key={name} value={name}>{name}</option>)}</Select></label>
        <label className="space-y-1 text-sm">원본 상품명<Input required readOnly={draft.editing} maxLength={2000} value={draft.originalName} onChange={e => update("originalName", e.target.value)} /></label>
        <label className="space-y-1 text-sm">원본 옵션명<Input readOnly={draft.editing} maxLength={2000} value={draft.optionName} onChange={e => update("optionName", e.target.value)} /></label>
        <div><Button type="submit"><Save className="h-4 w-4" />{saving ? "저장 중" : "저장"}</Button></div>
      </fieldset></form>
      {draft.editing && <OrderPriceEditor key={JSON.stringify([draft.channelCode, draft.originalName, draft.optionName])} channel={draft.channelCode} name={draft.originalName} option={draft.optionName} />}
    </section>}
    {loading ? <LoadingState /> : <>
      <dl className="mb-6 grid gap-3 sm:grid-cols-3">{[["원본 상품·옵션", data.candidates.length], ["미인식", data.candidates.filter(row => row.status === "unmapped").length], ["직접 연결", data.mappings.length]].map(([label, count]) => <div key={label} className="rounded-md border bg-white p-4"><dt className="text-xs text-gray-500">{label}</dt><dd className="mt-2 text-2xl font-bold">{Number(count).toLocaleString("ko-KR")}개</dd></div>)}</dl>
      <div className="overflow-x-auto"><Table><thead><tr><Th>플랫폼</Th><Th>원본 상품명</Th><Th>옵션명</Th><Th>연결 메뉴</Th><Th>상태</Th><Th>저장 행</Th><Th>오류 기록</Th><Th>관리</Th></tr></thead><tbody>{visible.length ? visible.map((row, index) => <tr key={JSON.stringify([row.channelCode, row.originalName, row.optionName])}><Td>{channelLabels[row.channelCode]}</Td><Td className="min-w-48 max-w-96 break-words">{row.originalName}</Td><Td className="min-w-32 max-w-64 break-words">{row.optionName || "-"}</Td><Td>{row.productName || "미연결"}</Td><Td className={row.status === "unmapped" ? "text-amber-700" : ""}>{labels[row.status]}</Td><Td>{row.savedRows}</Td><Td>{row.errorRows}</Td><Td><div className="flex gap-1"><Button size="icon" variant="ghost" title="매핑 수정" aria-label={`${index + 1}번 상품 매핑 수정`} onClick={() => edit(row)}><Pencil className="h-4 w-4" /></Button><Button size="icon" variant="ghost" title="변경 이력" aria-label={`${index + 1}번 상품 변경 이력`} onClick={() => setHistory(row)}><History className="h-4 w-4" /></Button></div></Td></tr>) : <tr><Td colSpan={8} className="py-8 text-center text-gray-500">해당하는 상품이 없습니다.</Td></tr>}</tbody></Table></div>
      <div className="mt-4 flex items-center justify-between gap-3 text-sm"><span>{filtered.length.toLocaleString('ko-KR')}개 · {currentPage} / {pages}페이지</span>{pages > 1 && <div className="flex gap-1"><Button variant="outline" size="icon" title="이전 페이지" aria-label="매핑 이전 페이지" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft className="h-4 w-4" /></Button><Button variant="outline" size="icon" title="다음 페이지" aria-label="매핑 다음 페이지" disabled={currentPage >= pages} onClick={() => setPage(currentPage + 1)}><ChevronRight className="h-4 w-4" /></Button></div>}</div>
      {history && <section className="mt-6 border-t pt-5" aria-label="매핑 변경 이력"><div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">변경 이력 · {history.originalName}</h2><Button size="icon" variant="ghost" aria-label="이력 닫기" onClick={() => setHistory(null)}><X className="h-4 w-4" /></Button></div><Table><thead><tr><Th>저장 일시</Th><Th>연결 메뉴</Th></tr></thead><tbody>{historyRows.length ? historyRows.map(row => <tr key={row.updatedAt}><Td>{new Date(row.updatedAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}</Td><Td>{row.productName}</Td></tr>) : <tr><Td colSpan={2}>직접 수정한 이력이 없습니다.</Td></tr>}</tbody></Table></section>}
      <Link className="mt-6 inline-block text-sm text-blue-700 underline" href="/upload">파일 업로드</Link>
    </>}
  </div>;
}
