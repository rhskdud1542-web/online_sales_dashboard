import { NextResponse } from "next/server";
import { getLocalAnalytics } from "@/lib/sales/local-analytics";
import { comparisonRange, resolveDateRange } from "@/lib/sales/date-range";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { searchParams } = new URL(request.url);
    const range = resolveDateRange("last3Months");
    const filters = id === "unknown" ? {} : { productId: id };
    const analytics = await getLocalAnalytics(range, comparisonRange(range, "previous"), filters);
    return NextResponse.json({ ...analytics, productName: searchParams.get("name") });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "상품 상세를 불러오지 못했습니다." }, { status: 500 });
  }
}
