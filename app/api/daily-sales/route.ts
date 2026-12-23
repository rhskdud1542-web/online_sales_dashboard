import { NextResponse } from "next/server";
import { readLocalDb } from "@/lib/sales/local-store";
import { buildDailySales, dailyMonthRange } from "@/lib/sales/daily-sales";
import { parsePaymentDate } from "@/lib/sales/parser";
import { channelCodes, type ChannelCode } from "@/lib/types";
import { customerPaidAmount } from '@/lib/sales/toss-fees';

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const month = params.get("month") ?? "";
    let range;
    try { range = dailyMonthRange(month); } catch { return NextResponse.json({ error: "조회할 월을 확인하세요." }, { status: 400 }); }
    const date = params.get("date"), channel = params.get("channel") ?? "", page = Number(params.get("page") ?? 1);
    if ((date && (parsePaymentDate(date) !== date || date < range.from || date > range.to)) || (channel && !channelCodes.includes(channel as ChannelCode)) || !Number.isSafeInteger(page) || page < 1) return NextResponse.json({ error: "조회 조건을 확인하세요." }, { status: 400 });
    const db = await readLocalDb();
    if (!date) return NextResponse.json(buildDailySales(db.items, month));
    const items = db.items.filter(row => row.orderDate === date && (!channel || row.channelCode === channel)).sort((a, b) => (a.orderNo ?? a.id).localeCompare(b.orderNo ?? b.id) || a.id.localeCompare(b.id));
    return NextResponse.json({ date, channel, total: items.length, netSales: items.reduce((sum, row) => sum + (row.isCancelled ? 0 : row.netSales), 0),
      page, rows: items.slice((page - 1) * 50, page * 50).map(row => ({ id: row.id, channelName: row.channelName, orderNo: row.orderNo, sourceItemId: row.sourceItemId ?? null,
        productName: row.productName, optionName: row.optionName, quantity: row.quantityUnknown ? '미확인' : row.quantity, paidAmount: row.channelCode==='naver'?customerPaidAmount(row):row.paidAmount, cancelRefund: row.cancelAmount + row.refundAmount,
        netSales: row.isCancelled ? 0 : row.netSales, status: row.orderStatus, excluded: row.isCancelled, manuallyAdjusted: !!row.priceRevision || !!row.manualClaim })) });
  } catch { return NextResponse.json({ error: "일별 매출 상세를 불러오지 못했습니다." }, { status: 500 }); }
}
