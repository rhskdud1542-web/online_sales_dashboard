'use client';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { RefreshCw, Search, ChevronRight, ChevronLeft, ChevronDown, Check, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Table, Th, Td } from '@/components/ui/table';
import { Field, Badge, Modal, ErrorNotice } from '@/components/operations/ui';
import { LoadingState } from '@/components/loading-state';
import { formatWon } from '@/lib/utils';
import { resolveProductName } from '@/lib/sales/products';
import { reviewActionLabels, reviewReasonLabels, type ReviewAction, type ReviewCase, type ReviewState } from '@/lib/settlements/review-model';
import { groupReviewCasesByMonth, reviewCasePaymentDate } from '@/lib/settlements/review-months';

type Data={cases:ReviewCase[];products:string[]};
type Preview={before:number;after:number;delta:number;reportingDate:string|null;eventDate:string|null;previewToken:string};
const stateLabel:Record<ReviewState,string>={pending:'확인 필요',resolved:'해결 완료',deferred:'확인 보류',matched:'일치'};
const tone=(state:ReviewState)=>state==='resolved'?'green':state==='deferred'?'gray':'amber';
const time=(value:string)=>new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});

export function SettlementReviewPanel({onChanged}:{onChanged:()=>Promise<void>}){
  const [data,setData]=useState<Data|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const [state,setState]=useState('pending'),[reason,setReason]=useState(''),[search,setSearch]=useState(''),[selected,setSelected]=useState<ReviewCase|null>(null);
  const [expandedMonths,setExpandedMonths]=useState<Record<string,boolean>>({}),[monthPages,setMonthPages]=useState<Record<string,number>>({});
  const request=useRef<AbortController|null>(null);
  const load=useCallback(async()=>{
    request.current?.abort();const controller=new AbortController();request.current=controller;setLoading(true);setError('');
    try{const response=await fetch('/api/settlements/reviews',{cache:'no-store',signal:controller.signal}),body=await response.json();if(!response.ok)throw new Error(body.error);if(!controller.signal.aborted)setData(body);}
    catch(error){if(!controller.signal.aborted)setError(error instanceof Error?error.message:'대조 자료를 불러오지 못했습니다.');}
    finally{if(!controller.signal.aborted)setLoading(false);}
  },[]);
  useEffect(()=>{void load();return()=>request.current?.abort();},[load]);
  const rows=(data?.cases??[]).filter(row=>(!state||row.state===state)&&(!reason||row.reason===reason)&&(!search||[row.source.orderNo,row.source.itemOrderNo,row.source.productName,row.order?.buyerName??'',row.source.fileName].join(' ').toLowerCase().includes(search.toLowerCase())));
  const months=groupReviewCasesByMonth(rows);
  function filter(setter:(value:string)=>void,value:string){setter(value);setMonthPages({});}
  return <section aria-label="매출 대조·확인" className="min-w-0 pt-4">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">매출 대조·확인</h2><Button variant="outline" size="icon" aria-label="대조 새로고침" title="새로고침" disabled={loading} onClick={()=>void load()}><RefreshCw className="h-4 w-4"/></Button></div>
    <ErrorNotice message={error} retry={()=>void load()}/>
    <div role="tablist" aria-label="대조 처리 상태" className="mb-4 flex flex-wrap gap-x-4 border-b">{(['pending','deferred','resolved','matched',''] as const).map(value=><button type="button" role="tab" aria-selected={state===value} key={value} onClick={()=>filter(setState,value)} className={`border-b-2 py-3 text-sm ${state===value?'border-gray-800 font-semibold':'border-transparent text-gray-500'}`}>{value?stateLabel[value]:'전체'} <span className="tabular-nums">{data?.cases.filter(row=>!value||row.state===value).length??0}</span></button>)}</div>
    <div className="mb-4 grid gap-3 sm:grid-cols-[220px_1fr]"><Field label="차이 유형"><Select value={reason} onChange={e=>filter(setReason,e.target.value)}><option value="">전체 유형</option>{Object.entries(reviewReasonLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</Select></Field><Field label="주문·상품 검색"><div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-gray-400"/><Input className="pl-9" value={search} placeholder="주문번호 · 상품명 · 구매자명" onChange={e=>filter(setSearch,e.target.value)}/></div></Field></div>
    {loading&&!data?<LoadingState/>:<div className="border-t">
      {months.map(month=>{
        const expanded=!!expandedMonths[month.key],pages=Math.max(1,Math.ceil(month.rows.length/30)),current=Math.min(monthPages[month.key]??1,pages);
        return <section key={month.key} aria-label={month.label+' 대조 내역'} className="min-w-0 border-b">
          <h3><button type="button" aria-label={month.label+' 대조 목록'} aria-expanded={expanded} aria-controls={'settlement-review-month-'+month.key} onClick={()=>setExpandedMonths(value=>({...value,[month.key]:!value[month.key]}))} className="flex w-full items-center justify-between gap-3 py-4 text-left hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500">
            <span className="flex min-w-0 flex-wrap items-center gap-2"><span className="text-sm font-semibold">{month.label}</span><span className="text-xs tabular-nums text-gray-500">{month.rows.length}건</span></span><ChevronDown className={'h-4 w-4 shrink-0 transition-transform '+(expanded?'rotate-180':'')}/>
          </button></h3>
          {expanded&&<div id={'settlement-review-month-'+month.key}>
            <div className="overflow-x-auto"><Table><thead><tr><Th>상태·유형</Th><Th>상품·주문번호</Th><Th>기존 매출</Th><Th>정산 기준금액</Th><Th>확인</Th></tr></thead><tbody>
              {month.rows.slice((current-1)*30,current*30).map(row=><tr key={row.key} className="hover:bg-gray-50">
                <Td className="min-w-40"><Badge tone={tone(row.state)}>{stateLabel[row.state]}</Badge><p className="mt-1 text-xs text-gray-600">{reviewReasonLabels[row.reason]}</p></Td>
                <Td className="min-w-60 max-w-md"><p className="line-clamp-1 font-medium">{row.source.productName}</p><p className="mt-1 text-xs text-gray-500">{row.source.itemOrderNo}</p><p className="text-xs text-gray-500">{reviewCasePaymentDate(row)??'결제일 미확인'}{row.order?.buyerName?' · '+row.order.buyerName:''}</p></Td>
                <Td className="whitespace-nowrap tabular-nums">{row.order?formatWon(row.order.netSales):row.reason==='ambiguous'?'연결 확인 필요':'미등록'}</Td>
                <Td className="whitespace-nowrap tabular-nums">{formatWon(row.source.basis)}</Td>
                <Td><Button variant="ghost" size="icon" aria-label={row.source.itemOrderNo+' 대조 상세'} title="대조 상세" onClick={()=>setSelected(row)}><ChevronRight className="h-4 w-4"/></Button></Td>
              </tr>)}
            </tbody></Table></div>
            <div className="my-3 flex items-center justify-between text-sm"><span>{month.rows.length}건 · {current} / {pages}</span>{pages>1&&<div className="flex gap-1">
              <Button variant="outline" size="icon" aria-label={month.label+' 대조 이전 페이지'} title="이전 페이지" disabled={current<=1} onClick={()=>setMonthPages(value=>({...value,[month.key]:current-1}))}><ChevronLeft className="h-4 w-4"/></Button>
              <Button variant="outline" size="icon" aria-label={month.label+' 대조 다음 페이지'} title="다음 페이지" disabled={current>=pages} onClick={()=>setMonthPages(value=>({...value,[month.key]:current+1}))}><ChevronRight className="h-4 w-4"/></Button>
            </div>}</div>
          </div>}
        </section>;
      })}
      {!months.length&&<p className="py-10 text-center text-sm text-gray-500">조건에 맞는 대조 항목이 없습니다.</p>}
    </div>}
    {selected&&<ReviewEditor key={selected.fingerprint} entry={selected} products={data?.products??[]} onClose={()=>setSelected(null)} onSaved={async()=>{setSelected(null);await Promise.all([load(),onChanged()]);}}/>}
  </section>;
}

function ReviewEditor({entry,products,onClose,onSaved}:{entry:ReviewCase;products:string[];onClose:()=>void;onSaved:()=>Promise<void>}){
  const resolved=entry.state==='resolved',canonical=resolveProductName(entry.source.productName);
  const [action,setAction]=useState<ReviewAction>('hold'),[note,setNote]=useState(''),[confirmed,setConfirmed]=useState(false),[paymentDate,setPaymentDate]=useState(''),[quantity,setQuantity]=useState(''),[productName,setProductName]=useState(canonical.matched?canonical.productName:''),[optionName,setOptionName]=useState(''),[refundDate,setRefundDate]=useState(''),[refundTotal,setRefundTotal]=useState('');
  const [preview,setPreview]=useState<Preview|null>(null),[saving,setSaving]=useState(false),[error,setError]=useState('');
  async function submit(commit:boolean){
    setSaving(true);setError('');
    try{
      const input={key:entry.key,fingerprint:entry.fingerprint,action,note,confirmed,commit,previewToken:preview?.previewToken,...(action==='add_sale'?{paymentDate,quantity:Number(quantity),productName,optionName}:{}),...(action==='refund'?{refundDate,refundTotal:Number(refundTotal)}:{})};
      const response=await fetch('/api/settlements/reviews',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}),body=await response.json();if(!response.ok)throw new Error(body.error);
      if(commit)await onSaved();else setPreview(body.preview);
    }catch(error){setPreview(null);setError(error instanceof Error?error.message:'처리하지 못했습니다.');}finally{setSaving(false);}
  }
  function previewSubmit(event:FormEvent){event.preventDefault();void submit(false);}
  return <Modal title="매출 대조 상세" onClose={()=>{if(!saving)onClose();}}>
    <ErrorNotice message={error}/><div className="mb-4 flex flex-wrap items-center gap-2"><Badge tone={tone(entry.state)}>{stateLabel[entry.state]}</Badge><span className="text-sm">{reviewReasonLabels[entry.reason]}</span></div>
    <p className="break-words font-semibold">{entry.source.productName}</p><p className="mt-1 break-all text-sm text-gray-600">상품주문번호 {entry.source.itemOrderNo}</p>
    <div className="my-4 grid gap-4 border-y py-4 sm:grid-cols-2"><section><h3 className="mb-2 text-sm font-semibold">기존 매출 주문</h3><dl className="space-y-1 text-sm"><div>결제일: {reviewCasePaymentDate(entry)??'미확인'}</div><div>매출: {entry.order?formatWon(entry.order.netSales):entry.reason==='ambiguous'?'연결 확인 필요':'미등록'}</div><div>누적 취소·환불: {entry.order?formatWon(entry.order.refundTotal):'-'}</div><div>상태: {entry.order?.status??'-'}</div></dl></section><section><h3 className="mb-2 text-sm font-semibold">정산 원본</h3><dl className="space-y-1 text-sm"><div>상품금액: {formatWon(entry.source.basis)}</div><div>수수료: {formatWon(entry.source.fee)}</div><div>상태: {entry.source.status}</div><div className="break-all">{entry.source.fileName} · {entry.source.sourceRow}행</div></dl><a className="mt-2 inline-flex items-center gap-1 text-sm text-blue-700 underline" href={`/api/settlements?original=${encodeURIComponent(entry.source.uploadId)}`}><Download className="h-3 w-3"/>근거 원본</a></section></div>
    {!resolved&&<form onSubmit={previewSubmit} onChange={()=>setPreview(null)} className="space-y-4">
      <Field label="처리 방법"><Select value={action} disabled={saving} onChange={e=>{setAction(e.target.value as ReviewAction);setConfirmed(false);}}>{entry.actions.map(value=><option key={value} value={value}>{reviewActionLabels[value]}</option>)}</Select></Field>
      {action==='add_sale'&&<div className="grid gap-3 sm:grid-cols-2"><Field label="확인한 실제 결제일"><Input type="date" required value={paymentDate} onChange={e=>setPaymentDate(e.target.value)}/></Field><Field label="확인한 판매수량"><Input type="number" min="1" max="100000" step="1" required value={quantity} onChange={e=>setQuantity(e.target.value)}/></Field><Field label="연결 상품"><Select required value={productName} onChange={e=>setProductName(e.target.value)}><option value="">상품 선택</option>{products.map(name=><option key={name} value={name}>{name}</option>)}</Select></Field><Field label="확인한 규격·옵션"><Input value={optionName} onChange={e=>setOptionName(e.target.value)}/></Field></div>}
      {action==='refund'&&<div className="grid gap-3 sm:grid-cols-2"><Field label="확인한 환불일"><Input type="date" required value={refundDate} onChange={e=>setRefundDate(e.target.value)}/></Field><Field label="확인한 누적 환불금액"><Input type="number" min="1" max={entry.order?.paidAmount} step="1" required value={refundTotal} onChange={e=>setRefundTotal(e.target.value)}/></Field></div>}
      <Field label={action==='hold'?'보류 사유':'확인 근거·처리 메모'}><textarea required maxLength={1000} rows={3} value={note} onChange={e=>setNote(e.target.value)} className="w-full rounded-md border p-3 text-sm"/></Field>
      {action!=='hold'&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" required checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} className="mt-1"/><span>{action==='reship'?'추가 결제가 없는 재배송임을 확인했습니다.':'실제 결제·수량 또는 환불 근거를 확인했습니다.'}</span></label>}
      {preview&&<div role="status" className="border-y bg-gray-50 px-3 py-4"><dl className="grid grid-cols-3 gap-3 text-sm"><div><dt>변경 전</dt><dd className="mt-1 font-semibold">{formatWon(preview.before)}</dd></div><div><dt>변경 후</dt><dd className="mt-1 font-semibold">{formatWon(preview.after)}</dd></div><div><dt>매출 차이</dt><dd className="mt-1 font-semibold">{preview.delta>0?'+':''}{formatWon(preview.delta)}</dd></div></dl><p className="mt-3 text-xs text-gray-600">매출 반영일 {preview.reportingDate??'해당 없음'}{preview.eventDate?` · 처리 확인일 ${preview.eventDate}`:''}</p>{action==='refund'&&<p className="mt-1 text-xs text-gray-600">기존 결제일의 매출에 누적 환불금액을 반영합니다.</p>}{action==='reship'&&<p className="mt-1 text-xs text-gray-600">매출에서만 제외하며 환불금액은 생성하지 않습니다.</p>}</div>}
      <div className="flex flex-wrap justify-end gap-2"><Button type="submit" variant="outline" disabled={saving}>{saving?'처리 중':'변경 금액 확인'}</Button>{preview&&<Button type="button" disabled={saving} onClick={()=>void submit(true)}><Check className="h-4 w-4"/>{action==='hold'?'보류 저장':'확정 반영'}</Button>}</div>
    </form>}
    {!!entry.history.length&&<section className="mt-5 border-t pt-4"><h3 className="text-sm font-semibold">처리 이력</h3><ol className="mt-2 space-y-3">{[...entry.history].reverse().map((row,index)=><li key={`${row.savedAt}-${index}`} className="border-l-2 pl-3 text-sm"><p className="font-medium">{reviewActionLabels[row.action]} · {formatWon(row.before)} → {formatWon(row.after)}</p><p className="mt-1 whitespace-pre-wrap break-words">{row.note}</p><p className="mt-1 text-xs text-gray-500">{time(row.savedAt)}</p></li>)}</ol></section>}
  </Modal>;
}
