import * as XLSX from "xlsx";
import { detectColumnMapping } from "@/lib/sales/columns";
import { parseSalesFile } from "@/lib/sales/parser";
import { readProductMappings } from "@/lib/sales/product-mapping-store";
import { commitLocalUpload, readLocalDb } from "@/lib/sales/local-store";
import { PriceError } from "@/lib/sales/price-corrections";
import { channelCodes, type ChannelCode } from "@/lib/types";
import { selfmallPaymentReviewCode } from "./selfmall";

export const recoveryHash = (uploadId: string, rowNumber: number) => `recovered-error:${uploadId}:${rowNumber}`;
export async function recoverOrderError(input: unknown) {
  if (!input || typeof input !== "object") throw new PriceError("입력값을 확인하세요.");
  const value = input as Record<string, unknown>;
  if (typeof value.errorId !== "string" || typeof value.paidAmount !== "number" || !Number.isSafeInteger(value.paidAmount) || value.paidAmount < 0 || value.paidAmount > 100_000_000 || typeof value.reason !== "string" || !value.reason.trim() || value.reason.length > 1000) throw new PriceError("결제금액 합계와 등록 사유를 입력하세요.");
  const db = await readLocalDb();
  const error = db.errors.find(row => row.id === value.errorId);
  const upload = error && db.uploads.find(row => row.id === error.uploadId && row.status !== "deleted");
  if (!error || !upload || !channelCodes.includes(error.channelCode as ChannelCode)) throw new PriceError("등록할 오류행을 찾을 수 없습니다.", 404);
  if (error.errorCode === selfmallPaymentReviewCode) throw new PriceError("업로드 오류 상세에서 적립금 결제 완료를 주문 단위로 확인하세요.");
  const channel = error.channelCode as ChannelCode;
  const mapping = { ...detectColumnMapping(Object.keys(error.rawRow), channel), ...upload.mapping };
  // Validate the original row independently of the manually supplied payment total.
  const amountColumn = "__manual_payment_total__";
  const sheet = XLSX.utils.json_to_sheet([{ ...error.rawRow, [amountColumn]: 0 }]);
  const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, sheet, "Sheet1");
  const { mappings } = await readProductMappings();
  const parsed = parseSalesFile(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }), "error-row.xlsx", channel, { ...mapping, paidAmount: amountColumn }, null, mappings);
  if (parsed.missingFields.length || parsed.errors.length || parsed.rows.length !== 1) {
    throw new PriceError(parsed.missingFields.length ? `필수 열 누락: ${parsed.missingFields.join(", ")}` : parsed.errors.map(row => row.message).join(" / ") || "원본 행을 확인하세요.");
  }
  const row = parsed.rows[0];
  row.paidAmount = value.paidAmount;
  if (row.isCancelled && !row.cancelAmount && !row.refundAmount) row.cancelAmount = row.paidAmount;
  if (!row.isCancelled && row.paidAmount < row.cancelAmount + row.refundAmount) throw new PriceError("결제금액이 취소·환불금액보다 작습니다.");
  row.rawRow = error.rawRow;
  row.sourceRowNumber = error.rowNumber;
  return commitLocalUpload({ channelCode: channel, salesDate: null, fileName: error.fileName,
    fileHash: recoveryHash(error.uploadId, error.rowNumber), fileNote: `오류행 수동 등록 · 원본 업로드 ${error.uploadId} · ${error.rowNumber}행 · 입력금액 ${value.paidAmount}원 · ${value.reason.trim()}`,
    mode: "append", duplicateAction: "skip", mapping: { ...mapping, paidAmount: mapping.paidAmount }, headers: Object.keys(error.rawRow), rows: [row], errors: [] });
}
