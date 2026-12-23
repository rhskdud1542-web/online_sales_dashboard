import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { markUploadErrorsCustomerCancelled, readLocalDb, withSalesMutation } from "@/lib/sales/local-store";
import { errorIsResolved, uploadErrorCounts } from "@/lib/sales/error-status";
import { readOriginalUpload } from "@/lib/sales/original-archive";
import { PointConfirmationError, prepareSelfmallPointOrder, saveSelfmallPointOrder } from "@/lib/sales/selfmall-point-confirmation";
import { selfmallPaymentReviewCode } from "@/lib/sales/selfmall";
import { StorageConflictError } from "@/lib/storage/ledger";
import { repairUploadError, UploadRepairError } from "@/lib/sales/repair-upload-error";
import { menuProductNames } from "@/lib/sales/products";
import { MappingError } from "@/lib/sales/product-mapping-store";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const db = await readLocalDb();
    const upload = db.uploads.find(row => row.id === id && row.status !== "deleted");
    if (!upload) return NextResponse.json({ error: "업로드 내역을 찾을 수 없습니다." }, { status: 404 });
    if (new URL(request.url).searchParams.get("format") === "json") {
      const errors = db.errors.filter(row => row.uploadId === id).sort((a, b) => a.rowNumber - b.rowNumber)
        .map(row => ({ id: row.id, rowNumber: row.rowNumber, code: row.errorCode, message: row.errorMessage, rawRow: row.rawRow, resolution: row.resolution, resolved: errorIsResolved(db, row) }));
      return NextResponse.json({ fileName: upload.fileName, channel: upload.channelCode, menus: menuProductNames, errors, counts: uploadErrorCounts(db, id) });
    }
    const rows = db.errors
      .filter((error) => error.uploadId === id)
      .sort((a, b) => a.rowNumber - b.rowNumber)
      .map((error) => ({ ...error.rawRow, row_number: error.rowNumber, error_code: error.errorCode, error_message: error.errorMessage, resolution_status: error.resolution?.kind === 'customer_cancelled' ? '고객 취소 · 매출 제외' : errorIsResolved(db, error) ? "해결 완료" : "미해결" }));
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

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params, input = await request.json();
    return NextResponse.json(await withSalesMutation(() => repairUploadError(id, input)));
  } catch (error) {
    if (error instanceof UploadRepairError || error instanceof StorageConflictError || error instanceof MappingError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof SyntaxError) return NextResponse.json({ error: '입력 형식을 확인하세요.' }, { status: 400 });
    return NextResponse.json({ error: '오류 수정을 저장하지 못했습니다. 다시 확인하세요.' }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const input = await request.json();
    const action = input?.action ?? 'points';
    if (input?.confirmed !== true || typeof input.orderNo !== 'string' || !/^\d{8}[\d-]+$/.test(input.orderNo) || !['points', 'customer_cancelled'].includes(action)) return NextResponse.json({ error: '주문번호와 카페24 처리 상태를 확인하세요.' }, { status: 400 });
    return await withSalesMutation(async () => {
    const db = await readLocalDb();
    const upload = db.uploads.find(row => row.id === id && row.channelCode === 'selfmall' && row.status === 'completed');
    const rows = db.errors.filter(row => row.uploadId === id && row.errorCode === selfmallPaymentReviewCode && String(row.rawRow[upload?.mapping.orderNo ?? '주문번호'] ?? '').trim() === input.orderNo);
    if (!upload || !rows.length) return NextResponse.json({ error: '확인할 0원 주문을 찾지 못했습니다.' }, { status: 404 });
    const cancelled = rows.some(row => row.resolution?.kind === 'customer_cancelled');
    if (action === 'customer_cancelled') {
      if (db.items.some(row => row.channelCode === 'selfmall' && row.orderNo === input.orderNo)) return NextResponse.json({ error: '이미 등록된 주문입니다. 취소·교환·반품 탭에서 처리하세요.' }, { status: 409 });
      await markUploadErrorsCustomerCancelled(rows.map(row => row.id));
      return NextResponse.json({ resolution: 'customer_cancelled', resolvedRows: rows.length });
    }
    if (cancelled) return NextResponse.json({ error: '이미 고객 취소로 확인한 주문입니다.' }, { status: 409 });
    const original = await readOriginalUpload(upload.fileHash);
    if (!original) return NextResponse.json({ error: '보관된 원본이 없습니다. 원본 파일을 확인하세요.' }, { status: 409 });
    const parsed = await prepareSelfmallPointOrder(original, upload.fileName, input.orderNo);
    return NextResponse.json(await saveSelfmallPointOrder(parsed, upload.fileName));
    });
  } catch (error) {
    if (error instanceof PointConfirmationError || error instanceof SyntaxError) return NextResponse.json({ error: error instanceof PointConfirmationError ? error.message : '입력값을 확인하세요.' }, { status: 400 });
    if (error instanceof StorageConflictError) return NextResponse.json({ error: error.message }, { status: 409 });
    return NextResponse.json({ error: '주문 확인을 저장하지 못했습니다.' }, { status: 500 });
  }
}
