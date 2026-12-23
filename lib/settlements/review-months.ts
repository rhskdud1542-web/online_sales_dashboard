import type { ReviewCase } from './review-model';

function validDate(value: string | null | undefined): value is string {
  if(!value||!/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(value))return false;
  const parsed=new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
}
export function reviewCasePaymentDate(row: ReviewCase) {
  const value=row.paymentDate!==undefined?row.paymentDate:row.reason==='payment_date_missing'?null:row.order?.date;
  return validDate(value)?value:null;
}
function orderMonth(row: ReviewCase) {
  // Order dates organize the review queue only; they never verify a payment date.
  const prefix=String(row.source.orderNo??'').trim().match(/^(\d{4})(\d{2})(\d{2})/);
  const date=prefix?`${prefix[1]}-${prefix[2]}-${prefix[3]}`:null;
  return validDate(date)?date.slice(0,7):null;
}
export function groupReviewCasesByMonth(rows: readonly ReviewCase[]) {
  const groups=new Map<string,ReviewCase[]>();
  for(const row of rows){
    const date=reviewCasePaymentDate(row),period=row.source.paymentPeriod;
    const periodMonth=period&&validDate(period.from)&&validDate(period.to)&&period.from<=period.to&&period.from.slice(0,7)===period.to.slice(0,7)?period.from.slice(0,7):null;
    const key=date?.slice(0,7)??orderMonth(row)??periodMonth??'unknown';
    groups.set(key,[...(groups.get(key)??[]),row]);
  }
  return [...groups].sort(([a],[b])=>a==='unknown'?1:b==='unknown'?-1:b.localeCompare(a)).map(([key,items])=>({
    key,label:key==='unknown'?'주문월 미확인':`${Number(key.slice(0,4))}년 ${Number(key.slice(5,7))}월`,
    rows:[...items].sort((a,b)=>(reviewCasePaymentDate(b)??'').localeCompare(reviewCasePaymentDate(a)??'')||a.key.localeCompare(b.key))
  }));
}
