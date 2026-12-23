import { channelLabels } from '@/lib/sales/columns';
import { channelCodes, type ChannelCode } from '@/lib/types';
import type { analyzeProfit } from './profit';

type ProfitAnalysis=ReturnType<typeof analyzeProfit>;
export interface MonthlySalesCostRow {
  channel:ChannelCode;
  platform:string;
  sales:number;
  productCost:number;
  fee:number;
  remaining:number;
  productCostMissing:boolean;
  feeMissing:boolean;
}
export interface MonthlySalesCosts {
  month:string;
  rows:MonthlySalesCostRow[];
  total:Omit<MonthlySalesCostRow,'channel'|'platform'> & {platform:'합계'};
}
export function buildMonthlySalesCosts(month:string,analysis:ProfitAnalysis):MonthlySalesCosts{
  const metrics=new Map(analysis.channels.map(row=>[row.id,row]));
  const rows=channelCodes.flatMap(channel=>{
    const metric=metrics.get(channel);if(!metric)return [];
    const sales=metric.netRevenue??metric.revenue,productCost=metric.costs.product,fee=metric.costs.fee;
    return [{channel,platform:channelLabels[channel],sales,productCost,fee,remaining:sales-productCost-fee,
      productCostMissing:metric.missing.includes('상품원가 미입력'),feeMissing:metric.missing.includes('플랫폼 수수료 미입력')}];
  });
  const total=rows.reduce((sum,row)=>({platform:'합계' as const,sales:sum.sales+row.sales,productCost:sum.productCost+row.productCost,fee:sum.fee+row.fee,remaining:sum.remaining+row.remaining,
    productCostMissing:sum.productCostMissing||row.productCostMissing,feeMissing:sum.feeMissing||row.feeMissing}),{platform:'합계' as const,sales:0,productCost:0,fee:0,remaining:0,productCostMissing:false,feeMissing:false});
  return {month,rows,total};
}
