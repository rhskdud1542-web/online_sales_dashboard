import { NextResponse } from "next/server";
import { dateSchema, channelSchema } from "@/lib/operations/model";
import { readOperations } from "@/lib/operations/store";
import { analyzeProfit, compareProfit, type ProfitFilters } from "@/lib/operations/profit";
import { readLocalDb } from "@/lib/sales/local-store";
import { readFees } from "@/lib/sales/fee-store";
import { withCloudSnapshot } from "@/lib/storage/ledger";
import { comparisonRange } from "@/lib/sales/date-range";
import { operationFailure } from "@/lib/operations/http";
import { cloudStorageEnabled } from '@/lib/storage/mode';
import { withProfitScope } from '@/lib/sales/cloud-scope';
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const range = { from: dateSchema.parse(params.get("from")), to: dateSchema.parse(params.get("to")) };
    const comparisonEnabled = params.get("compare") !== "none";
    if (params.has("compare") && !["none", "period"].includes(params.get("compare")!)) return NextResponse.json({ error: "비교 방식을 확인하세요." }, { status: 400 });
    if (comparisonEnabled && params.has("compareFrom") !== params.has("compareTo")) return NextResponse.json({ error: "비교 시작일과 종료일을 함께 선택하세요." }, { status: 400 });
    const previousRange = !comparisonEnabled ? null : params.has("compareFrom") ? { from: dateSchema.parse(params.get("compareFrom")), to: dateSchema.parse(params.get("compareTo")) } : comparisonRange(range, "previous");
    for (const r of [range, ...(previousRange ? [previousRange] : [])]) if (r.from > r.to || Date.parse(r.to) - Date.parse(r.from) > 1096 * 86400000) return NextResponse.json({ error: "조회 기간은 최대 3년이며 시작일·종료일을 확인하세요." }, { status: 400 });
    const grain = params.get("grain") ?? "day";
    if (!["day", "week", "month"].includes(grain)) return NextResponse.json({ error: "집계 단위를 확인하세요." }, { status: 400 });
    const filters: ProfitFilters = { channel: params.get("channel") ?? "", product: params.get("product") ?? "", grain: grain as ProfitFilters["grain"], productId: params.get("productId") ?? undefined, status: params.get("status") ?? undefined, region: params.get("region") ?? undefined };
    if (filters.channel) channelSchema.parse(filters.channel);
    const calculate=async () => {
      const [state,db,fees]=await Promise.all([readOperations(),readLocalDb(),readFees()]);
      const current = analyzeProfit(db.items, state, fees, range, filters), previous = previousRange ? analyzeProfit(db.items, state, fees, previousRange, filters) : null;
      return NextResponse.json({ ...current, previous, comparison: previous ? compareProfit(current, previous) : null, comparisonEnabled, settings: state.settings });
    };
    return await (cloudStorageEnabled()?withProfitScope(range,previousRange,calculate):withCloudSnapshot(calculate));
  } catch (error) { return operationFailure(error); }
}
