import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { cloudStorageEnabled } from '@/lib/storage/mode';
import { getSupabaseAdmin } from '@/lib/supabase/server';
import { readLedger, writeLedger, withLedgerMutation, snapshotMetadata, StorageConflictError } from '@/lib/storage/ledger';
import { currentSettlements, emptySettlements, type SettlementLedger, type SettlementRow } from './model';
import type { SettlementPreview } from './parser';
const file = path.join(process.cwd(), 'work/local-data/naver-settlements.json');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const money = z.number().safe().min(-1e12).max(1e12);
const paymentPeriodSchema = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).refine(period => period.from <= period.to);
const rowSchema = z.object({ key: z.string(), orderNo: z.string(), itemOrderNo: z.string(), kind: z.enum(['상품주문','배송비']), status: z.enum(['일반정산','정산전 취소','정산후 취소']), productName: z.string(), basis: money, npay: money, linked: money, installment: money, basisDate: date, expectedDate: date, completedDate: date, taxDate: date, sourceRow: z.number().int().positive() });
const ledgerSchema = z.object({ version: z.literal(1), revision: z.number().int().nonnegative(), uploads: z.array(z.object({ id: z.string(), fileName: z.string(), fileHash: z.string(), uploadedAt: z.string(), deletedAt: z.string().nullable(), originalStored: z.boolean().default(false), paymentPeriod: paymentPeriodSchema.optional(), totalRows: z.number().int(), duplicateRows: z.number().int(), errors: z.array(z.object({ row: z.number(), message: z.string() })), rows: z.array(rowSchema) })) });
function validate(data: unknown): SettlementLedger { return ledgerSchema.parse(data); }
export class SettlementStoreError extends Error { constructor(message: string, public status = 400) { super(message); } }
async function cloudRead() {
  const result = await getSupabaseAdmin().from('hoonjang_storage_revisions').select('revision,metadata').eq('collection','confirmed_fees').single();
  if (result.error || !result.data) throw new SettlementStoreError('정산 저장소에 연결하지 못했습니다.', 503);
  return { revision: Number(result.data.revision), metadata: result.data.metadata as Record<string, unknown> };
}
export async function readSettlements(): Promise<SettlementLedger> {
  if (cloudStorageEnabled()) {
    const cached = snapshotMetadata('confirmed_fees');
    const metadata = cached ?? (await cloudRead()).metadata;
    return validate(metadata.naverSettlements ?? emptySettlements());
  }
  return validate(await readLedger('confirmed_fees', file, emptySettlements()));
}
export function importSettlementPreview(ledger: SettlementLedger, preview: SettlementPreview, mode: 'update' | 'skip') {
  if (ledger.uploads.some(upload => !upload.deletedAt && upload.fileHash === preview.fileHash)) return { fileDuplicate: true, added: 0, updated: 0, duplicates: preview.totalRows, errors: preview.errors.length };
  const existing = new Map(currentSettlements(ledger).map(row => [row.key, row]));
  const rows: SettlementRow[] = [], errors = [...preview.errors]; let added = 0, updated = 0, duplicates = preview.duplicateRows;
  for (const row of preview.rows) {
    const previous = existing.get(row.key);
    if (previous && previous.orderNo !== row.orderNo) { errors.push({ row: row.sourceRow, message: '기존 상품주문번호의 주문번호와 다릅니다.' }); continue; }
    const sameFinancial = previous && (['basis','npay','linked','installment','status'] as const).every(key => row[key] === previous[key]);
    // Dates from a different financial snapshot must not confirm a new amount.
    const merged = previous ? { ...row, basisDate: row.basisDate ?? (sameFinancial ? previous.basisDate : null), expectedDate: row.expectedDate ?? (sameFinancial ? previous.expectedDate : null), completedDate: row.completedDate ?? (sameFinancial ? previous.completedDate : null), taxDate: row.taxDate ?? (sameFinancial ? previous.taxDate : null) } : row;
    const equal = previous && Object.keys(row).filter(key => key !== 'sourceRow').every(key => merged[key as keyof SettlementRow] === previous[key as keyof SettlementRow]);
    if (previous && (mode === 'skip' || equal)) { duplicates++; continue; }
    rows.push(merged); if (previous) updated++; else added++;
  }
  if (!preview.totalRows) throw new SettlementStoreError('정산 데이터가 없습니다.');
  ledger.uploads.push({ id: randomUUID(), fileName: preview.fileName, fileHash: preview.fileHash, uploadedAt: new Date().toISOString(), deletedAt: null, rows, totalRows: preview.totalRows, duplicateRows: duplicates, errors });
  ledger.revision++;
  return { fileDuplicate: false, added, updated, duplicates, errors: errors.length };
}
async function mutate<T>(expectedRevision: number, callback: (ledger: SettlementLedger) => T) {
  if (cloudStorageEnabled()) {
    const cloud = await cloudRead(), ledger = validate(cloud.metadata.naverSettlements ?? emptySettlements());
    if (ledger.revision !== expectedRevision) throw new StorageConflictError();
    const result = callback(ledger); validate(ledger);
    if(ledger.revision===expectedRevision)return result;
    const saved = await getSupabaseAdmin().from('hoonjang_storage_revisions').update({ revision: cloud.revision + 1, metadata: { ...cloud.metadata, naverSettlements: ledger }, updated_at: new Date().toISOString() }).eq('collection','confirmed_fees').eq('revision',cloud.revision).select('revision');
    if (saved.error) throw new SettlementStoreError('정산 저장에 실패했습니다. 변경 내용은 반영되지 않았습니다.', 503);
    if (saved.data?.length !== 1) throw new StorageConflictError();
    return result;
  }
  return withLedgerMutation('confirmed_fees', file, async () => {
    const ledger = await readSettlements(); if (ledger.revision !== expectedRevision) throw new StorageConflictError();
    const result = callback(ledger); validate(ledger); if(ledger.revision!==expectedRevision)await writeLedger('confirmed_fees', file, ledger); return result;
  });
}
export async function saveSettlementFiles(previews: SettlementPreview[], mode: 'update' | 'skip', expectedRevision: number, archivedHashes: readonly string[] = [], paymentPeriod?: { from: string; to: string }) {
  if (paymentPeriod) paymentPeriodSchema.parse(paymentPeriod);
  const archived=new Set(archivedHashes);
  return mutate(expectedRevision, ledger => previews.map(preview => {
    const result=importSettlementPreview(ledger,preview,mode);
    if(paymentPeriod){
      const upload=ledger.uploads.find(row=>!row.deletedAt&&row.fileHash===preview.fileHash);
      if(upload&&JSON.stringify(upload.paymentPeriod)!==JSON.stringify(paymentPeriod)){
        upload.paymentPeriod={...paymentPeriod};if(result.fileDuplicate)ledger.revision++;
      }
    }
    if(archived.has(preview.fileHash)){
      const upload=ledger.uploads.find(row=>!row.deletedAt&&row.fileHash===preview.fileHash);
      if(upload&&!upload.originalStored){upload.originalStored=true;if(result.fileDuplicate)ledger.revision++;}
    }
    return {fileName:preview.fileName,...result};
  }));
}
export async function deleteSettlementUpload(id: string, expectedRevision: number) {
  return mutate(expectedRevision, ledger => {
    const upload = ledger.uploads.find(row => row.id === id && !row.deletedAt); if (!upload) throw new SettlementStoreError('삭제할 업로드를 찾지 못했습니다.',404);
    upload.deletedAt = new Date().toISOString(); ledger.revision++; return { deleted: true };
  });
}

