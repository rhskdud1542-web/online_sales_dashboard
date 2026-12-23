import path from "node:path";
import { createHash } from "node:crypto";
import { readLedger, writeLedger, withLedgerMutation } from "@/lib/storage/ledger";
import { recalculateSales } from './toss-fees';

export interface PriceSource {
  channelCode?:string;feeDeductedFromSales?:boolean;platformFeeRate?:number;platformFee?:number|null;
  id: string; paidAmount: number; cancelAmount: number; refundAmount: number; isCancelled: boolean;
  originalPaidAmount?: number; priceRevision?: number;
  claimBase?: { cancelAmount: number; refundAmount: number; isCancelled: boolean };
}
export interface PriceChange {
  revision: number; before: number; after: number; reason: string; savedAt: string;
}
export interface PriceCorrection {
  itemId: string; sourceFingerprint: string; originalPaidAmount: number; paidAmount: number; revision: number; history: PriceChange[];
}
export class PriceError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
const directory = path.join(process.cwd(), "work", "local-data");
const file = path.join(directory, "sales-price-corrections.json");
export function priceFingerprint(row: PriceSource) {
  return createHash("sha256").update(JSON.stringify([row.id, row.originalPaidAmount ?? row.paidAmount, row.claimBase?.cancelAmount ?? row.cancelAmount, row.claimBase?.refundAmount ?? row.refundAmount, row.claimBase?.isCancelled ?? row.isCancelled])).digest("hex");
}
export async function readPriceCorrections(): Promise<PriceCorrection[]> {
  try {
    const data: unknown = await readLedger("price_corrections", file, []);
    if (!Array.isArray(data) || data.some(row => !row.itemId || typeof row.sourceFingerprint !== "string" || !Number.isSafeInteger(row.originalPaidAmount) || !Number.isSafeInteger(row.paidAmount) || row.paidAmount < 0 || !Number.isSafeInteger(row.revision) || !Array.isArray(row.history))) throw new Error("Invalid ledger");
    return data;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new PriceError("매출금액 수정 내역을 읽지 못했습니다. 기존 자료는 변경하지 않았습니다.", 500);
  }
}
export function applyPriceCorrections<T extends PriceSource & { netSales: number }>(items: T[], corrections: PriceCorrection[]) {
  const byId = new Map(corrections.map(row => [row.itemId, row]));
  return items.map(item => {
    const correction = byId.get(item.id);
    if (!correction || correction.sourceFingerprint !== priceFingerprint(item)) return item;
    return recalculateSales({ ...item, originalPaidAmount: correction.originalPaidAmount, paidAmount: correction.paidAmount,
      priceRevision: correction.revision, priceHistory: correction.history });
  });
}
export async function savePriceCorrection(item: PriceSource, input: unknown) {
  if (!input || typeof input !== "object") throw new PriceError("입력값을 확인하세요.");
  const value = input as Record<string, unknown>;
  if (typeof value.paidAmount !== "number" || !Number.isSafeInteger(value.paidAmount) || value.paidAmount < 0 || value.paidAmount > 100_000_000) throw new PriceError("결제금액은 0~1억원의 정수로 입력하세요.");
  if (typeof value.reason !== "string" || !value.reason.trim() || value.reason.length > 1000) throw new PriceError("수정 사유를 1~1,000자로 입력하세요.");
  if (!item.isCancelled && value.paidAmount < item.cancelAmount + item.refundAmount) throw new PriceError("결제금액이 취소·환불 합계보다 작습니다. 취소·환불 내역을 먼저 확인하세요.");
  const paidAmount = value.paidAmount, reason = value.reason.trim();
  if(item.channelCode==='toss'&&item.feeDeductedFromSales&&paidAmount<1000)throw new PriceError('토스 수수료 계산 대상 주문금액은 1,000원 이상으로 입력하세요.');
  return withLedgerMutation("price_corrections", file, async () => {
    const corrections = await readPriceCorrections();
    const index = corrections.findIndex(row => row.itemId === item.id);
    const previous = index >= 0 ? corrections[index] : undefined;
    if (previous && previous.sourceFingerprint !== priceFingerprint(item)) throw new PriceError("원본 주문이 변경됐습니다. 주문을 다시 확인하세요.", 409);
    if (value.expectedRevision !== (previous?.revision ?? 0)) throw new PriceError("다른 곳에서 수정한 주문입니다. 다시 불러온 뒤 수정하세요.", 409);
    const before = previous?.paidAmount ?? item.paidAmount;
    if (paidAmount === before) throw new PriceError("기존 금액과 같습니다.");
    const revision = (previous?.revision ?? 0) + 1;
    const correction: PriceCorrection = { itemId: item.id, sourceFingerprint: priceFingerprint(item),
      originalPaidAmount: previous?.originalPaidAmount ?? item.originalPaidAmount ?? item.paidAmount,
      paidAmount, revision,
      history: [...(previous?.history ?? []), { revision, before, after: paidAmount, reason, savedAt: new Date().toISOString() }] };
    if (index >= 0) corrections[index] = correction; else corrections.push(correction);
    await writeLedger("price_corrections", file, corrections);
    return correction;
  });
}
