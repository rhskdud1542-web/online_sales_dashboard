import { summarizeSettlements, type SettlementRow } from './model';

export function groupDailySettlements<T extends SettlementRow>(rows:T[], dateFor:(row:T)=>string|null, dates:readonly string[] = []) {
  const grouped=new Map<string|null,T[]>(dates.map(date=>[date,[]]));
  for(const row of rows){
    const date=dateFor(row);
    const existing=grouped.get(date);
    if(existing)existing.push(row);else grouped.set(date,[row]);
  }
  return [...grouped].sort(([a],[b])=>a===null?1:b===null?-1:a.localeCompare(b)).map(([date,items])=>({date,items,summary:summarizeSettlements(items)}));
}
