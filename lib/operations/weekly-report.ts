import { randomUUID } from "node:crypto";
import { addDays, format } from "date-fns";
import { channelCodes } from "@/lib/types";
import { summarize } from "@/lib/sales/local-analytics";
import type { LocalDatabase } from "@/lib/sales/local-store";
import { completedDateKst, confirmationLabels, type Operations, type Task } from "./model";
import { OperationError } from "./store";
import { StorageConflictError } from "@/lib/storage/ledger";
import { analyzeProfit } from "./profit";
import type { FeeRecord } from "@/lib/sales/fee-store";
import { reportInput, weeklyReportValues, type ReportInput, type ReportPreview, type WeeklyReport } from "./report-model";

const shift = (date: string, days: number) => format(addDays(new Date(`${date}T00:00:00`), days), "yyyy-MM-dd");
const taskSnapshot = (task: Task) => ({ id: task.id, title: task.title, description: task.description, owner: task.owner, due: task.due, status: task.status });
function select<T extends { id: string }>(rows: T[], ids: string[]): T[] {
  if (ids.some(id => !rows.some(row => row.id === id))) throw new OperationError("선택한 업무·행사가 변경됐습니다. 자료를 새로 불러와 주세요.");
  return [...new Set(ids)].map(id => rows.find(row => row.id === id)!);
}
export function buildWeeklyReport(db: LocalDatabase, state: Operations, input: ReportInput, fees:FeeRecord[]=[]): ReportPreview {
  const previous = { from: shift(input.from, -7), to: shift(input.to, -7) }, next = { from: shift(input.to, 1), to: shift(input.to, 7) };
  const scoped = db.items.filter(row => !input.channel || row.channelCode === input.channel);
  const current = scoped.filter(row => row.orderDate >= input.from && row.orderDate <= input.to), prior = scoped.filter(row => row.orderDate >= previous.from && row.orderDate <= previous.to);
  const metric = (rows: typeof current, old: typeof prior) => {
    const now = summarize(rows), before = summarize(old);
    return { sales: now.netSales, orders: now.orderCount, previousSales: before.netSales, change: before.netSales > 0 ? (now.netSales - before.netSales) / before.netSales * 100 : null };
  };
  const summary = metric(current, prior);
  const filters={channel:input.channel??'',product:'',grain:'day' as const};
  const profit=analyzeProfit(db.items,state,fees,{from:input.from,to:input.to},filters).summary;
  const previousProfit=analyzeProfit(db.items,state,fees,previous,filters).summary;
  const tasks = [...new Map(state.tasks.map(task=>[task.id,task])).values()].filter(task => (!input.owner || task.owner === input.owner) && (!input.channel || task.channelCode === input.channel));
  // Keep the existing snapshot key for saved-report compatibility; it now holds all current-week work.
  const completed = tasks.filter(task => {
    const date=task.due??completedDateKst(task.status==='done'&&task.completedAt?task.completedAt:task.createdAt);
    return date>=input.from&&date<=input.to;
  }).sort((a,b) => (a.due??"9999").localeCompare(b.due??"9999") || a.status.localeCompare(b.status)).map(taskSnapshot);
  const planned = tasks.filter(task => task.status !== "done" && (!task.due || task.due <= next.to)).sort((a,b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.title.localeCompare(b.title)).map(taskSnapshot);
  const promotions = state.promotions.filter(row => (!input.owner || row.owner === input.owner) && (!input.channel || row.channelCode === input.channel) && !["cancelled","rejected"].includes(row.confirmation) && (row.start <= next.to && row.end >= input.from || !!row.deadline && row.deadline >= input.from && row.deadline <= next.to)).sort((a,b) => a.start.localeCompare(b.start)).map(row => ({ id:row.id, title:row.title, channel:row.channelCode, start:row.start, end:row.end, status:confirmationLabels[row.confirmation] }));
  const products = new Map<string,number>();
  for(const row of current.filter(row => !row.isCancelled)) products.set(row.productName,(products.get(row.productName) ?? 0)+row.netSales);
  const latestUploadAt = db.uploads.filter(row => row.status === "completed" && (!input.channel || row.channelCode === input.channel)).reduce<string|null>((latest,row) => !latest || row.createdAt > latest ? row.createdAt : latest,null);
  return { input, candidates:{completed,planned,promotions}, source:{
    generatedAt:new Date().toISOString(), latestUploadAt, previous, next, summary,
    profit:{rate:profit.rate,previousRate:previousProfit.rate,provisional:profit.provisional,previousProvisional:previousProfit.provisional,vatBasis:state.settings.vatBasis},
    channels:channelCodes.filter(code => !input.channel || code === input.channel).map(channel => ({ channel,...metric(current.filter(row => row.channelCode===channel),prior.filter(row => row.channelCode===channel)),share:summary.sales ? summarize(current.filter(row => row.channelCode===channel)).netSales/summary.sales*100 : 0 })),
    days:Array.from({length:7},(_,index) => {const date=shift(input.from,index),previousDate=shift(previous.from,index);return {date,previousDate,sales:summarize(current.filter(row=>row.orderDate===date)).netSales,previousSales:summarize(prior.filter(row=>row.orderDate===previousDate)).netSales};}),
    products:[...products].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([name,sales])=>({name,sales})),
    completed:select(completed,input.completedIds),currentWorkCandidates:completed,planned:select(planned,input.plannedIds),promotions:select(promotions,input.promotionIds)
  }};
}
export function applyWeeklyReport(state: Operations, db: LocalDatabase, request: Record<string,unknown>, fees:FeeRecord[]=[]): WeeklyReport | {deleted:true} {
  state.reports ??= [];
  const index=state.reports.findIndex(row=>row.id===request.id),before=index<0?null:state.reports[index];
  if(request.id && !before)throw new OperationError("보고서를 찾을 수 없습니다.",404);
  if(before && before.revision!==request.revision)throw new StorageConflictError();
  const now=new Date().toISOString();
  if(request.action==='delete'){
    if(!before)throw new OperationError("삭제할 보고서를 선택하세요.");
    state.reports.splice(index,1);state.audit.push({entity:'weekly_report',id:before.id,at:now,before,after:null});return {deleted:true};
  }
  const input=reportInput.parse(request.input);
  const sameScope=before && ['from','to','owner','channel'].every(key=>before.input[key as keyof ReportInput]===input[key as keyof ReportInput]);
  const source=before && sameScope && request.refreshSources!==true ? {...before.source,completed:select(before.source.currentWorkCandidates??before.source.completed,input.completedIds),planned:select(before.source.planned,input.plannedIds),promotions:select(before.source.promotions,input.promotionIds)} : buildWeeklyReport(db,state,input,fees).source;
  const report:WeeklyReport={...weeklyReportValues.parse({input:{...input,completedIds:source.completed.map(task=>task.id)},source}),id:before?.id??randomUUID(),revision:(before?.revision??0)+1,createdAt:before?.createdAt??now,updatedAt:now};
  if(index<0)state.reports.push(report);else state.reports[index]=report;
  state.audit.push({entity:'weekly_report',id:report.id,at:now,before,after:report});return report;
}
