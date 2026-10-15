import crypto from "node:crypto";
import * as XLSX from "xlsx";
import { parseDateToYmd, parseMoney, parseQuantity, text } from "@/lib/sales/normalize";
import type { ParsedAdRow, RowValidationError } from "@/lib/types";

export interface ParsedAdWorkbook {
  fileHash: string;
  rows: ParsedAdRow[];
  errors: RowValidationError[];
  totalRows: number;
}

type RawRow = Record<string, unknown>;

function cell(row: RawRow, key: string) {
  return row[key];
}

function rowObject(headers: string[], row: unknown[]) {
  return Object.fromEntries(headers.map((header, index) => [header || `column_${index + 1}`, row[index] ?? ""]));
}

function parseRoas(value: unknown, cost: number, sales: number) {
  const direct = parseMoney(value);
  if (Number.isFinite(direct) && direct > 0) return direct > 20 ? direct : direct * 100;
  return cost > 0 ? (sales / cost) * 100 : null;
}

function pushAdRow(rows: ParsedAdRow[], errors: RowValidationError[], input: Omit<ParsedAdRow, "roas"> & { roas?: unknown }) {
  if (!input.adDate) {
    errors.push({ rowNumber: input.sourceRowNumber, code: "missing_ad_date", message: "광고 날짜가 없습니다.", rawRow: input.rawRow });
    return;
  }
  if (!input.adCost && !input.adSales) return;
  rows.push({
    ...input,
    roas: parseRoas(input.roas, input.adCost, input.adSales)
  });
}

function parseAdDashboard(workbook: XLSX.WorkBook, rows: ParsedAdRow[], errors: RowValidationError[]) {
  const sheet = workbook.Sheets["광고통합"];
  if (!sheet) return 0;
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false });
  let parsedCount = 0;
  for (let i = 6; i < matrix.length; i += 1) {
    const row = matrix[i] ?? [];
    const naverDate = parseDateToYmd(row[0]);
    if (naverDate) {
      const searchCost = parseMoney(row[1]);
      const displayCost = parseMoney(row[2]);
      const searchSales = parseMoney(row[4]);
      const displaySales = parseMoney(row[5]);
      pushAdRow(rows, errors, {
        adDate: naverDate,
        platform: "naver",
        adType: "검색광고",
        campaignName: null,
        impressions: 0,
        clicks: 0,
        orders: 0,
        adCost: searchCost,
        adSales: searchSales,
        roas: row[7],
        rawRow: Object.fromEntries(row.map((value, index) => [`column_${index + 1}`, value])),
        sourceRowNumber: i + 1
      });
      pushAdRow(rows, errors, {
        adDate: naverDate,
        platform: "naver",
        adType: "성과형광고",
        campaignName: null,
        impressions: 0,
        clicks: 0,
        orders: 0,
        adCost: displayCost,
        adSales: displaySales,
        roas: row[8],
        rawRow: Object.fromEntries(row.map((value, index) => [`column_${index + 1}`, value])),
        sourceRowNumber: i + 1
      });
      parsedCount += 2;
    }

    const coupangDate = parseDateToYmd(row[10]);
    if (coupangDate) {
      pushAdRow(rows, errors, {
        adDate: coupangDate,
        platform: "coupang",
        adType: "쿠팡광고",
        campaignName: null,
        impressions: 0,
        clicks: 0,
        orders: 0,
        adCost: parseMoney(row[11]),
        adSales: parseMoney(row[12]),
        roas: row[13],
        rawRow: Object.fromEntries(row.map((value, index) => [`column_${index + 1}`, value])),
        sourceRowNumber: i + 1
      });
      parsedCount += 1;
    }
  }
  return parsedCount;
}

function parseSheetByHeader(
  workbook: XLSX.WorkBook,
  sheetName: string,
  headerRow: number,
  platform: ParsedAdRow["platform"],
  adType: string,
  config: {
    date: string;
    campaign?: string;
    impressions?: string;
    clicks?: string;
    orders?: string;
    cost: string;
    sales: string;
    roas?: string;
  },
  rows: ParsedAdRow[],
  errors: RowValidationError[]
) {
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) return 0;
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false });
  const headers = (matrix[headerRow - 1] ?? []).map((value) => String(value).trim());
  let parsedCount = 0;
  matrix.slice(headerRow).forEach((row, index) => {
    const rawRow = rowObject(headers, row);
    const adDate = parseDateToYmd(cell(rawRow, config.date)) ?? "";
    if (!adDate) return;
    pushAdRow(rows, errors, {
      adDate,
      platform,
      adType,
      campaignName: config.campaign ? text(cell(rawRow, config.campaign)) : null,
      impressions: config.impressions ? parseQuantity(cell(rawRow, config.impressions)) : 0,
      clicks: config.clicks ? parseQuantity(cell(rawRow, config.clicks)) : 0,
      orders: config.orders ? parseQuantity(cell(rawRow, config.orders)) : 0,
      adCost: parseMoney(cell(rawRow, config.cost)),
      adSales: parseMoney(cell(rawRow, config.sales)),
      roas: config.roas ? cell(rawRow, config.roas) : undefined,
      rawRow,
      sourceRowNumber: headerRow + index + 1
    });
    parsedCount += 1;
  });
  return parsedCount;
}

export function parseAdFile(buffer: Buffer): ParsedAdWorkbook {
  const fileHash = crypto.createHash("sha256").update(buffer).digest("hex");
  const workbook = XLSX.read(buffer, { type: "buffer", raw: false, cellDates: true });
  const rows: ParsedAdRow[] = [];
  const errors: RowValidationError[] = [];
  let totalRows = parseAdDashboard(workbook, rows, errors);
  if (rows.length > 0) return { fileHash, rows, errors, totalRows };

  totalRows += parseSheetByHeader(
    workbook,
    "쿠팡광고",
    3,
    "coupang",
    "쿠팡광고",
    { date: "날짜", campaign: "캠페인명", impressions: "노출수", clicks: "클릭수", orders: "총 주문수", cost: "광고비", sales: "총 전환매출액", roas: "총광고수익률" },
    rows,
    errors
  );
  totalRows += parseSheetByHeader(
    workbook,
    "성과형 디스플레이 광고",
    3,
    "naver",
    "성과형광고",
    { date: "기간", campaign: "캠페인 이름", clicks: "클릭", cost: "총 비용", sales: "구매완료 전환 매출액", roas: "광고 수익률" },
    rows,
    errors
  );
  totalRows += parseSheetByHeader(
    workbook,
    "검색광고(신)",
    2,
    "naver",
    "검색광고",
    { date: "일별", campaign: "광고그룹", impressions: "노출수", clicks: "클릭수", cost: "총비용(VAT포함,원)", sales: "전환매출액(원)", roas: "광고수익률(%)" },
    rows,
    errors
  );

  return { fileHash, rows, errors, totalRows };
}
