import { NextResponse } from "next/server";
import { openUploadFile } from "@/lib/sales/upload-file";
import { parseSalesFile } from "@/lib/sales/parser";
import { readProductMappings } from "@/lib/sales/product-mapping-store";
import { parseTossBenefitOverrides } from "@/lib/sales/toss-fees";
import { recalculateSales } from '@/lib/sales/toss-fees';
import { channelCodes, type ChannelCode, type ColumnMapping } from "@/lib/types";

export async function POST(request: Request) {
  try {
  const formData = await request.formData();
  const files = formData.getAll("files").filter((value): value is File => value instanceof File);
  const channelCode = formData.get("channelCode");
  const channelCodesByFile = formData.get("channelCodes")
    ? (JSON.parse(String(formData.get("channelCodes"))) as Array<ChannelCode | "auto">)
    : [];
  const mappingRaw = formData.get("mapping");

  if (files.length === 0) {
    return NextResponse.json({ error: "업로드할 파일이 없습니다." }, { status: 400 });
  }

  const mapping = mappingRaw ? (JSON.parse(String(mappingRaw)) as ColumnMapping) : undefined;
  const mappings = JSON.parse(String(formData.get("mappings") || "[]")) as Array<ColumnMapping | undefined>;
  const passwords = JSON.parse(String(formData.get("passwords") || "[]")) as string[];
  const benefitOverrides = JSON.parse(String(formData.get('tossBenefitOverrides') || '[]')) as unknown[];
  const { mappings: productMappings } = await readProductMappings();
  const previews = await Promise.all(
    files.map(async (file, index) => {
      try {
      const { buffer, detected, fileHash } = await openUploadFile(file, passwords[index] || "", channelCodesByFile[index] ?? (channelCode as ChannelCode | "auto" | null));

      if (detected.kind === "ads") {
        throw new Error("주문·매출 원본 파일만 업로드할 수 있습니다.");
      }

      if (detected.kind === "reference") {
        return {
          kind: "reference",
          fileName: file.name,
          channelCode: null,
          detected,
          fileHash: "",
          headers: [],
          mapping: {},
          missingFields: ["참고용 파일은 업로드 대상에서 제외됩니다."],
          totalRows: 0,
          validRows: 0,
          errorRows: 0,
          errors: [],
          previewRows: []
        };
      }

      const fileChannelCode = detected.channelCode;
      if (!fileChannelCode || !channelCodes.includes(fileChannelCode)) {
        return {
          kind: "orders",
          fileName: file.name,
          channelCode: null,
          detected,
          fileHash: "",
          headers: [],
          mapping: {},
          missingFields: ["판매 채널을 자동으로 판별하지 못했습니다."],
          totalRows: 0,
          validRows: 0,
          errorRows: 0,
          errors: [],
          previewRows: []
        };
      }

      const parsed = parseSalesFile(buffer, file.name, fileChannelCode, mappings[index] ?? mapping, String(formData.get("salesDate") || "") || null, productMappings, undefined, parseTossBenefitOverrides(benefitOverrides[index]));
      const activeRows = parsed.rows.filter((row) => !row.isCancelled);
      return {
        kind: "orders",
        fileName: file.name,
        channelCode: fileChannelCode,
        detected,
        fileHash,
        headers: parsed.headers,
        mapping: parsed.mapping,
        missingFields: parsed.missingFields,
        totalRows: parsed.totalRows,
        excludedUnpaidRows: parsed.excludedUnpaidRows,
        excludedUnpaidOrders: parsed.excludedUnpaidOrders,
        paymentReviewRows: parsed.errors.filter(error => error.code === 'selfmall_payment_review').length,
        validRows: parsed.rows.length,
        errorRows: new Set(parsed.errors.map((error) => error.rowNumber)).size,
        grossSales: activeRows.reduce((sum, row) => sum + row.paidAmount, 0),
        netSales: activeRows.reduce((sum, row) => sum + ((row.channelCode==='toss'||row.channelCode==='coupang')&&row.feeDeductedFromSales?recalculateSales(row).netSales:row.paidAmount-row.cancelAmount-row.refundAmount), 0),
        cancelledRows: parsed.rows.length - activeRows.length,
        feeRows: activeRows.filter((row) => row.platformFee != null).length,
        platformFee: activeRows.reduce((sum, row) => sum + (row.platformFee ?? 0), 0),
        settlementRows: activeRows.filter((row) => row.expectedSettlement != null).length,
        expectedSettlement: activeRows.reduce((sum, row) => sum + (row.expectedSettlement ?? 0), 0),
        latestDate: parsed.salesDateTo,
        salesDateFrom: parsed.salesDateFrom,
        salesDateTo: parsed.salesDateTo,
        errors: parsed.errors.slice(0, 20),
        previewRows: parsed.rows.slice(0, 10)
      };
      } catch (error) {
        return { kind: "orders", fileName: file.name, channelCode: null, fileHash: "", headers: [], mapping: {},
          missingFields: [], totalRows: 0, validRows: 0, errorRows: 0, errors: [],
          error: error instanceof Error ? error.message : "파일을 읽을 수 없습니다." };
      }
    })
  );

  return NextResponse.json({ previews });
  } catch {
    return NextResponse.json({ error: "업로드 요청을 읽을 수 없습니다. 파일과 설정을 확인하세요." }, { status: 400 });
  }
}
