import crypto from "node:crypto";
import * as XLSX from "xlsx";
import { detectColumnMapping, isSalesDateColumn, salesDateLabel, missingRequiredFields, sampleFileHints } from "@/lib/sales/columns";
import { inferRegion, parseDateToYmd, parseMoney, parseQuantity, text } from "@/lib/sales/normalize";
import { inferPackCount, resolveProductName, type ProductMapping } from "@/lib/sales/products";
import type { ChannelCode, ColumnMapping, ParsedSalesRow, RowValidationError, StandardField } from "@/lib/types";

export interface ParsedWorkbook {
  headers: string[];
  mapping: ColumnMapping;
  missingFields: string[];
  rows: ParsedSalesRow[];
  errors: RowValidationError[];
  fileHash: string;
  totalRows: number;
  salesDateFrom: string | null;
  salesDateTo: string | null;
}

type RawRow = Record<string, unknown>;

function headerScore(headers: string[], channelCode: ChannelCode) {
  const mapping = detectColumnMapping(headers, channelCode);
  return Object.keys(mapping).length - missingRequiredFields(mapping, channelCode).length * 4;
}

function chooseHeader(matrix: unknown[][], channelCode: ChannelCode, preferredHeaderRow: number) {
  const candidates = matrix.slice(0, Math.min(matrix.length, 8)).map((row, index) => ({
    index,
    headers: row.map((value) => String(value).trim()),
    score: headerScore(row.map((value) => String(value).trim()), channelCode)
  }));
  const best = candidates.sort((a, b) => b.score - a.score)[0];
  return best && best.score > headerScore(matrix[preferredHeaderRow - 1]?.map((value) => String(value).trim()) ?? [], channelCode)
    ? best
    : {
        index: preferredHeaderRow - 1,
        headers: (matrix[preferredHeaderRow - 1] ?? []).map((value) => String(value).trim()),
        score: 0
      };
}

function isInstructionRow(row: unknown[]) {
  const values = row.map((value) => String(value ?? "").trim()).filter(Boolean);
  if (!values.length) return true;
  const instructionCount = values.filter((value) => /수정\s*(불가|가능)|입력\s*및\s*수정|다운로드 받은 파일/.test(value)).length;
  return instructionCount >= Math.max(1, Math.floor(values.length * 0.6));
}

function readSheetRows(buffer: Buffer, fileName: string, channelCode: ChannelCode): { rawRow: RawRow; rowNumber: number }[] {
  if (fileName.toLowerCase().endsWith(".csv")) {
    const workbook = XLSX.read(buffer, { type: "buffer", raw: false });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    return XLSX.utils.sheet_to_json<RawRow>(sheet, { defval: "", raw: false }).map((rawRow, index) => ({ rawRow, rowNumber: index + 2 }));
  }

  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true, raw: false });
  const hint = sampleFileHints[channelCode];
  const sheetName = hint.sheet && workbook.SheetNames.includes(hint.sheet) ? hint.sheet : workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false });
  const chosenHeader = chooseHeader(matrix, channelCode, hint.headerRow);
  const header = chosenHeader.headers;
  let dataStartIndex = chosenHeader.index === hint.headerRow - 1 ? hint.dataStartRow - 1 : chosenHeader.index + 1;
  while (dataStartIndex < matrix.length && isInstructionRow(matrix[dataStartIndex] ?? [])) dataStartIndex += 1;
  const rows = matrix.slice(dataStartIndex);

  return rows
    .map((row, index) => ({ row, rowNumber: dataStartIndex + index + 1 }))
    .filter(({ row }) => row.some((cell) => String(cell ?? "").trim() !== ""))
    .map(({ row, rowNumber }) => ({
      rawRow: Object.fromEntries(header.map((column, index) => [column || `column_${index + 1}`, row[index] ?? ""])), rowNumber
    }));
}

function get(row: RawRow, mapping: ColumnMapping, field: StandardField): unknown {
  const column = mapping[field];
  return column ? row[column] : undefined;
}

function isCancelledStatus(orderStatus: string | null) {
  if (!orderStatus) return false;
  return /취소|환불|반품|교환|클레임|주문무효|구매취소/i.test(orderStatus);
}

