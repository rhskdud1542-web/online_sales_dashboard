import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { readLocalDb } from "@/lib/sales/local-store";
import { errorIsResolved, uploadErrorCounts } from "@/lib/sales/error-status";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const db = await readLocalDb();
    const upload = db.uploads.find(row => row.id === id && row.status !== "deleted");
    if (!upload) return NextResponse.json({ error: "업로드 내역을 찾을 수 없습니다." }, { status: 404 });
    if (new URL(request.url).searchParams.get("format") === "json") {
      const errors = db.errors.filter(row => row.uploadId === id).sort((a, b) => a.rowNumber - b.rowNumber)
        .map(row => ({ rowNumber: row.rowNumber, code: row.errorCode, message: row.errorMessage, rawRow: row.rawRow, resolved: errorIsResolved(db, row) }));
      return NextResponse.json({ fileName: upload.fileName, channel: upload.channelCode, errors, counts: uploadErrorCounts(db, id) });
    }
    const rows = db.errors
      .filter((error) => error.uploadId === id)
      .sort((a, b) => a.rowNumber - b.rowNumber)
      .map((error) => ({ ...error.rawRow, row_number: error.rowNumber, error_code: error.errorCode, error_message: error.errorMessage, resolution_status: errorIsResolved(db, error) ? "해결 완료" : "미해결" }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "upload_errors");
    const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="upload-errors-${id}.xlsx"`
      }
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "오류 내역을 다운로드하지 못했습니다." }, { status: 500 });
  }
}
