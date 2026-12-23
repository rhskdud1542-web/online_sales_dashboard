import { getSupabaseAdmin } from "@/lib/supabase/server";
import { readCloudRows, readCloudVersions } from "@/lib/storage/cloud-transfer";
import { withScopedCloudRead, withScopedSalesMutation, type CloudSnapshot } from "@/lib/storage/ledger";
import { sourceItemId } from "./order-identity";
import type { CommitLocalUploadInput, LocalDatabase, LocalSalesItem } from "./local-store";
import type { DateRange } from "./date-range";
import { addDays, endOfMonth, format, startOfMonth } from "date-fns";
import { profitSourceColumns } from '@/lib/operations/profit-sources';
import { cachedRead } from '@/lib/storage/read-cache';

type Versions=Awaited<ReturnType<typeof readCloudVersions>>;
// Read scopes keep financial calculations consistent without loading all history.
const unique=(values:(string|null|undefined)[])=>[...new Set(values.filter((value):value is string=>!!value))];
const metadata=(versions:Versions,key:string)=>versions.find(row=>row.collection===key)?.metadata??{};
const versionKey=(versions:Versions)=>versions.map(row=>`${row.collection}:${row.revision}`).join('|');
function snapshot(versions:Versions,sales:LocalDatabase,extra:Partial<CloudSnapshot['collections']>={}):CloudSnapshot {
  return {revisions:Object.fromEntries(versions.map(row=>[row.collection,Number(row.revision)])) as CloudSnapshot['revisions'],metadata:Object.fromEntries(versions.map(row=>[row.collection,row.metadata??{}])),collections:{sales:{...sales,settlementReviews:metadata(versions,'sales').settlementReviews??sales.settlementReviews??[]},product_mappings:{mappings:[],history:[]},price_corrections:[],manual_claims:[],confirmed_fees:[],...extra}};
}
async function matching(table:string,column:string,values:string[],channel?:string){
  const result:Record<string,unknown>[]=[];
  for(let index=0;index<values.length;index+=100){
    result.push(...await readCloudRows(getSupabaseAdmin(),table,{filters:[{column,values:values.slice(index,index+100)}],equals:channel?[{column:'channel_code',value:channel}]:undefined,order:[table==='hoonjang_sales_items'?'id':'item_id']}));
  }
  return result.map(row=>row.payload);
}
async function adjustments(ids:string[]){
  const [prices,claims]=await Promise.all(ids.length>100?[
    readCloudRows(getSupabaseAdmin(),'hoonjang_price_corrections',{order:['item_id']}).then(rows=>rows.map(row=>row.payload)),
    readCloudRows(getSupabaseAdmin(),'hoonjang_manual_claims',{order:['item_id']}).then(rows=>rows.map(row=>row.payload))
  ]:[matching('hoonjang_price_corrections','item_id',ids),matching('hoonjang_manual_claims','item_id',ids)]);
  return {price_corrections:prices,manual_claims:claims};
}

