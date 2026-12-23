import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { comparisonRange, resolveDateRange, type PeriodPreset } from "@/lib/sales/date-range";
import { filterRows, getLocalAnalytics } from "@/lib/sales/local-analytics";
import { readLocalDb } from "@/lib/sales/local-store";
import { matchesNovemberNaverSettlement } from "@/lib/sales/settlement-reference";
import { cloudStorageEnabled } from '@/lib/storage/mode';
import { withDashboardScope } from '@/lib/sales/cloud-scope';
import { withCloudSnapshot } from '@/lib/storage/ledger';
import { dateSchema } from '@/lib/operations/model';
import { customerPaidAmount } from '@/lib/sales/toss-fees';
export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const period = (searchParams.get("period") ?? "today") as PeriodPreset;
    if(period==='custom'&&(!dateSchema.safeParse(searchParams.get('from')).success||!dateSchema.safeParse(searchParams.get('to')).success))return NextResponse.json({error:'다운로드 시작일과 종료일을 확인하세요.'},{status:400});
    const range = resolveDateRange(period, searchParams.get("from"), searchParams.get("to"));
    if(range.from>range.to)return NextResponse.json({error:'종료일은 시작일보다 빠를 수 없습니다.'},{status:400});
    const previous=comparisonRange(range,'previous');
    const filters = {
      channelId: searchParams.get("channelId"),
      productId: searchParams.get("productId"),
      status: searchParams.get("status"),
      region: searchParams.get("region"),
      category: searchParams.get("category")
    };
    const generate=async()=>{
    const data = await getLocalAnalytics(range, previous, filters);

    const workbook = XLSX.utils.book_new();
    const useSettlement = matchesNovemberNaverSettlement(range, filters);
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([{ 생성일시: new Date().toISOString(), 기간시작: range.from, 기간종료: range.to, 플랫폼:filters.channelId||'전체',상품:filters.productId||'전체',주문상태:filters.status||'전체',지역:filters.region||'전체',카테고리:filters.category||'전체' }]), "필터정보");
    if (useSettlement) {
      const orderSales = Number(data.channels.find((channel) => channel.channelId === "naver")?.netSales ?? 0);
      const adjustment = data.naverNovemberAdjustment ?? { count: 0, amount: 0 };
      const reconciliation = XLSX.utils.aoa_to_sheet([
        ["구분", "금액 (원)", "기준"],
        ["네이버 주문 순매출", orderSales, "저장된 주문 기준 · 고정 금액 보정 없음"],
        ["미등록 주문 별도 확인 금액", adjustment.amount, `미등록 ${adjustment.count}건 · 매출 합계 미포함`]
      ]);
      reconciliation["!cols"] = [{ wch: 36 }, { wch: 18 }, { wch: 68 }];
      for (const cell of ["B2", "B3"]) reconciliation[cell].z = "#,##0";
      XLSX.utils.book_append_sheet(workbook, reconciliation, "네이버 정산 대조");
    }
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(data.daily), "일별매출");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(data.channels), "채널별매출");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(data.products), "상품별매출");
    const db = await readLocalDb();
    const orderRows = filterRows(db.items,range,filters)
      .map((item) => ({
        매출기준일: item.orderDate,
        주문번호: item.orderNo,
        판매채널: item.channelName,
        상품명: item.productName,
        옵션명: item.optionName,
        판매수량: item.quantityUnknown ? '미확인' : item.quantity,
        실결제금액: item.channelCode==='naver'?customerPaidAmount(item):item.paidAmount,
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
        "Content-Disposition": `attachment; filename="sales-dashboard-${range.from}-${range.to}.xlsx"`,
        "Cache-Control":"private, no-store",
        "X-Content-Type-Options":"nosniff"
      }
    });
    };
    return await (cloudStorageEnabled()?withDashboardScope(range,previous,()=>generate()):withCloudSnapshot(generate));
  } catch (error) {
    return NextResponse.json({ error: "매출 엑셀을 생성하지 못했습니다. 잠시 후 다시 시도하세요." }, { status: 503 });
  }
}
