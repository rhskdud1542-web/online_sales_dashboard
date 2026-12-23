import type { LocalSalesItem } from '@/lib/sales/local-store';
import type { SettlementRow } from './model';
export type SettlementOrder = Pick<LocalSalesItem, 'id' | 'orderNo' | 'orderDate' | 'isCancelled'> & { sourceItemId?: string | null; rawRow?: Record<string, unknown>; salesConfirmation?: LocalSalesItem['salesConfirmation'] };
export type SettlementLink = { state: 'linked' | 'unmatched' | 'ambiguous' | 'cancelled'; itemIds: string[]; orderDate: string | null };
export function linkSettlement(row: SettlementRow, orders: SettlementOrder[]): SettlementLink {
  const matches = row.kind === '상품주문'
    ? orders.filter(item => String(item.sourceItemId || item.rawRow?.['상품주문번호'] || '') === row.itemOrderNo && (!item.orderNo || item.orderNo === row.orderNo))
    : orders.filter(item => item.orderNo === row.orderNo);
  if (!matches.length) return { state: 'unmatched', itemIds: [], orderDate: null };
  if(matches.every(item=>item.salesConfirmation&&!item.salesConfirmation.paymentDateVerified))return {state:matches.every(item=>item.isCancelled)?'cancelled':'linked',itemIds:matches.map(item=>item.id),orderDate:null};
  const dates = [...new Set(matches.map(item => item.orderDate))];
  if (dates.length !== 1 || row.kind === '상품주문' && matches.length !== 1) return { state: 'ambiguous', itemIds: matches.map(item => item.id), orderDate: null };
  return { state: matches.every(item => item.isCancelled) ? 'cancelled' : 'linked', itemIds: matches.map(item => item.id), orderDate: dates[0] };
}
export function linkSettlements(rows: SettlementRow[], orders: SettlementOrder[]) {
  const byItem = new Map<string, SettlementOrder[]>(), byOrder = new Map<string, SettlementOrder[]>();
  for (const item of orders) {
    const id = String(item.sourceItemId || item.rawRow?.['상품주문번호'] || '');
    if (id) byItem.set(id, [...(byItem.get(id) ?? []), item]);
    if (item.orderNo) byOrder.set(item.orderNo, [...(byOrder.get(item.orderNo) ?? []), item]);
  }
  return new Map(rows.map(row => [row.key, linkSettlement(row, (row.kind === '상품주문' ? byItem.get(row.itemOrderNo) : byOrder.get(row.orderNo)) ?? [])]));
}
