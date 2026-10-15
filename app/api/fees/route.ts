import { NextResponse } from "next/server";
import { FeeError, readFees, saveFee } from "@/lib/sales/fee-store";
import { StorageConflictError } from "@/lib/storage/ledger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function failure(error: unknown) {
  return NextResponse.json({ error: error instanceof FeeError || error instanceof StorageConflictError ? error.message : "수수료 처리 중 오류가 발생했습니다." },
    { status: error instanceof FeeError || error instanceof StorageConflictError ? error.status : 500 });
}
export async function GET() {
  try { return NextResponse.json({ records: await readFees() }); }
  catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  let input: unknown;
  try { input = await request.json(); }
  catch { return NextResponse.json({ error: "입력 형식이 올바르지 않습니다." }, { status: 400 }); }
  try { return NextResponse.json({ record: await saveFee(input) }); }
  catch (error) { return failure(error); }
}
