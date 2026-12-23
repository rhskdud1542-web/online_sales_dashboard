import { z } from "zod";
import { channelSchema, dateSchema } from "./model";

const shortText = z.string().trim().max(250).refine(value=>value.split(/\r?\n/).length<=6,"한 장 보고서의 코멘트는 6줄 이내로 작성하세요.");
const amount = z.number().finite().min(0).max(1e12).nullable();
const manualReportWork = z.object({
  id:z.string().uuid(),title:z.string().trim().min(1,'업무 제목을 입력하세요.').max(200),
  description:z.string().trim().max(1000),owner:z.string().trim().max(60),
  status:z.enum(['todo','doing','done']),due:dateSchema.nullable()
});
export const reportInput = z.object({
  from: dateSchema, to: dateSchema, owner: z.string().trim().max(60), channel: channelSchema.nullable(),
  advertising: z.array(z.object({ channel: channelSchema, spend: amount, sales: amount })).max(6),
  completedIds: z.array(z.string().uuid()), plannedIds: z.array(z.string().uuid()).max(5), promotionIds: z.array(z.string().uuid()).max(3),
  highlights: shortText, decisions: shortText,
  manualCompleted:z.array(manualReportWork).max(20).default([]),manualPlanned:z.array(manualReportWork).max(10).default([])
}).refine(row => Date.parse(row.to) - Date.parse(row.from) === 6 * 86400000, "보고 기간은 7일로 선택하세요.")
  .refine(row => new Set(row.advertising.map(ad => ad.channel)).size === row.advertising.length, "광고 플랫폼이 중복되었습니다.")
  .refine(row=>{
    const ids=[...row.manualCompleted,...row.manualPlanned].map(work=>work.id);
    return new Set(ids).size===ids.length&&!ids.some(id=>row.completedIds.includes(id)||row.plannedIds.includes(id));
  },'직접 입력한 업무 식별자가 중복되었습니다.');
const taskSnapshot = z.object({ id: z.string().uuid(), title: z.string().max(4000), description: z.string().max(4000).optional(), owner: z.string().max(4000), due: dateSchema.nullable(), status: z.enum(["todo", "doing", "done"]) });
const promotionSnapshot = z.object({ id: z.string().uuid(), title: z.string().max(4000), channel: channelSchema, start: dateSchema, end: dateSchema, status: z.string().max(30) });
const metric = z.object({ sales: z.number().finite(), orders: z.number().int().min(0), previousSales: z.number().finite(), change: z.number().finite().nullable() });
export const reportSourceSchema = z.object({
  generatedAt: z.string().datetime(), latestUploadAt: z.string().nullable(), previous: z.object({ from: dateSchema, to: dateSchema }), next: z.object({ from: dateSchema, to: dateSchema }),
  summary: metric, profit: z.object({rate:z.number().finite().nullable(),previousRate:z.number().finite().nullable(),provisional:z.boolean(),previousProvisional:z.boolean(),vatBasis:z.enum(['included','excluded'])}).optional(), channels: z.array(metric.extend({ channel: channelSchema, share: z.number().finite() })).max(6),
  days: z.array(z.object({ date: dateSchema, sales: z.number().finite(), previousDate: dateSchema, previousSales: z.number().finite() })).length(7),
  products: z.array(z.object({ name: z.string(), sales: z.number().finite() })).max(3),
  completed: z.array(taskSnapshot), currentWorkCandidates: z.array(taskSnapshot).optional(), planned: z.array(taskSnapshot).max(5), promotions: z.array(promotionSnapshot).max(3)
});
export const weeklyReportValues = z.object({ input: reportInput, source: reportSourceSchema });
export type ReportInput = z.infer<typeof reportInput>;
export type ReportWork = z.infer<typeof manualReportWork>;
export type ReportSource = z.infer<typeof reportSourceSchema>;
export type WeeklyReport = z.infer<typeof weeklyReportValues> & { id: string; revision: number; createdAt: string; updatedAt: string };
export type ReportCandidates = { completed: ReportSource["completed"]; planned: ReportSource["planned"]; promotions: ReportSource["promotions"] };
export type ReportPreview = { input: ReportInput; source: ReportSource; candidates: ReportCandidates };

export function reportWorkRows(input:ReportInput,source:ReportSource){
  const combine=(existing:ReportSource['completed'],manual:ReportWork[]|undefined)=>[...existing,...(manual??[])]
    .filter(row=>row.title.trim()&&(!input.owner||row.owner===input.owner));
  return {completed:combine(source.completed,input.manualCompleted),planned:combine(source.planned,input.manualPlanned)};
}

export function reportAdvertising(input: ReportInput) {
  const rows = input.advertising.filter(row => !input.channel || row.channel === input.channel);
  const spend = rows.some(row => row.spend !== null) ? rows.reduce((sum, row) => sum + (row.spend ?? 0), 0) : null;
  const sales = rows.some(row => row.sales !== null) ? rows.reduce((sum, row) => sum + (row.sales ?? 0), 0) : null;
  const complete = rows.length === (input.channel ? 1 : 6) && rows.every(row => row.spend !== null && row.sales !== null);
  return { spend, sales, complete, roas: complete && spend !== null && spend > 0 && sales !== null ? sales / spend * 100 : null };
}
