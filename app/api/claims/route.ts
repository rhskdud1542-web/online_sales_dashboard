import { NextResponse } from "next/server";
import { readLocalDb, withSalesMutation } from "@/lib/sales/local-store";
import { classifyClaim, claimStageLabels, claimTypeLabels, recipientNames, matchesClaimSearch } from "@/lib/sales/claims";
import { channelCodes, type ChannelCode } from "@/lib/types";
import { parsePaymentDate } from "@/lib/sales/parser";
import { ManualClaimError, saveManualClaim } from "@/lib/sales/manual-claims";
import { StorageConflictError } from "@/lib/storage/ledger";
import { customerPaidAmount } from '@/lib/sales/toss-fees';
import { paginateClaimMonths } from '@/lib/sales/claim-months';
import { withCachedSnapshotRead } from '@/lib/storage/cached-snapshot';

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    return await withCachedSnapshotRead(() => readClaims(request));
  } catch {
    return NextResponse.json({ error: "취소·교환·반품 내역을 불러오지 못했습니다." }, { status: 500 });
  }
}

async function readClaims(request: Request) {
    const params = new URL(request.url).searchParams;
    const from = params.get("from") ?? "", to = params.get("to") ?? "", channel = params.get("channel") ?? "";
    const type = params.get("type") ?? "", stage = params.get("stage") ?? "", search = (params.get("search") ?? "").trim().toLowerCase();
    const page = Number(params.get("page") ?? "1");
    const monthPages: Record<string, number> = {};
    for (const [key, value] of params) {
      if (!key.startsWith('monthPage.')) continue;
      const month = key.slice(10), requested = Number(value);
      if (!/^(\d{4}-(0[1-9]|1[0-2])|unknown)$/.test(month) || !Number.isSafeInteger(requested) || requested < 1) {
        return NextResponse.json({ error: "월별 페이지를 확인하세요." }, { status: 400 });
      }
      monthPages[month] = requested;
    }
    if ((from && parsePaymentDate(from) !== from) || (to && parsePaymentDate(to) !== to) || (from && to && from > to) || (channel && !channelCodes.includes(channel as ChannelCode)) || (type && !(type in claimTypeLabels)) || (stage && !(stage in claimStageLabels)) || !Number.isSafeInteger(page) || page < 1) {
      return NextResponse.json({ error: "기간과 필터를 확인하세요." }, { status: 400 });
    }
    const db = await readLocalDb();
    if (params.get("mode") === "orders") {
      if (!search) return NextResponse.json({ total: 0, orders: [] });
      const orders = db.items.filter(row => (!channel || row.channelCode === channel) && matchesClaimSearch(row, search)).sort((a, b) => b.orderDate.localeCompare(a.orderDate));
      return NextResponse.json({ total: orders.length, orders: orders.slice((page - 1) * 20, page * 20).map(row => ({ id: row.id, date: row.orderDate, channelName: row.channelName, orderNo: row.orderNo, recipientName: recipientNames(row.rawRow), sourceItemId: row.sourceItemId, productName: row.productName, optionName: row.optionName, quantity: row.quantityUnknown ? '미확인' : row.quantity, paidAmount: row.channelCode==='naver'?customerPaidAmount(row):row.paidAmount, netSales: row.isCancelled ? 0 : row.netSales, manualClaim: row.manualClaim ?? null })) });
    }
    const uploads = new Map(db.uploads.map(row => [row.id, row]));
    const rows = db.items.flatMap(row => {
      const claim = classifyClaim(row);
      if (!claim || (from && row.orderDate < from) || (to && row.orderDate > to) || (channel && row.channelCode !== channel) || (type && claim.type !== type) || (stage && claim.stage !== stage)) return [];
      if (search && !matchesClaimSearch(row, search)) return [];
      return [{ id: row.id, date: row.orderDate, channel: row.channelCode, channelName: row.channelName, orderNo: row.orderNo, sourceItemId: row.sourceItemId ?? null,
        productName: row.productName, originalProductName: row.originalProductName ?? row.productName, optionName: row.optionName, quantity: row.quantityUnknown ? '미확인' : row.quantity,
        paidAmount: row.channelCode==='naver'?customerPaidAmount(row):row.paidAmount, cancelAmount: row.cancelAmount, refundAmount: row.refundAmount,
        netSales: row.isCancelled ? 0 : row.netSales, orderStatus: row.orderStatus, ...claim,
        uploadId: row.uploadId, fileName: uploads.get(row.uploadId)?.fileName ?? "", rawRow: row.rawRow, manualClaim: row.manualClaim ?? null }];
    }).sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
    const months = params.get('group') === 'month' ? paginateClaimMonths(rows, monthPages) : undefined;
    return NextResponse.json({ total: rows.length, page, ...(months ? { months } : {}), summary: { pending: rows.filter(row => row.stage === "pending").length,
      exchangeCompleted: rows.filter(row => row.stage === "exchange_completed").length,
      completed: rows.filter(row => row.stage === "completed").length, review: rows.filter(row => row.stage === "review").length,
      cancelRefund: rows.reduce((sum, row) => sum + row.cancelAmount + row.refundAmount, 0), netSales: rows.reduce((sum, row) => sum + row.netSales, 0) },
      rows: months ? [] : rows.slice((page - 1) * 50, page * 50) });
}

export async function POST(request: Request) {
  try {
    return await withSalesMutation(async () => {
    const input = await request.json();
    if (!input || typeof input.itemId !== "string") throw new ManualClaimError("주문을 선택하세요.");
    const db = await readLocalDb();
    const item = db.items.find(row => row.id === input.itemId);
    if (!item) throw new ManualClaimError("주문을 찾을 수 없습니다.", 404);
    return NextResponse.json({ claim: await saveManualClaim(item, input) });
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof ManualClaimError || error instanceof StorageConflictError ? error.message : "처리 내역을 저장하지 못했습니다." }, { status: error instanceof ManualClaimError || error instanceof StorageConflictError ? error.status : 500 });
  }
}
