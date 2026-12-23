import { z } from "zod";
import { channelCodes } from "@/lib/types";
import type { WeeklyReport } from "./report-model";
import type { SettlementRow } from '@/lib/settlements/model';

export const channelSchema = z.enum(channelCodes);
export const dateSchema = z.string().refine(value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value, "유효한 날짜를 입력하세요.");
const text = z.string().trim().max(4000);
const money = z.number().finite().min(0).max(1e12);
export const proposalLabels = { not_proposed: "미제안", proposed: "제안 완료" } as const;
export const confirmationLabels = { undecided: "대기", confirmed: "확정", rejected: "미선정", cancelled: "취소" } as const;
export const taskStatusLabels = { todo: "예정", doing: "진행 중", done: "완료" } as const;
export const priorityLabels = { low: "일반", normal: "중요", high: "긴급" } as const;
export const costLabels = { discount: "판매자 부담 할인", product: "상품원가", fee: "플랫폼 수수료", advertising: "광고비", shipping: "판매자 배송비", packaging: "포장비", other: "기타 비용" } as const;
export type CostKind = keyof typeof costLabels;
const base = { id: z.string().uuid(), revision: z.number().int().positive(), createdAt: z.string(), updatedAt: z.string() };
export const promotionValues = z.object({
  channelCode: channelSchema, title: text.min(1, "행사명을 입력하세요."), start: dateSchema, end: dateSchema,
  applicationStart: dateSchema.nullable().default(null), deadline: dateSchema.nullable(), targets: z.array(z.object({ key: z.string().nullable(), name: text.min(1), spec: text })).max(100),
  regularPrice: money.nullable(), salePrice: money.nullable(), conditions: text, sellerCost: money.nullable(),
  proposal: z.enum(["not_proposed", "proposed"]), confirmation: z.enum(["undecided", "confirmed", "rejected", "cancelled"]), owner: text, note: text,
  source: z.enum(["manual", "excel"])
}).refine(row => row.start <= row.end, "종료일은 시작일보다 빠를 수 없습니다.")
  .refine(row => !row.applicationStart || !row.deadline || row.applicationStart <= row.deadline, "신청 마감일은 신청 시작일보다 빠를 수 없습니다.");
export type PromotionValues = z.infer<typeof promotionValues>;
export type Promotion = PromotionValues & RecordBase;
export const taskValues = z.object({ title: text.min(1, "업무 제목을 입력하세요."), description: text,
  status: z.enum(["todo", "doing", "done"]), priority: z.enum(["low", "normal", "high"]), due: dateSchema.nullable(),
  owner: text, channelCode: channelSchema.nullable(), promotionId: z.string().uuid().nullable(), note: text });
export type TaskValues = z.infer<typeof taskValues>;
export type Task = TaskValues & RecordBase & { completedAt: string | null };
export const ruleValues = z.object({ kind: z.enum(["product", "fee", "shipping", "packaging"]), channelCode: channelSchema.nullable(),
  productKey: z.string().nullable(), from: dateSchema, to: dateSchema.nullable(), value: money,
  unit: z.enum(["quantity", "pack", "row", "rate"]), vatIncluded: z.boolean(), vatRate: z.number().min(0).max(100).nullable(), note: text
}).refine(row => !row.to || row.from <= row.to, "원가 적용 기간을 확인하세요.")
  .refine(row => row.kind !== "product" || !!row.productKey, "상품원가는 상품·규격을 선택하세요.")
  .refine(row => row.kind !== "fee" || (!!row.channelCode && row.unit === "rate" && row.value <= 100), "수수료는 플랫폼별 0~100% 요율로 입력하세요.")
  .refine(row => row.kind === "fee" || row.unit !== "rate", "원가·배송·포장 단위를 확인하세요.");
export type CostRule = z.infer<typeof ruleValues> & RecordBase;
export const expenseValues = z.object({ kind: z.enum(["product", "fee", "advertising", "shipping", "packaging", "other"]), date: dateSchema,
  coverageTo: dateSchema.nullable(), channelCode: channelSchema.nullable(), productKey: z.string().nullable(), amount: money,
  allocation: z.enum(["unallocated", "revenue", "quantity"]), vatIncluded: z.boolean(), vatRate: z.number().min(0).max(100).nullable(), note: text
}).refine(row => !row.coverageTo || (row.amount === 0 && row.coverageTo >= row.date), "기간 확인은 0원 비용에만 사용할 수 있습니다.")
  .refine(row => !row.productKey || !!row.channelCode, "상품에 연결된 비용은 플랫폼도 선택하세요.");
export type Expense = z.infer<typeof expenseValues> & RecordBase;
export const settingsSchema = z.object({ vatBasis: z.enum(["included", "excluded"]), salesVatRate: z.number().min(0).max(100).nullable(),
  discountTreatment: z.record(channelSchema, z.enum(["included", "subtract", "unknown"])), revision: z.number().int().nonnegative() });
export interface RecordBase { id: string; revision: number; createdAt: string; updatedAt: string }
export interface ProductChoice { key: string; name: string; spec: string }
export interface Audit { entity: string; id: string; at: string; before: unknown; after: unknown }
export interface Operations { version: 1; promotions: Promotion[]; tasks: Task[]; rules: CostRule[]; expenses: Expense[]; settings: z.infer<typeof settingsSchema>; audit: Audit[]; reports?: WeeklyReport[]; settlementRows?: SettlementRow[] }
export function emptyOperations(): Operations {
  return { version: 1, promotions: [], tasks: [], rules: [], expenses: [], settings: { revision: 0, vatBasis: "included", salesVatRate: null,
    discountTreatment: Object.fromEntries(channelCodes.map(code => [code, "unknown"])) as Operations["settings"]["discountTreatment"] }, audit: [] };
}
export function productKey(productId: string, option: string | null) { return JSON.stringify([productId, option?.trim() ?? ""]); }
export const recordBaseSchema = z.object(base);
export function todayKst() { return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date()); }
export function completedDateKst(timestamp: string | null) { return timestamp ? new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date(timestamp)) : "-"; }
export function dueState(date: string | null, completed = false, today = todayKst()) {
  if (!date || completed) return "normal";
  if (date < today) return "overdue";
  return Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`) <= 3 * 86400000 ? "soon" : "normal";
}
