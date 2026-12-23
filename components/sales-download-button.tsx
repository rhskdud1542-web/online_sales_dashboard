'use client';
import { useState } from 'react';
import { Download, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function SalesDownloadButton({query}:{query:string}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function download(){
    if(busy)return;
    setBusy(true);setError('');
    try{
      const response=await fetch(`/api/download?${query}`,{cache:'no-store'});
      if(!response.ok){const body=await response.json().catch(()=>null);throw new Error(typeof body?.error==='string'?body.error:'엑셀을 생성하지 못했습니다. 잠시 후 다시 시도하세요.');}
      if(!response.headers.get('content-type')?.includes('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))throw new Error('엑셀 응답을 받지 못했습니다. 로그인 상태를 확인한 뒤 다시 시도하세요.');
      const blob=await response.blob();if(!blob.size)throw new Error('생성된 엑셀 파일이 비어 있습니다. 다시 시도하세요.');
      const params=new URLSearchParams(query),dates=[params.get('from'),params.get('to')].filter(value=>value&&/^\d{4}-\d{2}-\d{2}$/.test(value));
      const url=URL.createObjectURL(blob),anchor=document.createElement('a');
      try{anchor.href=url;anchor.download=`sales-dashboard${dates.length===2?`-${dates.join('-')}`:''}.xlsx`;document.body.append(anchor);anchor.click();}
      finally{anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);}
    }catch(cause){setError(cause instanceof Error?cause.message:'엑셀 다운로드에 실패했습니다.');}
    finally{setBusy(false);}
  }
  return <div className="min-w-0 max-w-full"><Button type="button" variant="outline" aria-label="매출 엑셀 다운로드" aria-busy={busy} disabled={busy} onClick={()=>void download()}>{busy?<LoaderCircle className="h-4 w-4 animate-spin"/>:<Download className="h-4 w-4"/>}{busy?'엑셀 생성 중':'매출 엑셀 다운로드'}</Button>{error&&<p role="alert" className="mt-2 max-w-sm break-words text-sm text-red-700">{error}</p>}</div>;
}
