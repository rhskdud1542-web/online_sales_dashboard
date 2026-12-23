"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { CalendarDays, Columns3, List, Pencil, Trash2, Save } from "lucide-react";
import { useOperations, PageHeader, Field, ChannelSelect, Badge, Modal, ConfirmDelete, ErrorNotice } from "@/components/operations/ui";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Table, Td, Th } from "@/components/ui/table";
import { LoadingState } from "@/components/loading-state";
import { taskStatusLabels, priorityLabels, dueState, completedDateKst, type Task, type TaskValues } from "@/lib/operations/model";
import { channelLabels } from "@/lib/sales/columns";
type Editor = TaskValues & Partial<Pick<Task, "id" | "revision">>;
const fresh = (): Editor => ({ title: "", description: "", status: "todo", priority: "low", due: null, owner: "", channelCode: null, promotionId: null, note: "" });
export default function AgendaPage() {
  const api = useOperations(), [view, setView] = useState("board"), [search, setSearch] = useState(""), [status, setStatus] = useState(""), [channel, setChannel] = useState(""), [from, setFrom] = useState(""), [to, setTo] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null), [deleting, setDeleting] = useState<Task | null>(null);
  const [periodOpen, setPeriodOpen] = useState(false), [draftPeriod, setDraftPeriod] = useState({ from: "", to: "" });
  const periodError = draftPeriod.from && draftPeriod.to && draftPeriod.from > draftPeriod.to ? "종료일은 시작일보다 빠를 수 없습니다." : "";
  function change<K extends keyof Editor>(key: K, value: Editor[K]) { setEditor(row => row ? { ...row, [key]: value } : row); }
  const rows = (api.data?.tasks ?? []).filter(row => (!status || row.status === status) && (!channel || row.channelCode === channel) && (!from || !!row.due && row.due >= from) && (!to || !!row.due && row.due <= to) && `${row.title} ${row.description} ${row.owner} ${row.note}`.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || b.updatedAt.localeCompare(a.updatedAt));
  async function save(event: FormEvent) { event.preventDefault(); if (editor && await api.save({ entity: "task", id: editor.id, revision: editor.revision, values: editor })) setEditor(null); }
  function taskStatus(row: Task) {
    const deadline = dueState(row.due, row.status === "done");
    return <div className="flex flex-wrap gap-2"><Badge tone={row.priority === "high" ? "red" : row.priority === "normal" ? "blue" : "gray"}>{priorityLabels[row.priority]}</Badge>{deadline !== "normal" && <Badge tone={deadline === "overdue" ? "red" : "amber"}>{deadline === "overdue" ? "기한 초과" : "마감 임박"}</Badge>}</div>;
  }
  function actions(row: Task) {
    return <div className="flex items-center gap-1"><Select aria-label={`${row.title} 상태`} disabled={api.saving} value={row.status} onChange={e => void api.save({ entity: "task", id: row.id, revision: row.revision, values: { status: e.target.value } })}>{Object.entries(taskStatusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Select><Button size="icon" variant="ghost" title="업무 수정" aria-label={`${row.title} 수정`} onClick={() => setEditor(row)}><Pencil className="h-4 w-4" /></Button><Button size="icon" variant="ghost" title="업무 삭제" aria-label={`${row.title} 삭제`} onClick={() => setDeleting(row)}><Trash2 className="h-4 w-4" /></Button></div>;
  }
  return <div className="mx-auto max-w-screen-2xl p-4 lg:p-8"><PageHeader title="업무관리" onNew={() => setEditor(fresh())} /><ErrorNotice message={api.error} retry={() => void api.load()} />
    <section className="mb-5 grid gap-3 border-y py-4 md:grid-cols-3 xl:grid-cols-6">
      <Field label="검색"><Input value={search} onChange={e => setSearch(e.target.value)} placeholder="업무·내용·담당자" /></Field>
      <Field label="상태"><Select value={status} onChange={e => setStatus(e.target.value)}><option value="">전체 상태</option>{Object.entries(taskStatusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Select></Field>
      <Field label="플랫폼"><ChannelSelect value={channel} onChange={setChannel} /></Field>
      <Field label="기간" className="md:col-span-2"><Button variant="outline" className="w-full justify-start whitespace-normal text-left" aria-label="기간 선택" onClick={() => { setDraftPeriod({ from, to }); setPeriodOpen(true); }}><CalendarDays className="h-4 w-4 shrink-0" /><span>{from || to ? `${from || "전체"} ~ ${to || "전체"}` : "전체 기간"}</span></Button></Field>
      <div className="flex items-end gap-1"><Button variant={view === "board" ? "default" : "outline"} size="icon" title="보드 보기" aria-label="보드 보기" onClick={() => setView("board")}><Columns3 className="h-4 w-4" /></Button><Button variant={view === "list" ? "default" : "outline"} size="icon" title="목록 보기" aria-label="목록 보기" onClick={() => setView("list")}><List className="h-4 w-4" /></Button><Button variant="outline" onClick={() => { setSearch(""); setStatus(""); setChannel(""); setFrom(""); setTo(""); }}>초기화</Button></div>
    </section>
    {from && to && from > to && <p className="mb-4 text-sm text-red-700">마감 기간을 확인하세요.</p>}
    {api.loading && !api.data ? <LoadingState /> : view === "board" ? <section className="grid gap-5 lg:grid-cols-3">{Object.entries(taskStatusLabels).filter(([key]) => !status || status === key).map(([key, label]) => <div key={key} className="min-w-0 border-t-2 border-slate-300 pt-3"><h2 className="mb-4 flex items-center justify-between font-semibold">{label}<span className="text-sm text-gray-500">{rows.filter(row => row.status === key).length}</span></h2><div className="space-y-3">{rows.filter(row => row.status === key).map(row => <article className="rounded-md border bg-white p-4" key={row.id}>
      {taskStatus(row)}<h3 className="my-3 break-words font-semibold">{row.title}</h3><p className="mb-3 whitespace-pre-wrap break-words text-sm text-gray-600">{row.description}</p><p className="mb-3 text-xs text-gray-500">{row.owner || "담당자 미정"} · {row.due || "마감 미정"}{row.completedAt ? ` · 완료 ${completedDateKst(row.completedAt)}` : ""}</p>
      {row.promotionId && <Link className="mb-3 block text-sm text-blue-700 underline" href={`/promotions?promotion=${row.promotionId}`}>{api.data?.promotions.find(p => p.id === row.promotionId)?.title ?? "연결된 행사"}</Link>}{actions(row)}
    </article>)}{!rows.some(row => row.status === key) && <p className="py-6 text-sm text-gray-500">등록된 업무가 없습니다.</p>}</div></div>)}</section> : <div className="overflow-x-auto"><Table><thead><tr><Th>업무·내용</Th><Th>우선순위·기한</Th><Th>담당자</Th><Th>플랫폼</Th><Th>연결 행사</Th><Th>완료일</Th><Th>상태·관리</Th></tr></thead><tbody>{rows.map(row => <tr key={row.id}><Td className="min-w-48 max-w-md break-words"><p className="font-medium">{row.title}</p>{row.description && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-600">{row.description}</p>}</Td><Td>{taskStatus(row)}<p className="mt-1 text-xs">{row.due ?? "-"}</p></Td><Td>{row.owner || "-"}</Td><Td>{row.channelCode ? channelLabels[row.channelCode] : "-"}</Td><Td>{row.promotionId && <Link className="text-blue-700 underline" href={`/promotions?promotion=${row.promotionId}`}>{api.data?.promotions.find(p => p.id === row.promotionId)?.title ?? "행사"}</Link>}</Td><Td>{completedDateKst(row.completedAt)}</Td><Td>{actions(row)}</Td></tr>)}{!rows.length && <tr><Td colSpan={7} className="py-8 text-center text-gray-500">조회된 업무가 없습니다.</Td></tr>}</tbody></Table></div>}
    {editor && <Modal title={editor.id ? "업무 수정" : "업무 등록"} onClose={() => setEditor(null)}><form onSubmit={save}><fieldset disabled={api.saving} className="grid gap-4 sm:grid-cols-2">
      <Field label="업무 제목" className="sm:col-span-2"><Input required value={editor.title} onChange={e => change("title", e.target.value)} /></Field>
      <Field label="업무 내용" className="sm:col-span-2"><textarea maxLength={4000} className="min-h-40 w-full rounded-md border p-3" value={editor.description} onChange={e => change("description", e.target.value)} /></Field>
      <Field label="상태"><Select value={editor.status} onChange={e => change("status", e.target.value as Task["status"])}>{Object.entries(taskStatusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Select></Field>
      <Field label="우선순위"><Select value={editor.priority} onChange={e => change("priority", e.target.value as Task["priority"])}>{Object.entries(priorityLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Select></Field>
      <Field label="마감일"><Input type="date" value={editor.due ?? ""} onChange={e => change("due", e.target.value || null)} /></Field><Field label="담당자"><Input list="agenda-task-owners" aria-label="담당자" autoComplete="off" value={editor.owner} onChange={e => change("owner", e.target.value)} /><datalist id="agenda-task-owners">{["고나영", "김세희", "홍덕화"].map(name => <option key={name} value={name} />)}</datalist></Field>
      <Field label="관련 플랫폼"><ChannelSelect allLabel="연결 없음" value={editor.channelCode ?? ""} onChange={value => change("channelCode", (value || null) as Task["channelCode"])} /></Field>
      <Field label="관련 프로모션"><Select value={editor.promotionId ?? ""} onChange={e => change("promotionId", e.target.value || null)}><option value="">연결 없음</option>{api.data?.promotions.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}</Select></Field>
      <Field label="메모" className="sm:col-span-2"><textarea className="min-h-20 w-full rounded-md border p-3" value={editor.note} onChange={e => change("note", e.target.value)} /></Field>
      <ErrorNotice message={api.error} /><div className="sm:col-span-2"><Button type="submit"><Save className="h-4 w-4" />{api.saving ? "저장 중" : "저장"}</Button></div>
    </fieldset></form></Modal>}
    {periodOpen && <Modal title="기간 선택" onClose={() => setPeriodOpen(false)}><form onSubmit={event => { event.preventDefault(); const values = new FormData(event.currentTarget), next = { from: String(values.get("from") ?? ""), to: String(values.get("to") ?? "") }; setDraftPeriod(next); if (next.from && next.to && next.from > next.to) return; setFrom(next.from); setTo(next.to); setPeriodOpen(false); }}><div className="grid gap-4 sm:grid-cols-2"><Field label="시작일"><Input name="from" type="date" value={draftPeriod.from} onInput={e => { const value = e.currentTarget.value; setDraftPeriod(current => ({ ...current, from: value })); }} onChange={e => setDraftPeriod(current => ({ ...current, from: e.target.value }))} /></Field><Field label="종료일"><Input name="to" type="date" value={draftPeriod.to} onInput={e => { const value = e.currentTarget.value; setDraftPeriod(current => ({ ...current, to: value })); }} onChange={e => setDraftPeriod(current => ({ ...current, to: e.target.value }))} /></Field></div><ErrorNotice message={periodError} /><div className="mt-5 flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" onClick={() => { setFrom(""); setTo(""); setPeriodOpen(false); }}>전체 기간</Button><Button type="button" variant="outline" onClick={() => setPeriodOpen(false)}>취소</Button><Button type="submit" disabled={!!periodError}>적용</Button></div></form></Modal>}
    {deleting && <ConfirmDelete name={deleting.title} saving={api.saving} onCancel={() => setDeleting(null)} onConfirm={() => void api.save({ entity: "task", id: deleting.id, revision: deleting.revision, action: "delete" }).then(ok => { if (ok) setDeleting(null); })} />}
  </div>;
}
