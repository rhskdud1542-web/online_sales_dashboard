import crypto from "node:crypto";
import * as XLSX from "xlsx";
import { detectColumnMapping, isSalesDateColumn, salesDateLabel, missingRequiredFields, sampleFileHints } from "@/lib/sales/columns";
import { inferRegion, parseDateToYmd, parseMoney, parseQuantity, text } from "@/lib/sales/normalize";
import { inferPackCount, resolveProductName, type ProductMapping } from "@/lib/sales/products";
import { selfmallColumns, selfmallMoney, selfmallOrderStates, selfmallPointInfo, selfmallPaymentReviewCode } from "./selfmall";
import { tossBenefitColumn, tossAmountColumn, tossFeeRate, tossFee, coupangFeeRate, parseTossBenefitOverrides } from './toss-fees';
import { naverSalesAmounts } from './naver-sales';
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
  excludedUnpaidRows?: number;
  excludedUnpaidOrders?: number;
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

export function parseSalesFile(buffer: Buffer, fileName: string, channelCode: ChannelCode, overrideMapping?: ColumnMapping, _salesDate?: string | null, productMappings: ProductMapping[] = [], confirmedSelfmallOrder?: string, benefitOverrides: Record<number, string> = {}): ParsedWorkbook {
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
  const selfmall=channelCode==='selfmall'?selfmallColumns(headers):null;
  if(selfmall){
    mapping.orderNo=mapping.orderDate;
    mapping.paidAmount=selfmall.columns.price;
    mapping.listAmount=selfmall.columns.price;
  }
  if(channelCode==='toss')mapping.paidAmount=tossAmountColumn(headers);
  const missingFields = [...new Set([...missingRequiredFields(mapping, channelCode),...(selfmall?.missing??[])])];
  if(channelCode==='naver')missingFields.push(...naverSalesAmounts(Object.fromEntries(headers.map(header=>[header,0]))).missing);
  const benefitColumn=channelCode==='toss'?tossBenefitColumn(headers):undefined;
  const corrections = parseTossBenefitOverrides(benefitOverrides);
  if (Object.keys(corrections).length && (channelCode !== 'toss' || !benefitColumn || Object.keys(corrections).some(row => !rawRows.some(source => source.rowNumber === Number(row))))) throw new Error('토스 원본 행과 받은 혜택 열을 확인하세요.');
  if(channelCode==='toss'&&!benefitColumn)missingFields.push('받은혜택');
  const nowYmd = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
  const rows: ParsedSalesRow[] = [];
  const errors: RowValidationError[] = [];
  const orderStates=selfmall?selfmallOrderStates(rawRows,mapping.orderNo,selfmall.columns):null;
  let excludedUnpaidRows=0;
  const excludedUnpaidOrders=new Set<string>();

  rawRows.forEach(({ rawRow: originalRawRow, rowNumber }) => {
    const rawRow = corrections[rowNumber] && benefitColumn ? { ...originalRawRow, [benefitColumn]: corrections[rowNumber], '수정 전 받은 혜택': originalRawRow[benefitColumn] ?? '' } : originalRawRow;
    if(orderStates){
      const key=orderStates.key({rawRow,rowNumber}),state=orderStates.states.get(key)!;
      if(confirmedSelfmallOrder && key!==confirmedSelfmallOrder)return;
      if(state.invalid || (state.zero && state.positive)){errors.push({rowNumber,code:'invalid_order_payment',message:'총 결제금액 또는 적립금 사용액이 올바르지 않습니다. 같은 주문의 결제 정보를 확인하세요.',rawRow});return;}
      if(state.zero && state.unpaid){excludedUnpaidRows++;excludedUnpaidOrders.add(key);return;}
      if(state.zero && !state.pointPayment && key!==confirmedSelfmallOrder){errors.push({rowNumber,code:selfmallPaymentReviewCode,message:`확인 필요 · 주문 ${key}: 총 결제금액이 0원이고 적립금 결제 근거가 없습니다.`,rawRow});return;}
      if(confirmedSelfmallOrder && (!state.zero || state.pointPayment)){errors.push({rowNumber,code:'invalid_order_payment',message:'수동 확인이 필요한 0원 주문이 아닙니다.',rawRow});return;}
    }
    const dateValue = get(rawRow, mapping, "orderDate");
    const orderDate = (channelCode === "selfmall" ? parseOrderNumberDate(dateValue) : parsePaymentDate(dateValue)) ?? "";
    const productName = text(get(rawRow, mapping, "productName")) ?? "";
    const optionName = text(get(rawRow, mapping, "optionName"));
    const quantity = parseQuantity(get(rawRow, mapping, "quantity"));
    const listAmount = parseMoney(get(rawRow, mapping, "listAmount"));
    let discountAmount = parseMoney(get(rawRow, mapping, "discountAmount"));
    const shippingFee = parseMoney(get(rawRow, mapping, "shippingFee"));
    let paidAmount = parseMoney(get(rawRow, mapping, "paidAmount"));
    let pointAmount = 0;
    const cancelAmount = parseMoney(get(rawRow, mapping, "cancelAmount"));
    const refundAmount = parseMoney(get(rawRow, mapping, "refundAmount"));
    const orderStatus = text(get(rawRow, mapping, "orderStatus"));
    const isCancelled = isCancelledStatus(orderStatus);
    const region = inferRegion(text(get(rawRow, mapping, "region")));
    const naver=channelCode==='naver'?naverSalesAmounts(rawRow):null;
    if(naver){
      if(!naver.valid){errors.push({rowNumber,code:'invalid_naver_sales_source',message:`네이버 매출 계산용 원본 금액을 확인하세요.${naver.missing.length?` 누락 열: ${naver.missing.join(', ')}`:' 할인액은 판매자 부담 할인액 이상이어야 하며, 세 금액은 0원 이상의 숫자여야 합니다.'}`,rawRow});return;}
      paidAmount=naver.sales;discountAmount=naver.sellerDiscount;
    }

    if (selfmall) {
      const discounts=[selfmall.columns.additional,selfmall.columns.coupon,selfmall.columns.app];
      const otherDiscount=discounts.reduce((sum,column)=>sum+(column?selfmallMoney(rawRow[column],true):Number.NaN),0);
      paidAmount=selfmallMoney(get(rawRow,mapping,'listAmount'))*quantity;
      const orderState=orderStates!.states.get(orderStates!.key({rawRow,rowNumber}))!;
      pointAmount=orderState.zero && (confirmedSelfmallOrder || orderState.pointPayment) ? paidAmount-otherDiscount : selfmallPointInfo(rawRow,selfmall.columns,paidAmount,otherDiscount).amount;
      discountAmount=otherDiscount+pointAmount;
      const discountedSales=paidAmount-discountAmount;
      if(!Number.isFinite(discountedSales)||discountedSales<0||pointAmount<0){
        errors.push({rowNumber,code:Number.isFinite(discountedSales)?'negative_sales':'invalid_amount',message:'자사몰 상품금액과 할인금액을 확인하세요. 할인 후 금액은 0원 이상이어야 합니다.',rawRow});return;
      }
    }

    // Naver's final product amount already includes source cancellations/refunds.
    const effectiveCancelAmount = naver ? (isCancelled?paidAmount:0) : isCancelled && !cancelAmount && !refundAmount ? paidAmount : cancelAmount;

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
      refundAmount: naver ? 0 : Number.isFinite(refundAmount) ? refundAmount : 0,
      isCancelled,
      orderStatus,
      buyerId: text(get(rawRow, mapping, "buyerId")),
      buyerName: text(get(rawRow, mapping, "buyerName")),
      region,
      rawRow,
      sourceRowNumber: rowNumber
    };
    if(selfmall){parsed.discountIncludedInSales=false;if(pointAmount)parsed.pointAmount=pointAmount;}
    if(selfmall && confirmedSelfmallOrder)parsed.salesConfirmation={kind:'selfmall_points',sourceFile:fileName,sourceHash:fileHash,sourceRow:rowNumber,confirmedAt:new Date().toISOString(),reportingDate:orderDate};
    if(naver){parsed.discountIncludedInSales=true;parsed.buyerPaidAmount=naver.buyerPaid;parsed.naverSalesBasis='seller_v1';}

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
    if(channelCode==='coupang'){
      parsed.platformFee=Number((paidAmount*coupangFeeRate).toFixed(6));
      parsed.platformFeeRate=coupangFeeRate;
      parsed.feeDeductedFromSales=true;
    }
    if(channelCode==='toss'){
      const rate=tossFeeRate(benefitColumn?rawRow[benefitColumn]:undefined);
      if(rate===null){errors.push({rowNumber,code:'unknown_toss_benefit',message:`토스 받은혜택을 확인하세요: ${text(benefitColumn?rawRow[benefitColumn]:undefined)??'값 없음'} (0% 혜택 / 6% 혜택 / 혜택 없음)`,rawRow});return;}
      if(Number.isFinite(paidAmount)&&paidAmount<1000){errors.push({rowNumber,code:'invalid_toss_fee_base',message:'주문금액이 1,000원 미만입니다. 수수료 계산 기준을 확인하세요.',rawRow});return;}
      parsed.platformFee=tossFee(paidAmount,rate);
      parsed.platformFeeRate=rate;
      parsed.feeDeductedFromSales=true;
    }

    const rowErrors = validateRow(parsed, nowYmd, productMappings);
    if (rowErrors.length) errors.push(...rowErrors);
    else rows.push(parsed);
  });

  const dates = rows.map((row) => row.orderDate).sort();
  return { headers, mapping, missingFields, rows, errors, fileHash, totalRows: rawRows.length,
    ...(selfmall?{excludedUnpaidRows,excludedUnpaidOrders:excludedUnpaidOrders.size}:{}),
    salesDateFrom: dates[0] ?? null, salesDateTo: dates[dates.length - 1] ?? null };
}

export function makeItemDedupeKey(row: Pick<ParsedSalesRow, "sourceItemId" | "channelCode" | "orderNo" | "productName" | "optionName" | "orderDate" | "quantity" | "paidAmount">) {
  if (row.sourceItemId) return [row.channelCode, "item", row.sourceItemId].join("|").toLowerCase();
  if (row.orderNo) {
    return [row.channelCode, row.orderNo, row.productName, row.optionName ?? ""].join("|").toLowerCase();
  }
  return [row.channelCode, row.orderDate, row.productName, row.quantity, row.paidAmount].join("|").toLowerCase();
}
