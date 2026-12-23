import { NextResponse } from "next/server";
import { readLocalDb, withSalesMutation } from "@/lib/sales/local-store";
import { PriceError, savePriceCorrection } from "@/lib/sales/price-corrections";
import { channelCodes, type ChannelCode } from "@/lib/types";
import { detectColumnMapping } from "@/lib/sales/columns";
import { recoverOrderError, recoveryHash } from "@/lib/sales/recover-order-error";
import { StorageConflictError } from "@/lib/storage/ledger";
import { selfmallPaymentReviewCode } from "@/lib/sales/selfmall";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
function failure(error: unknown) {
  return NextResponse.json({ error: error instanceof PriceError || error instanceof StorageConflictError ? error.message : "주문 금액을 처리하지 못했습니다." }, { status: error instanceof PriceError || error instanceof StorageConflictError ? error.status : 500 });
}
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const channel = params.get("channel"), name = params.get("name"), option = params.get("option") ?? "";
    if (!channelCodes.includes(channel as ChannelCode) || !name) throw new PriceError("상품을 선택하세요.");
    const page = Number(params.get("page") ?? 1);
    if (!Number.isSafeInteger(page) || page < 1) throw new PriceError("페이지를 확인하세요.");
    const db = await readLocalDb();
    const rows = db.items.filter(row => row.channelCode === channel && (row.originalProductName ?? row.productName).trim() === name.trim() && (row.optionName ?? "").trim() === option.trim())
      .sort((a, b) => b.orderDate.localeCompare(a.orderDate) || a.id.localeCompare(b.id));
    const seen = new Set<string>();
    const errors = db.errors.flatMap(error => {
      if (error.errorCode === selfmallPaymentReviewCode || error.channelCode !== channel || !db.uploads.some(upload => upload.id === error.uploadId && upload.status !== "deleted")) return [];
      const mapping = detectColumnMapping(Object.keys(error.rawRow), channel as ChannelCode);
      if (String(error.rawRow[mapping.productName ?? ""] ?? "").trim() !== name.trim() || String(error.rawRow[mapping.optionName ?? ""] ?? "").trim() !== option.trim()) return [];
      const key = recoveryHash(error.uploadId, error.rowNumber);
      if (seen.has(key) || db.uploads.some(upload => upload.fileHash === key && upload.status === "completed")) return [];
      seen.add(key);
      return [{ id: error.id, rowNumber: error.rowNumber, fileName: error.fileName, orderNo: String(error.rawRow[mapping.orderNo ?? ""] ?? ""), message: error.errorMessage }];
    });
    return NextResponse.json({ errors, total: rows.length, page, orders: rows.slice((page - 1) * 30, page * 30).map(row => ({
      id: row.id, date: row.orderDate, orderNo: row.orderNo, sourceItemId: row.sourceItemId ?? null,
      quantity: row.quantityUnknown ? '미확인' : row.quantity, paidAmount: row.paidAmount, originalPaidAmount: row.originalPaidAmount ?? row.paidAmount,
      netSales: row.netSales, cancelAmount: row.cancelAmount, refundAmount: row.refundAmount,
      orderStatus: row.orderStatus, isCancelled: row.isCancelled, revision: row.priceRevision ?? 0, history: row.priceHistory ?? []
    })) });
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  try {
    return await withSalesMutation(async () => {
    const body = await request.json();
    if (body.errorId) return NextResponse.json({ recovered: await recoverOrderError(body) });
    if (typeof body.itemId !== "string") throw new PriceError("수정할 주문을 선택하세요.");
    const db = await readLocalDb();
    const item = db.items.find(row => row.id === body.itemId);
    if (!item) throw new PriceError("주문을 찾을 수 없습니다.", 404);
    const correction = await savePriceCorrection(item, body);
    return NextResponse.json({ correction });
    });
  } catch (error) { return failure(error); }
}
