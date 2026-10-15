import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { comparisonRange, resolveDateRange, type PeriodPreset } from "@/lib/sales/date-range";
import { getLocalAnalytics } from "@/lib/sales/local-analytics";
import { readLocalDb } from "@/lib/sales/local-store";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const period = (searchParams.get("period") ?? "today") as PeriodPreset;
    const range = resolveDateRange(period, searchParams.get("from"), searchParams.get("to"));
    const data = await getLocalAnalytics(range, comparisonRange(range, "previous"), {
      channelId: searchParams.get("channelId"),
      productId: searchParams.get("productId"),
      status: searchParams.get("status"),
      region: searchParams.get("region"),
      category: searchParams.get("category")
    });

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([{ 생성일시: new Date().toISOString(), 기간시작: range.from, 기간종료: range.to }]), "필터정보");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(data.daily), "일별매출");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(data.channels), "채널별매출");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(data.products), "상품별매출");
    const db = await readLocalDb();
    const orderRows = db.items
      .filter((item) => item.orderDate >= range.from && item.orderDate <= range.to)
      .map((item) => ({
        매출기준일: item.orderDate,
        주문번호: item.orderNo,
        판매채널: item.channelName,
        상품명: item.productName,
        옵션명: item.optionName,
        판매수량: item.quantity,
        실결제금액: item.paidAmount,
        취소금액: item.cancelAmount,
        환불금액: item.refundAmount,
        순매출: item.netSales,
        주문상태: item.orderStatus,
        지역: item.region
      }));
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(orderRows), "주문상세");
    const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="sales-dashboard-${range.from}-${range.to}.xlsx"`
      }
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "다운로드 생성 중 오류가 발생했습니다." }, { status: 500 });
  }
}
