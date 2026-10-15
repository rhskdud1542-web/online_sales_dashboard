import path from "node:path";
import { readLedger, writeLedger, withLedgerMutation } from "@/lib/storage/ledger";
import type { LocalSalesItem } from "@/lib/sales/local-store";
import { parsePaymentDate } from "@/lib/sales/parser";

export type ManualClaimValues = { type: "cancel" | "return" | "exchange"; state: "pending" | "completed" | "withdrawn"; requestedDate: string; refundTotal: number; note: string };
export type ManualClaim = ManualClaimValues & { itemId: string; revision: number; updatedAt: string; history: Array<ManualClaimValues & { revision: number; savedAt: string }> };
export type ClaimBase = { cancelAmount: number; refundAmount: number; isCancelled: boolean };
export class ManualClaimError extends Error { constructor(message: string, public status = 400) { super(message); } }
const directory = path.join(process.cwd(), "work", "local-data");
const file = path.join(directory, "manual-claims.json");
export async function readManualClaims(): Promise<ManualClaim[]> {
  try {
    const data = await readLedger<ManualClaim[]>("manual_claims", file, []);
    if (!Array.isArray(data) || data.some(row => !row.itemId || !Number.isSafeInteger(row.revision) || !["cancel", "return", "exchange"].includes(row.type) || !["pending", "completed", "withdrawn"].includes(row.state) || !Array.isArray(row.history) || !Number.isSafeInteger(row.refundTotal) || row.refundTotal < 0)) throw new Error("Invalid ledger");
    return data;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new ManualClaimError("직접 등록한 처리 내역을 읽지 못했습니다.", 500);
  }
}
export function applyManualClaims(items: LocalSalesItem[], claims: ManualClaim[]): LocalSalesItem[] {
  const lookup = new Map(claims.map(row => [row.itemId, row]));
  return items.map(item => {
    const claim = lookup.get(item.id);
    if (!claim) return item;
    const claimBase = { cancelAmount: item.cancelAmount, refundAmount: item.refundAmount, isCancelled: item.isCancelled };
    const result = { ...item, claimBase, manualClaim: claim };
    if (claim.state !== "completed" || claim.type === "exchange") return result;
    // The entered amount is the cumulative total, not another refund to add on each save.
    const total = Math.min(item.paidAmount, Math.max(item.cancelAmount + item.refundAmount, claim.refundTotal));
    return { ...result, cancelAmount: item.cancelAmount, refundAmount: Math.max(0, total - item.cancelAmount),
      isCancelled: item.isCancelled || (total > 0 && total >= item.paidAmount), netSales: item.isCancelled ? 0 : Math.max(0, item.paidAmount - total) };
  });
}
export function restoreClaimSource(item: LocalSalesItem): LocalSalesItem {
  const { manualClaim: _claim, claimBase, ...rest } = item;
  if (!claimBase) return rest;
  return { ...rest, ...claimBase, netSales: claimBase.isCancelled ? 0 : Math.max(0, item.paidAmount - claimBase.cancelAmount - claimBase.refundAmount) };
}
export async function saveManualClaim(item: LocalSalesItem, input: unknown) {
  if (!input || typeof input !== "object") throw new ManualClaimError("입력값을 확인하세요.");
  const value = input as Record<string, unknown>;
  if (!["cancel", "return", "exchange"].includes(String(value.type)) || !["pending", "completed", "withdrawn"].includes(String(value.state)) || typeof value.requestedDate !== "string" || parsePaymentDate(value.requestedDate) !== value.requestedDate || value.requestedDate > new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date())) throw new ManualClaimError("유형, 처리 상태, 요청일을 확인하세요.");
  if (typeof value.refundTotal !== "number" || !Number.isSafeInteger(value.refundTotal) || value.refundTotal < 0 || value.refundTotal > item.paidAmount || typeof value.note !== "string" || !value.note.trim() || value.note.length > 2000) throw new ManualClaimError("확정 환불금액 합계와 처리 메모를 확인하세요.");
  if ((value.state !== "completed" || value.type === "exchange") && value.refundTotal !== 0) throw new ManualClaimError("확정 환불금액은 취소·반품 완료 시에만 입력하세요.");
  const base = item.claimBase ?? item;
  if (value.state === "completed" && value.type !== "exchange" && value.refundTotal < base.cancelAmount + base.refundAmount) throw new ManualClaimError("원본의 취소·환불 합계보다 작게 입력할 수 없습니다.");
  const values: ManualClaimValues = { type: value.type as ManualClaimValues["type"], state: value.state as ManualClaimValues["state"], requestedDate: value.requestedDate, refundTotal: value.refundTotal, note: value.note.trim() };
  return withLedgerMutation("manual_claims", file, async () => {
    const records = await readManualClaims();
    const index = records.findIndex(row => row.itemId === item.id), previous = records[index];
    if (value.expectedRevision !== (previous?.revision ?? 0)) throw new ManualClaimError("다른 곳에서 변경된 내역입니다. 다시 조회하세요.", 409);
    const now = new Date().toISOString(), revision = (previous?.revision ?? 0) + 1;
    const record: ManualClaim = { ...values, itemId: item.id, revision, updatedAt: now, history: [...(previous?.history ?? []), { ...values, revision, savedAt: now }] };
    if (index >= 0) records[index] = record; else records.push(record);
    await writeLedger("manual_claims", file, records);
    return record;
  });
}
