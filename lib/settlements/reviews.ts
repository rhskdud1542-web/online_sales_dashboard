import path from 'node:path';
import { z } from 'zod';
import { cloudStorageEnabled } from '@/lib/storage/mode';
import { getSupabaseAdmin } from '@/lib/supabase/server';
import { readPagedSnapshot } from '@/lib/storage/cloud-transfer';
import { readLedger, writeLedger, withSnapshotMutation } from '@/lib/storage/ledger';
import { withCachedSnapshotRead } from '@/lib/storage/cached-snapshot';
import { readLocalDb, withSalesMutation, commitLocalUpload, type LocalDatabase, type LocalSalesItem } from '@/lib/sales/local-store';
import { saveManualClaim, applyManualClaims } from '@/lib/sales/manual-claims';
import { savePriceCorrection } from '@/lib/sales/price-corrections';
import { customerPaidAmount } from '@/lib/sales/toss-fees';
import { menuProductNames, inferPackCount } from '@/lib/sales/products';
import { parsePaymentDate } from '@/lib/sales/parser';
import { readSettlements, SettlementStoreError } from './store';
import { currentSettlements, settlementFee, type CurrentSettlement } from './model';
import { linkSettlements } from './linking';
import { reviewHash, reviewOrderFingerprint } from './review-effects';
import type { ReviewAction, ReviewCase, ReviewReason, SettlementReview } from './review-model';

const salesFile=path.join(process.cwd(),'work/local-data/sales-dashboard.json');
const sourceFingerprint=(row:CurrentSettlement)=>reviewHash([row.key,row.orderNo,row.itemOrderNo,row.status,row.basis,row.npay,row.linked,row.installment]);
const effectiveFingerprint=(item:LocalSalesItem|undefined)=>reviewHash([reviewOrderFingerprint(item),item?.reviewExclusion?.key??null]);
export function buildSettlementReviews(rows:CurrentSettlement[],items:LocalSalesItem[],records:SettlementReview[]):ReviewCase[]{
  const orders=items.filter(row=>row.channelCode==='naver'),links=linkSettlements(rows,orders),byId=new Map(orders.map(row=>[row.id,row]));
  const knownItemIds=new Set(orders.map(row=>String(row.sourceItemId||row.rawRow?.['상품주문번호']||'')));
  const previous=new Map(records.map(row=>[row.key,row])),postCancel=new Set(rows.filter(row=>row.kind==='상품주문'&&row.status==='정산후 취소').map(row=>row.itemOrderNo));
  return rows.flatMap(source=>{
    if(source.kind!=='상품주문'||source.status==='일반정산'&&postCancel.has(source.itemOrderNo))return [];
    const link=links.get(source.key)!,item=link.itemIds.length===1?byId.get(link.itemIds[0]):undefined,record=previous.get(source.key);
    let reason:ReviewReason|undefined;
    if(link.state==='ambiguous'||!item&&knownItemIds.has(source.itemOrderNo))reason='ambiguous';
    else if(!item&&source.status==='일반정산')reason='missing_order';
    else if(item&&source.status!=='일반정산'&&!item.isCancelled&&item.netSales>0)reason='cancellation';
    else if(item&&source.status==='일반정산'){
      if(item.isCancelled)reason='status_conflict';
      else if(item.netSales!==source.basis)reason='amount_difference';
      else if(!link.orderDate)reason='payment_date_missing';
    }
    const sourceSig=sourceFingerprint(source),orderSig=effectiveFingerprint(item);
    const unchanged=record?.sourceFingerprint===sourceSig&&record.orderFingerprint===orderSig;
    if(record&&!unchanged)reason??='source_changed';
    if(!reason&&!record&&source.status!=='일반정산')return [];
    const state=record&&unchanged?record.state:reason?'pending':'matched';
    const actions:ReviewAction[]=['hold'];
    if(state!=='resolved'&&reason!=='ambiguous'&&link.state!=='ambiguous'){
      if(!item&&source.status==='일반정산'&&source.basis>=0)actions.unshift('add_sale');
      if(item&&item.netSales>0&&!item.isCancelled){
        actions.unshift('refund');
        if(!item.cancelAmount&&!item.refundAmount){actions.unshift('reship');if(source.status==='일반정산'&&source.basis>=0&&item.netSales!==source.basis)actions.unshift('adjust_amount');}
      }
    }
    return [{key:source.key,reason:reason??'matched',state,paymentDate:link.orderDate,fingerprint:reviewHash([sourceSig,orderSig,record?.revision??0]),revision:record?.revision??0,
      source:{itemOrderNo:source.itemOrderNo,orderNo:source.orderNo,productName:source.productName,status:source.status,basis:source.basis,fee:settlementFee(source),sourceRow:source.sourceRow,fileName:source.fileName,uploadId:source.uploadId,...(source.paymentPeriod?{paymentPeriod:source.paymentPeriod}:{})},
      order:item?{id:item.id,orderNo:item.orderNo,date:item.orderDate,productName:item.productName,optionName:item.optionName,quantity:item.quantityUnknown?null:item.quantity,netSales:item.netSales,paidAmount:customerPaidAmount(item),refundTotal:item.cancelAmount+item.refundAmount,status:item.orderStatus,excluded:item.isCancelled,buyerName:item.buyerName}:null,
      difference:(source.status==='일반정산'?source.basis:0)-(item?.netSales??0),actions,history:record?.history??[]} satisfies ReviewCase];
  });
}

