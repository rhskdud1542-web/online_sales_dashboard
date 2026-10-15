import { NextResponse } from "next/server";
import { readLocalDb } from "@/lib/sales/local-store";
import { uploadErrorCounts } from "@/lib/sales/error-status";

export async function GET() {
  try {
    const db = await readLocalDb();
    return NextResponse.json({
      uploads: db.uploads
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
          error_counts: uploadErrorCounts(db, upload.id),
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
