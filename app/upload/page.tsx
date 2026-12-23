"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, FileSpreadsheet, Loader2, Trash2, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, Td, Th } from "@/components/ui/table";
import { canonicalLabels, channelLabels, isSalesDateColumn, salesDateLabel } from "@/lib/sales/columns";
import type { ChannelCode, ColumnMapping, StandardField } from "@/lib/types";
import { formatWon } from "@/lib/utils";
import { UploadErrorDetails, type UploadErrorDetail } from "@/components/upload-error-details";

const platforms: ChannelCode[] = ["naver", "coupang", "ebay", "talkstore", "toss", "selfmall"];
type Entry = { file: File; channel: ChannelCode; password: string; mapping?: ColumnMapping; saved?: boolean; tossBenefitOverrides?: Record<number, string> };
type Preview = {
  fileName: string; headers: string[]; mapping: ColumnMapping; missingFields: string[];
  totalRows: number; validRows: number; errorRows: number; cancelledRows?: number;
  grossSales?: number; netSales?: number; latestDate?: string | null;
  salesDateFrom?: string | null; salesDateTo?: string | null;
  platformFee?: number; feeRows?: number; expectedSettlement?: number; settlementRows?: number;
  error?: string; errors: UploadErrorDetail[];
  excludedUnpaidRows?: number; excludedUnpaidOrders?: number; paymentReviewRows?: number;
};
type Result = { uploadId?: string; fileDuplicate?: boolean; fileName: string; status: string; insertedRows?: number; duplicateRows?: number; duplicateBreakdown?: { previousUpload: number; withinFile: number }; errorRows?: number; netSales?: number; error?: string; missingFields?: string[]; salesDateFrom?: string | null; salesDateTo?: string | null; excludedUnpaidRows?: number; excludedUnpaidOrders?: number; originalArchived?: boolean };

