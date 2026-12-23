import { NextResponse } from "next/server";
import { MappingError, saveProductMapping } from "@/lib/sales/product-mapping-store";
import { StorageConflictError } from "@/lib/storage/ledger";
import { readProductMappingView } from '@/lib/sales/product-mapping-view';

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
function failure(error: unknown) {
  return NextResponse.json({ error: error instanceof MappingError || error instanceof StorageConflictError ? error.message : "상품 매핑 처리 중 오류가 발생했습니다." }, { status: error instanceof MappingError || error instanceof StorageConflictError ? error.status : 500 });
}
export async function GET() {
  try {
    return NextResponse.json(await readProductMappingView());
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: "입력값을 확인하세요." }, { status: 400 }); }
  try { return NextResponse.json({ mapping: await saveProductMapping(input) }); }
  catch (error) { return failure(error); }
}