function validateRow(row: ParsedSalesRow, nowYmd: string, productMappings: ProductMapping[]): RowValidationError[] {
  const errors: RowValidationError[] = [];
  if (!row.orderDate) errors.push({ rowNumber: row.sourceRowNumber, code: ["coupang", "talkstore", "toss", "selfmall"].includes(row.channelCode) ? "missing_order_date" : "missing_payment_date", message: row.channelCode === "selfmall" ? "주문번호 앞 8자리가 올바른 날짜(YYYYMMDD)가 아닙니다." : `${salesDateLabel(row.channelCode)}이 없거나 올바른 날짜가 아닙니다.`, rawRow: row.rawRow });
  if (!row.productName) errors.push({ rowNumber: row.sourceRowNumber, code: "missing_product", message: "상품명이 없습니다.", rawRow: row.rawRow });
  if (row.productName && !resolveProductName(row.productName, row.channelCode, row.optionName, productMappings).matched) {
    errors.push({ rowNumber: row.sourceRowNumber, code: "unknown_product", message: `상품 매핑이 필요합니다: ${row.productName}`, rawRow: row.rawRow });
  }
  if (!Number.isFinite(row.quantity)) errors.push({ rowNumber: row.sourceRowNumber, code: "invalid_quantity", message: "판매수량이 숫자가 아닙니다.", rawRow: row.rawRow });
  if (!Number.isFinite(row.paidAmount)) errors.push({ rowNumber: row.sourceRowNumber, code: "invalid_amount", message: "매출금액이 숫자가 아닙니다.", rawRow: row.rawRow });
  if (row.orderDate > nowYmd) errors.push({ rowNumber: row.sourceRowNumber, code: "future_date", message: "미래 날짜 데이터입니다.", rawRow: row.rawRow });
  if (row.paidAmount < 0) errors.push({ rowNumber: row.sourceRowNumber, code: "negative_sales", message: "음수 매출입니다.", rawRow: row.rawRow });
  if (row.paidAmount > 100_000_000) errors.push({ rowNumber: row.sourceRowNumber, code: "abnormal_sales", message: "지나치게 큰 비정상 금액입니다.", rawRow: row.rawRow });
  return errors;
}

