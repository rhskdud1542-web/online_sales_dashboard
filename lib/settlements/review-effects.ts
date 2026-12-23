import { createHash } from 'node:crypto';
import type { LocalSalesItem } from '@/lib/sales/local-store';
import type { SettlementReview } from './review-model';
export const reviewHash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function reviewOrderFingerprint(item: LocalSalesItem | undefined) {
  if(!item)return reviewHash(null);
  const base=item.reviewBase??item;
  return reviewHash([item.id,item.orderNo,item.sourceItemId||item.rawRow?.['상품주문번호']||'',item.orderDate,item.paidAmount,item.buyerPaidAmount,base.netSales,base.isCancelled,item.cancelAmount,item.refundAmount,item.quantity,item.priceRevision??0,item.manualClaim?.revision??0]);
}
export function applyReviewExclusions(items: LocalSalesItem[], reviews: SettlementReview[]) {
  const records=new Map(reviews.filter(row=>row.exclusionFingerprint&&row.itemId).map(row=>[row.itemId,row]));
  return items.map(item=>{
    const record=records.get(item.id);
    if(!record||record.exclusionFingerprint!==reviewOrderFingerprint(item))return item;
    return {...item,reviewBase:{isCancelled:item.isCancelled,netSales:item.netSales,orderStatus:item.orderStatus},reviewExclusion:{key:record.key,note:record.history.at(-1)?.note??''},isCancelled:true,netSales:0,orderStatus:'재발송 · 매출 제외'};
  });
}
export function restoreReviewSource(item: LocalSalesItem): LocalSalesItem {
  const {reviewBase,reviewExclusion:_excluded,...rest}=item;
  return reviewBase?{...rest,...reviewBase}:rest;
}