async function context(){
  const [db,ledger]=await Promise.all([readLocalDb(),readSettlements()]);
  const rows=currentSettlements(ledger);
  return {db,rows,cases:buildSettlementReviews(rows,db.items,db.settlementReviews??[])};
}
export async function listSettlementReviews(){
  const load=async()=>({cases:(await context()).cases,products:[...menuProductNames]});
  return withCachedSnapshotRead(load);
}
const date=z.string().refine(value=>!!value&&parsePaymentDate(value)===value,'실제 확인한 날짜를 입력하세요.');
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
const inputSchema=z.object({key:z.string().min(1),fingerprint:z.string().length(64),action:z.enum(['add_sale','refund','reship','adjust_amount','hold']),note:z.string().trim().min(1).max(1000),confirmed:z.boolean().optional(),paymentDate:z.string().optional(),quantity:z.number().optional(),productName:z.string().optional(),optionName:z.string().max(1000).optional(),refundDate:z.string().optional(),refundTotal:z.number().optional(),previewToken:z.string().optional(),commit:z.boolean().default(false)});

async function processReview(raw:unknown){
  const validation=inputSchema.safeParse(raw);if(!validation.success)throw new SettlementStoreError('처리 방법과 확인 근거를 입력하세요.');
  const input=validation.data,{db,rows,cases}=await context(),entry=cases.find(row=>row.key===input.key),source=rows.find(row=>row.key===input.key);
  if(!entry||!source||entry.fingerprint!==input.fingerprint||entry.state==='resolved')throw new SettlementStoreError('자료 또는 처리 상태가 변경됐습니다. 다시 조회하세요.',409);
  if(!entry.actions.includes(input.action))throw new SettlementStoreError('이 상태에서는 선택한 처리를 할 수 없습니다.');
  if(input.action!=='hold'&&!input.confirmed)throw new SettlementStoreError('실제 결제·환불 또는 재발송 근거를 확인해 주세요.');
  const item=entry.order?db.items.find(row=>row.id===entry.order!.id):undefined,before=item?.netSales??0;
  let after=before,eventDate:string|null=null;
  if(input.action==='add_sale'){
    if(!date.safeParse(input.paymentDate).success||input.paymentDate!>today()||!Number.isSafeInteger(input.quantity)||input.quantity!<1||input.quantity!>100000||!menuProductNames.includes(input.productName as typeof menuProductNames[number]))throw new SettlementStoreError('확인한 결제일·판매수량·상품을 입력하세요. 날짜나 수량은 자동 추정하지 않습니다.');
    if(source.paymentPeriod&&(input.paymentDate!<source.paymentPeriod.from||input.paymentDate!>source.paymentPeriod.to))throw new SettlementStoreError('확인한 결제일이 파일의 결제기간을 벗어납니다.');
    after=source.basis;eventDate=input.paymentDate!;
  }
  if(input.action==='refund'){
    if(!item||!date.safeParse(input.refundDate).success||input.refundDate!>today()||!Number.isSafeInteger(input.refundTotal)||input.refundTotal!<=item.cancelAmount+item.refundAmount||input.refundTotal!>customerPaidAmount(item))throw new SettlementStoreError('확인한 환불일과 기존보다 큰 누적 환불금액을 입력하세요.');
    after=applyManualClaims([item],[{itemId:item.id,type:'cancel',state:'completed',requestedDate:input.refundDate!,refundTotal:input.refundTotal!,note:input.note,revision:1,history:[],updatedAt:new Date().toISOString()}])[0].netSales;eventDate=input.refundDate!;
  }
  if(input.action==='reship')after=0;
  if(input.action==='adjust_amount')after=source.basis;
  const token=reviewHash([input.key,input.fingerprint,input.action,input.note,input.paymentDate??null,input.quantity??null,input.productName??null,input.optionName??'',input.refundDate??null,input.refundTotal??null,before,after]);
  const preview={before,after,delta:after-before,reportingDate:input.action==='add_sale'?input.paymentDate:item?.orderDate??null,eventDate,action:input.action,previewToken:token};
  if(!input.commit)return {preview};
  if(input.previewToken!==token)throw new SettlementStoreError('변경 금액을 다시 확인한 뒤 확정하세요.',409);
  let itemId=item?.id??null;
  if(input.action==='add_sale'){
    const parsed={channelCode:'naver' as const,sourceItemId:source.itemOrderNo,orderNo:source.orderNo,orderDate:input.paymentDate!,productName:input.productName!,optionName:input.optionName?.trim()||null,quantity:input.quantity!,packCount:inferPackCount(input.productName!,input.optionName??null,input.quantity!),listAmount:0,discountAmount:0,shippingFee:0,paidAmount:source.basis,platformFee:settlementFee(source),expectedSettlement:source.basis-settlementFee(source),discountIncludedInSales:true,cancelAmount:0,refundAmount:0,isCancelled:false,orderStatus:'사용자 확인 · 정산 매출',buyerId:null,buyerName:null,region:null,sourceRowNumber:source.sourceRow,
      rawRow:{'상품주문번호':source.itemOrderNo,'주문번호':source.orderNo,'상품명':source.productName,'정산기준금액(A)':source.basis,'정산상태':source.status},
      salesConfirmation:{kind:'settlement_review' as const,sourceFile:source.fileName,sourceHash:sourceFingerprint(source),sourceRow:source.sourceRow,confirmedAt:new Date().toISOString(),reportingDate:input.paymentDate!,paymentDateVerified:true}};
    const added=await commitLocalUpload({channelCode:'naver',salesDate:input.paymentDate!,fileName:`정산 확인 · ${source.fileName}`,fileHash:reviewHash(['settlement-review',source.key,entry.revision]),fileNote:input.note,mode:'append',duplicateAction:'skip',mapping:{},headers:Object.keys(parsed.rawRow),rows:[parsed],errors:[]});
    if(added.insertedRows!==1)throw new SettlementStoreError('동일 주문이 이미 등록됐습니다. 다시 조회하세요.',409);
    const latest=await readLocalDb();itemId=latest.items.find(row=>row.channelCode==='naver'&&row.sourceItemId===source.itemOrderNo)?.id??null;
    if(!itemId)throw new SettlementStoreError('등록 주문을 확인하지 못했습니다.',500);
  }
  if(input.action==='refund'&&item)await saveManualClaim(item,{type:'cancel',state:'completed',requestedDate:input.refundDate,refundTotal:input.refundTotal,note:input.note,expectedRevision:item.manualClaim?.revision??0});
  if(input.action==='adjust_amount'&&item)await savePriceCorrection(item,{paidAmount:source.basis,reason:input.note,expectedRevision:item.priceRevision??0});
  const latest=await readLocalDb(),updated=latest.items.find(row=>row.id===itemId),rawDb=await readLedger<LocalDatabase>('sales',salesFile,{uploads:[],items:[],errors:[],ads:[],adUploads:[]});
  const previousExclusion=(rawDb.settlementReviews??[]).find(row=>row.key===source.key)?.exclusionFingerprint;
  const record:SettlementReview={key:source.key,revision:entry.revision+1,state:input.action==='hold'?'deferred':'resolved',action:input.action,sourceFingerprint:sourceFingerprint(source),orderFingerprint:effectiveFingerprint(updated),itemId,
    ...(input.action==='hold'&&previousExclusion?{exclusionFingerprint:previousExclusion}:{}),
    ...(input.action==='reship'&&updated?{exclusionFingerprint:reviewOrderFingerprint(updated),orderFingerprint:reviewHash([reviewOrderFingerprint(updated),source.key])}:{}),
    history:[...entry.history,{action:input.action,note:input.note,savedAt:new Date().toISOString(),before,after,eventDate}]};
  rawDb.settlementReviews=[...(rawDb.settlementReviews??[]).filter(row=>row.key!==source.key),record];
  await writeLedger('sales',salesFile,rawDb);
  const checked=(await readLocalDb()).items.find(row=>row.id===itemId);
  if(input.action!=='hold'&&checked?.netSales!==after)throw new SettlementStoreError('반영 금액 검증에 실패해 저장을 중단했습니다.',500);
  return {saved:true,preview,state:record.state};
}
export async function handleSettlementReview(input:unknown){
  if(cloudStorageEnabled()){
    const snapshot=await readPagedSnapshot(getSupabaseAdmin());
    return withSnapshotMutation(snapshot,()=>processReview(input));
  }
  return withSalesMutation(()=>processReview(input));
}
