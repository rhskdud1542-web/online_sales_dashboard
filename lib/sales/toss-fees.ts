import { normalizeColumnName } from './columns';

export function tossBenefitColumn(headers:string[]){return headers.find(header=>normalizeColumnName(header)===normalizeColumnName('받은혜택'));}
export function tossAmountColumn(headers:string[]){return headers.find(header=>normalizeColumnName(header)===normalizeColumnName('주문금액'));}
export function tossFeeRate(value:unknown):number|null {
  const key=String(value??'').replace(/\s+/g,'');
  if(['0%혜택','0%','수수료0%(상품광고)'].includes(key))return .033;
  if(['6%혜택','6%','수수료6%(배송인센티브)'].includes(key))return .099;
  return key==='혜택없음'?.121:null;
}
export function parseTossBenefitOverrides(value: unknown): Record<number, string> {
  if (value == null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('토스 혜택 선택을 확인하세요.');
  const result: Record<number, string> = {};
  for (const [row, benefit] of Object.entries(value)) {
    if (!/^\d+$/.test(row) || !Number.isSafeInteger(Number(row)) || Number(row) < 1 || typeof benefit !== 'string' || !['0% 혜택', '6% 혜택', '혜택 없음'].includes(benefit)) throw new Error('토스 혜택 선택을 확인하세요.');
    result[Number(row)] = benefit;
  }
  return result;
}
type FeeAwareSales={channelCode?:string;feeDeductedFromSales?:boolean;platformFeeRate?:number;platformFee?:number|null;buyerPaidAmount?:number;originalPaidAmount?:number;paidAmount:number;cancelAmount:number;refundAmount:number;isCancelled:boolean};
export const coupangFeeRate = .1166;
export function hasSalesFee(row:Pick<FeeAwareSales,'channelCode'|'feeDeductedFromSales'>){
  // Keep the legacy field as a calculation marker, not a dashboard deduction.
  return (row.channelCode==='toss'||row.channelCode==='coupang')&&row.feeDeductedFromSales===true;
}
export function customerPaidAmount(row:Pick<FeeAwareSales,'channelCode'|'feeDeductedFromSales'|'paidAmount'|'buyerPaidAmount'|'originalPaidAmount'>){
  if(row.channelCode==='naver'&&row.originalPaidAmount===undefined&&typeof row.buyerPaidAmount==='number'&&Number.isFinite(row.buyerPaidAmount))return row.buyerPaidAmount;
  return row.channelCode==='toss'&&row.feeDeductedFromSales?Math.max(0,row.paidAmount-1000):row.paidAmount;
}
export function tossFee(amount:number,rate:number){return Number(((amount-1000)*rate).toFixed(6));}
export function recalculateSales<T extends FeeAwareSales>(row:T){
  const deducted=hasSalesFee(row);
  const fee=deducted&&typeof row.platformFeeRate==='number'&&Number.isFinite(row.platformFeeRate)?Number((customerPaidAmount(row)*row.platformFeeRate).toFixed(6)):row.platformFee??0;
  const netSales=row.isCancelled?0:Math.max(0,row.paidAmount-row.cancelAmount-row.refundAmount);
  return {...row,...(deducted?{platformFee:fee}:{}),netSales};
}
