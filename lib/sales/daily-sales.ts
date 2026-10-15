import { endOfMonth, format } from "date-fns";
import { enumerateDates } from "@/lib/sales/date-range";
import { channelCodes } from "@/lib/types";
import type { LocalSalesItem } from "@/lib/sales/local-store";

export function dailyMonthRange(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || Number(month.slice(0, 4)) < 1900) throw new Error("조회할 월을 확인하세요.");
  return { from: `${month}-01`, to: format(endOfMonth(new Date(`${month}-01T00:00:00`)), "yyyy-MM-dd") };
}
export function buildDailySales(items: LocalSalesItem[], month: string) {
  const range = dailyMonthRange(month);
  const channelTotals = Object.fromEntries(channelCodes.map(code => [code, 0]));
  const byDate = new Map(enumerateDates(range).map(date => [date, {
    date, channels: Object.fromEntries(channelCodes.map(code => [code, 0])), total: 0, orderCount: 0, itemRows: 0
  }]));
  const ordersByDate = new Map<string, Set<string>>();
  const orders = new Set<string>();
  let total = 0;
  for (const item of items) {
    const day = byDate.get(item.orderDate);
    if (!day || !channelCodes.includes(item.channelCode)) continue;
    day.itemRows++;
    if (item.isCancelled) continue;
    const amount = item.netSales;
    day.channels[item.channelCode] += amount;
    day.total += amount;
    channelTotals[item.channelCode] += amount;
    total += amount;
    const order = `${item.channelCode}|${item.orderNo ?? item.id}`;
    orders.add(order);
    const dailyOrders = ordersByDate.get(item.orderDate) ?? new Set<string>();
    dailyOrders.add(order); ordersByDate.set(item.orderDate, dailyOrders); day.orderCount = dailyOrders.size;
  }
  return { month, range, rows: [...byDate.values()], channelTotals, total, orderCount: orders.size };
}
