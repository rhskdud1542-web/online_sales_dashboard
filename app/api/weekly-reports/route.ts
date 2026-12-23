import { NextResponse } from "next/server";
import { channelCodes } from "@/lib/types";
import { readOperations, mutateOperations, OperationError } from "@/lib/operations/store";
import { readLocalDb } from "@/lib/sales/local-store";
import { readFees } from "@/lib/sales/fee-store";
import { withCloudSnapshot } from "@/lib/storage/ledger";
import { cloudStorageEnabled } from "@/lib/storage/mode";
import { withWeeklyReportScope } from "@/lib/sales/cloud-scope";
import { operationFailure } from "@/lib/operations/http";
import { reportInput } from "@/lib/operations/report-model";
import { applyWeeklyReport, buildWeeklyReport } from "@/lib/operations/weekly-report";
import type { Operations } from '@/lib/operations/model';
export const dynamic = "force-dynamic";
const reportList=(state:Operations)=>(state.reports??[]).map(row=>({id:row.id,revision:row.revision,from:row.input.from,to:row.input.to,owner:row.input.owner,channel:row.input.channel,updatedAt:row.updatedAt})).sort((a,b)=>b.from.localeCompare(a.from)||b.updatedAt.localeCompare(a.updatedAt));
export async function GET(request:Request){
  try {
    const params=new URL(request.url).searchParams;
    if(params.get('list')==='1')return NextResponse.json({reports:reportList(await readOperations({includeSettlements:false}))});
    if(params.has('id')){
      const state=await readOperations({includeSettlements:false});
      const report=state.reports?.find(row=>row.id===params.get('id'));if(!report)throw new OperationError('보고서를 찾을 수 없습니다.',404);
      return NextResponse.json({report,candidates:{completed:report.source.currentWorkCandidates??report.source.completed,planned:report.source.planned,promotions:report.source.promotions}});
    }
    const input=reportInput.parse({from:params.get('from'),to:params.get('to'),owner:params.get('owner')??'',channel:params.get('channel')||null,advertising:channelCodes.map(channel=>({channel,spend:null,sales:null})),completedIds:[],plannedIds:[],promotionIds:[],highlights:'',decisions:''});
    const calculate=async()=>{
      const [db,state,fees]=await Promise.all([readLocalDb(),readOperations(),readFees()]);
      return {preview:buildWeeklyReport(db,state,input,fees),reports:reportList(state)};
    };
    const {preview,reports}=await (cloudStorageEnabled()?withWeeklyReportScope({from:input.from,to:input.to},calculate):withCloudSnapshot(calculate));
    return NextResponse.json({...preview,reports,input:{...preview.input,completedIds:preview.candidates.completed.map(task=>task.id)},source:{...preview.source,completed:preview.candidates.completed}});
  }catch(error){return operationFailure(error);}
}
export async function POST(request:Request){
  try{
    const input:unknown=await request.json();if(!input || typeof input!=='object' || Array.isArray(input))throw new OperationError('보고서 입력을 확인하세요.');
    if((input as Record<string,unknown>).action==='delete'){
      const record=await mutateOperations(state=>applyWeeklyReport(state,{items:[],uploads:[],errors:[],ads:[],adUploads:[]},input as Record<string,unknown>,[]));
      return NextResponse.json({report:record});
    }
    const parsed=reportInput.parse((input as Record<string,unknown>).input);
    const save=async()=>{
      const [db,fees]=await Promise.all([readLocalDb(),readFees()]);
      return mutateOperations(state=>applyWeeklyReport(state,db,input as Record<string,unknown>,fees));
    };
    const record=await (cloudStorageEnabled()?withWeeklyReportScope({from:parsed.from,to:parsed.to},save):withCloudSnapshot(save));
    return NextResponse.json({report:record});
  }catch(error){return operationFailure(error);}
}
