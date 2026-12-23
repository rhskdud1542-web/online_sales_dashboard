import { addDays, differenceInCalendarDays, endOfMonth, format, startOfMonth } from "date-fns";
import { enumerateDates, type DateRange } from "@/lib/sales/date-range";
import { percentChange } from "@/lib/sales/normalize";
import { kpiWeekChange } from "@/lib/sales/dashboard-kpis";
import { readLocalDb, type LocalAdItem, type LocalSalesItem } from "@/lib/sales/local-store";
import { analyzeProfit } from "@/lib/operations/profit";
import { readOperations } from "@/lib/operations/store";
import { readFees } from "@/lib/sales/fee-store";
import { matchesNovemberNaverSettlement } from "@/lib/sales/settlement-reference";
import { novemberNaverAdjustment } from "@/lib/sales/november-naver-adjustments";

export interface LocalAnalyticsFilters {
  channelId?: string | null;
  productId?: string | null;
  status?: string | null;
  region?: string | null;
  category?: string | null;
}

export function summarize(rows: LocalSalesItem[]) {
  const activeRows = rows.filter((row) => !row.isCancelled);
  const orders = new Set(activeRows.map((row) => `${row.channelCode}|${row.orderNo ?? row.id}`));
  const grossSales = activeRows.reduce((sum, row) => sum + row.paidAmount, 0);
  const netSales = activeRows.reduce((sum, row) => sum + row.netSales, 0);
  const quantity = activeRows.reduce((sum, row) => sum + row.quantity, 0);
  const packCount = activeRows.reduce((sum, row) => sum + (row.packCount ?? row.quantity), 0);
  const unknownQuantityRows = activeRows.filter(row => row.quantityUnknown).length;
  const cancelRefundAmount = rows.reduce((sum, row) => sum + row.cancelAmount + row.refundAmount, 0);
  const discountAmount = activeRows.reduce((sum, row) => sum + row.discountAmount, 0);
  const orderCount = orders.size;
  const feeRows = activeRows.filter((row) => row.platformFee != null);
  const settlementRows = activeRows.filter((row) => row.expectedSettlement != null);
  return {
    activeRowCount: activeRows.length,
    feeRowCount: feeRows.length,
    platformFee: feeRows.length ? feeRows.reduce((sum, row) => sum + (row.platformFee ?? 0), 0) : null,
    settlementRowCount: settlementRows.length,
    expectedSettlement: settlementRows.length ? settlementRows.reduce((sum, row) => sum + (row.expectedSettlement ?? 0), 0) : null,
    grossSales,
    netSales,
    orderCount,
    quantity,
    packCount,
    unknownQuantityRows,
    averageOrderValue: orderCount ? netSales / orderCount : 0,
    averageUnitPrice: unknownQuantityRows ? null : packCount ? netSales / packCount : 0,
    cancelRefundAmount,
    discountAmount
  };
}

function summarizeAds(rows: LocalAdItem[]) {
  const adCost = rows.reduce((sum, row) => sum + row.adCost, 0);
  const adSales = rows.reduce((sum, row) => sum + row.adSales, 0);
  const clicks = rows.reduce((sum, row) => sum + row.clicks, 0);
  const impressions = rows.reduce((sum, row) => sum + row.impressions, 0);
  const orders = rows.reduce((sum, row) => sum + row.orders, 0);
  return { adCost, adSales, clicks, impressions, orders, roas: adCost ? (adSales / adCost) * 100 : null };
}

export function filterRows(rows: LocalSalesItem[], range: DateRange, filters: LocalAnalyticsFilters) {
  return rows.filter((row) => {
    if (row.orderDate < range.from || row.orderDate > range.to) return false;
    if (filters.channelId && row.channelCode !== filters.channelId) return false;
    if (filters.productId && row.productId !== filters.productId) return false;
    if (filters.status && row.orderStatus !== filters.status) return false;
    if (filters.region && row.region !== filters.region) return false;
    return true;
  });
}

function filterAds(rows: LocalAdItem[], range: DateRange, filters: LocalAnalyticsFilters) {
  return rows.filter((row) => {
    if (row.adDate < range.from || row.adDate > range.to) return false;
    if (filters.channelId && row.platform !== filters.channelId) return false;
    return true;
  });
}

function groupBy<T>(rows: T[], selector: (row: T) => string) {
  const map = new Map<string, T[]>();
  rows.forEach((row) => {
    const key = selector(row) || "미분류";
    map.set(key, [...(map.get(key) ?? []), row]);
  });
  return map;
}

