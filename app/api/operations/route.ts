import { NextResponse } from "next/server";
import { readOperations, saveOperation } from "@/lib/operations/store";
import { readProductChoices } from '@/lib/operations/product-choices';
import { operationFailure } from "@/lib/operations/http";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const [state,products]=await Promise.all([readOperations(),readProductChoices()]);
    return NextResponse.json({ ...state, audit: undefined, reports: undefined, settlementRows: undefined, products });
  } catch (error) { return operationFailure(error); }
}
export async function POST(request: Request) {
  try { return NextResponse.json({ record: await saveOperation(await request.json()) }); }
  catch (error) { return operationFailure(error); }
}
