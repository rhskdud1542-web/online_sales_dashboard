import type { SupabaseClient } from "@supabase/supabase-js";
import type { CloudSnapshot } from "./ledger";

type Row = { id: string; [key: string]: unknown };
type SalesLedger = { uploads: Row[]; items: Row[]; errors: Row[]; ads?: unknown[]; adUploads?: unknown[]; settlementReviews?: unknown[] };

function difference(before: Row[], after: Row[]) {
  const previous = new Map(before.map(row => [row.id, row]));
  const present = new Set(after.map(row => row.id));
  return {
    upsert: after.filter(row => !previous.has(row.id) || JSON.stringify(previous.get(row.id)) !== JSON.stringify(row)),
    delete: before.filter(row => !present.has(row.id)).map(row => row.id)
  };
}

export function salesDelta(before: unknown, after: unknown) {
  const old = before as SalesLedger, next = after as SalesLedger;
  const regular = (rows: Row[]) => rows.filter(row => row.channelCode !== "ads");
  return {
    uploads: difference(old.uploads, next.uploads),
    items: difference(old.items, next.items),
    errors: difference(regular(old.errors), regular(next.errors)),
    metadata: { ads: next.ads ?? [], adUploads: next.adUploads ?? [], adErrors: next.errors.filter(row => row.channelCode === "ads"), ...(next.settlementReviews!==undefined?{settlementReviews:next.settlementReviews}:{}) }
  };
}

export async function readCloudVersions(client: SupabaseClient) {
  const result=await client.from('hoonjang_storage_revisions').select('collection,revision,metadata').order('collection');
  const keys=['sales','product_mappings','price_corrections','manual_claims','confirmed_fees'];
  if(result.error||!result.data||result.data.length!==keys.length||result.data.some(row=>!keys.includes(row.collection)||!Number.isSafeInteger(Number(row.revision))))throw new Error('클라우드 저장소 버전 정보를 읽지 못했습니다.');
  return result.data;
}

export async function readCloudRows(client:SupabaseClient,table:string,options:{select?:string;filters?:{column:string;values:string[]}[];equals?:{column:string;value:string}[];or?:string;order?:string[];pageSize?:number}={}) {
  const page=async(start:number,size:number)=>{
    let query=client.from(table).select(options.select??'payload',start===0?{count:'exact'}:undefined);
    for(const filter of options.filters??[])query=query.in(filter.column,filter.values);
    for(const filter of options.equals??[])query=query.eq(filter.column,filter.value);
    if(options.or)query=query.or(options.or);
    for(const column of options.order??['id'])query=query.order(column);
    const result=await query.range(start,start+size-1);
    if(result.error||!result.data)throw new Error('필요한 매출 자료를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
    return result;
  };
  const first=await page(0,options.pageSize??500),resultRows=first.data as unknown as Record<string,unknown>[];
  if(!resultRows.length)return resultRows;
  const size=resultRows.length,total=first.count??null;
  if(total!==null){
    // At most three pages in flight, respecting any server-side row cap.
    for(let start=size;start<total;start+=size*3){
      const offsets=Array.from({length:Math.min(3,Math.ceil((total-start)/size))},(_,index)=>start+index*size);
      for(const result of await Promise.all(offsets.map(offset=>page(offset,size))))resultRows.push(...result.data as unknown as Record<string,unknown>[]);
    }
    return resultRows;
  }
  for(;;){const result=await page(resultRows.length,size);if(!result.data.length)return resultRows;resultRows.push(...result.data as unknown as Record<string,unknown>[]);}
}

export async function readSmallCloudLedger(client:SupabaseClient,collection:string) {
  const versions=await readCloudVersions(client),metadata=versions.find(row=>row.collection===collection)?.metadata??{};
  if(collection==='product_mappings')return {mappings:(await readCloudRows(client,'hoonjang_product_mappings',{order:['channel_code','original_name','option_name']})).map(row=>row.payload),history:metadata.history??[]};
  const table={price_corrections:'hoonjang_price_corrections',manual_claims:'hoonjang_manual_claims',confirmed_fees:'hoonjang_confirmed_fees'}[collection];
  if(!table)throw new Error('지원하지 않는 저장소입니다.');
  return (await readCloudRows(client,table,{order:[collection==='confirmed_fees'?'id':'item_id']})).map(row=>row.payload);
}

// Bound each database statement instead of aggregating the entire ledger in SQL.
export async function readPagedSnapshot(client: SupabaseClient): Promise<CloudSnapshot> {
  const revisions = async () => {
    const result = await client.from("hoonjang_storage_revisions").select("collection,revision,metadata").order("collection");
    if (result.error || !result.data || result.data.length !== 5) throw new Error("클라우드 저장소 버전 정보를 읽지 못했습니다.");
    return result.data;
  };
  const rows = async (table: string, ordering: string[]) => {
      return (await readCloudRows(client, table, { order: ordering })).map(row => row.payload);
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const before = await revisions();
      const [uploads, items, errors] = await Promise.all([
        rows("hoonjang_uploads", ["id"]), rows("hoonjang_sales_items", ["id"]), rows("hoonjang_upload_errors", ["id"])
      ]);
      const [mappings, prices, claims] = await Promise.all([
        rows("hoonjang_product_mappings", ["channel_code", "original_name", "option_name"]),
        rows("hoonjang_price_corrections", ["item_id"]), rows("hoonjang_manual_claims", ["item_id"])
      ]);
      const fees = await rows("hoonjang_confirmed_fees", ["id"]);
    const after = await revisions();
    if (JSON.stringify(before.map(row => [row.collection, row.revision])) !== JSON.stringify(after.map(row => [row.collection, row.revision]))) continue;
    const metadata = (collection: string) => before.find(row => row.collection === collection)?.metadata ?? {};
    return {
      metadata: Object.fromEntries(before.map(row=>[row.collection,row.metadata??{}])),
      revisions: Object.fromEntries(before.map(row => [row.collection, Number(row.revision)])) as CloudSnapshot["revisions"],
      collections: {
        sales: { uploads, items, errors: [...errors, ...(metadata("sales").adErrors ?? [])], ads: metadata("sales").ads ?? [], adUploads: metadata("sales").adUploads ?? [], settlementReviews: metadata('sales').settlementReviews??[] },
        product_mappings: { mappings, history: metadata("product_mappings").history ?? [] },
        price_corrections: prices, manual_claims: claims, confirmed_fees: fees
      }
    };
  }
  throw new Error("조회 중 자료가 변경되었습니다. 다시 불러와 주세요.");
}
