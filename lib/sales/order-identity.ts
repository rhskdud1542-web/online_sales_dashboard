import { detectColumnMapping } from "@/lib/sales/columns";
import type { ParsedSalesRow } from "@/lib/types";

type IdentityRow = Pick<ParsedSalesRow, "sourceItemId" | "channelCode" | "orderNo" | "productName" | "optionName" | "orderDate" | "quantity" | "paidAmount" | "rawRow"> & { originalProductName?: string; originalPaidAmount?: number };

export function sourceItemId(raw: Record<string, unknown>, channel: string): string | null {
  const column = channel === "naver" ? "상품주문번호" : channel === "toss" ? "주문상품번호" : null;
  const value = column ? String(raw[column] ?? "").trim() : "";
  return value || null;
}

export function sourceOrderIdentity(row: IdentityRow) {
  const itemId = row.sourceItemId || sourceItemId(row.rawRow, row.channelCode);
  if (itemId) return JSON.stringify([row.channelCode, "item", itemId]);
  const mapping = detectColumnMapping(Object.keys(row.rawRow), row.channelCode);
  const name = row.originalProductName ?? String(row.rawRow[mapping.productName ?? ""] ?? row.productName);
  if (row.orderNo) return JSON.stringify([row.channelCode, "order", row.orderNo.trim(), name.trim(), (row.optionName ?? "").trim()]);
  return JSON.stringify([row.channelCode, "fallback", row.orderDate, name.trim(), (row.optionName ?? "").trim(), row.quantity, row.originalPaidAmount ?? row.paidAmount]);
}
