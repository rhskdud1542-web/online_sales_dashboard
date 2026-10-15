import path from "node:path";
import { readLedger, writeLedger, withLedgerMutation, withCloudSnapshot } from "@/lib/storage/ledger";
import { channelLabels } from "@/lib/sales/columns";
import { makeItemDedupeKey } from "@/lib/sales/parser";
import { sourceOrderIdentity } from "@/lib/sales/order-identity";
import { normalizeProductName } from "@/lib/sales/normalize";
import { resolveProductName } from "@/lib/sales/products";
import { readProductMappings } from "@/lib/sales/product-mapping-store";
import { applyPriceCorrections, readPriceCorrections, type PriceChange } from "@/lib/sales/price-corrections";
import { applyManualClaims, readManualClaims, restoreClaimSource, type ManualClaim, type ClaimBase } from "@/lib/sales/manual-claims";
import type { ChannelCode, ColumnMapping, ParsedAdRow, ParsedSalesRow, RowValidationError, UploadSummary } from "@/lib/types";

export type UploadMode = "append" | "replace_date" | "replace_file";
export type DuplicateAction = "skip" | "overwrite" | "cancel";

export interface LocalUpload {
  id: string;
  channelCode: ChannelCode;
  channelName: string;
  salesDate: string | null;
  salesDateFrom?: string | null;
  salesDateTo?: string | null;
  fileName: string;
  fileHash: string;
  fileNote: string | null;
  mode: UploadMode;
  duplicateAction: DuplicateAction;
  headers: string[];
  mapping: ColumnMapping;
  totalRows: number;
  insertedRows: number;
  duplicateRows: number;
  duplicateBreakdown?: { previousUpload: number; withinFile: number };
  errorRows: number;
  grossSales: number;
  netSales: number;
  status: "completed" | "deleted" | "failed";
  createdAt: string;
  deletedAt?: string;
}

export interface LocalAdUpload {
  id: string;
  fileName: string;
  fileHash: string;
  fileNote: string | null;
  totalRows: number;
  insertedRows: number;
  duplicateRows: number;
  errorRows: number;
  adCost: number;
  adSales: number;
  status: "completed" | "deleted" | "failed";
  createdAt: string;
  deletedAt?: string;
}

export interface LocalSalesItem {
  manualClaim?: ManualClaim;
  claimBase?: ClaimBase;
  originalPaidAmount?: number;
  priceRevision?: number;
  priceHistory?: PriceChange[];
  sourceItemId?: string | null;
  inflowPath?: string | null;
  platformFee?: number | null;
  expectedSettlement?: number | null;
  id: string;
  uploadId: string;
  channelCode: ChannelCode;
  channelName: string;
  orderDate: string;
  orderNo: string | null;
  productId: string;
  productName: string;
  originalProductName?: string;
  optionName: string | null;
  quantity: number;
  packCount: number;
  listAmount: number;
  discountAmount: number;
  shippingFee: number;
  paidAmount: number;
  cancelAmount: number;
  refundAmount: number;
  netSales: number;
  isCancelled: boolean;
  orderStatus: string | null;
  buyerId: string | null;
  buyerName: string | null;
  region: string | null;
  itemDedupeKey: string;
  rawRow: Record<string, unknown>;
  createdAt: string;
}

export interface LocalAdItem {
  id: string;
  uploadId: string;
  adDate: string;
  platform: "naver" | "coupang" | "unknown";
  adType: string;
  campaignName: string | null;
  impressions: number;
  clicks: number;
  orders: number;
  adCost: number;
  adSales: number;
  roas: number | null;
  adDedupeKey: string;
  rawRow: Record<string, unknown>;
  createdAt: string;
}

export interface LocalUploadError {
  id: string;
  uploadId: string;
  channelCode: ChannelCode | "ads";
  fileName: string;
  rowNumber: number;
  errorCode: string;
  errorMessage: string;
  rawRow: Record<string, unknown>;
  createdAt: string;
}

export interface LocalDatabase {
  uploads: LocalUpload[];
  adUploads: LocalAdUpload[];
  items: LocalSalesItem[];
  ads: LocalAdItem[];
  errors: LocalUploadError[];
}

export interface CommitLocalUploadInput {
  channelCode: ChannelCode;
  salesDate: string | null;
  fileName: string;
  fileHash: string;
  fileNote: string | null;
  mode: UploadMode;
  duplicateAction: DuplicateAction;
  mapping: ColumnMapping;
  headers: string[];
  rows: ParsedSalesRow[];
  errors: RowValidationError[];
}