export function parsePaymentDate(value: unknown): string | null {
  const parsed = parseDateToYmd(value);
  if (!parsed) return null;
  const source = typeof value === "string" ? value.trim().match(/^(\d{4})[-.\/년\s]+(\d{1,2})[-.\/월\s]+(\d{1,2})/) : null;
  if (source && parsed !== `${source[1]}-${source[2].padStart(2, "0")}-${source[3].padStart(2, "0")}`) return null;
  const date = new Date(`${parsed}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== parsed ? null : parsed;
}

export function parseOrderNumberDate(value: unknown): string | null {
  const prefix = String(value ?? "").trim().match(/^(\d{4})(\d{2})(\d{2})/);
  return prefix ? parsePaymentDate(`${prefix[1]}-${prefix[2]}-${prefix[3]}`) : null;
}

export function parseSalesFile(buffer: Buffer, fileName: string, channelCode: ChannelCode, overrideMapping?: ColumnMapping, _salesDate?: string | null, productMappings: ProductMapping[] = []): ParsedWorkbook {
  const fileHash = crypto.createHash("sha256").update(buffer).digest("hex");
  const rawRows = readSheetRows(buffer, fileName, channelCode);
  const headers = rawRows.length ? Object.keys(rawRows[0].rawRow) : [];
  const mapping = { ...detectColumnMapping(headers, channelCode), ...overrideMapping };
  for (const field of Object.keys(mapping) as StandardField[]) {
    if (!headers.includes(mapping[field] ?? "")) delete mapping[field];
  }
  if (mapping.orderDate && !isSalesDateColumn(mapping.orderDate, channelCode)) {
    mapping.orderDate = detectColumnMapping(headers, channelCode).orderDate;
  }
  const missingFields = missingRequiredFields(mapping, channelCode);
  const nowYmd = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
  const rows: ParsedSalesRow[] = [];
  const errors: RowValidationError[] = [];

  rawRows.forEach(({ rawRow, rowNumber }) => {
    const dateValue = get(rawRow, mapping, "orderDate");
    const orderDate = (channelCode === "selfmall" ? parseOrderNumberDate(dateValue) : parsePaymentDate(dateValue)) ?? "";
    const productName = text(get(rawRow, mapping, "productName")) ?? "";
    const optionName = text(get(rawRow, mapping, "optionName"));
    const quantity = parseQuantity(get(rawRow, mapping, "quantity"));
    const listAmount = parseMoney(get(rawRow, mapping, "listAmount"));
    const discountAmount = parseMoney(get(rawRow, mapping, "discountAmount"));
    const shippingFee = parseMoney(get(rawRow, mapping, "shippingFee"));
    let paidAmount = parseMoney(get(rawRow, mapping, "paidAmount"));
    const cancelAmount = parseMoney(get(rawRow, mapping, "cancelAmount"));
    const refundAmount = parseMoney(get(rawRow, mapping, "refundAmount"));
    const orderStatus = text(get(rawRow, mapping, "orderStatus"));
    const isCancelled = isCancelledStatus(orderStatus);
    const region = inferRegion(text(get(rawRow, mapping, "region")));

    if (channelCode === "selfmall" && Number.isFinite(paidAmount) && Number.isFinite(quantity)) {
      paidAmount *= quantity;
    }

    const effectiveCancelAmount = isCancelled && !cancelAmount && !refundAmount ? paidAmount : cancelAmount;

    const parsed: ParsedSalesRow = {
      orderDate,
      orderNo: text(get(rawRow, mapping, "orderNo")),
      channelCode,
      productName,
      optionName,
      quantity,
      packCount: inferPackCount(productName, optionName, quantity),
      listAmount: Number.isFinite(listAmount) ? listAmount : 0,
      discountAmount: Number.isFinite(discountAmount) ? discountAmount : 0,
      shippingFee: Number.isFinite(shippingFee) ? shippingFee : 0,
      paidAmount,
      cancelAmount: Number.isFinite(effectiveCancelAmount) ? effectiveCancelAmount : 0,
      refundAmount: Number.isFinite(refundAmount) ? refundAmount : 0,
      isCancelled,
      orderStatus,
      buyerId: text(get(rawRow, mapping, "buyerId")),
      buyerName: text(get(rawRow, mapping, "buyerName")),
      region,
      rawRow,
      sourceRowNumber: rowNumber
    };

    parsed.sourceItemId = text(rawRow[channelCode === "naver" ? "상품주문번호" : channelCode === "toss" ? "주문상품번호" : ""]);
    parsed.inflowPath = text(rawRow[channelCode === "naver" ? "주문 유입경로" : "유입경로"]);
    const feeColumns = channelCode === "naver"
      ? ["네이버페이 주문관리 수수료", "매출연동 수수료"]
      : channelCode === "talkstore" ? ["기본수수료", "노출추가수수료", "추천리워드수수료"]
      : channelCode === "ebay" ? ["서비스이용료"] : [];
    const hasFees = feeColumns.length > 0 && feeColumns.every((column) => text(rawRow[column]) !== null);
    const fees = feeColumns.map((column) => Math.abs(parseMoney(rawRow[column])));
    parsed.platformFee = hasFees && fees.every(Number.isFinite)
      ? Math.max(0, fees.reduce((sum, value) => sum + value, 0) - (channelCode === "talkstore" ? parseMoney(rawRow["수수료할인금액"]) : 0))
      : null;
    parsed.expectedSettlement = text(rawRow["정산예정금액"]) !== null ? parseMoney(rawRow["정산예정금액"]) : null;
    if (parsed.expectedSettlement !== null && !Number.isFinite(parsed.expectedSettlement)) parsed.expectedSettlement = null;

    const rowErrors = validateRow(parsed, nowYmd, productMappings);
    if (rowErrors.length) errors.push(...rowErrors);
    else rows.push(parsed);
  });

  const dates = rows.map((row) => row.orderDate).sort();
  return { headers, mapping, missingFields, rows, errors, fileHash, totalRows: rawRows.length,
    salesDateFrom: dates[0] ?? null, salesDateTo: dates[dates.length - 1] ?? null };
}

export function makeItemDedupeKey(row: Pick<ParsedSalesRow, "sourceItemId" | "channelCode" | "orderNo" | "productName" | "optionName" | "orderDate" | "quantity" | "paidAmount">) {
  if (row.sourceItemId) return [row.channelCode, "item", row.sourceItemId].join("|").toLowerCase();
  if (row.orderNo) {
    return [row.channelCode, row.orderNo, row.productName, row.optionName ?? ""].join("|").toLowerCase();
  }
  return [row.channelCode, row.orderDate, row.productName, row.quantity, row.paidAmount].join("|").toLowerCase();
}
