import { format, startOfWeek } from "date-fns";
import type { LocalSalesItem } from "@/lib/sales/local-store";
import type { FeeRecord } from "@/lib/sales/fee-store";
import type { DateRange } from "@/lib/sales/date-range";
import { enumerateDates } from "@/lib/sales/date-range";
import { channelLabels } from "@/lib/sales/columns";
import { costLabels, productKey, type Operations, type CostKind, type Expense, type CostRule } from "./model";
import { customerPaidAmount, hasSalesFee } from '@/lib/sales/toss-fees';
import { resolveProfitSource, unpaidProfitOrders } from './profit-sources';
import { settlementFee, isCancelledSettlement } from '@/lib/settlements/model';
import { linkSettlements } from '@/lib/settlements/linking';

export type ProfitFilters = { channel: string; product: string; grain: "day" | "week" | "month"; productId?: string; status?: string; region?: string };
type Costs = Record<CostKind, number>;
const blankCosts = (): Costs => ({ discount: 0, product: 0, fee: 0, advertising: 0, shipping: 0, packaging: 0, other: 0 });
export interface ProfitMetric { revenue: number; netRevenue?: number; costs: Costs; cost: number; margin: number; rate: number | null; missing: string[]; provisional: boolean; rows: number; unallocated: number; tossDiscount?: number; pointDiscount?: number }
interface Line { item: LocalSalesItem; key: string; revenue: number; netRevenue: number; costs: Costs; missing: Set<string>; estimated: boolean; tossDiscount: number; pointDiscount: number; blockFee: boolean }
export function profitBucket(date: string, grain: ProfitFilters["grain"]) {
  return grain === "month" ? date.slice(0, 7) : grain === "week" ? format(startOfWeek(new Date(`${date}T00:00:00`), { weekStartsOn: 1 }), "yyyy-MM-dd") : date;
}
function vat(amount: number, included: boolean, rate: number | null, state: Operations, missing: Set<string>) {
  if (amount === 0) return 0;
  if ((state.settings.vatBasis === "included") === included) return amount;
  if (rate === null) { missing.add("부가세율 미확인"); return amount; }
  return state.settings.vatBasis === "excluded" ? amount / (1 + rate / 100) : amount * (1 + rate / 100);
}
function matchesExpense(entry: Expense, item: LocalSalesItem, key: string) {
  return entry.date <= item.orderDate && (entry.coverageTo ?? entry.date) >= item.orderDate && (!entry.channelCode || entry.channelCode === item.channelCode) && (!entry.productKey || entry.productKey === key);
}
function findRule(rules: CostRule[], line: Line, kind: CostKind) {
  return rules.filter(rule => rule.kind === kind && rule.from <= line.item.orderDate && (!rule.to || rule.to >= line.item.orderDate) && (!rule.channelCode || rule.channelCode === line.item.channelCode) && (!rule.productKey || rule.productKey === line.key))
    .sort((a, b) => Number(!!b.productKey) * 2 + Number(!!b.channelCode) - Number(!!a.productKey) * 2 - Number(!!a.channelCode))[0];
}
function metric(lines: Line[]): ProfitMetric {
  const costs = blankCosts(), missing = new Set<string>();
  let revenue = 0, netRevenue = 0, tossDiscount = 0, pointDiscount = 0;
  for (const line of lines) {
    revenue += line.revenue;
    netRevenue += line.netRevenue;
    tossDiscount += line.tossDiscount;
    pointDiscount += line.pointDiscount;
    for (const key of Object.keys(costs) as CostKind[]) costs[key] += line.costs[key];
    for (const issue of line.missing) missing.add(issue);
  }
  const cost = Object.values(costs).reduce((sum, value) => sum + value, 0), margin = revenue - cost;
  return { revenue, netRevenue, costs, cost, margin, rate: netRevenue === 0 ? null : margin / netRevenue * 100, missing: [...missing], provisional: missing.size > 0 || lines.some(line => line.estimated), rows: lines.length, unallocated: 0, tossDiscount, pointDiscount };
}
function charge(target: ProfitMetric, kind: CostKind, amount: number, issues: Set<string>, unallocated = false) {
  target.costs[kind] += amount; target.cost += amount; target.margin = target.revenue - target.cost;
  const netRevenue=target.netRevenue??target.revenue;
  target.rate = netRevenue === 0 ? null : target.margin / netRevenue * 100;
  target.missing = [...new Set([...target.missing, ...issues])]; target.provisional ||= issues.size > 0;
  if (unallocated) target.unallocated += amount;
}
function discountTreatment(item:LocalSalesItem,state:Operations){
  if(item.channelCode==='naver'&&item.discountIncludedInSales===true)return 'included';
  if(item.channelCode==='toss'&&hasSalesFee(item))return 'included';
  if(item.channelCode==='selfmall'&&typeof item.discountIncludedInSales==='boolean')return item.discountIncludedInSales?'included':'subtract';
  return state.settings.discountTreatment[item.channelCode]??'unknown';
}
function revenueBeforeFee(item:LocalSalesItem){
  // Toss's fixed sale discount belongs to profit revenue, never dashboard sales.
  return hasSalesFee(item)?Math.max(0,customerPaidAmount(item)-item.cancelAmount-item.refundAmount):item.netSales;
}
export function analyzeProfit(items: LocalSalesItem[], state: Operations, fees: FeeRecord[], range: DateRange, filters: ProfitFilters) {
  const warnings = new Set<string>();
  const settlementRows=state.settlementRows??[],links=linkSettlements(settlementRows,items.filter(item=>item.channelCode==='naver'));
  const itemFees=new Map<string,number>();
  const cancelledSettlementItems=new Set<string>();
  for(const row of settlementRows){const link=links.get(row.key)!;if(row.kind==='상품주문'&&link.state==='linked'){itemFees.set(link.itemIds[0],row.status==='일반정산'?settlementFee(row):0);if(isCancelledSettlement(row))cancelledSettlementItems.add(link.itemIds[0]);}}
  const unpaid=unpaidProfitOrders(items);
  const fullLines: Line[] = items.filter(row => !row.isCancelled && !(row.channelCode==='selfmall'&&row.orderNo&&unpaid.has(row.orderNo)) && row.orderDate >= range.from && row.orderDate <= range.to).map(original => {
    const {item,issues,blockFee}=resolveProfitSource(original);
    if(itemFees.has(item.id))item.platformFee=itemFees.get(item.id)!;
    const missing = new Set<string>(issues), treatment = discountTreatment(item,state);
    if(item.quantityUnknown)missing.add('판매수량·원가 확인 필요');
    if(cancelledSettlementItems.has(item.id))missing.add('취소 정산 주문의 매출 취소 반영 확인 필요');
    if (treatment === "unknown" && item.discountAmount) missing.add("판매자 할인 반영 기준 미확인");
    const net = Math.max(0, revenueBeforeFee(item) - (treatment === "subtract" ? item.discountAmount : 0));
    const gross = hasSalesFee(item)?Math.max(0,item.paidAmount-item.cancelAmount-item.refundAmount):Math.max(0,item.netSales);
    const revenue=vat(gross,true,state.settings.salesVatRate,state,missing);
    const netRevenue=vat(net,true,state.settings.salesVatRate,state,missing);
    const costs=blankCosts();costs.discount=revenue-netRevenue;
    const tossDiscount=item.channelCode==='toss'&&hasSalesFee(item)?vat(item.paidAmount-customerPaidAmount(item),true,state.settings.salesVatRate,state,missing):0;
    const pointDiscount=treatment==='subtract'?Math.min(costs.discount,vat(item.pointAmount??0,true,state.settings.salesVatRate,state,missing)):0;
    return { item, key: productKey(item.productId, item.optionName), revenue, netRevenue, costs, missing, estimated: false, tossDiscount, pointDiscount, blockFee };
  });
  const periodFees = fees.filter(fee => fee.from <= range.to && fee.to >= range.from);
  const usableFees = periodFees.filter(fee => {
    if (fee.from < range.from || fee.to > range.to) { warnings.add("조회 기간에 일부만 포함되는 확정 수수료는 임의로 나누지 않았습니다. 원본 수수료 또는 기본 요율로 잠정 계산합니다."); return false; }
    if (state.expenses.some(entry => entry.kind === "fee" && entry.channelCode === fee.channelCode && entry.date >= fee.from && entry.date <= fee.to)) {
      warnings.add("직접 입력한 수수료와 기간이 겹치는 수수료·정산 내역은 중복 차감하지 않았습니다. 누락 기간을 확인하세요."); return false;
    }
    return true;
  });
  for (const line of fullLines) {
    for (const kind of ["product", "fee", "shipping", "packaging"] as const) {
      const explicit = state.expenses.some(entry => entry.kind === kind && matchesExpense(entry, line.item, line.key) && (kind !== "fee" || !!entry.channelCode));
      const periodFee = kind === "fee" && usableFees.find(fee => fee.channelCode === line.item.channelCode && fee.from <= line.item.orderDate && fee.to >= line.item.orderDate);
      if (explicit || periodFee) continue;
      if(kind==='fee'&&line.blockFee){line.missing.add('플랫폼 수수료 미입력');continue;}
      if (kind === "fee" && line.item.platformFee != null) {
        if (periodFees.some(fee => fee.channelCode === line.item.channelCode && (fee.from < range.from || fee.to > range.to))) line.missing.add("조회 기간 일부의 확정 수수료 미배분");
        line.costs.fee = vat(line.item.platformFee, true, null, state, line.missing); continue;
      }
      const rule = findRule(state.rules, line, kind);
      if (!rule) { line.missing.add(`${costLabels[kind]} 미입력`); continue; }
      if(line.item.quantityUnknown&&(rule.unit==='quantity'||rule.unit==='pack')){line.missing.add(`${costLabels[kind]} 수량 기준 계산 보류`);continue;}
      const basis = rule.unit === "quantity" ? line.item.quantity : rule.unit === "pack" ? line.item.packCount : rule.unit === "rate" ? Math.max(0, revenueBeforeFee(line.item) - (discountTreatment(line.item,state) === "subtract" ? line.item.discountAmount : 0)) / 100 : 1;
      line.costs[kind] = vat(rule.value * basis, rule.vatIncluded, rule.vatRate, state, line.missing);
      if (kind === "fee") line.estimated = true;
    }
    for (const kind of ["advertising", "other"] as const) {
      if (!state.expenses.some(entry => entry.kind === kind && matchesExpense(entry, line.item, line.key))) line.missing.add(`${costLabels[kind]} 미입력`);
    }
  }
  const selected = fullLines.filter(line => (!filters.channel || line.item.channelCode === filters.channel) && (!filters.product || line.key === filters.product) && (!filters.productId || line.item.productId === filters.productId) && (!filters.status || line.item.orderStatus === filters.status) && (!filters.region || line.item.region === filters.region));
  const summary = metric(selected);
  const daily = new Map<string, ProfitMetric>();
  for (const date of enumerateDates(range)) { const key = profitBucket(date, filters.grain); if (!daily.has(key)) daily.set(key, metric([])); }
  const channel = new Map<string, ProfitMetric & { id: string; name: string }>(), product = new Map<string, ProfitMetric & { id: string; name: string; spec: string }>();
  for (const key of daily.keys()) daily.set(key, metric(selected.filter(line => profitBucket(line.item.orderDate, filters.grain) === key)));
  for (const line of selected) {
    if (!channel.has(line.item.channelCode)) channel.set(line.item.channelCode, { id: line.item.channelCode, name: channelLabels[line.item.channelCode], ...metric(selected.filter(row => row.item.channelCode === line.item.channelCode)) });
    if (!product.has(line.key)) product.set(line.key, { id: line.key, name: line.item.productName, spec: line.item.optionName ?? "", ...metric(selected.filter(row => row.key === line.key)) });
  }
  const unallocated: { id: string; date: string; kind: CostKind; channelCode: string | null; amount: number; note: string; excludedByFilter: boolean }[] = [];
  const entries: Expense[] = [...state.expenses.filter(entry => entry.date >= range.from && entry.date <= range.to), ...usableFees.map(fee => ({ id: `confirmed:${fee.id}`, revision: fee.revision, createdAt: fee.createdAt, updatedAt: fee.updatedAt,
    kind: "fee" as const, date: fee.to, coverageTo: null, channelCode: fee.channelCode, productKey: null, amount: fee.fee,
    allocation: "unallocated" as const, vatIncluded: true, vatRate: null, note: `수수료·정산 확정액 ${fee.from}~${fee.to} (종료일 반영)` }))];
  for (const entry of entries) {
    if (filters.channel && entry.channelCode && filters.channel !== entry.channelCode) continue;
    if (filters.product && entry.productKey && filters.product !== entry.productKey) continue;
    if (filters.productId && entry.productKey && !fullLines.some(line => line.key === entry.productKey && line.item.productId === filters.productId)) continue;
    const issues = new Set<string>(), amount = vat(entry.amount, entry.vatIncluded, entry.vatRate, state, issues);
    const eligible = fullLines.filter(line => line.item.orderDate === entry.date && (!entry.channelCode || line.item.channelCode === entry.channelCode) && (!entry.productKey || line.key === entry.productKey));
    const quantityIncomplete = entry.allocation === 'quantity' && eligible.some(line => line.item.quantityUnknown);
    if(quantityIncomplete)issues.add('판매수량 미확인으로 비용 배분 보류');
    const canAllocate = !quantityIncomplete && (entry.allocation !== "unallocated" || !!entry.productKey);
    const basis = (line: Line) => entry.allocation === "quantity" ? line.item.quantity : line.netRevenue;
    const totalBasis = eligible.reduce((sum, line) => sum + basis(line), 0);
    if (canAllocate && totalBasis > 0) {
      for (const line of eligible) {
        if (!selected.includes(line)) continue;
        const portion = amount * basis(line) / totalBasis;
        charge(summary, entry.kind, portion, issues);
        charge(daily.get(profitBucket(entry.date, filters.grain))!, entry.kind, portion, issues);
        charge(channel.get(line.item.channelCode)!, entry.kind, portion, issues);
        charge(product.get(line.key)!, entry.kind, portion, issues);
      }
    } else {
      const excludedByFilter = (!!filters.channel && !entry.channelCode) || (!!(filters.product || filters.productId) && !entry.productKey) || !!filters.status || !!filters.region;
      if (amount > 0) unallocated.push({ id: entry.id, date: entry.date, kind: entry.kind, channelCode: entry.channelCode, amount, note: entry.note, excludedByFilter });
      if (!excludedByFilter) {
        charge(summary, entry.kind, amount, issues, true);
        charge(daily.get(profitBucket(entry.date, filters.grain))!, entry.kind, amount, issues, true);
        if (entry.channelCode) {
          if (!channel.has(entry.channelCode)) channel.set(entry.channelCode, { id: entry.channelCode, name: channelLabels[entry.channelCode], ...metric([]) });
          charge(channel.get(entry.channelCode)!, entry.kind, amount, issues, true);
        }
        if (entry.productKey && product.has(entry.productKey)) charge(product.get(entry.productKey)!, entry.kind, amount, issues);
      } else if (amount) { summary.provisional = true; summary.missing = [...new Set([...summary.missing, "필터 대상에 배분되지 않은 공통 비용"])]; }
    }
  }
  for(const row of settlementRows){
    const link=links.get(row.key)!;
    if(row.kind!=='배송비'||row.status!=='일반정산'||link.state!=='linked'||!link.orderDate||link.orderDate<range.from||link.orderDate>range.to)continue;
    if(filters.channel&&filters.channel!=='naver')continue;
    const explicit=state.expenses.some(entry=>entry.kind==='fee'&&entry.channelCode==='naver'&&!entry.productKey&&entry.date<=link.orderDate!&&(entry.coverageTo??entry.date)>=link.orderDate!);
    const period=usableFees.some(fee=>fee.channelCode==='naver'&&fee.from<=link.orderDate!&&fee.to>=link.orderDate!);
    if(explicit||period)continue;
    const issues=new Set<string>(),amount=vat(settlementFee(row),true,null,state,issues),excludedByFilter=!!(filters.product||filters.productId||filters.status||filters.region);
    unallocated.push({id:`settlement:${row.key}`,date:link.orderDate,kind:'fee',channelCode:'naver',amount,note:'배송비 정산 수수료 · 주문일 기준 · 상품별 미배분',excludedByFilter});
    if(!excludedByFilter){
      charge(summary,'fee',amount,issues,true);charge(daily.get(profitBucket(link.orderDate,filters.grain))!,'fee',amount,issues,true);
      if(!channel.has('naver'))channel.set('naver',{id:'naver',name:channelLabels.naver,...metric([])});
      charge(channel.get('naver')!,'fee',amount,issues,true);
    }else{summary.provisional=true;summary.missing=[...new Set([...summary.missing,'상품에 배분하지 않은 배송비 정산 수수료 있음'])];}
  }
  // Product figures do not silently inherit platform/common charges.
  if (unallocated.some(row => row.amount > 0)) for (const row of product.values()) { row.provisional = true; row.missing = [...new Set([...row.missing, "상품별 미배분 비용 있음"])]; }
  if (unallocated.some(row => row.amount > 0 && !row.channelCode)) for (const row of channel.values()) { row.provisional = true; row.missing = [...new Set([...row.missing, "플랫폼별 미배분 공통 비용 있음"])]; }
  if (usableFees.length) warnings.add("기간별 확정 수수료는 상품에 임의 배분하지 않고, 해당 기간 종료일의 플랫폼 비용으로 반영합니다.");
  return { range, summary, trend: [...daily].map(([date, value]) => ({ date, ...value })), channels: [...channel.values()], products: [...product.values()], unallocated, warnings: [...warnings] };
}

export function compareProfit(current: ReturnType<typeof analyzeProfit>, previous: ReturnType<typeof analyzeProfit>) {
  const available = previous.summary.rows > 0 || previous.summary.cost !== 0;
  return { available, marginChange: available ? current.summary.margin - previous.summary.margin : null,
    ratePointChange: available && current.summary.rate !== null && previous.summary.rate !== null ? current.summary.rate - previous.summary.rate : null };
}