function trendRows(rows: LocalSalesItem[], range: DateRange) {
  const byDate = groupBy(rows, (row) => row.orderDate);
  let previousGross = 0;
  return enumerateDates(range).map((date) => {
    const metric = summarize(byDate.get(date) ?? []);
    const day = { date, ...metric, dayOverDayRate: percentChange(metric.grossSales, previousGross) };
    previousGross = metric.grossSales;
    return day;
  });
}

function adTrendRows(rows: LocalAdItem[], range: DateRange) {
  const byDate = groupBy(rows, (row) => row.adDate);
  return enumerateDates(range).map((date) => ({ date, ...summarizeAds(byDate.get(date) ?? []) }));
}

function sameDayRange(date: string): DateRange {
  return { from: date, to: date };
}

function previousDay(date: string): DateRange {
  const previous = format(addDays(new Date(`${date}T00:00:00`), -1), "yyyy-MM-dd");
  return sameDayRange(previous);
}

function previousWeekSameDay(date: string): DateRange {
  const previous = format(addDays(new Date(`${date}T00:00:00`), -7), "yyyy-MM-dd");
  return sameDayRange(previous);
}

function monthRange(date: string): DateRange {
  const target = new Date(`${date}T00:00:00`);
  return { from: format(startOfMonth(target), "yyyy-MM-dd"), to: format(target, "yyyy-MM-dd") };
}

function monthlyForecast(monthToDateSales: number, latestDate: string) {
  const target = new Date(`${latestDate}T00:00:00`);
  const elapsed = Math.max(1, differenceInCalendarDays(target, startOfMonth(target)) + 1);
  const totalDays = differenceInCalendarDays(endOfMonth(target), startOfMonth(target)) + 1;
  return Math.round((monthToDateSales / elapsed) * totalDays);
}

