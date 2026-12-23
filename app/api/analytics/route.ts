import { NextResponse } from "next/server";
import { comparisonRange, resolveDateRange, type CompareMode, type PeriodPreset } from "@/lib/sales/date-range";
import { getLocalAnalytics } from "@/lib/sales/local-analytics";
import { withCloudSnapshot } from "@/lib/storage/ledger";
import { cloudStorageEnabled } from "@/lib/storage/mode";
import { withDashboardScope } from "@/lib/sales/cloud-scope";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const preset = (searchParams.get("period") ?? "today") as PeriodPreset;
    const compare = (searchParams.get("compare") ?? "previous") as CompareMode;
    const range = resolveDateRange(preset, searchParams.get("from"), searchParams.get("to"));
    const previous=comparisonRange(range,compare);
    const filters={
      channelId: searchParams.get("channelId"),
      productId: searchParams.get("productId"),
      status: searchParams.get("status"),
      region: searchParams.get("region"),
      category: searchParams.get("category")
    };
    const data=cloudStorageEnabled()?await withDashboardScope(range,previous,latest=>getLocalAnalytics(range,previous,filters,false,latest),false):await withCloudSnapshot(()=>getLocalAnalytics(range,previous,filters,false));
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "집계 중 오류가 발생했습니다." }, { status: 500 });
  }
}
