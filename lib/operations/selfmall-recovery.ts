import type { LocalSalesItem } from '@/lib/sales/local-store';
import { normalizeColumnName } from '@/lib/sales/columns';
import { selfmallColumns, selfmallMoney } from '@/lib/sales/selfmall';

type Raw=Record<string,unknown>;
type Provenance={sourceFile:string;sourceHash:string;restoredAt:string};
function value(raw:Raw,name:string){const key=Object.keys(raw).find(key=>normalizeColumnName(key)===normalizeColumnName(name));return key===undefined?undefined:raw[key];}
function identity(raw:Raw){
  const order=String(value(raw,'주문번호')??'').trim(),name=String(value(raw,'주문상품명')??'').trim();
  const quantity=selfmallMoney(value(raw,'수량')),price=selfmallMoney(value(raw,'판매가'));
  return order&&name&&Number.isFinite(quantity)&&quantity>0&&Number.isFinite(price)&&price>=0?JSON.stringify([order,name,String(value(raw,'옵션')??'').trim(),quantity,price]):null;
}
export function buildSelfmallRecovery(items:LocalSalesItem[],rows:Raw[],provenance:Provenance){
  const candidates=new Map<string,{fields:Raw;sourceRow:number}[]>(),counts=new Map<string,number>();
  for(const [index,raw] of rows.entries()){
    const key=identity(raw),spec=selfmallColumns(Object.keys(raw));if(!key||spec.missing.length)continue;
    const columns=spec.columns,fields:Raw={};
    for(const column of Object.values(columns))if(column)fields[column]=raw[column];
    const discounts=[columns.additional,columns.coupon,columns.app].map(column=>selfmallMoney(raw[column!],true));
    const price=selfmallMoney(raw[columns.price!]),payment=selfmallMoney(raw[columns.payment!]),quantity=selfmallMoney(value(raw,'수량'));
    if(!Number.isFinite(payment)||payment<0||discounts.some(n=>!Number.isFinite(n)||n<0)||discounts.reduce((s,n)=>s+n,0)>price*quantity)continue;
    const canonical:Raw={'판매가':price,'총 결제금액':payment,'상품별 추가할인금액':discounts[0],'쿠폰 할인금액(최종)':discounts[1],'앱 상품할인 금액(최종)':discounts[2]};
    const list=candidates.get(key)??[];list.push({fields:canonical,sourceRow:index+2});candidates.set(key,list);
  }
  for(const item of items)if(item.channelCode==='selfmall'){const key=identity(item.rawRow);if(key)counts.set(key,(counts.get(key)??0)+1);}
  const stats={recovered:0,complete:0,unmatched:0,ambiguous:0},changedIds:string[]=[];
  const updated=items.map(item=>{
    if(item.channelCode!=='selfmall')return item;
    const existing={...item.profitSourceSupplement?.fields,...item.rawRow};
    if(!selfmallColumns(Object.keys(existing)).missing.length){stats.complete++;return item;}
    const key=identity(item.rawRow),matches=key?candidates.get(key):undefined;
    if(!key||!matches?.length){stats.unmatched++;return item;}
    if(matches.length<(counts.get(key)??0)||new Set(matches.map(row=>JSON.stringify(row.fields))).size!==1){stats.ambiguous++;return item;}
    const fields={...item.profitSourceSupplement?.fields};
    for(const [name,amount] of Object.entries(matches[0].fields))if(value(existing,name)===undefined)fields[name]=amount;
    if(selfmallColumns(Object.keys({...fields,...item.rawRow})).missing.length){stats.unmatched++;return item;}
    stats.recovered++;changedIds.push(item.id);
    return {...item,profitSourceSupplement:{...provenance,sourceRow:matches[0].sourceRow,fields}};
  });
  return {items:updated,stats,changedIds};
}
