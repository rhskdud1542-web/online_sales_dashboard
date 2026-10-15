import { NextResponse } from "next/server";
import { readLocalDb } from "@/lib/sales/local-store";
import { MappingError, readProductMappings, saveProductMapping } from "@/lib/sales/product-mapping-store";
import { menuProductNames, resolveProductName } from "@/lib/sales/products";
import { detectColumnMapping } from "@/lib/sales/columns";
import { channelCodes, type ChannelCode } from "@/lib/types";
import { StorageConflictError, withCloudSnapshot } from "@/lib/storage/ledger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
function failure(error: unknown) {
  return NextResponse.json({ error: error instanceof MappingError || error instanceof StorageConflictError ? error.message : "상품 매핑 처리 중 오류가 발생했습니다." }, { status: error instanceof MappingError || error instanceof StorageConflictError ? error.status : 500 });
}
export async function GET() {
  try {
    return await withCloudSnapshot(async () => {
    const ledger = await readProductMappings();
    const db = await readLocalDb();
    const candidates = new Map<string, { channelCode: string; originalName: string; optionName: string; savedRows: number; errorRows: number }>();
    function add(channelCode: string, originalName: string, optionName: string, isError: boolean) {
      if (!originalName.trim()) return;
      const value = { channelCode, originalName: originalName.trim(), optionName: optionName.trim() };
      const key = JSON.stringify(value);
      const candidate = candidates.get(key) ?? { ...value, savedRows: 0, errorRows: 0 };
      if (isError) candidate.errorRows++; else candidate.savedRows++;
      candidates.set(key, candidate);
    }
    for (const row of db.items) add(row.channelCode, row.originalProductName ?? row.productName, row.optionName ?? "", false);
    for (const row of db.errors) {
      if (row.errorCode !== "unknown_product" || !channelCodes.includes(row.channelCode as ChannelCode)) continue;
      const columns = detectColumnMapping(Object.keys(row.rawRow), row.channelCode as ChannelCode);
      add(row.channelCode, String(row.rawRow[columns.productName ?? ""] ?? ""), String(row.rawRow[columns.optionName ?? ""] ?? ""), true);
    }
    for (const row of ledger.mappings) {
      const key = JSON.stringify({ channelCode: row.channelCode, originalName: row.originalName, optionName: row.optionName });
      if (!candidates.has(key)) candidates.set(key, { channelCode: row.channelCode, originalName: row.originalName, optionName: row.optionName, savedRows: 0, errorRows: 0 });
    }
    return NextResponse.json({ ...ledger, menus: menuProductNames, candidates: [...candidates.values()].map(row => {
      const custom = ledger.mappings.find(mapping => mapping.channelCode === row.channelCode && mapping.originalName === row.originalName && mapping.optionName === row.optionName);
      const resolved = resolveProductName(row.originalName, row.channelCode, row.optionName, ledger.mappings);
      return { ...row, productName: resolved.matched ? resolved.productName : "", status: custom ? "manual" : resolved.matched ? "automatic" : "unmapped" };
    }) });
    });
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: "입력값을 확인하세요." }, { status: 400 }); }
  try { return NextResponse.json({ mapping: await saveProductMapping(input) }); }
  catch (error) { return failure(error); }
}
