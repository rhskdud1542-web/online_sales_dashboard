import * as XLSX from "xlsx";
import { parsePaymentDate } from "@/lib/sales/parser";
import { channelCodes } from "@/lib/types";
import { channelLabels } from "@/lib/sales/columns";
import { confirmationLabels, proposalLabels, promotionValues, type Promotion, type PromotionValues } from "./model";

import { importFields, type ImportField, type ImportMapping } from "./promotion-fields";
export type { ImportMapping } from "./promotion-fields";
const aliases: Record<ImportField, string[]> = { channelCode: ["플랫폼", "채널", "판매채널"], title: ["행사명", "프로모션명", "행사"], applicationStart: ["신청시작일", "제안시작일"], start: ["시작일", "행사시작일"], end: ["종료일", "행사종료일"], deadline: ["신청마감일", "제안마감일", "마감일"], productName: ["대상상품", "상품명", "제품명"], spec: ["규격", "옵션", "옵션명"], regularPrice: ["정상가", "판매가"], salePrice: ["행사가", "할인가"], conditions: ["할인쿠폰조건", "조건", "쿠폰조건"], sellerCost: ["판매자부담비용", "판매자부담금"], proposal: ["제안여부"], confirmation: ["확정상태", "확정여부"], owner: ["담당자"], note: ["메모", "비고"] };
const clean = (value: unknown) => String(value ?? "").trim();
const normalized = (value: unknown) => clean(value).replace(/[^a-z0-9가-힣]/gi, "").toLowerCase();
export function parsePromotionDate(value: unknown) {
  const short = clean(value).match(/^(\d{2})[.\/-](\d{1,2})[.\/-](\d{1,2})\.?$/);
  return parsePaymentDate(short ? `20${short[1]}-${short[2].padStart(2, "0")}-${short[3].padStart(2, "0")}` : value);
}
export function promotionIdentity(row: PromotionValues) { return JSON.stringify([row.channelCode, row.title.trim(), row.start, row.end, row.targets.map(target => [target.name.trim(), target.spec.trim()]).sort()]); }
export function parsePromotionFile(buffer: Buffer, options: { headerRow: number; sheet?: string; mapping?: ImportMapping; channel?: string }, existing: Promotion[]) {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: false, sheetRows: 10001 });
  const sheetName = options.sheet || workbook.SheetNames[0];
  if (!workbook.Sheets[sheetName]) throw new Error("시트를 선택하세요.");
  if (!Number.isSafeInteger(options.headerRow) || options.headerRow < 1 || options.headerRow > 100) throw new Error("헤더 행은 1~100행으로 선택하세요.");
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], { header: 1, defval: "", blankrows: true, range: 0 });
  if (matrix.length > 10000) throw new Error("한 번에 최대 10,000행까지 업로드하세요.");
  const headers = (matrix[options.headerRow - 1] ?? []).map((value, index) => clean(value) || `열 ${index + 1}`);
  const mapping: ImportMapping = options.mapping ?? {};
  if (!options.mapping) for (const field of Object.keys(importFields) as ImportField[]) {
    const index = headers.findIndex(value => aliases[field].includes(normalized(value)));
    if (index >= 0) mapping[field] = index;
  }
  for (const [field, index] of Object.entries(mapping)) if (!(field in importFields) || !Number.isInteger(index) || Number(index) < 0 || Number(index) >= headers.length) throw new Error("열 매핑을 확인하세요.");
  const missing = (["title", "start", "end"] as ImportField[]).filter(field => mapping[field] == null).map(field => importFields[field]);
  if (mapping.channelCode == null && !options.channel) missing.push("플랫폼");
  const rows: { rowNumber: number; values: PromotionValues; duplicate: { id: string; revision: number } | null }[] = [], errors: { rowNumber: number; message: string }[] = [];
  const seen = new Map(existing.map(row => [promotionIdentity(row), row]));
  const value = (row: unknown[], field: ImportField) => mapping[field] == null ? "" : row[mapping[field]!];
  const amount = (raw: unknown) => { if (!clean(raw)) return null; const text = clean(raw).replace(/[₩원,\s]/g, ""); if (!/^\d+(\.\d+)?$/.test(text)) throw new Error("금액은 0 이상의 숫자여야 합니다."); return Number(text); };
  for (const [index, row] of matrix.entries()) {
    if (index < options.headerRow || !row.some(cell => clean(cell))) continue;
    if (missing.length) { errors.push({ rowNumber: index + 1, message: `필수 열 누락: ${missing.join(", ")}` }); continue; }
    try {
      const rawChannel = clean(value(row, "channelCode")) || options.channel || "";
      const channelCode = channelCodes.find(code => normalized(code) === normalized(rawChannel) || normalized(channelLabels[code]) === normalized(rawChannel) || ({ naver: "네이버", coupang: "쿠팡", ebay: "이베이", talkstore: "톡스토어", toss: "토스", selfmall: "자사몰" }[code]) === rawChannel);
      const enumValue = (raw: unknown, labels: Record<string, string>, fallback: string) => {
        if (!clean(raw)) return fallback;
        if (labels === confirmationLabels && clean(raw) === "미정") return "undecided";
        const key = Object.keys(labels).find(key => key === clean(raw) || normalized(labels[key]) === normalized(raw));
        if (!key) throw new Error(`상태 값을 확인하세요: ${clean(raw)}`); return key;
      };
      const productName = clean(value(row, "productName"));
      const parsed = promotionValues.safeParse({ channelCode, title: clean(value(row, "title")), start: parsePromotionDate(value(row, "start")), end: parsePromotionDate(value(row, "end")),
        applicationStart: clean(value(row, "applicationStart")) ? parsePromotionDate(value(row, "applicationStart")) || "invalid" : null,
        deadline: clean(value(row, "deadline")) ? parsePromotionDate(value(row, "deadline")) || "invalid" : null,
        targets: productName ? [{ key: null, name: productName, spec: clean(value(row, "spec")) }] : [], regularPrice: amount(value(row, "regularPrice")), salePrice: amount(value(row, "salePrice")), sellerCost: amount(value(row, "sellerCost")),
        conditions: clean(value(row, "conditions")), proposal: enumValue(value(row, "proposal"), proposalLabels, "not_proposed"), confirmation: enumValue(value(row, "confirmation"), confirmationLabels, "undecided"), owner: clean(value(row, "owner")), note: clean(value(row, "note")), source: "excel" });
      if (!parsed.success) throw new Error(parsed.error.issues.map(issue => `${issue.path.join(".")}: ${issue.message}`).join(" / "));
      const previous = seen.get(promotionIdentity(parsed.data));
      rows.push({ rowNumber: index + 1, values: parsed.data, duplicate: previous ? { id: previous.id, revision: previous.revision } : null });
    } catch (error) { errors.push({ rowNumber: index + 1, message: error instanceof Error ? error.message : "행 오류" }); }
  }
  return { sheets: workbook.SheetNames, sheet: sheetName, headers, mapping, missing, rows, errors, totalRows: rows.length + errors.length };
}