export interface CommitLocalAdUploadInput {
  fileName: string;
  fileHash: string;
  fileNote: string | null;
  duplicateAction: DuplicateAction;
  rows: ParsedAdRow[];
  errors: RowValidationError[];
}

const dataDir = path.join(process.cwd(), "work", "local-data");
const dbPath = path.join(dataDir, "sales-dashboard.json");

export function withSalesMutation<T>(callback: () => Promise<T>): Promise<T> {
  return withLedgerMutation("sales", dbPath, callback);
}

function emptyDb(): LocalDatabase {
  return { uploads: [], adUploads: [], items: [], ads: [], errors: [] };
}

function normalizeDb(db: Partial<LocalDatabase>): LocalDatabase {
  return {
    uploads: db.uploads ?? [],
    adUploads: db.adUploads ?? [],
    items: (db.items ?? []).map((item) => ({
      ...item,
      packCount: item.packCount ?? item.quantity ?? 0,
      isCancelled: item.isCancelled ?? Boolean((item.cancelAmount ?? 0) + (item.refundAmount ?? 0))
    })) as LocalSalesItem[],
    ads: db.ads ?? [],
    errors: db.errors ?? []
  };
}

export async function readLocalDb(): Promise<LocalDatabase> {
  return withCloudSnapshot(readDatabase);
}

async function readDatabase(): Promise<LocalDatabase> {
  const db = normalizeDb(await readLedger("sales", dbPath, emptyDb()));
  const corrections = await readPriceCorrections();
  db.items = applyPriceCorrections(db.items, corrections);
  db.items = applyManualClaims(db.items, await readManualClaims());
  return db;
}

async function writeLocalDb(db: LocalDatabase) {
  // Keep original amounts in the source ledger; corrections are applied only when reading.
  const stored = { ...db, items: db.items.map(restoreClaimSource).map(item => {
    if (item.originalPaidAmount === undefined) return item;
    const { originalPaidAmount, priceRevision: _revision, priceHistory: _history, ...source } = item;
    return { ...source, paidAmount: originalPaidAmount, netSales: item.isCancelled ? 0 : Math.max(0, originalPaidAmount - item.cancelAmount - item.refundAmount) };
  }) };
  await writeLedger("sales", dbPath, stored);
}

function productId(productName: string) {
  return normalizeProductName(productName).replace(/[^a-z0-9가-힣]+/gi, "-").replace(/^-|-$/g, "") || "unknown";
}

function adDedupeKey(row: ParsedAdRow) {
  return [row.adDate, row.platform, row.adType, row.campaignName ?? "", row.adCost, row.adSales].join("|").toLowerCase();
}

export async function commitLocalUpload(input: CommitLocalUploadInput): Promise<UploadSummary & { uploadId: string; fileDuplicate?: boolean; duplicateBreakdown?: { previousUpload: number; withinFile: number } }> {
  return withLedgerMutation("sales", dbPath, () => commitUpload(input));
}

