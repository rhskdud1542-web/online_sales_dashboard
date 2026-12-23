import type { LocalSalesItem } from "@/lib/sales/local-store";

export type ClaimType = "cancel" | "return" | "exchange" | "refund" | "other";
export type ClaimStage = "pending" | "exchange_completed" | "completed" | "review" | "withdrawn";
export const claimTypeLabels: Record<ClaimType, string> = { cancel: "취소", return: "반품", exchange: "교환", refund: "환불", other: "기타" };
export const claimStageLabels: Record<ClaimStage, string> = { pending: "요청·처리 중", exchange_completed: "교환 완료", completed: "취소·반품·환불 완료", review: "상태 확인 필요", withdrawn: "철회·종결" };

export function recipientNames(rawRow: Record<string, unknown>) {
  const keys = new Set(["수령인", "수령인명", "수취인", "수취인명", "받는분", "받는분성명", "받는사람", "받는사람이름", "배송받는사람"]);
  return [...new Set(Object.entries(rawRow).filter(([key]) => keys.has(key.replace(/\s+/g, "")))
    .map(([, value]) => String(value ?? "").trim()).filter(Boolean))].join(" / ");
}

export function matchesClaimSearch(row: Pick<LocalSalesItem, "orderNo" | "sourceItemId" | "productName" | "originalProductName" | "optionName" | "rawRow">, query: string) {
  const normalize = (value: string) => value.toLowerCase().replace(/\s+/g, "");
  const values = [row.orderNo ?? "", row.sourceItemId ?? "", row.productName, row.originalProductName ?? "", row.optionName ?? "", recipientNames(row.rawRow)];
  return values.some(value => normalize(value).includes(normalize(query)));
}

export function classifyClaim(row: Pick<LocalSalesItem, "orderStatus" | "isCancelled" | "cancelAmount" | "refundAmount" | "manualClaim" | "reviewExclusion">): { type: ClaimType; stage: ClaimStage } | null {
  if(row.reviewExclusion)return null;
  if (row.manualClaim) return { type: row.manualClaim.type, stage: row.manualClaim.state === "withdrawn" ? "withdrawn" : row.manualClaim.state === "pending" ? "pending" : row.manualClaim.type === "exchange" ? "exchange_completed" : "completed" };
  const status = row.orderStatus?.replace(/\s+/g, "") ?? "";
  if (!/취소|반품|교환|환불|클레임|주문무효/.test(status) && !row.isCancelled && !row.cancelAmount && !row.refundAmount) return null;
  const type: ClaimType = /교환/.test(status) ? "exchange" : /반품/.test(status) ? "return" : /환불/.test(status) ? "refund" : /취소|주문무효/.test(status) ? "cancel" : "other";
  // Do not infer completion from amounts: older imports may contain inferred cancellation amounts.
  let stage: ClaimStage = "review";
  if (/요청|접수|처리중|진행|대기|승인|철회|거부|보류/.test(status)) stage = "pending";
  else if (/완료|확정/.test(status)) stage = type === "exchange" ? "exchange_completed" : "completed";
  return { type, stage };
}
