import { NextResponse } from "next/server";
import { readLocalDb } from "@/lib/sales/local-store";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const date = searchParams.get("date");
    const db = await readLocalDb();
    const orders = db.items
      .filter((item) => !date || item.orderDate === date)
      .sort((a, b) => b.orderDate.localeCompare(a.orderDate))
      .slice(0, 1000)
      .map((item) => ({
        id: item.id,
        order_date: item.orderDate,
        order_no: item.orderNo,
        product_name: item.productName,
        original_product_name: item.originalProductName ?? item.productName,
        option_name: item.optionName,
        quantity: item.quantityUnknown ? '미확인' : item.quantity,
        paid_amount: item.paidAmount,
        discount_amount: item.discountAmount,
        cancel_amount: item.cancelAmount,
        refund_amount: item.refundAmount,
        net_sales: item.netSales,
        order_status: item.orderStatus,
        buyer_name: item.buyerName,
        region: item.region,
        channels: { name: item.channelName }
      }));
    return NextResponse.json({ orders });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "주문 상세를 불러오지 못했습니다." }, { status: 500 });
  }
}