async function commitUpload(input: CommitLocalUploadInput): Promise<UploadSummary & { uploadId: string; fileDuplicate?: boolean; duplicateBreakdown?: { previousUpload: number; withinFile: number } }> {
  const db = await readLocalDb();
  const channelName = channelLabels[input.channelCode];
  const dates = input.rows.map((row) => row.orderDate).sort();
  const salesDateFrom = dates[0] ?? null;
  const salesDateTo = dates[dates.length - 1] ?? null;
  if (input.mode === "replace_date" && (!input.salesDate || input.rows.some((row) => row.orderDate !== input.salesDate))) {
    throw new Error("날짜 교체는 모든 행의 결제일이 선택 날짜와 일치할 때만 가능합니다.");
  }
  const existingFile = db.uploads.find(
    (upload) => upload.status !== "deleted" && upload.channelCode === input.channelCode && upload.fileHash === input.fileHash
  );

  if (existingFile && input.duplicateAction === "cancel") {
    throw new Error("동일한 파일이 이미 업로드되어 업로드를 취소했습니다.");
  }
  if (existingFile) {
    return {
      uploadId: existingFile.id,
      fileDuplicate: true,
      totalRows: input.rows.length + input.errors.length,
      insertedRows: 0,
      duplicateRows: input.rows.length,
      duplicateBreakdown: { previousUpload: input.rows.length, withinFile: 0 },
      errorRows: input.errors.length,
      grossSales: 0,
      netSales: 0
    };
  }

  if (input.mode === "replace_date" && input.salesDate) {
    const removedUploadIds = new Set(
      db.items
        .filter((item) => item.channelCode === input.channelCode && item.orderDate === input.salesDate)
        .map((item) => item.uploadId)
    );
    db.items = db.items.filter((item) => !(item.channelCode === input.channelCode && item.orderDate === input.salesDate));
    db.uploads = db.uploads.map((upload) =>
      removedUploadIds.has(upload.id) ? { ...upload, status: "deleted", deletedAt: new Date().toISOString() } : upload
    );
  }

  const uploadId = crypto.randomUUID();
  let insertedRows = 0;
  let duplicateRows = 0;
  const duplicateBreakdown = { previousUpload: 0, withinFile: 0 };
  let grossSales = 0;
  let netSales = 0;

  const incomingErrors: LocalUploadError[] = input.errors.map((error) => ({
    id: crypto.randomUUID(),
    uploadId,
    channelCode: input.channelCode,
    fileName: input.fileName,
    rowNumber: error.rowNumber,
    errorCode: error.code,
    errorMessage: error.message,
    rawRow: error.rawRow,
    createdAt: new Date().toISOString()
  }));

  const { mappings: productMappings } = await readProductMappings();
  // Match only rows that existed before this file. Consume one stored occurrence per input row.
  const previousRows = new Map<string, LocalSalesItem[]>();
  for (const item of db.items) {
    const identity = sourceOrderIdentity(item);
    const bucket = previousRows.get(identity) ?? [];
    bucket.push(item);
    previousRows.set(identity, bucket);
  }
  for (const incoming of input.rows) {
    const row = { ...incoming };
    const originalProductName = row.productName;
    const existing = previousRows.get(sourceOrderIdentity(row))?.shift();
    const product = resolveProductName(row.productName, row.channelCode, row.optionName, productMappings);
    row.productName = product.productName;
    const itemDedupeKey = makeItemDedupeKey(row);
    const existingIndex = existing ? db.items.findIndex(item => item.id === existing.id) : -1;

    if (existingIndex >= 0 && input.duplicateAction === "skip") {
      duplicateRows += 1;
      duplicateBreakdown.previousUpload++;
      continue;
    }
    if (existingIndex >= 0 && input.duplicateAction === "cancel") {
      throw new Error("중복 주문이 발견되어 이 파일의 등록을 취소했습니다.");
    }
    if (existingIndex >= 0 && input.duplicateAction === "overwrite") {
      db.items.splice(existingIndex, 1);
    }

    const itemNetSales = row.isCancelled ? 0 : Math.max(0, row.paidAmount - row.cancelAmount - row.refundAmount);
    db.items.push({
      sourceItemId: row.sourceItemId,
      inflowPath: row.inflowPath,
      platformFee: row.platformFee,
      expectedSettlement: row.expectedSettlement,
      id: existing?.id ?? crypto.randomUUID(),
      uploadId,
      channelCode: input.channelCode,
      channelName,
      orderDate: row.orderDate,
      orderNo: row.orderNo,
      productId: productId(row.productName),
      productName: row.productName,
      originalProductName: originalProductName === row.productName ? undefined : originalProductName,
      optionName: row.optionName,
      quantity: row.quantity,
      packCount: row.packCount,
      listAmount: row.listAmount,
      discountAmount: row.discountAmount,
      shippingFee: row.shippingFee,
      paidAmount: row.paidAmount,
      cancelAmount: row.cancelAmount,
      refundAmount: row.refundAmount,
      netSales: itemNetSales,
      isCancelled: row.isCancelled,
      orderStatus: row.orderStatus,
      buyerId: row.buyerId,
      buyerName: row.buyerName,
      region: row.region,
      itemDedupeKey,
      rawRow: row.rawRow,
      createdAt: new Date().toISOString()
    });
    insertedRows += 1;
    if (!row.isCancelled) grossSales += row.paidAmount;
    netSales += itemNetSales;
  }

  db.uploads.unshift({
    id: uploadId,
    channelCode: input.channelCode,
    channelName,
    salesDate: salesDateFrom === salesDateTo ? salesDateFrom : null,
    salesDateFrom,
    salesDateTo,
    fileName: input.fileName,
    fileHash: input.fileHash,
    fileNote: input.fileNote,
    mode: input.mode,
    duplicateAction: input.duplicateAction,
    headers: input.headers,
    mapping: input.mapping,
    totalRows: input.rows.length + input.errors.length,
    insertedRows,
    duplicateRows,
    duplicateBreakdown,
    errorRows: input.errors.length,
    grossSales,
    netSales,
    status: "completed",
    createdAt: new Date().toISOString()
  });
  db.errors.push(...incomingErrors);
  await writeLocalDb(db);

  return { uploadId, totalRows: input.rows.length + input.errors.length, insertedRows, duplicateRows, duplicateBreakdown, errorRows: input.errors.length, grossSales, netSales };
}