export default function UploadPage() {
  const [platform, setPlatform] = useState<ChannelCode>("naver");
  const [allEntries, setAllEntries] = useState<Entry[]>([]);
  const entries = allEntries.filter(entry => entry.channel === platform);
  function setEntries(update: Entry[] | ((current: Entry[]) => Entry[])) {
    setAllEntries(current => {
      const selected = current.filter(entry => entry.channel === platform);
      const next = typeof update === "function" ? update(selected) : update;
      return [...current.filter(entry => entry.channel !== platform), ...next];
    });
  }
  const [duplicateAction, setDuplicateAction] = useState("skip");
  const [fileNote, setFileNote] = useState("");
  const [previews, setPreviews] = useState<Preview[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [checked, setChecked] = useState(false);
  const [loading, setLoading] = useState<"preview" | "commit" | null>(null);
  const [message, setMessage] = useState("");
  const [resultDate, setResultDate] = useState("");
  const [resultDateTo, setResultDateTo] = useState("");
  const resultPeriod = resultDate === resultDateTo ? resultDate : `${resultDate} ~ ${resultDateTo}`;
  const savedRows = results.reduce((sum, item) => sum + (item.insertedRows ?? 0), 0);
  const duplicateRows = results.reduce((sum, item) => sum + (item.duplicateRows ?? 0), 0);
  const errorRows = results.reduce((sum, item) => sum + (item.errorRows ?? 0), 0);
  const failedFiles = results.filter((item) => item.status !== "completed").length;
  const savedSales = results.reduce((sum, item) => sum + (item.netSales ?? 0), 0);
  const finished = results.length === entries.length && results.length > 0 && !failedFiles && !errorRows;

  useEffect(() => {
    if (!allEntries.some(entry => !entry.saved)) return;
    const warnUnsaved = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warnUnsaved);
    return () => window.removeEventListener("beforeunload", warnUnsaved);
  }, [allEntries]);

  function invalidate() { setChecked(false); setResults([]); }
  function selectPlatform(code: ChannelCode) {
    if (loading || code === platform) return;
    setPlatform(code);
    setPreviews([]); setResults([]); setChecked(false); setMessage("");
    setResultDate(""); setResultDateTo(""); setFileNote("");
  }
  function addFiles(files: FileList | File[]) {
    const incoming = Array.from(files);
    const allowed = incoming.filter((file) => /\.(xlsx|xls|csv)$/i.test(file.name));
    setEntries((current) => [...current, ...allowed.map((file) => ({ file, channel: platform, password: "" }))]);
    setPreviews([]);
    invalidate();
    setMessage(allowed.length !== incoming.length ? "xlsx, xls, csv 파일만 추가했습니다." : "");
  }

  function formData() {
    const data = new FormData();
    entries.forEach((entry) => data.append("files", entry.file));
    data.set("channelCodes", JSON.stringify(entries.map((entry) => entry.channel)));
    data.set("passwords", JSON.stringify(entries.map((entry) => entry.password)));
    data.set("mappings", JSON.stringify(entries.map((entry) => entry.mapping ?? null)));
    data.set('tossBenefitOverrides', JSON.stringify(entries.map(entry => entry.tossBenefitOverrides ?? {})));
    data.set("duplicateAction", duplicateAction);
    data.set("mode", "append");
    data.set("fileNote", fileNote);
    return data;
  }

  async function run(action: "preview" | "commit") {
    if (!entries.length || (action === "commit" && !checked)) return;
    setLoading(action);
    setMessage("");
    try {
      const response = await fetch(`/api/uploads/${action}`, { method: "POST", body: formData() });
      if (response.status === 413) throw new Error("업로드 용량 제한을 초과했습니다. 파일을 나누어 업로드하세요.");
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "파일 처리에 실패했습니다.");
      if (action === "preview") {
        setResults([]);
        const next = body.previews as Preview[];
        setPreviews(next);
        setEntries((current) => current.map((entry, index) => ({ ...entry, mapping: next[index]?.mapping ?? entry.mapping })));
        setChecked(next.length === entries.length && next.every((item) => !item.error && !item.missingFields.length) && next.some((item) => item.validRows > 0));
      } else {
        const completed = body.results as Result[];
        setResults(completed);
        const dates = completed.flatMap((item) => [item.salesDateFrom, item.salesDateTo]).filter((date): date is string => !!date).sort();
        setResultDate(dates[0] ?? "");
        setResultDateTo(dates[dates.length - 1] ?? "");
        setChecked(false);
        setEntries((current) => current.map((entry, index) => ({ ...entry, password: "", saved: completed[index]?.status === "completed" && !(completed[index]?.errorRows ?? 0) })));
      }
    } catch (error) {
      setChecked(false);
      setMessage(error instanceof Error ? error.message : "서버에 연결할 수 없습니다.");
    } finally {
      setLoading(null);
    }
  }

  return (
    <div className="mx-auto max-w-7xl p-4 lg:p-8">
      <h1 className="mb-6 text-2xl font-bold">플랫폼별 업로드</h1>
      <fieldset disabled={!!loading} className="mb-6 flex flex-wrap gap-2" aria-label="판매 플랫폼">
        {platforms.map((code) => <Button key={code} variant={platform === code ? "default" : "outline"} aria-pressed={platform === code} onClick={() => selectPlatform(code)}>{channelLabels[code]}</Button>)}
      </fieldset>
      <fieldset disabled={!!loading} className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="space-y-5 border-b pb-5 lg:border-b-0 lg:border-r lg:pr-5">
          <h2 className="font-semibold">업로드 설정</h2>
          <div className="space-y-2 text-sm"><span>자료 종류</span><p className="font-medium">주문·매출</p></div>
          <div className="space-y-2 text-sm"><span>매출 날짜 기준</span><p className="font-medium">원본 {salesDateLabel(platform)}</p></div>
          <label className="block space-y-2 text-sm">기존 주문 발견 시<Select value={duplicateAction} onChange={(event) => { setDuplicateAction(event.target.value); invalidate(); }}><option value="skip">기존 주문 유지</option><option value="overwrite">기존 주문 정보 갱신</option><option value="cancel">업로드 취소</option></Select></label>
          <label className="block space-y-2 text-sm">메모<Input value={fileNote} onChange={(event) => setFileNote(event.target.value)} /></label>
        </div>
        <div className="min-w-0 space-y-4">
          <h2 className="font-semibold">{channelLabels[platform]} 주문 파일</h2>
          <div className="flex min-h-40 flex-col items-center justify-center gap-3 rounded-md border border-dashed bg-gray-50 p-5" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); if (!loading) addFiles(event.dataTransfer.files); }}>
            <UploadCloud className="h-8 w-8 text-blue-700" />
            <input type="file" multiple accept=".xlsx,.xls,.csv" aria-label={`${channelLabels[platform]} 파일 선택`} className="block w-full max-w-md min-w-0 text-sm file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-blue-700 file:px-4 file:py-2 file:text-white" onChange={(event) => { if (event.target.files) addFiles(event.target.files); event.target.value = ""; }} />
          </div>
          {entries.length === 0 && <p className="py-4 text-center text-sm text-gray-500">선택한 파일이 없습니다.</p>}
          {entries.map((entry, index) => <div key={`${index}-${entry.file.name}`} className="grid grid-cols-[minmax(0,1fr)_36px] items-center gap-3 border-b py-3 xl:grid-cols-[minmax(0,1fr)_160px_36px]">
            <div className="col-span-2 flex min-w-0 items-start gap-2 xl:col-span-1"><FileSpreadsheet className="mt-1 h-5 w-5 shrink-0 text-blue-700" /><div className="min-w-0"><p className="break-all text-sm font-medium">{entry.file.name}</p><p className="text-xs text-gray-500">{channelLabels[entry.channel]} · {(entry.file.size / 1024).toFixed(1)} KB</p></div></div>
            <Input className="min-w-0" type="password" autoComplete="off" placeholder="파일 비밀번호" aria-label={`${entry.file.name} 비밀번호`} value={entry.password} onChange={(event) => { const password = event.target.value; setEntries((current) => current.map((item, i) => i === index ? { ...item, password } : item)); invalidate(); }} />
            <Button size="icon" variant="ghost" title="파일 삭제" aria-label={`${entry.file.name} 삭제`} onClick={() => { setEntries((current) => current.filter((_, i) => i !== index)); setPreviews([]); invalidate(); }}><Trash2 className="h-4 w-4" /></Button>
          </div>)}
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={!entries.length || !!loading} onClick={() => run("preview")}>{loading === "preview" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}파일 확인</Button>
            <Button disabled={!checked || !!loading} onClick={() => run("commit")}>{loading === "commit" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}매출 저장</Button>
          </div>
          {entries.length > 0 && !results.length && <div role="status" aria-live="polite" className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">{loading === "commit" ? "매출 저장 중" : loading === "preview" ? "파일 확인 중 · 아직 저장되지 않았습니다" : checked ? "파일 확인 완료 · 아직 저장되지 않았습니다" : "파일 확인 필요 · 미저장"}</p>
            <p className="mt-1">선택 파일 {entries.length}개 · {[...new Set(entries.map(entry => `${channelLabels[entry.channel]} ${salesDateLabel(entry.channel)}`))].join(" · ")} 기준</p>
          </div>}
        </div>
      </fieldset>
      {message && <p role="alert" className="mt-5 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">{message}</p>}
      {results.filter(result => result.uploadId && (result.errorRows ?? 0) > 0).map(result => <Link key={result.uploadId} className="mt-4 block break-all text-sm text-red-700 underline" href={`/uploads/${result.uploadId}/errors`}>{result.fileName} · 오류 {result.errorRows}행 상세 보기</Link>)}
      {results.length > 0 && <section className="mt-6" aria-label="업로드 결과">
        {results.filter(result=>(result.excludedUnpaidRows??0)>0).map((result,index)=><p key={`unpaid-${index}`} className="mb-3 text-sm text-gray-600">{result.fileName} · 미결제 제외 {result.excludedUnpaidOrders}주문 · {result.excludedUnpaidRows}행</p>)}
        {results.map((result, index) => result.duplicateBreakdown && <p key={index} className="mb-3 break-words text-sm text-gray-600">{result.fileName} · {result.fileDuplicate ? "중복 업로드 · 동일 파일이라 재등록하지 않았습니다." : `이전 파일에 등록된 주문 ${result.duplicateBreakdown.previousUpload}행 · 파일 내부 행은 제외하지 않음`}</p>)}
        <div role="status" aria-live="polite" className={`rounded-md border p-4 ${finished ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
          <h2 className="font-semibold">{savedRows > 0 ? finished ? "매출 저장 완료" : "일부 데이터 저장 · 확인 필요" : finished && duplicateRows > 0 ? "이미 등록된 데이터 · 새로 저장된 매출 없음" : "저장된 데이터 없음 · 확인 필요"}</h2>
          {resultDate && <p className="mt-1 text-sm">매출 기준일 {resultPeriod}</p>}
          <dl className="my-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div><dt className="text-xs">{duplicateAction === "overwrite" ? "저장·갱신" : "새로 등록"}</dt><dd className="mt-1 text-lg font-semibold">{savedRows.toLocaleString("ko-KR")}행</dd></div>
            <div><dt className="text-xs">기등록 · 재집계 제외</dt><dd className="mt-1 text-lg font-semibold">{duplicateRows.toLocaleString("ko-KR")}행</dd></div>
            <div><dt className="text-xs">오류</dt><dd className="mt-1 text-lg font-semibold">{errorRows}행 · 실패 {failedFiles}파일</dd></div>
            <div><dt className="text-xs">이번 처리 매출 · 수수료 차감 전</dt><dd className="mt-1 break-words text-lg font-semibold">{formatWon(savedSales)}</dd></div>
          </dl>
          {(savedRows > 0 || duplicateRows > 0) && resultDate && <Link className="inline-flex items-center gap-2 text-sm font-semibold underline underline-offset-4" href={`/?period=custom&from=${resultDate}&to=${resultDateTo}`}>{resultPeriod} 대시보드 보기<ArrowRight className="h-4 w-4" /></Link>}
        </div>
        <div className="mt-4 overflow-x-auto"><Table><thead><tr><Th>파일</Th><Th>상태</Th><Th>저장</Th><Th>중복 제외</Th><Th>오류</Th><Th>이번 처리 매출</Th></tr></thead><tbody>{results.map((result, index) => <tr key={index}><Td>{result.fileName}{result.originalArchived && <span className="mt-1 block text-xs text-emerald-700">원본 보관 완료</span>}</Td><Td>{result.status === "completed" ? (result.errorRows ?? 0) > 0 ? "오류 행 제외 처리" : (result.insertedRows ?? 0) > 0 ? "저장 완료" : "중복 제외 · 신규 등록 없음" : result.error || result.missingFields?.join(", ") || "저장 실패"}</Td><Td>{result.insertedRows ?? 0}</Td><Td>{result.duplicateRows ?? 0}</Td><Td>{result.errorRows ?? 0}</Td><Td>{formatWon(result.netSales ?? 0)}</Td></tr>)}</tbody></Table></div>
      </section>}
      <div className="mt-8 space-y-6">
        {previews.map((item, index) => <section key={index} className="min-w-0 border-t pt-5">
          <h2 className="break-all font-semibold">{item.fileName}</h2>
          {item.error ? <p role="alert" className="mt-3 text-sm text-red-700">{item.error}</p> : <>
            <div className="my-4 flex flex-wrap gap-x-6 gap-y-2 text-sm [&>span]:whitespace-nowrap"><span>전체 {item.totalRows}행</span><span>정상 {item.validRows}행</span><span>취소·반품 {item.cancelledRows ?? 0}행</span><span>오류 {item.errorRows}행</span><span>순매출 {formatWon(item.netSales ?? 0)}</span></div>
            {(item.excludedUnpaidRows??0)>0&&<p className="mb-4 text-sm text-gray-600">미결제 제외 {item.excludedUnpaidOrders}주문 · {item.excludedUnpaidRows}행</p>}
            {(item.paymentReviewRows??0)>0&&<p className="mb-4 text-sm text-amber-800">0원 주문 확인 필요 · {item.paymentReviewRows}행</p>}
            <div className="mb-4 flex flex-wrap gap-5 text-sm text-gray-600"><span>{salesDateLabel(entries[index]?.channel)} {item.salesDateFrom ? item.salesDateFrom === item.salesDateTo ? item.salesDateFrom : `${item.salesDateFrom} ~ ${item.salesDateTo}` : "확인 필요"}</span><span>{entries[index]?.channel==='toss'?'혜택별 계산 수수료':entries[index]?.channel==='coupang'?'계산 수수료 (11.66%)':'원본 수수료'} {item.feeRows ? `${formatWon(item.platformFee ?? 0)} (${item.feeRows}행)` : "자료 없음"}</span><span>원본 정산예정금액 {item.settlementRows ? `${formatWon(item.expectedSettlement ?? 0)} (${item.settlementRows}행)` : "자료 없음"}</span></div>
            {item.missingFields.length > 0 && <p role="alert" className="mb-3 text-sm text-red-700">필수 열 누락: {item.missingFields.join(", ")}</p>}
            {entries[index]?.channel === 'toss' && item.errors.some(error => error.code === 'unknown_toss_benefit') && <section className="my-4 border-y py-3" aria-label="토스 혜택 수정"><h3 className="mb-3 text-sm font-semibold">받은 혜택 확인</h3><div className="space-y-3">{item.errors.filter(error => error.code === 'unknown_toss_benefit').map(error => <label key={error.rowNumber} className="grid gap-2 text-sm sm:grid-cols-[minmax(0,1fr)_220px]"><span>{error.rowNumber}행 · 주문 {String(error.rawRow?.['주문번호'] ?? '')}</span><Select aria-label={`${error.rowNumber}행 받은 혜택`} disabled={!!loading} value={entries[index]?.tossBenefitOverrides?.[error.rowNumber] ?? ''} onChange={event => { const benefit = event.target.value; setEntries(current => current.map((entry, i) => { if (i !== index) return entry; const changes = { ...entry.tossBenefitOverrides }; if (benefit) changes[error.rowNumber] = benefit; else delete changes[error.rowNumber]; return { ...entry, tossBenefitOverrides: changes }; })); invalidate(); }}><option value="">직접 선택</option><option value="0% 혜택">0% 혜택 · 수수료 3.3%</option><option value="6% 혜택">6% 혜택 · 수수료 9.9%</option><option value="혜택 없음">혜택 없음 · 수수료 12.1%</option></Select></label>)}</div><Button className="mt-3" variant="outline" disabled={!!loading} onClick={() => void run('preview')}>다시 검증</Button></section>}
            <details><summary className="cursor-pointer text-sm text-blue-700">컬럼 매핑</summary><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{(Object.keys(canonicalLabels) as StandardField[]).map((field) => <label key={field} className="space-y-1 text-xs">{field === "orderDate" ? salesDateLabel(entries[index]?.channel) : canonicalLabels[field]}<Select disabled={!!loading} value={entries[index]?.mapping?.[field] ?? ""} onChange={(event) => { const column = event.target.value; setEntries((current) => current.map((entry, i) => i === index ? { ...entry, mapping: { ...entry.mapping, [field]: column } } : entry)); invalidate(); }}><option value="">매핑 없음</option>{item.headers.filter((header) => field !== "orderDate" || isSalesDateColumn(header, entries[index]?.channel)).map((header) => <option key={header} value={header}>{header}</option>)}</Select></label>)}</div></details>
            {item.errors.length > 0 && <details className="mt-4" id={`preview-errors-${index}`}><summary className="cursor-pointer text-sm font-medium text-red-700">오류 {item.errorRows}행 상세 보기</summary><div className="mt-3"><UploadErrorDetails errors={item.errors} channel={entries[index]?.channel} />{item.errors.length >= 20 && <p className="mt-3 text-xs text-gray-500">미리보기는 최대 20개 오류 항목을 표시합니다. 저장 후 업로드 내역에서 전체 오류를 확인할 수 있습니다.</p>}</div></details>}
          </>}
        </section>)}
      </div>
    </div>
  );
}
