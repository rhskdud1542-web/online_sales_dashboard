"use client";
import { useState } from "react";
import { Upload, Eye, Save } from "lucide-react";
import { importFields, type ImportField, type ImportMapping } from "@/lib/operations/promotion-fields";
import { confirmationLabels, proposalLabels, type PromotionValues } from "@/lib/operations/model";
import { channelLabels } from "@/lib/sales/columns";
import { Field, ChannelSelect, ErrorNotice } from "./ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, Td, Th } from "@/components/ui/table";
type Preview = { sheets: string[]; sheet: string; headers: string[]; mapping: ImportMapping; missing: string[]; rows: { rowNumber: number; values: PromotionValues; duplicate: { id: string; revision: number } | null }[]; errors: { rowNumber: number; message: string }[]; totalRows: number };
export function PromotionImporter({ onSaved }: { onSaved: () => void }) {
  const [file, setFile] = useState<File | null>(null), [headerRow, setHeaderRow] = useState(1), [sheet, setSheet] = useState(""), [channel, setChannel] = useState(""), [mapping, setMapping] = useState<ImportMapping | undefined>(), [preview, setPreview] = useState<Preview | null>(null), [checked, setChecked] = useState(false), [error, setError] = useState(""), [busy, setBusy] = useState(false), [action, setAction] = useState("skip"), [actions, setActions] = useState<Record<string, string>>({}), [result, setResult] = useState("");
  async function run(commit: boolean) {
    if (!file) return; setBusy(true); setError(""); setResult("");
    try {
      const form = new FormData(); form.set("file", file); form.set("headerRow", String(headerRow)); form.set("sheet", sheet); form.set("channel", channel);
      if (mapping) form.set("mapping", JSON.stringify(mapping)); form.set("action", commit ? "commit" : "preview"); form.set("duplicateAction", action); form.set("actions", JSON.stringify(actions));
      form.set("expected", JSON.stringify(preview?.rows.map(row => ({ rowNumber: row.rowNumber, duplicate: row.duplicate })) ?? []));
      const response = await fetch("/api/promotions/import", { method: "POST", body: form }); const body = await response.json();
      if (!response.ok) throw new Error(body.error || "파일 처리에 실패했습니다.");
      if (commit) { setResult(`신규 ${body.added}건 · 수정 ${body.updated}건 · 건너뛰기 ${body.skipped}건 · 오류 ${body.errors.length}건`); setChecked(false); onSaved(); }
      else { setPreview(body); setMapping(body.mapping); setSheet(body.sheet); setChecked(!body.missing.length && body.rows.length > 0); }
    } catch (error) { setError(error instanceof Error ? error.message : "파일 처리에 실패했습니다."); setChecked(false); } finally { setBusy(false); }
  }
  return <section className="mb-6 border-y py-5" aria-label="프로모션 엑셀 업로드"><h2 className="mb-3 font-semibold">엑셀 업로드</h2><ErrorNotice message={error} />
    <fieldset disabled={busy} className="grid gap-3 md:grid-cols-4"><Field label="원본 파일"><input aria-label="프로모션 파일 선택" className="block w-full text-sm" type="file" accept=".xlsx,.xls,.csv" onChange={e => { setFile(e.target.files?.[0] ?? null); setMapping(undefined); setSheet(""); setPreview(null); setChecked(false); setActions({}); }} /></Field>
      <Field label="헤더 행"><Input type="number" min={1} max={100} value={headerRow} onChange={e => { setHeaderRow(Number(e.target.value)); setMapping(undefined); setChecked(false); }} /></Field>
      <Field label="플랫폼 열이 없을 때"><ChannelSelect value={channel} onChange={value => { setChannel(value); setChecked(false); }} allLabel="열에서 읽기" /></Field>
      <Field label="시트"><Select value={sheet} onChange={e => { setSheet(e.target.value); setMapping(undefined); setChecked(false); }}><option value="">첫 시트</option>{preview?.sheets.map(name => <option key={name}>{name}</option>)}</Select></Field>
      {preview && <div className="grid gap-3 md:col-span-4 md:grid-cols-3">{Object.entries(importFields).map(([key, label]) => <Field key={key} label={label}><Select value={mapping?.[key as ImportField] ?? ""} onChange={e => { const next = { ...mapping }; if (e.target.value === "") delete next[key as ImportField]; else next[key as ImportField] = Number(e.target.value); setMapping(next); setChecked(false); }}><option value="">연결 안 함</option>{preview.headers.map((name, i) => <option key={i} value={i}>{i + 1}. {name}</option>)}</Select></Field>)}</div>}
      <div className="flex flex-wrap gap-2 md:col-span-4"><Button type="button" disabled={!file} variant="outline" onClick={() => void run(false)}><Eye className="h-4 w-4" />{busy ? "처리 중" : "매핑·미리보기"}</Button><Select aria-label="중복 행사 처리" className="w-auto" value={action} onChange={e => setAction(e.target.value)}><option value="skip">중복 건너뛰기</option><option value="update">기존 행사 업데이트</option><option value="add">별도 행사로 신규 추가</option></Select><Button disabled={!checked} onClick={() => void run(true)}><Save className="h-4 w-4" />업로드 저장</Button></div>
    </fieldset>
    {preview && <><p className="my-3 text-sm">전체 {preview.totalRows}행 · 정상 {preview.rows.length}행 · 오류 {preview.errors.length}행 · 기존 행사 중복 {preview.rows.filter(row => row.duplicate).length}행</p>{preview.missing.length > 0 && <p className="text-sm text-red-700">필수 열: {preview.missing.join(", ")}</p>}<div className="max-h-80 overflow-auto"><Table><thead><tr><Th>행</Th><Th>행사</Th><Th>기간</Th><Th>중복 처리</Th></tr></thead><tbody>{preview.rows.map(row => <tr key={row.rowNumber}><Td>{row.rowNumber}</Td><Td>{row.values.title}</Td><Td>{row.values.start}~{row.values.end}</Td><Td>{row.duplicate ? <Select aria-label={`${row.rowNumber}행 중복 처리`} value={actions[String(row.rowNumber)] || action} onChange={e => setActions(current => ({ ...current, [row.rowNumber]: e.target.value }))}><option value="skip">건너뛰기</option><option value="update">업데이트</option><option value="add">신규 추가</option></Select> : "신규"}</Td></tr>)}</tbody></Table></div>{preview.errors.map(row => <p key={row.rowNumber} className="mt-1 text-sm text-red-700">{row.rowNumber}행: {row.message}</p>)}</>}
    {result && <p role="status" className="mt-3 text-sm font-medium text-emerald-700"><Upload className="mr-1 inline h-4 w-4" />{result}</p>}
    {preview && preview.rows.length > 0 && <details className="mt-3"><summary className="cursor-pointer text-sm text-blue-700">신청 기간·상태·비고 확인</summary><div className="max-h-80 overflow-auto"><Table><thead><tr><Th>행·플랫폼</Th><Th>행사명</Th><Th>신청 시작일</Th><Th>신청 마감일</Th><Th>제안 여부</Th><Th>확정 상태</Th><Th>비고</Th></tr></thead><tbody>{preview.rows.map(row => <tr key={row.rowNumber}><Td>{row.rowNumber} · {channelLabels[row.values.channelCode]}</Td><Td>{row.values.title}</Td><Td>{row.values.applicationStart ?? "-"}</Td><Td>{row.values.deadline ?? "-"}</Td><Td>{proposalLabels[row.values.proposal]}</Td><Td>{confirmationLabels[row.values.confirmation]}</Td><Td className="min-w-40 max-w-80 break-words">{row.values.note || "-"}</Td></tr>)}</tbody></Table></div></details>}
  </section>;
}
