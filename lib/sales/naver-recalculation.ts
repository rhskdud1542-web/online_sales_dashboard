import type { LocalSalesItem } from './local-store';
import { naverSalesAmounts } from './naver-sales';
import { recalculateSales } from './toss-fees';

export function recalculateNaverItems(items:LocalSalesItem[],protectedIds:ReadonlySet<string> = new Set()){
  const changedIds:string[]=[],skipped:{id:string;reason:string}[]=[];
  let delta=0;
  const updated=items.map(item=>{
    if(item.channelCode!=='naver')return item;
    const skip=(reason:string)=>{skipped.push({id:item.id,reason});return item;};
    if(item.naverSettlementSource)return skip('정산 원본으로 확인된 주문 금액 보존');
    if(protectedIds.has(item.id)||item.originalPaidAmount!==undefined)return skip('직접 수정·취소 처리 기록 보존');
    if(item.cancelAmount||item.refundAmount||item.isCancelled)return skip('기존 취소·환불 금액 보존');
    const amount=naverSalesAmounts(item.rawRow);
    if(!amount.valid)return skip('원본 세 금액 열 누락 또는 값 확인 필요');
    if(item.paidAmount!==amount.buyerPaid&&item.paidAmount!==amount.sales)return skip('기존 저장 금액과 원본 불일치');
    const next=recalculateSales({...item,paidAmount:amount.sales,discountAmount:amount.sellerDiscount,buyerPaidAmount:amount.buyerPaid,naverSalesBasis:'seller_v1' as const,discountIncludedInSales:true});
    if(next.paidAmount===item.paidAmount&&next.netSales===item.netSales&&next.discountAmount===item.discountAmount&&next.buyerPaidAmount===item.buyerPaidAmount&&next.naverSalesBasis===item.naverSalesBasis&&next.discountIncludedInSales===item.discountIncludedInSales)return item;
    changedIds.push(item.id);delta+=next.netSales-item.netSales;return next;
  });
  return {items:updated,changedIds,skipped,delta};
}
