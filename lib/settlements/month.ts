import { addMonths, endOfMonth, format, isValid, parseISO } from 'date-fns';

export function currentSettlementMonth(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en', {timeZone:'Asia/Seoul',year:'numeric',month:'2-digit'}).formatToParts(now);
  return `${parts.find(part=>part.type==='year')!.value}-${parts.find(part=>part.type==='month')!.value}`;
}

export function settlementMonthRange(month: string) {
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const start = parseISO(`${month}-01`);
  return isValid(start) ? {from:format(start,'yyyy-MM-dd'),to:format(endOfMonth(start),'yyyy-MM-dd')} : null;
}

export function shiftSettlementMonth(month: string, offset: number): string | null {
  const range = settlementMonthRange(month);
  if (!range) return null;
  const next = format(addMonths(parseISO(range.from),offset),'yyyy-MM');
  return settlementMonthRange(next) ? next : null;
}
