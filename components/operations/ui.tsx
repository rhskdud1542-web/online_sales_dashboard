"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Plus, RefreshCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { channelCodes } from "@/lib/types";
import { channelLabels } from "@/lib/sales/columns";
import type { Operations, ProductChoice } from "@/lib/operations/model";

export type OperationsView = Omit<Operations, "audit"> & { products: ProductChoice[] };
export function useOperations() {
  const [data, setData] = useState<OperationsView | null>(null), [error, setError] = useState(""), [loading, setLoading] = useState(true), [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/operations", { cache: "no-store" }); const body = await response.json();
      if (!response.ok) throw new Error(body.error || "자료를 불러오지 못했습니다."); setData(body);
    } catch (error) { setError(error instanceof Error ? error.message : "연결에 실패했습니다."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function save(input: unknown) {
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/operations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error || "저장에 실패했습니다.");
      await load(); return true;
    } catch (error) { setError(error instanceof Error ? error.message : "저장에 실패했습니다."); return false; }
    finally { setSaving(false); }
  }
  return { data, error, loading, saving, load, save, setError };
}
export function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return <label className={`block min-w-0 space-y-1 text-sm ${className}`}><span className="font-medium">{label}</span>{children}</label>;
}
export function ChannelSelect({ value, onChange, allLabel = "전체 플랫폼", required = false }: { value: string; onChange: (value: string) => void; allLabel?: string; required?: boolean }) {
  return <Select required={required} value={value} onChange={e => onChange(e.target.value)}><option value="">{allLabel}</option>{channelCodes.map(code => <option key={code} value={code}>{channelLabels[code]}</option>)}</Select>;
}
export function ProductSelect({ value, onChange, products, allLabel = "전체 상품·규격" }: { value: string; onChange: (value: string) => void; products: ProductChoice[]; allLabel?: string }) {
  return <Select value={value} onChange={e => onChange(e.target.value)}><option value="">{allLabel}</option>{products.map(row => <option key={row.key} value={row.key}>{row.name}{row.spec ? ` · ${row.spec}` : ""}</option>)}</Select>;
}
export function Badge({ children, tone = "gray" }: { children: ReactNode; tone?: "gray" | "green" | "red" | "amber" | "blue" }) {
  const colors = { gray: "bg-gray-100 text-gray-700", green: "bg-emerald-50 text-emerald-700", red: "bg-red-50 text-red-700", amber: "bg-amber-50 text-amber-800", blue: "bg-blue-50 text-blue-700" };
  return <span className={`inline-block rounded px-2 py-1 text-xs font-medium ${colors[tone]}`}>{children}</span>;
}
export function PageHeader({ title, onNew }: { title: string; onNew?: () => void }) {
  return <header className="mb-6 flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">{title}</h1>{onNew && <Button onClick={onNew}><Plus className="h-4 w-4" />등록</Button>}</header>;
}
export function ErrorNotice({ message, retry }: { message: string; retry?: () => void }) {
  return message ? <div role="alert" className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{message}{retry && <Button variant="ghost" onClick={retry}><RefreshCcw className="h-4 w-4" />다시 조회</Button>}</div> : null;
}
export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  return <dialog ref={ref} aria-label={title} onCancel={event => { event.preventDefault(); onClose(); }} style={{ width: "min(900px, calc(100% - 32px))" }} className="m-auto max-h-[90dvh] max-w-none overflow-y-auto rounded-lg border p-0 shadow-xl backdrop:bg-black/30">
    <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-white px-5 py-3"><h2 className="font-semibold">{title}</h2><Button type="button" variant="ghost" size="icon" title="닫기" aria-label="닫기" onClick={onClose}><X className="h-4 w-4" /></Button></div><div className="p-5">{children}</div>
  </dialog>;
}
export function ConfirmDelete({ name, onCancel, onConfirm, saving }: { name: string; onCancel: () => void; onConfirm: () => void; saving: boolean }) {
  return <Modal title="삭제 확인" onClose={onCancel}><p className="mb-6 break-words">{name} 항목을 삭제할까요?</p><div className="flex justify-end gap-2"><Button variant="outline" disabled={saving} onClick={onCancel}>취소</Button><Button variant="destructive" disabled={saving} onClick={onConfirm}>삭제</Button></div></Modal>;
}