export async function commitLocalAdUpload(input: CommitLocalAdUploadInput) {
  return withLedgerMutation("sales", dbPath, () => commitAdUpload(input));
}

async function commitAdUpload(input: CommitLocalAdUploadInput) {
  const db = await readLocalDb();
  const existingFile = db.adUploads.find((upload) => upload.status !== "deleted" && upload.fileHash === input.fileHash);
  if (existingFile && input.duplicateAction === "cancel") {
    throw new Error("동일한 광고 파일이 이미 업로드되어 업로드를 취소했습니다.");
  }
  if (existingFile && input.duplicateAction === "skip") {
    return {
      uploadId: existingFile.id,
      totalRows: input.rows.length + input.errors.length,
      insertedRows: 0,
      duplicateRows: input.rows.length,
      errorRows: input.errors.length,
      adCost: 0,
      adSales: 0
    };
  }

  const uploadId = crypto.randomUUID();
  let insertedRows = 0;
  let duplicateRows = 0;
  let adCost = 0;
  let adSales = 0;

  const incomingErrors: LocalUploadError[] = input.errors.map((error) => ({
    id: crypto.randomUUID(),
    uploadId,
    channelCode: "ads",
    fileName: input.fileName,
    rowNumber: error.rowNumber,
    errorCode: error.code,
    errorMessage: error.message,
    rawRow: error.rawRow,
    createdAt: new Date().toISOString()
  }));

  for (const row of input.rows) {
    const key = adDedupeKey(row);
    const existingIndex = db.ads.findIndex((item) => item.adDedupeKey === key);
    if (existingIndex >= 0 && input.duplicateAction === "skip") {
      duplicateRows += 1;
      continue;
    }
    if (existingIndex >= 0 && input.duplicateAction === "overwrite") {
      db.ads.splice(existingIndex, 1);
    }
    db.ads.push({
      id: crypto.randomUUID(),
      uploadId,
      adDate: row.adDate,
      platform: row.platform,
      adType: row.adType,
      campaignName: row.campaignName,
      impressions: row.impressions,
      clicks: row.clicks,
      orders: row.orders,
      adCost: row.adCost,
      adSales: row.adSales,
      roas: row.roas,
      adDedupeKey: key,
      rawRow: row.rawRow,
      createdAt: new Date().toISOString()
    });
    insertedRows += 1;
    adCost += row.adCost;
    adSales += row.adSales;
  }

  db.adUploads.unshift({
    id: uploadId,
    fileName: input.fileName,
    fileHash: input.fileHash,
    fileNote: input.fileNote,
    totalRows: input.rows.length + input.errors.length,
    insertedRows,
    duplicateRows,
    errorRows: input.errors.length,
    adCost,
    adSales,
    status: "completed",
    createdAt: new Date().toISOString()
  });
  db.errors.push(...incomingErrors);
  await writeLocalDb(db);

  return { uploadId, totalRows: input.rows.length + input.errors.length, insertedRows, duplicateRows, errorRows: input.errors.length, adCost, adSales };
}

export async function deleteLocalUpload(uploadId: string) {
  return withLedgerMutation("sales", dbPath, () => deleteUpload(uploadId));
}

async function deleteUpload(uploadId: string) {
  const db = await readLocalDb();
  db.items = db.items.filter((item) => item.uploadId !== uploadId);
  db.ads = db.ads.filter((item) => item.uploadId !== uploadId);
  db.errors = db.errors.filter((error) => error.uploadId !== uploadId);
  db.uploads = db.uploads.map((upload) =>
    upload.id === uploadId ? { ...upload, status: "deleted", deletedAt: new Date().toISOString() } : upload
  );
  db.adUploads = db.adUploads.map((upload) =>
    upload.id === uploadId ? { ...upload, status: "deleted", deletedAt: new Date().toISOString() } : upload
  );
  await writeLocalDb(db);
}
