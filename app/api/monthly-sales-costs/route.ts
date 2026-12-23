import { NextResponse } from 'next/server';
import { endOfMonth, format } from 'date-fns';
import * as XLSX from 'xlsx';
import { readOperations } from '@/lib/operations/store';
import { analyzeProfit } from '@/lib/operations/profit';
import { buildMonthlySalesCosts } from '@/lib/operations/monthly-sales-costs';
import { readLocalDb } from '@/lib/sales/local-store';
import { readFees } from '@/lib/sales/fee-store';
import { withCloudSnapshot } from '@/lib/storage/ledger';
import { cloudStorageEnabled } from '@/lib/storage/mode';
import { withProfitScope } from '@/lib/sales/cloud-scope';
import { operationFailure } from '@/lib/operations/http';

export const dynamic='force-dynamic';
export async function GET(request:Request){
  try{
    const params=new URL(request.url).searchParams,month=params.get('month')??'';
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return NextResponse.json({error:'조회 월을 확인하세요.'},{status:400});
    const from=`${month}-01`,to=format(endOfMonth(new Date(`${from}T00:00:00`)),'yyyy-MM-dd'),range={from,to};
    const calculate=async()=>{
      const [state,db,fees]=await Promise.all([readOperations(),readLocalDb(),readFees()]);
      const analysis=analyzeProfit(db.items,state,fees,range,{channel:'',product:'',grain:'month'});
      return buildMonthlySalesCosts(month,analysis);
    };
    const report=await (cloudStorageEnabled()?withProfitScope(range,null,calculate):withCloudSnapshot(calculate));
    if(params.get('format')!=='xlsx')return NextResponse.json(report);
    const values=[['플랫폼','월매출','상품원가','수수료','남는 금액'],...report.rows.map(row=>[row.platform,row.sales,row.productCost,row.fee,row.remaining]),['합계',report.total.sales,report.total.productCost,report.total.fee,report.total.remaining]];
    const sheet=XLSX.utils.aoa_to_sheet(values);sheet['!cols']=[{wch:22},{wch:16},{wch:16},{wch:16},{wch:16}];
    for(let row=2;row<=values.length;row++)for(const column of ['B','C','D','E'])if(sheet[`${column}${row}`])sheet[`${column}${row}`].z='#,##0"원"';
    const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'플랫폼별 월간 요약');
    const buffer=XLSX.write(book,{type:'buffer',bookType:'xlsx'}),fileName=`HOONJANG_월간매출비용_${month}.xlsx`;
    return new NextResponse(buffer,{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,'Cache-Control':'no-store'}});
  }catch(error){return operationFailure(error);}
}
