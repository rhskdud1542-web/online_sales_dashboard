import { cloudStorageEnabled } from '@/lib/storage/mode';
import { getSupabaseAdmin } from '@/lib/supabase/server';
import { readCloudRows, readCloudVersions } from '@/lib/storage/cloud-transfer';
import { cachedRead } from '@/lib/storage/read-cache';
import { readLocalDb } from '@/lib/sales/local-store';
import { productKey, type ProductChoice } from './model';

export async function readProductChoices():Promise<ProductChoice[]>{
  const rows=cloudStorageEnabled()?await (async()=>{
    const versions=await readCloudVersions(getSupabaseAdmin());
    const salesRevision=versions.find(row=>row.collection==='sales')?.revision;
    return cachedRead(`product-choices:${salesRevision}`,()=>readCloudRows(getSupabaseAdmin(),'hoonjang_sales_items',{pageSize:1000,select:'productId:payload->productId,productName:payload->productName,optionName:payload->optionName'}));
  })():(await readLocalDb()).items;
  const products=new Map<string,ProductChoice>();
  for(const row of rows){
    const id=String(row.productId??''),name=String(row.productName??''),spec=String(row.optionName??'');
    const key=productKey(id,spec);products.set(key,{key,name,spec});
  }
  return [...products.values()].sort((a,b)=>a.name.localeCompare(b.name,'ko')||a.spec.localeCompare(b.spec,'ko'));
}
