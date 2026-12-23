"use client";
import { useEffect, useRef, useState } from "react";
import { addDays, format, startOfWeek } from "date-fns";
import { Printer, Plus, RefreshCcw, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ChannelSelect, ConfirmDelete, ErrorNotice, Field, PageHeader } from "@/components/operations/ui";
import { WeeklyReportDocument } from "@/components/operations/weekly-report-document";
import { ReportWorkEditor } from "@/components/operations/report-work-editor";
import { channelCodes, type ChannelCode } from "@/lib/types";
import { channelLabels } from "@/lib/sales/columns";
import { todayKst } from "@/lib/operations/model";
import { reportInput, type ReportInput, type ReportPreview, type WeeklyReport } from "@/lib/operations/report-model";
import "./report.css";

const shift=(date:string,days:number)=>format(addDays(new Date(`${date}T00:00:00`),days),'yyyy-MM-dd');
function fresh():ReportInput{
  const from=format(startOfWeek(addDays(new Date(`${todayKst()}T00:00:00`),-7),{weekStartsOn:1}),'yyyy-MM-dd');
  return {from,to:shift(from,6),owner:'',channel:null,advertising:channelCodes.map(channel=>({channel,spend:null,sales:null})),completedIds:[],plannedIds:[],promotionIds:[],highlights:'',decisions:'',manualCompleted:[],manualPlanned:[]};
}
const scope=(input:ReportInput)=>JSON.stringify([input.from,input.to,input.owner,input.channel]);
type SavedInfo={id:string;revision:number;from:string;to:string;owner:string;channel:ChannelCode|null;updatedAt:string};
type Meta=Pick<WeeklyReport,'id'|'revision'>;
export default function WeeklyReportsPage(){
  const [input,setInput]=useState<ReportInput>(fresh),[preview,setPreview]=useState<ReportPreview|null>(null),[meta,setMeta]=useState<Meta|null>(null);
  const [reports,setReports]=useState<SavedInfo[]>([]),[selected,setSelected]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[dirty,setDirty]=useState(false),[deleting,setDeleting]=useState(false),[refreshed,setRefreshed]=useState(true);
  const requestNumber=useRef(0);
  const sourceRequest=useRef<AbortController|null>(null);
  const ready=!!preview&&scope(input)===scope(preview.input);
  async function listReports(signal?:AbortSignal){
    const response=await fetch('/api/weekly-reports?list=1',{cache:'no-store',signal}),body=await response.json();
    if(!response.ok)throw new Error(body.error||'보고서 목록을 불러오지 못했습니다.');setReports(body.reports);
  }
  async function loadSources(draft:ReportInput){
    if(!draft.from||!draft.to)return;
    sourceRequest.current?.abort();const controller=new AbortController();sourceRequest.current=controller;
    const request=++requestNumber.current;setBusy(true);setError('');setMessage('');
    try{
      const params=new URLSearchParams({from:draft.from,to:draft.to,owner:draft.owner,channel:draft.channel??''});
      const response=await fetch(`/api/weekly-reports?${params}`,{cache:'no-store',signal:controller.signal}),body=await response.json();
      if(!response.ok)throw new Error(body.error||'자료를 불러오지 못했습니다.');if(request!==requestNumber.current)return;
      const next=body as ReportPreview;
      if(Array.isArray(body.reports))setReports(body.reports);
      const completedIds=preview&&scope(draft)===scope(preview.input)?draft.completedIds.filter(id=>next.candidates.completed.some(row=>row.id===id)):next.input.completedIds;
      setInput({...draft,owner:next.input.owner,completedIds,plannedIds:draft.plannedIds.filter(id=>next.candidates.planned.some(row=>row.id===id)),promotionIds:draft.promotionIds.filter(id=>next.candidates.promotions.some(row=>row.id===id))});
      setPreview(next);setRefreshed(true);setDirty(true);setMessage('실적·업무 자료를 불러왔습니다.');
    }catch(cause){if(request===requestNumber.current&&!controller.signal.aborted){setError(cause instanceof Error?cause.message:'조회 실패');if(!reports.length)void listReports(controller.signal).catch(()=>undefined);}}
    finally{if(request===requestNumber.current)setBusy(false);}
  }
  useEffect(()=>{void loadSources(fresh());return()=>{requestNumber.current++;sourceRequest.current?.abort();};},[]);
  function change<K extends keyof ReportInput>(key:K,value:ReportInput[K]){setInput(current=>({...current,[key]:value}));setDirty(true);setMessage('');}
  async function openSaved(id:string){
    if(!id)return;if(dirty&&!window.confirm('저장하지 않은 변경 내용을 버리고 보고서를 열까요?'))return;
    sourceRequest.current?.abort();const controller=new AbortController();sourceRequest.current=controller;
    const request=++requestNumber.current;setBusy(true);setError('');
    try{
      const response=await fetch(`/api/weekly-reports?id=${encodeURIComponent(id)}`,{cache:'no-store',signal:controller.signal}),body=await response.json();
      if(!response.ok)throw new Error(body.error||'보고서를 불러오지 못했습니다.');if(request!==requestNumber.current)return;
      const report=body.report as WeeklyReport,normalized=reportInput.parse(report.input);setInput(normalized);setPreview({input:normalized,source:report.source,candidates:body.candidates});setMeta({id:report.id,revision:report.revision});setSelected(id);setDirty(false);setRefreshed(false);setMessage('저장 당시 자료를 열었습니다.');
    }catch(cause){if(request===requestNumber.current&&!controller.signal.aborted)setError(cause instanceof Error?cause.message:'조회 실패');}finally{if(request===requestNumber.current)setBusy(false);}
  }
  async function save(){
    if(!ready||busy)return;setBusy(true);setError('');
    try{
      const response=await fetch('/api/weekly-reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...meta,input,refreshSources:refreshed})}),body=await response.json();
      if(!response.ok)throw new Error(body.error||'보고서를 저장하지 못했습니다.');
      const report=body.report as WeeklyReport;setMeta({id:report.id,revision:report.revision});setSelected(report.id);setInput(report.input);setPreview({input:report.input,source:report.source,candidates:{completed:report.source.currentWorkCandidates??report.source.completed,planned:report.source.planned,promotions:report.source.promotions}});setDirty(false);setRefreshed(false);setMessage('저장했습니다.');
      try{await listReports();}catch{setMessage('저장 완료 · 목록 새로고침에 실패했습니다.');}
    }catch(cause){setError(cause instanceof Error?cause.message:'저장 실패');}finally{setBusy(false);}
  }
  async function remove(){
    if(!meta)return;setBusy(true);setError('');
    try{
      const response=await fetch('/api/weekly-reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...meta,action:'delete'})}),body=await response.json();
      if(!response.ok)throw new Error(body.error||'보고서를 삭제하지 못했습니다.');setMeta(null);setSelected('');setDirty(true);setDeleting(false);setMessage('보고서를 삭제했습니다. 원본 업무·매출은 유지됩니다.');await listReports();
    }catch(cause){setError(cause instanceof Error?cause.message:'삭제 실패');}finally{setBusy(false);}
  }
  function toggle(key:'completedIds'|'plannedIds'|'promotionIds',id:string){
    const values=input[key],limit=key==='promotionIds'?3:key==='plannedIds'?5:Infinity;
    if(!values.includes(id)&&values.length>=limit){setError(`최대 ${limit}개까지 선택할 수 있습니다.`);return;}
    setError('');change(key,values.includes(id)?values.filter(value=>value!==id):[...values,id]);
  }
  function newReport(){if(dirty&&!window.confirm('저장하지 않은 변경 내용을 버리고 새로 작성할까요?'))return;const next=fresh();setMeta(null);setSelected('');setInput(next);setPreview(null);void loadSources(next);}
  const source=preview?{...preview.source,completed:preview.candidates.completed.filter(row=>input.completedIds.includes(row.id)),planned:preview.candidates.planned.filter(row=>input.plannedIds.includes(row.id)),promotions:preview.candidates.promotions.filter(row=>input.promotionIds.includes(row.id))}:null;
  return <div className="report-page p-4 lg:p-8">
    <div className="report-controls">
      <div className="flex flex-wrap items-start justify-between gap-3"><PageHeader title="주간보고서"/><div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={newReport}><Plus className="h-4 w-4"/>새 보고서</Button><Button disabled={busy||!ready} onClick={()=>void save()}><Save className="h-4 w-4"/>{busy?'처리 중':'저장'}</Button><Button variant="outline" disabled={busy||!ready||dirty||!meta} onClick={()=>window.print()}><Printer className="h-4 w-4"/>인쇄·PDF</Button>{meta&&<Button variant="ghost" size="icon" title="보고서 삭제" aria-label="보고서 삭제" disabled={busy} onClick={()=>setDeleting(true)}><Trash2 className="h-4 w-4"/></Button>}</div></div>
      <ErrorNotice message={error}/><p role="status" className="mb-3 min-h-5 text-xs text-gray-500">{busy&&!ready?'매출·수익 자료를 불러오는 중입니다.':message|| (dirty?'저장 전 변경 내용 있음':'')}</p>
      <fieldset disabled={busy} className="space-y-4">
        <div className="grid gap-3 border-y py-4 sm:grid-cols-2 xl:grid-cols-5"><Field label="보고 시작일"><Input type="date" value={input.from} onChange={event=>{const from=event.target.value;setInput(current=>({...current,from,to:from?shift(from,6):''}));setDirty(true);}}/></Field><Field label="보고 종료일"><Input type="date" readOnly value={input.to}/></Field><Field label="업무 담당자"><Input list="report-owners" value={input.owner} onChange={event=>change('owner',event.target.value)}/><datalist id="report-owners">{['고나영','김세희','홍덕화'].map(name=><option key={name} value={name}/>)}</datalist></Field><Field label="매출·광고 범위"><ChannelSelect value={input.channel??''} onChange={value=>change('channel',value as ChannelCode||null)}/></Field><div className="flex items-end"><Button type="button" variant="outline" className="w-full" onClick={()=>void loadSources(input)}><RefreshCcw className="h-4 w-4"/>자료 새로 불러오기</Button></div></div>
        <Field label="저장된 보고서"><Select aria-label="저장된 보고서" value={selected} onChange={event=>void openSaved(event.target.value)}><option value="">보고서 선택</option>{reports.map(row=><option key={row.id} value={row.id}>{row.from} ~ {row.to} · {row.owner||'전체 담당자'} · {row.channel?channelLabels[row.channel]:'전체 플랫폼'}</option>)}</Select></Field>
        {!ready&&<p className="text-sm text-amber-800">기간·담당자·범위에 맞는 자료를 불러와 주세요.</p>}
        {ready&&preview&&<div className="grid gap-5 border-y py-4 xl:grid-cols-2">
          <div className="grid gap-5 md:grid-cols-2 xl:col-span-2"><ReportWorkEditor title="금주 주요 업무" rows={input.manualCompleted??[]} owner={input.owner} onChange={rows=>change('manualCompleted',rows)}/><ReportWorkEditor title="차주 업무 계획" rows={input.manualPlanned??[]} owner={input.owner} planned onChange={rows=>change('manualPlanned',rows)}/></div>
          <div className="space-y-3"><details className="border-b pb-3"><summary className="cursor-pointer text-sm font-semibold">광고 성과 · 수기 입력</summary><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[370px] text-sm"><thead><tr><th className="p-2 text-left">플랫폼</th><th className="p-2 text-left">광고비</th><th className="p-2 text-left">광고 전환매출</th></tr></thead><tbody>{input.advertising.filter(ad=>!input.channel||ad.channel===input.channel).map(ad=><tr key={ad.channel}><td className="px-2">{channelLabels[ad.channel]}</td>{(['spend','sales'] as const).map(key=><td className="p-1" key={key}><Input aria-label={`${channelLabels[ad.channel]} ${key==='spend'?'광고비':'광고 전환매출'}`} type="number" min="0" max="1000000000000" step="any" value={ad[key]??''} onChange={event=>{const value=event.target.value===''?null:Number(event.target.value);change('advertising',input.advertising.map(row=>row.channel===ad.channel?{...row,[key]:value}:row));}}/></td>)}</tr>)}</tbody></table></div></details>
            <details className="border-b pb-3"><summary className="cursor-pointer text-sm font-semibold">기존 기록 · 금주 주요 업무 · {input.completedIds.length}/{preview.candidates.completed.length}건</summary><div className="mt-3 max-h-60 space-y-2 overflow-y-auto text-sm">{preview.candidates.completed.map(row=><label key={row.id} className="flex cursor-pointer items-start gap-2"><input type="checkbox" aria-label={`금주 주요 업무: ${row.owner||'담당자 미정'} · ${row.title}`} className="mt-1 h-4 w-4 shrink-0" checked={input.completedIds.includes(row.id)} onChange={()=>toggle('completedIds',row.id)}/><span className="min-w-0 break-words"><span className="font-medium">{row.owner||'담당자 미정'}</span> · {row.title}<span className="block text-xs text-gray-500">{row.status==='doing'?'진행 중':row.status==='done'?'완료':'예정'}</span>{row.description&&<span className="block whitespace-pre-wrap text-xs text-gray-500">{row.description}</span>}</span></label>)}{!preview.candidates.completed.length&&<p className="text-xs text-gray-500">해당 자료가 없습니다.</p>}</div></details>
            {([{key:'plannedIds',title:'차주 업무 계획',rows:preview.candidates.planned,limit:5},{key:'promotionIds',title:'주요 행사',rows:preview.candidates.promotions,limit:3}] as const).map(group=><details className="border-b pb-3" key={group.key}><summary className="cursor-pointer text-sm font-semibold">{group.title} · {input[group.key].length}/{group.limit}</summary><div className="mt-3 max-h-60 space-y-2 overflow-y-auto">{group.rows.map(row=><label key={row.id} className="flex cursor-pointer items-start gap-2 text-sm"><input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={input[group.key].includes(row.id)} onChange={()=>toggle(group.key,row.id)}/><span className="min-w-0 break-words">{row.title}<span className="block text-xs text-gray-500">{'owner' in row?`${row.owner||'담당자 미정'} · ${row.due??'기한 미정'}`:`${row.start} ~ ${row.end} · ${row.status}`}</span></span></label>)}{!group.rows.length&&<p className="text-xs text-gray-500">해당 자료가 없습니다.</p>}</div></details>)}
          </div>
          <div className="grid gap-3"><Field label={`주요 이슈 및 변동 사항 (${input.highlights.length}/250)`}><textarea maxLength={250} className="min-h-24 w-full rounded-md border bg-white p-3 text-sm" value={input.highlights} onChange={event=>change('highlights',event.target.value)}/></Field><Field label={`주요 협의 사항 (${input.decisions.length}/250)`}><textarea maxLength={250} className="min-h-24 w-full rounded-md border bg-white p-3 text-sm" value={input.decisions} onChange={event=>change('decisions',event.target.value)}/></Field></div>
        </div>}
      </fieldset>
    </div>
    {ready&&source&&<div className="report-preview-scroll"><WeeklyReportDocument input={input} source={source}/></div>}
    {deleting&&<ConfirmDelete name={`${input.from} ~ ${input.to} 주간보고서`} saving={busy} onCancel={()=>setDeleting(false)} onConfirm={()=>void remove()}/>}
  </div>;
}