export async function withTargetedUpload<T>(input:CommitLocalUploadInput,callback:()=>Promise<T>):Promise<T>{
  const scoped=await withScopedCloudRead(async versions=>{
    const client=getSupabaseAdmin(),channel=input.channelCode;
    const fileRows=await readCloudRows(client,'hoonjang_uploads',{equals:[{column:'channel_code',value:channel},{column:'file_hash',value:input.fileHash}]});
    const uploads=fileRows.map(row=>row.payload) as LocalDatabase['uploads'];
    const salesMeta=metadata(versions,'sales');
    if(uploads.some(row=>row.status!=='deleted'))return snapshot(versions,{uploads,items:[],errors:salesMeta.adErrors??[],ads:salesMeta.ads??[],adUploads:salesMeta.adUploads??[]});
    const found:unknown[]=[];
    found.push(...await matching('hoonjang_sales_items','order_no',unique(input.rows.map(row=>row.orderNo)),channel));
    const itemIds=unique(input.rows.map(row=>row.sourceItemId||sourceItemId(row.rawRow,channel)));
    found.push(...await matching('hoonjang_sales_items','source_item_id',itemIds,channel));
    const rawKey=channel==='naver'?'상품주문번호':channel==='toss'?'주문상품번호':null;
    if(rawKey)found.push(...await matching('hoonjang_sales_items',`payload->rawRow->>${rawKey}`,itemIds,channel));
    const dates=unique(input.rows.filter(row=>!row.orderNo&&!row.sourceItemId&&!sourceItemId(row.rawRow,channel)).map(row=>row.orderDate));
    if(input.mode==='replace_date'&&input.salesDate)dates.push(input.salesDate);
    found.push(...await matching('hoonjang_sales_items','sales_date',unique(dates),channel));
    const items=[...new Map((found as LocalSalesItem[]).map(row=>[row.id,row])).values()].sort((a,b)=>a.id.localeCompare(b.id));
    if(input.mode==='replace_date'){
      for(const id of unique(items.filter(row=>row.orderDate===input.salesDate).map(row=>row.uploadId))){
        const rows=await readCloudRows(client,'hoonjang_uploads',{equals:[{column:'id',value:id}]});
        uploads.push(...rows.map(row=>row.payload) as LocalDatabase['uploads']);
      }
    }
    const mappingRows=await readCloudRows(client,'hoonjang_product_mappings',{order:['channel_code','original_name','option_name']});
    const sales:LocalDatabase={uploads:[...new Map(uploads.map(row=>[row.id,row])).values()],items,errors:salesMeta.adErrors??[],ads:salesMeta.ads??[],adUploads:salesMeta.adUploads??[]};
    return snapshot(versions,sales,{...await adjustments(items.map(row=>row.id)),product_mappings:{mappings:mappingRows.map(row=>row.payload),history:metadata(versions,'product_mappings').history??[]}});
  },async value=>value);
  return withScopedSalesMutation(scoped,callback);
}

