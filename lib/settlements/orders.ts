import { cloudStorageEnabled } from '@/lib/storage/mode';
import { getSupabaseAdmin } from '@/lib/supabase/server';
import { readCloudRows } from '@/lib/storage/cloud-transfer';
import { readLocalDb } from '@/lib/sales/local-store';
import type { SettlementRow } from './model';
import type { SettlementOrder } from './linking';
export async function readSettlementOrders(rows: SettlementRow[]): Promise<SettlementOrder[]> {
  if (!rows.length) return [];
  if (!cloudStorageEnabled()) return (await readLocalDb()).items.filter(item => item.channelCode === 'naver');
  const client = getSupabaseAdmin(), result = new Map<string, SettlementOrder>();
  const fields = ['salesConfirmation','id','orderNo','orderDate','isCancelled','sourceItemId'].map(key => `${key}:payload->${key}`).concat('rawId:payload->rawRow->>"상품주문번호"').join(',');
  const collect = (found: Record<string, unknown>[]) => {
    for (const row of found) result.set(String(row.id), { salesConfirmation: row.salesConfirmation as SettlementOrder['salesConfirmation'], id: String(row.id), orderNo: row.orderNo as string | null, orderDate: String(row.orderDate), isCancelled: Boolean(row.isCancelled), sourceItemId: String(row.sourceItemId || row.rawId || '') });
  };
  const orderIds = [...new Set(rows.map(row => row.orderNo))];
  const ids = [...new Set(rows.filter(row => row.kind === '상품주문').map(row => row.itemOrderNo))];
  // Large ledgers otherwise require three serial chains of small identity lookups.
  if (orderIds.length + ids.length > 600) {
    collect(await readCloudRows(client, 'hoonjang_sales_items', { select: fields, pageSize: 1000, equals: [{ column: 'channel_code', value: 'naver' }] }));
    return [...result.values()];
  }
  const find = async (column: string, values: string[]) => {
    for (let index = 0; index < values.length; index += 100) {
      const found = await readCloudRows(client,'hoonjang_sales_items',{ select: fields, equals: [{ column: 'channel_code', value: 'naver' }], filters: [{ column, values: values.slice(index,index+100) }] });
      collect(found);
    }
  };
  await Promise.all([find('order_no',orderIds),find('source_item_id',ids),find('payload->rawRow->>상품주문번호',ids)]);
  return [...result.values()];
}
