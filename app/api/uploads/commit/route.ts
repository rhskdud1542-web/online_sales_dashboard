import { NextResponse } from "next/server";
import { openUploadFile } from "@/lib/sales/upload-file";
import { parseSalesFile } from "@/lib/sales/parser";
import { readProductMappings } from "@/lib/sales/product-mapping-store";
import { commitLocalUpload, type DuplicateAction, type UploadMode } from "@/lib/sales/local-store";
import { channelCodes, type ChannelCode, type ColumnMapping } from "@/lib/types";

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const files = formData.getAll("files").filter((value): value is File => value instanceof File);
    const channelCode = formData.get("channelCode") as ChannelCode | "auto";
    const channelCodesByFile = formData.get("channelCodes")
      ? (JSON.parse(String(formData.get("channelCodes"))) as Array<ChannelCode | "auto">)
      : [];
    const salesDate = String(formData.get("salesDate") || "") || null;
    const fileNote = String(formData.get("fileNote") || "") || null;
    const mode = (formData.get("mode") || "append") as UploadMode;
    const duplicateAction = (formData.get("duplicateAction") || "skip") as DuplicateAction;
    const mapping = formData.get("mapping") ? (JSON.parse(String(formData.get("mapping"))) as ColumnMapping) : undefined;
    const mappings = JSON.parse(String(formData.get("mappings") || "[]")) as Array<ColumnMapping | undefined>;
    const passwords = JSON.parse(String(formData.get("passwords") || "[]")) as string[];

    if (files.length === 0) {
      return NextResponse.json({ error: "업로드할 파일이 없습니다." }, { status: 400 });
    }

    const results = [];
    const { mappings: productMappings } = await readProductMappings();

    for (const [index, file] of files.entries()) {
      try {
      const { buffer, detected, fileHash } = await openUploadFile(file, passwords[index] || "", channelCodesByFile[index] ?? channelCode);

      if (detected.kind === "reference") {
        results.push({ fileName: file.name, status: "skipped", detected, message: "참고용 파일이라 누적 저장하지 않았습니다." });
        continue;
      }

      if (detected.kind === "ads") {
        throw new Error("주문·매출 원본 파일만 업로드할 수 있습니다.");
      }

      const fileChannelCode = detected.channelCode;
      if (!fileChannelCode || !channelCodes.includes(fileChannelCode)) {
        results.push({ fileName: file.name, status: "failed", error: "판매 채널을 자동으로 판별하지 못했습니다.", detected });
        continue;
      }

      const parsed = parseSalesFile(buffer, file.name, fileChannelCode, mappings[index] ?? mapping, salesDate, productMappings);
      if (parsed.missingFields.length) {
        results.push({ fileName: file.name, status: "failed", missingFields: parsed.missingFields, detected });
        continue;
      }

      const summary = await commitLocalUpload({
        channelCode: fileChannelCode,
        salesDate,
        fileName: file.name,
        fileHash,
        fileNote,
        mode,
        duplicateAction,
        mapping: parsed.mapping,
        headers: parsed.headers,
        rows: parsed.rows,
        errors: parsed.errors
      });
      results.push({ fileName: file.name, status: "completed", kind: "orders", channelCode: fileChannelCode, detected, ...summary,
        salesDateFrom: parsed.salesDateFrom, salesDateTo: parsed.salesDateTo });
      } catch (error) {
        results.push({ fileName: file.name, status: "failed", error: error instanceof Error ? error.message : "파일 처리에 실패했습니다." });
      }
    }

    return NextResponse.json({ results });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "업로드 처리 중 오류가 발생했습니다." }, { status: 500 });
  }
}
