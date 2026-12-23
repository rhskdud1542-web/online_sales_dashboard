import { addDays, endOfMonth, endOfWeek, format, startOfMonth, startOfWeek } from "date-fns";
import type { Promotion } from "./model";
export function calendarDays(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return [];
  const target = new Date(`${month}-01T00:00:00`), end = endOfWeek(endOfMonth(target), { weekStartsOn: 1 });
  const result: string[] = [];
  for (let day = startOfWeek(startOfMonth(target), { weekStartsOn: 1 }); day <= end; day = addDays(day, 1)) result.push(format(day, "yyyy-MM-dd"));
  return result;
}
export function eventsOnDay(promotions: Promotion[], date: string) { return promotions.filter(row => row.start <= date && row.end >= date); }

export interface CalendarRangeDraft { from: string; to: string; pickingEnd: boolean }
export function selectCalendarRange(current: CalendarRangeDraft, date: string): CalendarRangeDraft {
  if (!current.pickingEnd || !current.from) return { from: date, to: "", pickingEnd: true };
  return { from: date < current.from ? date : current.from, to: date < current.from ? current.from : date, pickingEnd: false };
}
