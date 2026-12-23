'use client';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { FileUp, RefreshCw, Trash2, Download, Search, ChevronLeft, ChevronRight, ChevronDown, SlidersHorizontal, RotateCcw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Table, Th, Td } from '@/components/ui/table';
import { Field, Badge, Modal, ErrorNotice } from '@/components/operations/ui';
import { LoadingState } from '@/components/loading-state';
import { formatWon as formatCurrency } from '@/lib/utils';
import { settlementFee, settlementNet, settlementBasisByKind, summarizeSettlements, isCancelledSettlement, type CurrentSettlement, type SettlementUpload } from '@/lib/settlements/model';
import type { SettlementLink } from '@/lib/settlements/linking';
import { currentSettlementMonth, settlementMonthRange, shiftSettlementMonth } from '@/lib/settlements/month';
import { groupDailySettlements } from '@/lib/settlements/daily';
import { enumerateDates } from '@/lib/sales/date-range';
import { coveredByPaymentPeriod, matchesSettlementPeriod, settlementRowDate } from '@/lib/settlements/date-filter';
import { SettlementReviewPanel } from '@/components/settlement-review-panel';
type Detail = CurrentSettlement & {link:SettlementLink};
type Upload = Omit<SettlementUpload,'rows'> & {registeredRows:number};
type Data = {revision:number;rows:Detail[];uploads:Upload[]};
type Preview = {revision:number;failed:{fileName:string;error:string}[];previews:{fileName:string;totalRows:number;validRows:number;duplicateRows:number;errors:{row:number;message:string}[];fileDuplicate:boolean;linked:number;summary:ReturnType<typeof summarizeSettlements>}[]};
const timestamp=(value:string)=>new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
const formatWon=(value:number)=>formatCurrency(value===0?0:value);
const linkLabels={linked:'연결 완료',unmatched:'연결 필요',ambiguous:'복수 주문 확인',cancelled:'매출 취소 상태'};
const dateLabels:Record<string,string>={basisDate:'정산기준일',expectedDate:'정산예정일',completedDate:'정산완료일',orderDate:'결제일'};
export default function SettlementsPage(){
  const [data,setData]=useState<Data|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [tab,setTab]=useState('details'),[files,setFiles]=useState<File[]>([]),[preview,setPreview]=useState<Preview|null>(null),[mode,setMode]=useState('update'),[drag,setDrag]=useState(false);
  const [from,setFrom]=useState(''),[to,setTo]=useState(''),[dateBasis,setDateBasis]=useState('orderDate'),[includeUnknown,setIncludeUnknown]=useState(false),[status,setStatus]=useState(''),[kind,setKind]=useState(''),[link,setLink]=useState(''),[search,setSearch]=useState(''),[page,setPage]=useState(1);
  const [paymentFrom,setPaymentFrom]=useState(''),[paymentTo,setPaymentTo]=useState('');
  const [detail,setDetail]=useState<Detail|null>(null),[deleting,setDeleting]=useState<Upload|null>(null),fileInput=useRef<HTMLInputElement>(null);
  const [uploadOpen,setUploadOpen]=useState(false),[advancedOpen,setAdvancedOpen]=useState(false);
  const [listOpen,setListOpen]=useState(false);
  const [dailyOpen,setDailyOpen]=useState(false);
  const [expandedDay,setExpandedDay]=useState<string|null>(null),[dayPage,setDayPage]=useState(1),[dayItemPage,setDayItemPage]=useState(1);
  const [downloading,setDownloading]=useState<string|null>(null);
  const [periodMode,setPeriodMode]=useState('month'),[month,setMonth]=useState(currentSettlementMonth);
  const monthRange=useMemo(()=>settlementMonthRange(month),[month]);
  const periodFrom=periodMode==='month'?monthRange?.from??'':periodMode==='custom'?from:'';
  const periodTo=periodMode==='month'?monthRange?.to??'':periodMode==='custom'?to:'';
  function moveMonth(offset:number){const next=shiftSettlementMonth(month,offset);if(next){setMonth(next);setPeriodMode('month');setPage(1);}}
  function selectPeriod(mode:string){
    if(mode==='custom'){
      const range=periodMode==='month'?monthRange:from&&to?{from,to}:monthRange;
      if(range){setFrom(range.from);setTo(range.to);}
    }
    setPeriodMode(mode);setPage(1);
  }
  function productName(row:Detail){
    return <button type="button" aria-label={`${row.itemOrderNo} 정산 상세`} title={row.productName||'배송비'} onClick={event=>{event.stopPropagation();setDetail(row);}} className="block w-full text-left outline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"><span className="line-clamp-1 break-words">{row.productName||'배송비'}</span>{row.kind==='배송비'&&<span className="mt-1 block text-xs text-gray-500">배송비</span>}</button>;
  }
  function productTable(items:Detail[]){
    return <div className="overflow-x-auto border-y"><Table><thead><tr><Th>상품명</Th><Th>기준금액</Th><Th>총수수료</Th><Th>차감 후 금액</Th><Th>상태</Th></tr></thead><tbody>{items.map(row=><tr key={row.key} onClick={()=>setDetail(row)} className={`cursor-pointer hover:bg-gray-50 ${isCancelledSettlement(row)?'text-gray-500':''}`}><Td className="min-w-52 max-w-lg">{productName(row)}</Td><Td className="whitespace-nowrap tabular-nums">{formatWon(row.basis)}</Td><Td className="whitespace-nowrap tabular-nums">{formatWon(settlementFee(row))}</Td><Td className="whitespace-nowrap font-semibold tabular-nums">{formatWon(settlementNet(row))}</Td><Td className="whitespace-nowrap"><Badge tone={isCancelledSettlement(row)?'amber':row.completedDate?'green':'gray'}>{isCancelledSettlement(row)?row.status:row.completedDate?'완료일 확인':'일반정산'}</Badge></Td></tr>)}{!items.length&&<tr><Td colSpan={5} className="py-10 text-center text-gray-500">{data?.rows.length?'조건에 맞는 정산 내역이 없습니다.':'등록된 정산 파일이 없습니다.'}</Td></tr>}</tbody></Table></div>;
  }
  async function load(){setLoading(true);setError('');try{const response=await fetch('/api/settlements',{cache:'no-store'}),body=await response.json();if(!response.ok)throw new Error(body.error);setData(body);}catch(error){setError(error instanceof Error?error.message:'정산 조회에 실패했습니다.');}finally{setLoading(false);}}
  useEffect(()=>{void load();},[]);
  useEffect(()=>{setPage(1);setDayPage(1);setDayItemPage(1);setExpandedDay(null);},[from,to,dateBasis,includeUnknown,status,kind,link,search,periodMode,month]);
  function choose(selected:File[]){setFiles(selected);setPreview(null);setNotice('');setError('');}
  async function upload(action:'preview'|'commit'){
    setBusy(true);setError('');setNotice('');
    try{
      const form=new FormData();for(const file of files)form.append('files',file);form.set('action',action);form.set('mode',mode);form.set('revision',String(preview?.revision??data?.revision??0));
      form.set('paymentFrom',paymentFrom);form.set('paymentTo',paymentTo);
      const response=await fetch('/api/settlements',{method:'POST',body:form}),body=await response.json();if(!response.ok)throw new Error(body.error);
      if(action==='preview')setPreview(body);
      else{setNotice(body.results.map((row:{fileName:string;added:number;updated:number;duplicates:number;errors:number;fileDuplicate:boolean})=>`${row.fileName}: ${row.fileDuplicate?'동일 파일 제외':`신규 ${row.added}행 · 갱신 ${row.updated}행 · 중복 제외 ${row.duplicates}행 · 오류 ${row.errors}행`}`).concat(body.failed.map((row:{fileName:string;error:string})=>`${row.fileName}: ${row.error}`)).join('\n'));setPreview(null);setFiles([]);if(fileInput.current)fileInput.current.value='';setUploadOpen(false);await load();}
    }catch(error){setError(error instanceof Error?error.message:'파일을 처리하지 못했습니다.');}finally{setBusy(false);}
  }
  async function remove(){if(!deleting||!data)return;setBusy(true);setError('');try{const response=await fetch('/api/settlements',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'delete',id:deleting.id,revision:data.revision})}),body=await response.json();if(!response.ok)throw new Error(body.error);setDeleting(null);setPreview(null);setNotice('업로드를 삭제했습니다. 이전 정산 값이 있으면 복원됩니다.');await load();}catch(error){setError(error instanceof Error?error.message:'삭제하지 못했습니다.');}finally{setBusy(false);}}
  async function downloadOriginal(upload:Upload){
    setDownloading(upload.id);setError('');
    try{
      const response=await fetch(`/api/settlements?original=${encodeURIComponent(upload.id)}`,{cache:'no-store'});
      if(!response.ok){const body=await response.json().catch(()=>null);throw new Error(body?.error||'원본 파일을 내려받지 못했습니다.');}
      const url=URL.createObjectURL(await response.blob());
      try{const anchor=document.createElement('a');anchor.href=url;anchor.download=upload.fileName;document.body.append(anchor);anchor.click();anchor.remove();}
      finally{window.setTimeout(()=>URL.revokeObjectURL(url),1000);}
    }catch(error){setError(error instanceof Error?error.message:'원본 파일을 내려받지 못했습니다.');}
    finally{setDownloading(null);}
  }
  const invalidRange=periodMode==='month'?!monthRange:periodMode==='custom'&&(!from||!to||from>to);
  const scopedRows=useMemo(()=>data?.rows.filter(row=>(!status||row.status===status)&&(!kind||row.kind===kind)&&(!link||row.link.state===link)&&(!search||[row.productName,row.orderNo,row.itemOrderNo,row.fileName].join(' ').toLowerCase().includes(search.toLowerCase())))??[],[data,status,kind,link,search]);
  const rows=useMemo(()=>scopedRows.filter(row=>{
    if(invalidRange)return false;
    const date=settlementRowDate(row,dateBasis);
    if(periodMode==='unknown'&&date)return false;
    if(!matchesSettlementPeriod(row,dateBasis,periodFrom,periodTo,periodMode==='custom'&&includeUnknown))return false;
    return true;
  }),[scopedRows,invalidRange,periodFrom,periodTo,periodMode,dateBasis,includeUnknown]);
  const summary=summarizeSettlements(rows),pages=Math.max(1,Math.ceil(rows.length/50)),currentPage=Math.min(page,pages),visible=rows.slice((currentPage-1)*50,currentPage*50);
  const basisByKind=settlementBasisByKind(rows);
  const daily=useMemo(()=>groupDailySettlements(rows,row=>settlementRowDate(row,dateBasis),periodMode==='month'&&monthRange?enumerateDates(monthRange):[]),[rows,dateBasis,periodMode,monthRange]);
  const dayPages=Math.max(1,Math.ceil(daily.length/31)),currentDayPage=Math.min(dayPage,dayPages),visibleDays=daily.slice((currentDayPage-1)*31,currentDayPage*31);
  const dated=rows.map(row=>settlementRowDate(row,dateBasis)).filter((value):value is string=>!!value).sort();
  const dateRange=dated.length?dated[0]===dated[dated.length-1]?dated[0]:`${dated[0]} ~ ${dated[dated.length-1]}`:'날짜 미기재';
  const latestUpload=data?.uploads.filter(upload=>!upload.deletedAt).map(upload=>upload.uploadedAt).sort().at(-1);
  const unknownRows=scopedRows.filter(row=>!settlementRowDate(row,dateBasis)&&!coveredByPaymentPeriod(row,dateBasis,periodFrom,periodTo)).length;
  const periodOnlyRows=rows.filter(row=>coveredByPaymentPeriod(row,dateBasis,periodFrom,periodTo)).length;
  const excludesUnknown=!invalidRange&&(periodMode==='month'||periodMode==='custom'&&!includeUnknown);
  function reset(){setPeriodMode('month');setMonth(currentSettlementMonth());setFrom('');setTo('');setDateBasis('orderDate');setIncludeUnknown(false);setStatus('');setKind('');setLink('');setSearch('');}
  const tabButton=(id:string,label:string)=><button type="button" role="tab" aria-selected={tab===id} onClick={()=>setTab(id)} className={`border-b-2 px-4 py-3 text-sm ${tab===id?'border-gray-800 font-semibold':'border-transparent text-gray-500'}`}>{label}</button>;
  return <div className="mx-auto max-w-screen-2xl p-4 lg:p-8">
    <header className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">정산관리</h1><p className="mt-1 text-xs text-gray-500">네이버 스마트스토어</p></div><div className="flex gap-2"><Button variant="outline" size="icon" title="새로고침" aria-label="새로고침" disabled={loading||busy} onClick={()=>void load()}><RefreshCw className="h-4 w-4"/></Button><Button onClick={()=>setUploadOpen(true)}><FileUp className="h-4 w-4"/>파일 업로드</Button></div></header>
    <ErrorNotice message={error} retry={()=>void load()}/>{notice&&<p role="status" className="mb-4 whitespace-pre-line border-l-4 border-emerald-500 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {uploadOpen&&<Modal title="네이버 정산 파일 업로드" onClose={()=>{if(!busy)setUploadOpen(false);}}><ErrorNotice message={error}/><section className="py-2" aria-label="정산 파일 업로드">
      <div className="mb-3 flex flex-wrap items-end gap-4"><Field label="플랫폼"><Select value="naver" disabled><option value="naver">네이버 스마트스토어</option></Select></Field><Field label="기존 정산 처리"><Select value={mode} disabled={busy} onChange={e=>setMode(e.target.value)}><option value="update">변경된 금액·상태 갱신</option><option value="skip">기존 상품주문 건너뛰기</option></Select></Field></div>
      <div className="mb-3 grid gap-3 sm:grid-cols-2"><Field label="파일 결제기간 시작"><Input type="date" aria-label="파일 결제기간 시작" value={paymentFrom} disabled={busy} onChange={e=>{setPaymentFrom(e.target.value);setPreview(null);}}/></Field><Field label="파일 결제기간 종료"><Input type="date" aria-label="파일 결제기간 종료" value={paymentTo} disabled={busy} onChange={e=>{setPaymentTo(e.target.value);setPreview(null);}}/></Field></div>
      <div onDragOver={event=>{event.preventDefault();setDrag(true);}} onDragLeave={()=>setDrag(false)} onDrop={event=>{event.preventDefault();setDrag(false);if(!busy)choose(Array.from(event.dataTransfer.files));}} className={`flex min-h-24 flex-wrap items-center justify-between gap-3 border border-dashed p-4 ${drag?'border-blue-500 bg-blue-50':'border-gray-300 bg-white'}`}>
        <div className="min-w-0"><p className="text-sm font-medium">{files.length?`${files.length}개 파일 선택됨`:'네이버 결제정산 파일'}</p><p className="mt-1 break-all text-xs text-gray-500">{files.map(file=>file.name).join(' · ')||'xlsx · xls · csv'}</p></div>
        <div className="flex flex-wrap gap-2"><input ref={fileInput} type="file" multiple accept=".xlsx,.xls,.csv" aria-label="정산 파일 선택" className="sr-only" disabled={busy} onChange={e=>choose(Array.from(e.target.files??[]))}/><Button variant="outline" disabled={busy} onClick={()=>fileInput.current?.click()}><FileUp className="h-4 w-4"/>파일 선택</Button><Button disabled={!files.length||busy} onClick={()=>void upload('preview')}>{busy?'처리 중':'업로드 확인'}</Button>{!!files.length&&<Button variant="ghost" size="icon" title="선택 취소" aria-label="선택 취소" disabled={busy} onClick={()=>{choose([]);if(fileInput.current)fileInput.current.value='';}}><X className="h-4 w-4"/></Button>}</div>
      </div>
      {preview&&<div className="mt-3 space-y-3">{preview.failed.map((row,index)=><p key={index} className="break-all text-sm text-red-700">{row.fileName} · {row.error}</p>)}{preview.previews.map((row,index)=><div key={index} className="border-l-2 pl-3 text-sm"><p className="break-all font-semibold">{row.fileName} {row.fileDuplicate&&<Badge tone="amber">동일 파일</Badge>}</p><p className="mt-1">전체 {row.totalRows}행 · 정상 {row.validRows}행 · 취소 {row.summary.cancelledRows}행 · 연결 {row.linked}행 · 오류 {row.errors.length}행</p><p className="mt-1 text-gray-600">일반정산 기준금액 {formatWon(row.summary.basis)} · 수수료 {formatWon(row.summary.fee)} · 완료일 미기재 {row.summary.undated}행</p>{!!row.errors.length&&<details className="mt-2 text-red-700"><summary>오류 확인</summary><ul className="mt-1 space-y-1">{row.errors.slice(0,30).map((error,index)=><li key={index}>{error.row}행 · {error.message}</li>)}</ul>{row.errors.length>30&&<p>외 {row.errors.length-30}행</p>}</details>}</div>)}<Button disabled={busy||!preview.previews.some(row=>row.validRows>0||row.errors.length>0)} onClick={()=>void upload('commit')}>정산 저장</Button></div>}
    </section></Modal>}
    <div role="tablist" aria-label="정산 화면" className="mb-5 flex border-b">{tabButton('details','정산 상세')}{tabButton('reviews','매출 대조·확인')}{tabButton('uploads','업로드 내역')}</div>
    {tab==='reviews'?<SettlementReviewPanel key={data?.revision??0} onChanged={load}/>:loading&&!data?<LoadingState/>:tab==='details'?<>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b pb-4"><div><p className="text-xs text-gray-500">조회 기간 · {dateLabels[dateBasis]}</p><p className="mt-1 text-lg font-semibold tabular-nums">{periodMode==='unknown'?'날짜 미확인':periodFrom||periodTo?`${periodFrom||'시작일 미지정'} ~ ${periodTo||'종료일 미지정'}`:'전체 기간'}</p><p className="mt-1 text-sm text-gray-600">{rows.length?`자료 날짜 ${dateRange}`:'해당 기간 자료 없음'}{rows.length>dated.length?` · 날짜 미기재 ${rows.length-dated.length}행`:''}</p></div><div className="text-sm"><p className="text-xs text-gray-500">최근 업로드</p><p className="mt-1 tabular-nums">{latestUpload?timestamp(latestUpload):'업로드 내역 없음'}</p></div></div>
      <section aria-label="정산 조회 기간" className="mb-5 flex flex-wrap items-end gap-3"><Field label="조회 방식"><Select aria-label="조회 방식" value={periodMode} onChange={e=>selectPeriod(e.target.value)}><option value="month">월별</option><option value="all">전체 기간</option><option value="custom">직접 선택</option><option value="unknown">날짜 미확인</option></Select></Field>{periodMode==='month'&&<Field label="조회 월"><div className="flex items-center gap-1"><Button variant="outline" size="icon" title="이전 달" aria-label="이전 달" disabled={!shiftSettlementMonth(month,-1)} onClick={()=>moveMonth(-1)}><ChevronLeft className="h-4 w-4"/></Button><Input aria-label="조회 월" type="month" min="1000-01" max="9999-12" className="w-44" value={month} onChange={e=>{if(settlementMonthRange(e.target.value)){setMonth(e.target.value);setPage(1);}}}/><Button variant="outline" size="icon" title="다음 달" aria-label="다음 달" disabled={!shiftSettlementMonth(month,1)} onClick={()=>moveMonth(1)}><ChevronRight className="h-4 w-4"/></Button></div></Field>}{periodMode==='custom'&&<Field label={`기간 · ${dateLabels[dateBasis]}`}><div className="grid grid-cols-2 gap-2"><Input aria-label="시작일" type="date" value={from} onChange={e=>setFrom(e.target.value)}/><Input aria-label="종료일" type="date" value={to} onChange={e=>setTo(e.target.value)}/></div></Field>}</section>
      <dl className="mb-2 grid grid-cols-2 gap-x-5 gap-y-5 border-b pb-5 lg:grid-cols-3 xl:grid-cols-5">{[['수수료 차감 후 정산금액',summary.net],['상품 정산기준금액',basisByKind.product],['배송비 정산기준금액',basisByKind.shipping],['수수료',summary.fee],['정산완료일 기재 금액',summary.completed]].map(([label,value])=><div key={label} className="min-w-0"><dt className="text-xs text-gray-500">{label}</dt><dd className="mt-2 break-words text-2xl font-bold tabular-nums">{invalidRange?'-':formatWon(Number(value))}</dd></div>)}</dl>
      {periodOnlyRows>0&&<p role="status" className="mb-3 text-sm text-gray-600">개별 결제일 미확인 {periodOnlyRows}행은 파일의 결제기간으로 합계에 포함했습니다. 일별 내역에서는 날짜 미확인으로 구분합니다.</p>}
      {excludesUnknown&&unknownRows>0&&<div role="status" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-amber-800"><span>날짜 미확인 {unknownRows.toLocaleString()}행은 기간 합계에서 제외됐습니다.</span><button type="button" onClick={()=>selectPeriod('unknown')} className="underline underline-offset-4">제외 자료 보기</button></div>}
      <div className="mb-5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500"><span>일반정산 기준 · {kind==='상품주문'?'상품주문만':kind==='배송비'?'배송비만':'배송비 포함'}</span><span>취소 {summary.cancelledRows}행 별도</span><span>완료일 미확인 {summary.undated}행</span></div>
      <section className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
        <Field label="정산상태"><Select value={status} onChange={e=>setStatus(e.target.value)}><option value="">전체 상태</option><option>일반정산</option><option>정산전 취소</option><option>정산후 취소</option></Select></Field>
        <Field label="주문·상품 검색"><div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-gray-400"/><Input className="pl-9" value={search} onChange={e=>setSearch(e.target.value)} placeholder="주문번호 · 상품명"/></div></Field>
        <div className="flex items-end gap-1"><Button variant={advancedOpen?'default':'outline'} size="icon" title="상세 필터" aria-label="상세 필터" aria-expanded={advancedOpen} aria-controls="settlement-advanced" onClick={()=>setAdvancedOpen(value=>!value)}><SlidersHorizontal className="h-4 w-4"/></Button><Button variant="ghost" size="icon" title="필터 초기화" aria-label="필터 초기화" onClick={reset}><RotateCcw className="h-4 w-4"/></Button></div>
      </section>
      {advancedOpen&&<section id="settlement-advanced" aria-label="상세 필터 항목" className="mb-4 grid gap-3 border-y bg-gray-50 py-3 sm:grid-cols-2 xl:grid-cols-4"><Field label="날짜 기준"><Select value={dateBasis} onChange={e=>setDateBasis(e.target.value)}><option value="orderDate">결제일</option><option value="basisDate">정산기준일</option><option value="expectedDate">정산예정일</option><option value="completedDate">정산완료일</option></Select></Field><Field label="구분"><Select value={kind} onChange={e=>setKind(e.target.value)}><option value="">전체 구분</option><option>상품주문</option><option>배송비</option></Select></Field><Field label="주문 연결"><Select value={link} onChange={e=>setLink(e.target.value)}><option value="">전체 연결 상태</option>{Object.entries(linkLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</Select></Field>{periodMode==='custom'&&<label className="flex items-center gap-2 self-end py-2 text-sm"><input type="checkbox" checked={includeUnknown} onChange={e=>setIncludeUnknown(e.target.checked)}/>기간 조회에 미확인 날짜 포함</label>}</section>}
      {invalidRange?<p role="alert" className="text-sm text-red-700">시작일과 종료일을 확인하세요.</p>:<>
        <section aria-label="일별 정산금액" className="mb-6">
          <h2><button type="button" aria-label="일별 정산 목록" aria-expanded={dailyOpen} aria-controls="settlement-daily-list" onClick={()=>setDailyOpen(open=>!open)} className="flex w-full items-center justify-between gap-3 border-y py-4 text-left hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"><span className="text-sm font-semibold">일별 정산금액 <span className="ml-2 font-normal text-gray-500">{dateLabels[dateBasis]} 기준</span></span><ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${dailyOpen?'rotate-180':''}`}/></button></h2>
          <div id="settlement-daily-list" hidden={!dailyOpen}>
          <div className="overflow-x-auto"><Table><thead><tr><Th>{dateLabels[dateBasis]}</Th><Th>상품 기준금액</Th><Th>배송비</Th><Th>수수료</Th><Th>차감 후 금액</Th></tr></thead><tbody>{visibleDays.map(day=>{
            const dailyBasis=settlementBasisByKind(day.items);
            const key=day.date??'undated',expanded=expandedDay===key,itemPages=Math.max(1,Math.ceil(day.items.length/50)),itemPage=Math.min(dayItemPage,itemPages);
            return <Fragment key={key}><tr data-settlement-day={key} onClick={()=>{if(day.items.length){setExpandedDay(expanded?null:key);setDayItemPage(1);}}} className={day.items.length?'cursor-pointer hover:bg-gray-50': 'text-gray-400'}><Td className="whitespace-nowrap"><button type="button" aria-label={`${day.date??'날짜 미확인'} 정산 내역`} aria-expanded={expanded} aria-controls={`settlement-day-${key}`} disabled={!day.items.length} title={day.items.length?`${day.items.length}행 · 취소 ${day.summary.cancelledRows}행`:'정산 자료 없음'} onClick={event=>{event.stopPropagation();setExpandedDay(expanded?null:key);setDayItemPage(1);}} className="flex items-center gap-2 py-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500 disabled:cursor-default"><ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${expanded?'rotate-180':''}`}/><span className={day.items.length?'font-medium':''}>{day.date??'날짜 미확인'}</span>{day.summary.cancelledRows>0&&<Badge tone="amber">취소 {day.summary.cancelledRows}</Badge>}</button></Td><Td className="whitespace-nowrap tabular-nums">{dailyBasis.product===0?'-':formatWon(dailyBasis.product)}</Td><Td className="whitespace-nowrap tabular-nums">{dailyBasis.shipping===0?'-':formatWon(dailyBasis.shipping)}</Td><Td className="whitespace-nowrap tabular-nums">{day.summary.fee===0?'-':formatWon(day.summary.fee)}</Td><Td className="whitespace-nowrap font-semibold tabular-nums">{day.summary.net===0?'-':formatWon(day.summary.net)}</Td></tr>{expanded&&<tr><Td colSpan={5} className="bg-gray-50 px-3 py-4"><section id={`settlement-day-${key}`} aria-label={`${day.date??'날짜 미확인'} 상품별 정산 내역`} className="min-w-0"><div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm"><h3 className="font-semibold">{day.date??'날짜 미확인'} · {day.items.length.toLocaleString()}행</h3><span className="text-xs text-gray-500">취소 {day.summary.cancelledRows}행 합계 제외</span></div>{productTable(day.items.slice((itemPage-1)*50,itemPage*50))}{itemPages>1&&<div className="mt-3 flex items-center justify-between text-sm"><span>{itemPage} / {itemPages}</span><div className="flex gap-1"><Button variant="outline" size="icon" aria-label="일별 상품 이전 페이지" title="이전 페이지" disabled={itemPage<=1} onClick={()=>setDayItemPage(itemPage-1)}><ChevronLeft className="h-4 w-4"/></Button><Button variant="outline" size="icon" aria-label="일별 상품 다음 페이지" title="다음 페이지" disabled={itemPage>=itemPages} onClick={()=>setDayItemPage(itemPage+1)}><ChevronRight className="h-4 w-4"/></Button></div></div>}</section></Td></tr>}</Fragment>;
          })}{!visibleDays.length&&<tr><Td colSpan={5} className="py-8 text-center text-sm text-gray-500">일별 정산 자료가 없습니다.</Td></tr>}</tbody></Table></div>
          {dayPages>1&&<div className="mt-3 flex items-center justify-between text-sm"><span>{currentDayPage} / {dayPages}</span><div className="flex gap-1"><Button variant="outline" size="icon" title="이전 날짜" aria-label="이전 날짜" disabled={currentDayPage<=1} onClick={()=>{setDayPage(currentDayPage-1);setExpandedDay(null);}}><ChevronLeft className="h-4 w-4"/></Button><Button variant="outline" size="icon" title="다음 날짜" aria-label="다음 날짜" disabled={currentDayPage>=dayPages} onClick={()=>{setDayPage(currentDayPage+1);setExpandedDay(null);}}><ChevronRight className="h-4 w-4"/></Button></div></div>}
          </div>
        </section>
        <button type="button" aria-label="상품별 정산 목록" aria-expanded={listOpen} aria-controls="settlement-product-list" onClick={()=>setListOpen(open=>!open)} className="flex w-full items-center justify-between gap-3 border-y py-4 text-left hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"><span className="text-sm font-semibold">상품별 정산 내역 <span className="ml-2 font-normal text-gray-500">{rows.length.toLocaleString()}행</span></span><ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${listOpen?'rotate-180':''}`}/></button>
        <section id="settlement-product-list" hidden={!listOpen}>
        {productTable(visible)}
        <div className="mt-3 flex items-center justify-between text-sm"><span>{rows.length.toLocaleString()}행 · {currentPage} / {pages}</span><div className="flex gap-1"><Button variant="outline" size="icon" title="이전 페이지" aria-label="이전 페이지" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}><ChevronLeft className="h-4 w-4"/></Button><Button variant="outline" size="icon" title="다음 페이지" aria-label="다음 페이지" disabled={currentPage>=pages} onClick={()=>setPage(currentPage+1)}><ChevronRight className="h-4 w-4"/></Button></div></div>
        </section>
      </>}
    </>:<div className="overflow-x-auto"><Table><thead><tr><Th>파일명</Th><Th>업로드 일시</Th><Th>등록·갱신</Th><Th>중복 제외</Th><Th>오류</Th><Th>상태</Th><Th>원본</Th><Th>관리</Th></tr></thead><tbody>{[...(data?.uploads??[])].reverse().map(row=><tr key={row.id}><Td className="min-w-52 max-w-80 break-all">{row.fileName}</Td><Td className="whitespace-nowrap">{timestamp(row.uploadedAt)}</Td><Td>{row.registeredRows}행</Td><Td>{row.duplicateRows}행</Td><Td>{row.errors.length? <a className="inline-flex items-center gap-1 text-red-700 underline" href={`/api/settlements?errors=${encodeURIComponent(row.id)}`}><Download className="h-3 w-3"/>{row.errors.length}행</a>:'-'}</Td><Td><Badge tone={row.deletedAt?'gray':row.errors.length?'amber':'green'}>{row.deletedAt?'삭제됨':row.errors.length?'일부 오류':'저장 완료'}</Badge></Td><Td>{row.originalStored?<Button variant="outline" size="icon" title={downloading===row.id?'다운로드 중':'원본 다운로드'} aria-label={`${row.fileName} 원본 다운로드`} aria-busy={downloading===row.id} disabled={downloading!==null} onClick={()=>void downloadOriginal(row)}><Download className="h-4 w-4"/></Button>:<span className="whitespace-nowrap text-xs text-gray-500">원본 미보관</span>}</Td><Td><Button variant="ghost" size="icon" title="업로드 삭제" aria-label={`${row.fileName} 업로드 삭제`} disabled={!!row.deletedAt||busy} onClick={()=>setDeleting(row)}><Trash2 className="h-4 w-4"/></Button></Td></tr>)}{!data?.uploads.length&&<tr><Td colSpan={8} className="py-10 text-center text-gray-500">업로드 내역이 없습니다.</Td></tr>}</tbody></Table></div>}
    {detail&&<Modal title="정산 상세" onClose={()=>setDetail(null)}>
      <p className="mb-3 break-words font-semibold">{detail.productName||'배송비'}</p>
      <div className="mb-5 flex flex-wrap gap-2"><Badge>{detail.kind}</Badge><Badge tone={isCancelledSettlement(detail)?'amber':'gray'}>{detail.status}</Badge><Badge tone={detail.link.state==='linked'?'green':'amber'}>{linkLabels[detail.link.state]}</Badge></div>
      <dl className="mb-4 grid grid-cols-1 gap-4 border-y py-4 sm:grid-cols-3">{[['기준금액',formatWon(detail.basis)],['총수수료',formatWon(settlementFee(detail))],['차감 후 금액',formatWon(settlementNet(detail))]].map(([label,value])=><div key={label}><dt className="text-xs text-gray-500">{label}</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd></div>)}</dl>
      <dl className="mb-5 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">{[['Npay 수수료',formatWon(-detail.npay)],['매출연동 수수료',formatWon(-detail.linked)],['무이자할부 수수료',formatWon(-detail.installment)]].map(([label,value])=><div key={label}><dt className="text-xs text-gray-500">{label}</dt><dd className="mt-1 tabular-nums">{value}</dd></div>)}</dl>
      <dl className="grid grid-cols-1 gap-4 border-t pt-4 text-sm sm:grid-cols-2">{[['주문번호',detail.orderNo],['상품주문번호',detail.itemOrderNo],['결제일',detail.link.orderDate??'미확인'],['정산기준일',detail.basisDate??'미확인'],['정산예정일',detail.expectedDate??'미확인'],['정산완료일',detail.completedDate??'미확인'],['세금신고기준일',detail.taxDate??'미확인'],['원본 파일',`${detail.fileName} · ${detail.sourceRow}행`]].map(([label,value])=><div key={label}><dt className="text-xs text-gray-500">{label}</dt><dd className="mt-1 break-all">{value}</dd></div>)}</dl>
      {detail.paymentPeriod&&<p className="mt-3 text-sm text-gray-600">파일 결제기간 {detail.paymentPeriod.from} ~ {detail.paymentPeriod.to}</p>}
      <p className="mt-5 text-xs text-gray-500">수익분석은 연결 주문일 기준이며, 별도로 입력한 실제·기간별 확정 수수료가 있으면 해당 금액을 우선합니다.</p>
    </Modal>}
    {deleting&&<Modal title="정산 업로드 삭제" onClose={()=>setDeleting(null)}><p className="break-all text-sm font-semibold">{deleting.fileName}</p><p className="mt-3 text-sm text-gray-600">이 파일의 정산 반영을 취소합니다. 이전 업로드에 같은 주문이 있으면 이전 값이 복원됩니다. 매출 주문은 삭제하지 않습니다.</p><div className="mt-6 flex justify-end gap-2"><Button variant="outline" disabled={busy} onClick={()=>setDeleting(null)}>취소</Button><Button disabled={busy} onClick={()=>void remove()}>삭제</Button></div></Modal>}
  </div>;
}
