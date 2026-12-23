'use client';
import { Plus, Trash2 } from 'lucide-react';
import { Field } from './ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import type { ReportWork } from '@/lib/operations/report-model';

export function ReportWorkEditor({title,rows,owner,planned,onChange}:{title:string;rows:ReportWork[];owner:string;planned?:boolean;onChange:(rows:ReportWork[])=>void}){
  const limit=planned?10:20;
  function update(id:string,changes:Partial<ReportWork>){onChange(rows.map(row=>row.id===id?{...row,...changes}:row));}
  return <section aria-label={`${title} 직접 입력`} className="min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3"><h2 className="text-sm font-semibold">{title}</h2><Button type="button" variant="outline" size="sm" aria-label={`${title} 추가`} disabled={rows.length>=limit} onClick={()=>onChange([...rows,{id:crypto.randomUUID(),title:'',description:'',owner,status:planned?'todo':'doing',due:null}])}><Plus className="h-4 w-4"/>업무 추가</Button></div>
    {rows.map((row,index)=>{const label=`${title} ${index+1}`;return <div key={row.id} className="grid gap-3 border-b py-4 sm:grid-cols-2">
      <div className="flex items-start gap-2 sm:col-span-2"><Field label="업무 제목" className="min-w-0 flex-1"><Input aria-label={`${label} 제목`} maxLength={200} value={row.title} onChange={event=>update(row.id,{title:event.target.value})}/></Field><Button type="button" variant="ghost" size="icon" className="mt-5 shrink-0" title="입력 업무 삭제" aria-label={`${label} 삭제`} onClick={()=>onChange(rows.filter(item=>item.id!==row.id))}><Trash2 className="h-4 w-4"/></Button></div>
      <Field label="담당자"><Input aria-label={`${label} 담당자`} list="report-owners" maxLength={60} value={row.owner} onChange={event=>update(row.id,{owner:event.target.value})}/></Field>
      <Field label="상태"><Select aria-label={`${label} 상태`} value={row.status} onChange={event=>update(row.id,{status:event.target.value as ReportWork['status']})}><option value="todo">예정</option><option value="doing">진행 중</option><option value="done">완료</option></Select></Field>
      <Field label="업무 내용" className="sm:col-span-2"><textarea aria-label={`${label} 내용`} maxLength={1000} className="min-h-20 w-full rounded-md border bg-white p-3 text-sm" value={row.description} onChange={event=>update(row.id,{description:event.target.value})}/></Field>
      {planned&&<Field label="예정 마감일" className="sm:col-span-2"><Input aria-label={`${label} 마감일`} type="date" value={row.due??''} onChange={event=>update(row.id,{due:event.target.value||null})}/></Field>}
    </div>;})}
    {!rows.length&&<p className="py-4 text-sm text-gray-500">입력된 업무 없음</p>}
  </section>;
}
