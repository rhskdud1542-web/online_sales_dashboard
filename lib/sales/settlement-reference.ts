import type { DateRange } from "./date-range";

export const novemberNaverSettlement = {
  from: "2026-11-01",
  to: "2026-11-30"
} as const;

type Filters = {
  channelId?: string | null;
  productId?: string | null;
  status?: string | null;
  region?: string | null;
  category?: string | null;
};

export function matchesNovemberNaverSettlement(range: DateRange, filters: Filters) {
  return range.from === novemberNaverSettlement.from && range.to === novemberNaverSettlement.to &&
    (!filters.channelId || filters.channelId === "naver") &&
    !filters.productId && !filters.status && !filters.region && !filters.category;
}