export async function getLocalAnalytics(range: DateRange, compareRange: DateRange, filters: LocalAnalyticsFilters, includeProfit = false, latestDateOverride?:string|null) {
  const db = await readLocalDb();
  let platformProfit: { channels: ReturnType<typeof analyzeProfit>["channels"]; vatBasis: string } | null = null;
  let platformProfitError: string | null = null;
  if (includeProfit) {
    try {
      const state = await readOperations(), fees = await readFees();
      const profit = analyzeProfit(db.items, state, fees, range, { channel: filters.channelId ?? "", product: "", grain: "day", productId: filters.productId ?? undefined, status: filters.status ?? undefined, region: filters.region ?? undefined });
      platformProfit = { channels: profit.channels, vatBasis: state.settings.vatBasis };
    } catch {
      platformProfitError = "수익 자료를 불러오지 못했습니다. 수익분석에서 확인해 주세요.";
    }
  }
  const latestSalesDate =
    latestDateOverride ?? db.items.reduce<string | null>((latest, row) => (!latest || row.orderDate > latest ? row.orderDate : latest), null) ??
    format(new Date(), "yyyy-MM-dd");
  const rows = filterRows(db.items, range, filters);
  const chartMonth = new Date(`${range.to}T00:00:00`);
  const monthlyTrendRange = { from: format(startOfMonth(chartMonth), "yyyy-MM-dd"), to: format(endOfMonth(chartMonth), "yyyy-MM-dd") };
  const monthlyTrend = trendRows(filterRows(db.items, monthlyTrendRange, filters), monthlyTrendRange);
  const previousRows = filterRows(db.items, compareRange, filters);
  const adRows = filterAds(db.ads, range, filters);
  const current = summarize(rows);
  const previous = summarize(previousRows);
  const today = summarize(filterRows(db.items, sameDayRange(range.to), filters));
  const yesterdayRange = previousDay(range.to);
  const yesterday = summarize(filterRows(db.items, yesterdayRange, filters));
  const yesterdayTrendRange = { from: format(addDays(new Date(`${yesterdayRange.from}T00:00:00`), -6), "yyyy-MM-dd"), to: yesterdayRange.to };
  const yesterdayTrend = trendRows(filterRows(db.items, yesterdayTrendRange, filters), yesterdayTrendRange);
  const weekRange = { from: format(addDays(new Date(`${range.from}T00:00:00`), -7), "yyyy-MM-dd"), to: format(addDays(new Date(`${range.to}T00:00:00`), -7), "yyyy-MM-dd") };
  const weekRows = filterRows(db.items, weekRange, filters), week = summarize(weekRows);
  const yesterdayWeekRange = previousWeekSameDay(yesterdayRange.to);
  const yesterdayWeekRows = filterRows(db.items, yesterdayWeekRange, filters), yesterdayWeek = summarize(yesterdayWeekRows);
  const sameWeekday = summarize(filterRows(db.items, previousWeekSameDay(range.to), filters));
  const monthToDate = summarize(filterRows(db.items, monthRange(range.to), filters));
  const adSummary = summarizeAds(adRows);

  const previousByChannel = groupBy(previousRows, (row) => row.channelCode);
  const channels = [...groupBy(rows, (row) => row.channelCode).entries()]
    .map(([channelId, grouped]) => {
      const metric = summarize(grouped);
      const prev = summarize(previousByChannel.get(channelId) ?? []);
      return {
        channelId,
        channelName: grouped[0]?.channelName ?? channelId,
        ...metric,
        share: current.netSales ? (metric.netSales / current.netSales) * 100 : 0,
        cancelRefundRate: metric.grossSales ? (metric.cancelRefundAmount / metric.grossSales) * 100 : 0,
        changeRate: percentChange(metric.netSales, prev.netSales)
      };
    })
    .sort((a, b) => b.netSales - a.netSales);

  const previousByProduct = groupBy(previousRows, (row) => row.productName);
  const products = [...groupBy(rows, (row) => row.productName).entries()]
    .map(([productName, grouped]) => {
      const metric = summarize(grouped);
      const prev = summarize(previousByProduct.get(productName) ?? []);
      return {
        productId: grouped[0]?.productId,
        productName,
        ...metric,
        share: current.netSales ? (metric.netSales / current.netSales) * 100 : 0,
        changeRate: percentChange(metric.netSales, prev.netSales)
      };
    })
    .sort((a, b) => b.netSales - a.netSales);

  const cross = [...groupBy(rows, (row) => `${row.channelName}|${row.productName}`).entries()]
    .map(([key, grouped]) => {
      const [channelName, productName] = key.split("|");
      return { channelName, productName, ...summarize(grouped) };
    })
    .sort((a, b) => b.netSales - a.netSales);

  const adByType = [...groupBy(adRows, (row) => `${row.platform}|${row.adType}`).entries()]
    .map(([key, grouped]) => {
      const [platform, adType] = key.split("|");
      return { platform, adType, ...summarizeAds(grouped) };
    })
    .sort((a, b) => b.adCost - a.adCost);

  const latestUploadAt =
    [...db.uploads, ...db.adUploads]
      .filter((upload) => upload.status !== "deleted")
      .map((upload) => upload.createdAt)
      .sort()
      .at(-1) ?? null;

  return {
    range,
    compareRange,
    localMode: true,
    naverNovemberAdjustment: matchesNovemberNaverSettlement(range, filters) ? novemberNaverAdjustment(db.items) : null,
    latestSalesDate,
    latestUploadAt,
    platformProfit,
    platformProfitError,
    uploadStats: {
      completed: db.uploads.filter((upload) => upload.status === "completed").length + db.adUploads.filter((upload) => upload.status === "completed").length,
      failed: db.uploads.filter((upload) => upload.status === "failed").length + db.adUploads.filter((upload) => upload.status === "failed").length,
      duplicateRows:
        db.uploads.reduce((sum, upload) => sum + upload.duplicateRows, 0) +
        db.adUploads.reduce((sum, upload) => sum + upload.duplicateRows, 0)
    },
    kpi: {
      ...current,
      grossSalesChange: current.grossSales - previous.grossSales,
      grossSalesChangeRate: percentChange(current.grossSales, previous.grossSales),
      netSalesChange: current.netSales - previous.netSales,
      netSalesChangeRate: percentChange(current.netSales, previous.netSales),
      todaySales: today.netSales,
      yesterdaySales: yesterday.netSales,
      todayOrderCount: today.orderCount,
      yesterdayChangeRate: percentChange(today.netSales, yesterday.netSales),
      monthToDateSales: monthToDate.netSales,
      sameWeekdaySales: sameWeekday.netSales,
      sameWeekdayChangeRate: percentChange(today.netSales, sameWeekday.netSales),
      monthlyForecastSales: monthlyForecast(monthToDate.netSales, range.to),
      ...adSummary
    },
    previous,
    weeklyComparison: {
      range: weekRange,
      yesterdayRange: yesterdayWeekRange,
      netSales: kpiWeekChange(current.netSales, weekRows.length ? week.netSales : null),
      orders: kpiWeekChange(current.orderCount, weekRows.length ? week.orderCount : null),
      yesterdaySales: kpiWeekChange(yesterday.netSales, yesterdayWeekRows.length ? yesterdayWeek.netSales : null)
    },
    trend: trendRows(rows, range),
    yesterdayTrend,
    yesterdayTrendRange,
    monthlyTrend,
    monthlyTrendRange,
    adTrend: adTrendRows(adRows, range),
    channels,
    products,
    cross,
    adByType,
    daily: trendRows(rows, range)
  };
}
