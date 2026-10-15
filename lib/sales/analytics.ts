import type { SupabaseClient } from "@supabase/supabase-js";
import { enumerateDates, type DateRange } from "@/lib/sales/date-range";
import { percentChange } from "@/lib/sales/normalize";

export interface AnalyticsFilters {
  channelId?: string | null;
  productId?: string | null;
  status?: string | null;
  region?: string | null;
  category?: string | null;
}

interface SalesItemRow {
  id: string;
  order_id: string;
  channel_id: string;
  product_id: string | null;
  order_date: string;
  order_no: string | null;
  product_name: string;
  option_name: string | null;
  quantity: number;
  paid_amount: number;
  discount_amount: number;
  cancel_amount: number;
  refund_amount: number;
  net_sales: number;
  order_status: string | null;
  region: string | null;
  channels?: { name: string } | null;
  products?: { name: string; category: string | null } | null;
}

function emptyMetric() {
  return { grossSales: 0, netSales: 0, orderCount: 0, quantity: 0, averageOrderValue: 0, cancelRefundAmount: 0, discountAmount: 0 };
}

function summarize(rows: SalesItemRow[]) {
  const orders = new Set(rows.map((row) => row.order_no ?? row.order_id));
  const grossSales = rows.reduce((sum, row) => sum + Number(row.paid_amount ?? 0), 0);
  const netSales = rows.reduce((sum, row) => sum + Number(row.net_sales ?? 0), 0);
  const quantity = rows.reduce((sum, row) => sum + Number(row.quantity ?? 0), 0);
  const cancelRefundAmount = rows.reduce((sum, row) => sum + Number(row.cancel_amount ?? 0) + Number(row.refund_amount ?? 0), 0);
  const discountAmount = rows.reduce((sum, row) => sum + Number(row.discount_amount ?? 0), 0);
  const orderCount = orders.size;
  return { grossSales, netSales, orderCount, quantity, averageOrderValue: orderCount ? netSales / orderCount : 0, cancelRefundAmount, discountAmount };
}

async function fetchRows(supabase: SupabaseClient, range: DateRange, filters: AnalyticsFilters) {
  let query = supabase
    .from("sales_order_items")
    .select("id, order_id, channel_id, product_id, order_date, order_no, product_name, option_name, quantity, paid_amount, discount_amount, cancel_amount, refund_amount, net_sales, order_status, region, channels(name), products(name, category)")
    .gte("order_date", range.from)
    .lte("order_date", range.to);

  if (filters.channelId) query = query.eq("channel_id", filters.channelId);
  if (filters.productId) query = query.eq("product_id", filters.productId);
  if (filters.status) query = query.eq("order_status", filters.status);
  if (filters.region) query = query.eq("region", filters.region);
  if (filters.category) query = query.eq("products.category", filters.category);

  const { data, error } = await query.limit(20000);
  if (error) throw error;
  return (data ?? []) as unknown as SalesItemRow[];
}

function trendRows(rows: SalesItemRow[], range: DateRange) {
  const byDate = new Map<string, SalesItemRow[]>();
  rows.forEach((row) => byDate.set(row.order_date, [...(byDate.get(row.order_date) ?? []), row]));
  let previousGross = 0;
  return enumerateDates(range).map((date) => {
    const metric = summarize(byDate.get(date) ?? []);
    const day = { date, ...metric, dayOverDayRate: percentChange(metric.grossSales, previousGross) };
    previousGross = metric.grossSales;
    return day;
  });
}

function groupBy<T extends string | null>(rows: SalesItemRow[], selector: (row: SalesItemRow) => T) {
  const map = new Map<string, SalesItemRow[]>();
  rows.forEach((row) => {
    const key = selector(row) ?? "미분류";
    map.set(key, [...(map.get(key) ?? []), row]);
  });
  return map;
}

export async function getAnalytics(supabase: SupabaseClient, range: DateRange, compareRange: DateRange, filters: AnalyticsFilters) {
  const [rows, previousRows] = await Promise.all([fetchRows(supabase, range, filters), fetchRows(supabase, compareRange, filters)]);
  const current = summarize(rows);
  const previous = summarize(previousRows);

  const channelPrevious = groupBy(previousRows, (row) => row.channel_id);
  const channels = [...groupBy(rows, (row) => row.channel_id).entries()]
    .map(([channelId, grouped]) => {
      const metric = summarize(grouped);
      const prev = summarize(channelPrevious.get(channelId) ?? []);
      return {
        channelId,
        channelName: grouped[0]?.channels?.name ?? "미분류",
        ...metric,
        share: current.grossSales ? (metric.grossSales / current.grossSales) * 100 : 0,
        cancelRefundRate: metric.grossSales ? (metric.cancelRefundAmount / metric.grossSales) * 100 : 0,
        changeRate: percentChange(metric.netSales, prev.netSales)
      };
    })
    .sort((a, b) => b.netSales - a.netSales);

  const productPrevious = groupBy(previousRows, (row) => row.product_name);
  const products = [...groupBy(rows, (row) => row.product_name).entries()]
    .map(([productName, grouped]) => {
      const metric = summarize(grouped);
      const prev = summarize(productPrevious.get(productName) ?? []);
      return {
        productId: grouped[0]?.product_id,
        productName,
        ...metric,
        share: current.grossSales ? (metric.grossSales / current.grossSales) * 100 : 0,
        changeRate: percentChange(metric.netSales, prev.netSales)
      };
    })
    .sort((a, b) => b.netSales - a.netSales);

  return {
    range,
    compareRange,
    kpi: {
      ...current,
      grossSalesChange: current.grossSales - previous.grossSales,
      grossSalesChangeRate: percentChange(current.grossSales, previous.grossSales),
      netSalesChange: current.netSales - previous.netSales,
      netSalesChangeRate: percentChange(current.netSales, previous.netSales)
    },
    previous,
    trend: trendRows(rows, range),
    channels,
    products,
    daily: trendRows(rows, range)
  };
}
