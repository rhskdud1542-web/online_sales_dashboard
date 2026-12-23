import { getSupabaseAdmin } from '@/lib/supabase/server';
import { cloudStorageEnabled } from '@/lib/storage/mode';
import { readCloudVersions } from '@/lib/storage/cloud-transfer';
import { cachedRead } from '@/lib/storage/read-cache';
import { readSettlements } from './store';
import { currentSettlements, summarizeSettlements } from './model';
import { linkSettlements } from './linking';
import { readSettlementOrders } from './orders';

async function buildView() {
  const ledger = await readSettlements(), rows = currentSettlements(ledger);
  const links = linkSettlements(rows, await readSettlementOrders(rows));
  return { revision: ledger.revision, rows: rows.map(row => ({ ...row, link: links.get(row.key) })),
    uploads: ledger.uploads.map(({ rows, ...upload }) => ({ ...upload, registeredRows: rows.length })), summary: summarizeSettlements(rows) };
}

export async function readSettlementView() {
  if (!cloudStorageEnabled()) return buildView();
  const client = getSupabaseAdmin();
  for (let attempt = 0; attempt < 2; attempt++) {
    const before = await readCloudVersions(client);
    const version = JSON.stringify(before.map(row => [row.collection, row.revision]));
    const result = await cachedRead(`settlement-view:${process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''}:${version}`, buildView);
    const after = await readCloudVersions(client);
    if (version === JSON.stringify(after.map(row => [row.collection, row.revision]))) return result;
  }
  throw new Error('조회 중 자료가 변경되었습니다. 다시 불러와 주세요.');
}
