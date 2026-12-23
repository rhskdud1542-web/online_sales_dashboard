import { NextResponse } from "next/server";
import { readLocalDb, type LocalUpload } from "@/lib/sales/local-store";
import { allUploadErrorCounts } from "@/lib/sales/error-status";
import { readCloudRows } from "@/lib/storage/cloud-transfer";
import { cloudStorageEnabled } from "@/lib/storage/mode";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export async function GET(request: Request) {
  try {
    if (new URL(request.url).searchParams.get("details") === "errors") {
      return NextResponse.json({ counts: Object.fromEntries(allUploadErrorCounts(await readLocalDb())) });
    }
    const uploads = cloudStorageEnabled()
      ? (await readCloudRows(getSupabaseAdmin(), "hoonjang_uploads", {
          select: ["id", "createdAt", "salesDate", "salesDateFrom", "salesDateTo", "fileName", "totalRows", "insertedRows", "duplicateRows", "duplicateBreakdown", "errorRows", "grossSales", "netSales", "status", "fileNote", "channelName"].map((key) => `${key}:payload->${key}`).join(",")
        })) as unknown as LocalUpload[]
      : (await readLocalDb()).uploads;
    return NextResponse.json({
      uploads: uploads
        .filter((upload) => upload.status !== "deleted")
        .map((upload) => ({
          id: upload.id,
          created_at: upload.createdAt,
          sales_date: upload.salesDate,
          sales_date_from: upload.salesDateFrom,
          sales_date_to: upload.salesDateTo,
          file_name: upload.fileName,
          total_rows: upload.totalRows,
          inserted_rows: upload.insertedRows,
          duplicate_rows: upload.duplicateRows,
          duplicate_breakdown: upload.duplicateBreakdown ?? null,
          error_rows: upload.errorRows,
          gross_sales: upload.grossSales,
          net_sales: upload.netSales,
          status: upload.status,
          file_note: upload.fileNote,
          channels: { name: upload.channelName }
        }))
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "업로드 내역을 불러오지 못했습니다." }, { status: 500 });
  }
}
