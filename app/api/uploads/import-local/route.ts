import { promises as fs } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { detectFile } from "@/lib/sales/file-detect";
import { parseSalesFile } from "@/lib/sales/parser";
import { readProductMappings } from "@/lib/sales/product-mapping-store";
import { commitLocalUpload, type DuplicateAction, type UploadMode } from "@/lib/sales/local-store";
import { channelCodes } from "@/lib/types";
import { cloudStorageEnabled } from "@/lib/storage/mode";
import { saveOriginalUpload } from "@/lib/sales/original-archive";

const inputDir = path.join(process.cwd(), "work", "input-files");

function orderGross(rows: ReturnType<typeof parseSalesFile>["rows"]) {
  return rows.reduce((sum, row) => sum + (row.isCancelled ? 0 : row.paidAmount), 0);
}

function orderNet(rows: ReturnType<typeof parseSalesFile>["rows"]) {
  return rows.reduce((sum, row) => sum + (row.isCancelled ? 0 : Math.max(0, row.paidAmount - row.cancelAmount - row.refundAmount)), 0);
}

export async function POST(request: Request) {
  if (cloudStorageEnabled()) return NextResponse.json({ error: "클라우드에서는 파일 선택으로 업로드하세요." }, { status: 400 });
  try {
    const body = await request.json().catch(() => ({}));
    const salesDate = typeof body.salesDate === "string" && body.salesDate ? body.salesDate : null;
    const mode = (body.mode || "append") as UploadMode;
    const duplicateAction = (body.duplicateAction || "skip") as DuplicateAction;
    const dryRun = Boolean(body.dryRun);
    const fileNote = typeof body.fileNote === "string" ? body.fileNote : "첨부 폴더 자동 불러오기";

    const dirents = await fs.readdir(inputDir, { withFileTypes: true });
    const targets = dirents
      .filter((entry) => entry.isFile() && /\.(xlsx|xls|csv)$/i.test(entry.name))
      .map((entry) => path.join(inputDir, entry.name));

    if (!targets.length) {
      return NextResponse.json({ error: "work/input-files 폴더에 불러올 엑셀 또는 CSV 파일이 없습니다." }, { status: 404 });
    }

    const results = [];
    const { mappings: productMappings } = await readProductMappings();

    for (const filePath of targets) {
      const fileName = path.basename(filePath);
      const buffer = await fs.readFile(filePath);
      const detected = detectFile(buffer, fileName, "auto");

      if (detected.kind === "reference") {
        results.push({ fileName, status: "skipped", detected, message: "참고용 파일이라 저장하지 않았습니다." });
        continue;
      }

      if (detected.kind === "ads") {
        results.push({ fileName, status: "skipped", message: "주문·매출 원본 파일만 불러옵니다." });
        continue;
      }

      const channelCode = detected.channelCode;
      if (!channelCode || !channelCodes.includes(channelCode)) {
        results.push({ fileName, status: "failed", detected, error: "판매 채널을 자동으로 판별하지 못했습니다." });
        continue;
      }

      const parsed = parseSalesFile(buffer, fileName, channelCode, undefined, salesDate, productMappings);
      if (parsed.missingFields.length) {
        results.push({ fileName, status: "failed", detected, missingFields: parsed.missingFields });
        continue;
      }

      if (dryRun) {
        results.push({
          fileName,
          status: "preview",
          kind: "orders",
          channelCode,
          detected,
          insertedRows: parsed.rows.length,
          duplicateRows: 0,
          errorRows: parsed.errors.length,
          grossSales: orderGross(parsed.rows),
          netSales: orderNet(parsed.rows),
          salesDateFrom: parsed.salesDateFrom,
          salesDateTo: parsed.salesDateTo
        });
        continue;
      }

      try {
        await saveOriginalUpload(parsed.fileHash, buffer);
      } catch (error) {
        results.push({ fileName, status: "failed", error: error instanceof Error ? error.message : "원본 보관에 실패했습니다.", detected });
        continue;
      }
      const summary = await commitLocalUpload({
        channelCode,
        salesDate,
        fileName,
        fileHash: parsed.fileHash,
        fileNote,
        mode,
        duplicateAction,
        mapping: parsed.mapping,
        headers: parsed.headers,
        rows: parsed.rows,
        errors: parsed.errors,
        excludedUnpaidRows:parsed.excludedUnpaidRows,
        excludedUnpaidOrders:parsed.excludedUnpaidOrders
      });
      results.push({ fileName, status: "completed", kind: "orders", channelCode, detected, ...summary,
        originalArchived: true,
        excludedUnpaidRows:parsed.excludedUnpaidRows,excludedUnpaidOrders:parsed.excludedUnpaidOrders,
        salesDateFrom: parsed.salesDateFrom, salesDateTo: parsed.salesDateTo });
    }

    return NextResponse.json({ results });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "첨부 폴더 파일 불러오기 중 오류가 발생했습니다." },
      { status: 500 }
    );
  }
}