const shift=(date:string,days:number)=>format(addDays(new Date(`${date}T00:00:00`),days),'yyyy-MM-dd');
export function dashboardReadRanges(range:DateRange,compare:DateRange){
  const month=new Date(`${range.to}T00:00:00`);
  const ranges=[range,compare,{from:shift(range.from,-7),to:shift(range.to,-7)},{from:shift(range.to,-14),to:range.to},{from:format(startOfMonth(month),'yyyy-MM-dd'),to:format(endOfMonth(month),'yyyy-MM-dd')}];
  for(const row of ranges)if(!/^\d{4}-\d{2}-\d{2}$/.test(row.from)||!/^\d{4}-\d{2}-\d{2}$/.test(row.to)||row.from>row.to)throw new Error('조회 기간을 확인하세요.');
  const merged:DateRange[]=[];
  for(const row of ranges.sort((a,b)=>a.from.localeCompare(b.from))){const last=merged.at(-1);if(last&&row.from<=shift(last.to,1))last.to=last.to>row.to?last.to:row.to;else merged.push({...row});}
  return merged;
}
const compactFields=['quantityUnknown','salesConfirmation','id','uploadId','channelCode','channelName','orderDate','orderNo','sourceItemId','productId','productName','optionName','quantity','packCount','listAmount','discountAmount','pointAmount','discountIncludedInSales','naverSalesBasis','buyerPaidAmount','profitSourceSupplement','feeDeductedFromSales','platformFeeRate','shippingFee','paidAmount','cancelAmount','refundAmount','netSales','isCancelled','orderStatus','region','platformFee','expectedSettlement','createdAt'];
const compactSelection=[...compactFields.map(key=>`${key}:payload->${key}`),...profitSourceColumns.map((key,index)=>`profitSource${index}:payload->rawRow->${JSON.stringify(key)}`)].concat('naverSourceItemId:payload->rawRow->>"상품주문번호"').join(',');
function compactItems(rows:Record<string,unknown>[]){
  return rows.map(row=>{
    const compact={...row},rawRow:Record<string,unknown>={};
    profitSourceColumns.forEach((key,index)=>{const alias=`profitSource${index}`;if(compact[alias]!=null)rawRow[key]=compact[alias];delete compact[alias];});
    const { naverSourceItemId, ...item } = compact;
    return {...item,sourceItemId:item.sourceItemId||naverSourceItemId,rawRow,buyerId:null,buyerName:null,itemDedupeKey:''};
  }) as unknown as LocalSalesItem[];
}
export async function withProfitScope<T>(range:DateRange,compare:DateRange|null,callback:()=>Promise<T>){
  return withScopedCloudRead(async versions=>{
    const ranges=[range,...(compare?[compare]:[])],client=getSupabaseAdmin();
    const key=`profit:${versionKey(versions)}:${ranges.map(row=>`${row.from}:${row.to}`).join(',')}`;
    return cachedRead(key,async()=>{
      const [rows,fees]=await Promise.all([
        readCloudRows(client,'hoonjang_sales_items',{pageSize:1000,select:compactSelection,or:ranges.map(row=>`and(sales_date.gte.${row.from},sales_date.lte.${row.to})`).join(',')}),
        readCloudRows(client,'hoonjang_confirmed_fees')
      ]);
      const items=compactItems(rows);
      return snapshot(versions,{items,uploads:[],errors:[],ads:[],adUploads:[]},{...await adjustments(items.map(row=>row.id)),confirmed_fees:fees.map(row=>row.payload)});
    });
  },()=>callback());
}
export async function withWeeklyReportScope<T>(range:DateRange,callback:()=>Promise<T>){
  const previous={from:shift(range.from,-7),to:shift(range.to,-7)};
  return withScopedCloudRead(async versions=>{
    const client=getSupabaseAdmin(),ranges=[range,previous];
    const key=`weekly-report:${versionKey(versions)}:${range.from}:${range.to}`;
    return cachedRead(key,async()=>{
      const [rows,uploads,fees]=await Promise.all([
        readCloudRows(client,'hoonjang_sales_items',{pageSize:1000,select:compactSelection,or:ranges.map(row=>`and(sales_date.gte.${row.from},sales_date.lte.${row.to})`).join(',')}),
        readCloudRows(client,'hoonjang_uploads',{select:['channelCode','createdAt','status'].map(field=>`${field}:payload->${field}`).join(',')}),
        readCloudRows(client,'hoonjang_confirmed_fees')
      ]);
      const items=compactItems(rows);
      return snapshot(versions,{items,uploads:uploads as unknown as LocalDatabase['uploads'],errors:[],ads:[],adUploads:[]},{...await adjustments(items.map(row=>row.id)),confirmed_fees:fees.map(row=>row.payload)});
    });
  },()=>callback());
}
export async function withDashboardScope<T>(range:DateRange,compare:DateRange,callback:(latestDate:string|null)=>Promise<T>,includeProfit=true){
  let latestDate:string|null=null;
  return withScopedCloudRead(async versions=>{
    const client=getSupabaseAdmin(),ranges=dashboardReadRanges(range,compare);
    const key=`dashboard:${includeProfit?'profit':'sales'}:${versionKey(versions)}:${ranges.map(row=>`${row.from}:${row.to}`).join(',')}`;
    const loaded=await cachedRead(key,async()=>{
      const [rows,latest,uploads,fees]=await Promise.all([
        readCloudRows(client,'hoonjang_sales_items',{pageSize:1000,select:compactSelection,or:ranges.map(row=>`and(sales_date.gte.${row.from},sales_date.lte.${row.to})`).join(',')}),
        client.from('hoonjang_sales_items').select('sales_date').order('sales_date',{ascending:false}).limit(1),
        readCloudRows(client,'hoonjang_uploads',{select:['id','createdAt','status','duplicateRows'].map(field=>`${field}:payload->${field}`).join(',')}),
        includeProfit?readCloudRows(client,'hoonjang_confirmed_fees'):Promise.resolve([])
      ]);
      const items=compactItems(rows);
      if(latest.error)throw new Error('최근 매출일을 읽지 못했습니다.');
      const salesMeta=metadata(versions,'sales');
      return {
        latestDate:latest.data[0]?.sales_date??null,
        snapshot:snapshot(versions,{items,uploads:uploads as unknown as LocalDatabase['uploads'],errors:[],ads:salesMeta.ads??[],adUploads:salesMeta.adUploads??[]},{...await adjustments(items.map(row=>row.id)),confirmed_fees:fees.map(row=>row.payload)})
      };
    });
    latestDate=loaded.latestDate;
    return loaded.snapshot;
  },()=>callback(latestDate));
}
