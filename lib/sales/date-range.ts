import { addDays, endOfMonth, endOfWeek, format, startOfMonth, startOfWeek, subDays, subMonths, subYears } from "date-fns";

export type PeriodPreset =
  | "today"
  | "yesterday"
  | "last7"
  | "thisWeek"
  | "lastWeek"
  | "thisMonth"
  | "lastMonth"
  | "last3Months"
  | "year"
  | "custom";

export type CompareMode = "previous" | "previousWeek" | "previousMonth" | "previousYear";

export interface DateRange {
  from: string;
  to: string;
}

const ymd = (date: Date) => format(date, "yyyy-MM-dd");

export function resolveDateRange(preset: PeriodPreset, from?: string | null, to?: string | null): DateRange {
  const today = new Date();
  if (preset === "custom" && from && to) return { from, to };
  if (preset === "yesterday") {
    const date = subDays(today, 1);
    return { from: ymd(date), to: ymd(date) };
  }
  if (preset === "last7") return { from: ymd(subDays(today, 6)), to: ymd(today) };
  if (preset === "thisWeek") return { from: ymd(startOfWeek(today, { weekStartsOn: 1 })), to: ymd(today) };
  if (preset === "lastWeek") {
    const start = startOfWeek(subDays(today, 7), { weekStartsOn: 1 });
    return { from: ymd(start), to: ymd(addDays(start, 6)) };
  }
  if (preset === "thisMonth") return { from: ymd(startOfMonth(today)), to: ymd(today) };
  if (preset === "lastMonth") {
    const month = subMonths(today, 1);
    return { from: ymd(startOfMonth(month)), to: ymd(endOfMonth(month)) };
  }
  if (preset === "last3Months") return { from: ymd(startOfMonth(subMonths(today, 2))), to: ymd(today) };
  if (preset === "year") return { from: `${today.getFullYear()}-01-01`, to: ymd(today) };
  return { from: ymd(today), to: ymd(today) };
}

export function enumerateDates(range: DateRange) {
  const dates: string[] = [];
  let cursor = new Date(`${range.from}T00:00:00`);
  const end = new Date(`${range.to}T00:00:00`);
  while (cursor <= end) {
    dates.push(ymd(cursor));
    cursor = addDays(cursor, 1);
  }
  return dates;
}

export function comparisonRange(range: DateRange, mode: CompareMode): DateRange {
  const start = new Date(`${range.from}T00:00:00`);
  const end = new Date(`${range.to}T00:00:00`);
  const days = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
  if (mode === "previousWeek") return { from: ymd(subDays(start, 7)), to: ymd(subDays(end, 7)) };
  if (mode === "previousMonth") return { from: ymd(subMonths(start, 1)), to: ymd(subMonths(end, 1)) };
  if (mode === "previousYear") return { from: ymd(subYears(start, 1)), to: ymd(subYears(end, 1)) };
  return { from: ymd(subDays(start, days)), to: ymd(subDays(start, 1)) };
}
