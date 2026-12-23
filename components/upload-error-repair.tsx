'use client';
import { useState } from 'react';
import { Pencil, Save, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { formatWon } from '@/lib/utils';

type Preview = { previewToken: string; date: string; orderNo: string | null; productName: string; quantity: number; netSales: number };
export function UploadErrorRepair({ uploadId, errorId, raw, menus, onSaved }: { uploadId: string; errorId: string; raw: Record<string, unknown>; menus: readonly string[]; onSaved: () => void }) {
  const [open, setOpen] = useState(false), [fields, setFields] = useState<Record<string, string>>({}), [productName, setProductName] = useState(''), [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [preview, setPreview] = useState<Preview | null>(null);
  async function submit(commit: boolean) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const response = await fetch(`/api/upload-errors/${encodeURIComponent(uploadId)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ errorId, fields, productName, reason, commit, previewToken: preview?.previewToken }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      if (commit) { setOpen(false); setPreview(null); onSaved(); } else setPreview(body.preview);
    } catch (err) { setPreview(null); setError(err instanceof Error ? err.message : '검증하지 못했습니다.'); }
    finally { setBusy(false); }
  }
  if (!open) return <Button variant="outline" onClick={() => setOpen(true)}><Pencil className="h-4 w-4"/>오류 수정</Button>;
  const editable = Object.keys(raw).filter(key => /상품|금액|가격|판매가|수량|주문|결제|옵션|혜택|할인|일시|일자|수수료|날짜|적립|포인트/.test(key));
  return <form className="border-y py-4" aria-label="오류 수정" onSubmit={event => { event.preventDefault(); void submit(false); }} onChange={() => setPreview(null)}>
    <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold">오류 수정</h3><Button type="button" variant="ghost" size="icon" title="수정 닫기" aria-label="수정 닫기" disabled={busy} onClick={() => setOpen(false)}><X className="h-4 w-4"/></Button></div>
    <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-sm">연결할 메뉴<Select value={productName} onChange={event => setProductName(event.target.value)}><option value="">기존 매핑·자동 분류</option>{menus.map(name => <option key={name}>{name}</option>)}</Select></label>
      {editable.map(key => <label key={key} className="min-w-0 space-y-1 text-sm"><span className="break-words">{key}</span><Input value={fields[key] ?? String(raw[key] ?? '')} onChange={event => setFields(value => ({ ...value, [key]: event.target.value }))}/></label>)}
      <label className="space-y-1 text-sm sm:col-span-2">수정 사유<Input required maxLength={1000} value={reason} onChange={event => setReason(event.target.value)}/></label>
    </fieldset>
    {error && <p role="alert" className="my-3 text-sm text-red-700">{error}</p>}
    {preview && <div className="my-3 border-y py-3 text-sm" role="status"><p>{preview.date} · {preview.orderNo}</p><p>{preview.productName} · 수량 {preview.quantity}</p><p className="mt-1 font-semibold">반영 매출 {formatWon(preview.netSales)}</p></div>}
    <div className="mt-3 flex flex-wrap gap-2"><Button type="submit" variant="outline" disabled={busy || !reason.trim()}><Check className="h-4 w-4"/>수정 내용 검증</Button>{preview && <Button type="button" disabled={busy} onClick={() => void submit(true)}><Save className="h-4 w-4"/>저장·매출 반영</Button>}</div>
  </form>;
}
