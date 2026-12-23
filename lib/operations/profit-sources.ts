import type { LocalSalesItem } from '@/lib/sales/local-store';
import { normalizeColumnName } from '@/lib/sales/columns';
import { selfmallColumns, selfmallMoney, selfmallPointInfo } from '@/lib/sales/selfmall';
import { coupangFeeRate, tossFeeRate, tossFee } from '@/lib/sales/toss-fees';

export const profitSourceColumns=['주문금액','받은 혜택','받은혜택','판매가','총 결제금액','총결제금액','상품별 추가할인금액','상품별추가할인금액','쿠폰 할인금액(최종)','쿠폰할인금액','앱 상품할인 금액(최종)','앱상품할인금액','사용 적립금','사용적립금','적립금 사용액','적립금사용액','적립금 할인금액','포인트 사용액','포인트사용액','결제수단','결제방법','네이버페이 주문관리 수수료','매출연동 수수료','서비스이용료','기본수수료','노출추가수수료','추천리워드수수료','수수료할인금액'];

function source(row:LocalSalesItem,name:string){
  const raw={...row.profitSourceSupplement?.fields,...row.rawRow};
  const key=Object.keys(raw).find(key=>normalizeColumnName(key)===normalizeColumnName(name));
  return key===undefined?undefined:raw[key];
}
export function unpaidProfitOrders(items:LocalSalesItem[]){
  return new Set(items.filter(row=>{
    if(row.channelCode!=='selfmall'||!row.orderNo||selfmallMoney(source(row,'총 결제금액'))!==0)return false;
    const raw={...row.profitSourceSupplement?.fields,...row.rawRow},columns=selfmallColumns(Object.keys(raw)).columns;
    return !row.pointAmount&&!selfmallPointInfo(raw,columns).confirmed;
  }).map(row=>row.orderNo!));
}
export function resolveProfitSource(original:LocalSalesItem){
  let item={...original,rawRow:{...original.profitSourceSupplement?.fields,...original.rawRow}};const issues:string[]=[];let blockFee=false;
  const revised=original.originalPaidAmount!==undefined;
  const feeColumns=item.channelCode==='naver'?['네이버페이 주문관리 수수료','매출연동 수수료']:item.channelCode==='ebay'?['서비스이용료']:item.channelCode==='talkstore'?['기본수수료','노출추가수수료','추천리워드수수료']:[];
  if(item.platformFee==null&&feeColumns.length){
    const values=feeColumns.map(column=>selfmallMoney(source(item,column)));
    const feeDiscount=item.channelCode==='talkstore'?selfmallMoney(source(item,'수수료할인금액'),true):0;
    if(values.every(Number.isFinite)&&Number.isFinite(feeDiscount))item.platformFee=Math.max(0,values.reduce((sum,value)=>sum+Math.abs(value),0)-feeDiscount);
  }
  if(item.channelCode==='coupang'){
    item.platformFee=Number((item.paidAmount*coupangFeeRate).toFixed(6));
    item.platformFeeRate=coupangFeeRate;item.feeDeductedFromSales=true;
  }
  if(item.channelCode==='toss'){
    const rawAmount=selfmallMoney(source(item,'주문금액'));
    if(!revised&&Number.isFinite(rawAmount))item.paidAmount=rawAmount;
    const benefit=source(item,'받은혜택');
    const rate=benefit===undefined&&item.feeDeductedFromSales?item.platformFeeRate:tossFeeRate(benefit);
    if(rate==null||!Number.isFinite(rate)||item.paidAmount<1000){
      issues.push('토스 받은혜택·주문금액 확인 필요');blockFee=true;
    }else{
      item.platformFeeRate=rate;item.platformFee=tossFee(item.paidAmount,rate);item.feeDeductedFromSales=true;
    }
  }
  if(item.channelCode==='selfmall'&&(source(item,'판매가')!==undefined||source(item,'총 결제금액')!==undefined)){
    const {columns,missing}=selfmallColumns(Object.keys(item.rawRow));
    const price=selfmallMoney(columns.price?item.rawRow[columns.price]:undefined);
    const discounts=[columns.additional,columns.coupon,columns.app].map(key=>key?selfmallMoney(item.rawRow[key],true):Number.NaN);
    const otherDiscount=discounts.reduce((sum,value)=>sum+value,0),gross=price*item.quantity;
    const points=item.salesConfirmation?.kind==='selfmall_points'||(item.pointAmount!=null&&selfmallMoney(source(item,'총 결제금액'))===0)?{amount:item.pointAmount??0}:selfmallPointInfo(item.rawRow,columns,gross,otherDiscount),discount=otherDiscount+points.amount;
    if(missing.length||!Number.isFinite(price)||discounts.some(value=>!Number.isFinite(value)||value<0)||!Number.isFinite(points.amount)||points.amount<0){
      issues.push('자사몰 원본 판매가·할인 항목 확인 필요');
    }else{
      const resolvedGross=revised?item.paidAmount+(item.discountIncludedInSales===true?discount:0):gross;
      if(!Number.isFinite(resolvedGross)||resolvedGross<discount)issues.push('자사몰 할인 후 상품금액 확인 필요');
      else{
        item.paidAmount=resolvedGross;item.discountAmount=discount;item.pointAmount=points.amount;item.discountIncludedInSales=false;
        item.netSales=item.isCancelled?0:Math.max(0,resolvedGross-item.cancelAmount-item.refundAmount);
      }
    }
  }
  return {item,issues,blockFee};
}
