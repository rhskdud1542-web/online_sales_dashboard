import { normalizeColumnName } from "./columns";
import { parseMoney, text } from "./normalize";

const aliases={
  price:['판매가'],
  payment:['총 결제금액'],
  additional:['상품별 추가할인금액'],
  coupon:['쿠폰 할인금액(최종)','쿠폰할인금액'],
  app:['앱 상품할인 금액(최종)','앱상품할인금액'],
  points:['사용 적립금','사용적립금','적립금 사용액','적립금사용액','적립금 할인금액','포인트 사용액','포인트사용액'],
  paymentMethod:['결제수단','결제방법'],
  paymentStatus:['결제상태','입금상태','주문상태']
} as const;
const optionalColumns=new Set<keyof typeof aliases>(['points','paymentMethod','paymentStatus']);
export const selfmallPaymentReviewCode = 'selfmall_payment_review';
export function selfmallColumns(headers:string[]){
  const columns=Object.fromEntries(Object.entries(aliases).map(([key,names])=>[key,names.map(name=>headers.find(header=>normalizeColumnName(name)===normalizeColumnName(header))).find(Boolean)])) as Record<keyof typeof aliases,string|undefined>;
  return {columns,missing:Object.entries(columns).filter(([key,column])=>!column&&!optionalColumns.has(key as keyof typeof aliases)).map(([key])=>aliases[key as keyof typeof aliases][0])};
}
export function selfmallMoney(value:unknown,blankIsZero=false){
  if(text(value)===null)return blankIsZero?0:Number.NaN;
  const clean=String(value).replace(/[₩원,\s]/g,'');
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(clean)?parseMoney(value):Number.NaN;
}
export function selfmallPointInfo(rawRow:Record<string,unknown>,columns:ReturnType<typeof selfmallColumns>['columns'],gross?:number,otherDiscount=0){
  const explicit=columns.points?selfmallMoney(rawRow[columns.points],true):0;
  const method=text(columns.paymentMethod?rawRow[columns.paymentMethod]:null)??'';
  const payment=selfmallMoney(columns.payment?rawRow[columns.payment]:undefined);
  const pointPayment=/적립금|포인트/.test(method);
  const inferred=pointPayment&&payment===0&&Number.isFinite(gross)?Math.max(0,gross!-otherDiscount):0;
  return {amount:Number.isFinite(explicit)&&explicit>=0?Math.max(explicit,inferred):Number.NaN,confirmed:explicit>0||pointPayment};
}
export function selfmallOrderStates(rows:{rawRow:Record<string,unknown>;rowNumber:number}[],orderColumn:string|undefined,columns:ReturnType<typeof selfmallColumns>['columns']){
  const key=(row:typeof rows[number])=>text(orderColumn?row.rawRow[orderColumn]:null)??`missing-order-row:${row.rowNumber}`;
  const states=new Map<string,{zero:boolean;positive:boolean;unpaid:boolean;invalid:boolean;pointPayment:boolean}>();
  for(const row of rows){
    const state=states.get(key(row))??{zero:false,positive:false,unpaid:false,invalid:false,pointPayment:false},amount=selfmallMoney(columns.payment?row.rawRow[columns.payment]:undefined),points=selfmallPointInfo(row.rawRow,columns);
    const status=String(row.rawRow[columns.paymentStatus??'']??'').replace(/\s+/g,'');
    state.zero ||= amount===0;state.positive ||= amount>0;state.pointPayment ||= points.confirmed;
    state.unpaid ||= /^(미결제|미입금|결제대기|입금대기|결제전|입금전|결제실패)$/.test(status);
    state.invalid ||= !Number.isFinite(amount)||amount<0||!Number.isFinite(points.amount)||points.amount<0;states.set(key(row),state);
  }
  return {key,states};
}
