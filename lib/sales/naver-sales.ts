import { normalizeColumnName } from './columns';

export const naverSalesColumns=['최종 상품별 총 주문금액','최종 상품별 할인액','판매자 부담 할인액'] as const;
function amount(value:unknown){
  if(typeof value==='number')return Number.isSafeInteger(value)&&value>=0?value:Number.NaN;
  if(typeof value!=='string'||!value.trim())return Number.NaN;
  const text=value.replace(/[,\s₩원]/g,'');
  const number=/^\d+(?:\.0+)?$/.test(text)?Number(text):Number.NaN;
  return Number.isSafeInteger(number)?number:Number.NaN;
}
export function naverSalesAmounts(raw:Record<string,unknown>){
  const keys=new Map(Object.keys(raw).map(key=>[normalizeColumnName(key),key]));
  const columns=naverSalesColumns.map(name=>keys.get(normalizeColumnName(name)));
  const missing=naverSalesColumns.filter((_,index)=>!columns[index]);
  const [buyerPaid,totalDiscount,sellerDiscount]=columns.map(key=>key?amount(raw[key]):Number.NaN);
  const nonSellerDiscount=totalDiscount-sellerDiscount,sales=buyerPaid+nonSellerDiscount;
  const valid=!missing.length&&[buyerPaid,totalDiscount,sellerDiscount,nonSellerDiscount,sales].every(value=>Number.isSafeInteger(value)&&value>=0);
  return {valid,missing,buyerPaid,totalDiscount,sellerDiscount,nonSellerDiscount,sales};
}
