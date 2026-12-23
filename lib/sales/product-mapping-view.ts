import { getSupabaseAdmin } from '@/lib/supabase/server';
import { cloudStorageEnabled } from '@/lib/storage/mode';
import { readCloudRows, readCloudVersions } from '@/lib/storage/cloud-transfer';
import { cachedRead } from '@/lib/storage/read-cache';
import { readLocalDb } from './local-store';
import { readProductMappings } from './product-mapping-store';
import { menuProductNames, resolveProductName, type ProductMapping } from './products';
import { detectColumnMapping } from './columns';
import { channelCodes, type ChannelCode } from '@/lib/types';

type Item = { channelCode: string; productName: string; originalProductName?: string; optionName?: string | null };
type ErrorRow = { channelCode: string; errorCode: string; rawRow: Record<string, unknown> };
type Ledger = { mappings: ProductMapping[]; history: ProductMapping[] };

export function buildProductMappingView(ledger: Ledger, items: Item[], errors: ErrorRow[]) {
  const candidates = new Map<string, { channelCode: string; originalName: string; optionName: string; savedRows: number; errorRows: number }>();
  const keyOf = (channelCode: string, originalName: string, optionName: string) => JSON.stringify({ channelCode, originalName, optionName });
  function add(channelCode: string, originalName: string, optionName: string, isError: boolean) {
    if (!originalName.trim()) return;
    const value = { channelCode, originalName: originalName.trim(), optionName: optionName.trim() };
    const key = keyOf(value.channelCode, value.originalName, value.optionName);
    const candidate = candidates.get(key) ?? { ...value, savedRows: 0, errorRows: 0 };
    if (isError) candidate.errorRows++; else candidate.savedRows++;
    candidates.set(key, candidate);
  }
  for (const row of items) add(row.channelCode, row.originalProductName ?? row.productName, row.optionName ?? '', false);
  for (const row of errors) {
    if (row.errorCode !== 'unknown_product' || !channelCodes.includes(row.channelCode as ChannelCode)) continue;
    const columns = detectColumnMapping(Object.keys(row.rawRow), row.channelCode as ChannelCode);
    add(row.channelCode, String(row.rawRow[columns.productName ?? ''] ?? ''), String(row.rawRow[columns.optionName ?? ''] ?? ''), true);
  }
  const customMappings = new Map<string, ProductMapping>();
  for (const row of ledger.mappings) {
    const key = keyOf(row.channelCode, row.originalName, row.optionName);
    if (!customMappings.has(key)) customMappings.set(key, row);
    if (!candidates.has(key)) candidates.set(key, { channelCode: row.channelCode, originalName: row.originalName, optionName: row.optionName, savedRows: 0, errorRows: 0 });
  }
  return { ...ledger, menus: menuProductNames, candidates: [...candidates.values()].map(row => {
    const custom = customMappings.get(keyOf(row.channelCode, row.originalName, row.optionName));
    const resolved = custom ? { matched: true, productName: custom.productName } : resolveProductName(row.originalName, row.channelCode, row.optionName);
    return { ...row, productName: resolved.matched ? resolved.productName : '', status: custom ? 'manual' : resolved.matched ? 'automatic' : 'unmapped' };
  }) };
}

export async function readProductMappingView() {
  if (!cloudStorageEnabled()) {
    const ledger = await readProductMappings(), db = await readLocalDb();
    return buildProductMappingView(ledger, db.items, db.errors);
  }
  const client = getSupabaseAdmin();
  for (let attempt = 0; attempt < 2; attempt++) {
    const before = await readCloudVersions(client), version = JSON.stringify(before.map(row => [row.collection, row.revision]));
    const view = await cachedRead(`product-mapping-view:${process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''}:${version}`, async () => {
      const [ledger, items, errors] = await Promise.all([
        readProductMappings(),
        readCloudRows(client, 'hoonjang_sales_items', { pageSize: 1000, select: ['channelCode', 'originalProductName', 'productName', 'optionName'].map(key => `${key}:payload->${key}`).join(',') }),
        readCloudRows(client, 'hoonjang_upload_errors', { pageSize: 1000, equals: [{ column: 'payload->>errorCode', value: 'unknown_product' }], select: ['channelCode', 'errorCode', 'rawRow'].map(key => `${key}:payload->${key}`).join(',') })
      ]);
      return buildProductMappingView(ledger, items as Item[], errors as ErrorRow[]);
    });
    const after = await readCloudVersions(client);
    if (version === JSON.stringify(after.map(row => [row.collection, row.revision]))) return view;
  }
  throw new Error('조회 중 자료가 변경되었습니다. 다시 불러와 주세요.');
}
