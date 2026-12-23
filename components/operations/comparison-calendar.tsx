"use client";

import { useState } from "react";
import { addMonths, format } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "./ui";
import { calendarDays, selectCalendarRange, type CalendarRangeDraft } from "@/lib/operations/calendar";
import { todayKst } from "@/lib/operations/model";
import type { DateRange } from "@/lib/sales/date-range";

function shiftedMonth(month: string, amount: number) {
  return format(addMonths(new Date(`${month}-01T00:00:00`), amount), "yyyy-MM");
}

function CalendarMonth({ month, draft, onSelect }: { month: string; draft: CalendarRangeDraft; onSelect: (date: string) => void }) {
  const dates = calendarDays(month);
  return <section aria-label={`${month} 달력`} className="min-w-0">
    <h3 className="mb-3 text-center text-sm font-semibold">{Number(month.slice(0, 4))}년 {Number(month.slice(5))}월</h3>
    <div className="grid grid-cols-7 text-center text-xs text-gray-500">{["월", "화", "수", "목", "금", "토", "일"].map(day => <span className="py-2" key={day}>{day}</span>)}</div>
    <div className="grid grid-cols-7 grid-rows-6 gap-y-1">{Array.from({ length: 42 }, (_, index) => {
      const date = dates[index];
      if (!date || !date.startsWith(month)) return <span key={index} aria-hidden="true" className="h-9" />;
      const endpoint = date === draft.from || date === draft.to, selected = !!draft.from && !!draft.to && date >= draft.from && date <= draft.to;
      return <button key={date} type="button" aria-label={date} aria-pressed={endpoint || selected} aria-current={date === todayKst() ? "date" : undefined}
        className={`h-9 min-w-0 text-sm outline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 ${endpoint ? "rounded bg-blue-700 font-semibold text-white" : selected ? "bg-blue-50 text-blue-900 hover:bg-blue-100" : "hover:bg-gray-100"} ${date === todayKst() && !endpoint ? "font-bold underline" : ""}`}
        onClick={() => onSelect(date)}>{Number(date.slice(-2))}</button>;
    })}</div>
  </section>;
}

export function ComparisonCalendar({ value, previous, onApply, onPrevious, onClose, onNone }: { value: DateRange; previous: DateRange; onApply: (range: DateRange) => void; onPrevious: () => void; onClose: () => void; onNone: () => void }) {
  const [month, setMonth] = useState(value.from.slice(0, 7));
  const [draft, setDraft] = useState<CalendarRangeDraft>({ ...value, pickingEnd: false });
  const complete = !!draft.from && !!draft.to && !draft.pickingEnd;
  function move(amount: number) { const next = shiftedMonth(month, amount); if (/^\d{4}-(0[1-9]|1[0-2])$/.test(next) && next !== "9999-12") setMonth(next); }
  function changeMonth(value: string) { if (/^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value !== "9999-12") setMonth(value); }
  return <Modal title="비교 기간 선택" onClose={onClose}>
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" size="sm" onClick={onNone}>비교 안 함</Button><Button type="button" variant="outline" size="sm" title={`${previous.from} ~ ${previous.to}`} onClick={onPrevious}>이전 동일 기간</Button></div>
      <div className="flex items-center gap-2"><Button type="button" variant="outline" size="icon" title="이전 달" aria-label="이전 달" onClick={() => move(-1)}><ChevronLeft className="h-4 w-4" /></Button>
        <Input aria-label="비교 달력 월" type="month" className="w-40" value={month} onInput={event => changeMonth(event.currentTarget.value)} onChange={event => changeMonth(event.target.value)} />
        <Button type="button" variant="outline" size="icon" title="다음 달" aria-label="다음 달" onClick={() => move(1)}><ChevronRight className="h-4 w-4" /></Button></div>
    </div>
    <dl className="mb-5 grid grid-cols-2 gap-3 border-y py-3 text-sm"><div><dt className="text-gray-500">비교 시작일</dt><dd className="mt-1 font-semibold">{draft.from || "미선택"}</dd></div><div><dt className="text-gray-500">비교 종료일</dt><dd className="mt-1 font-semibold" aria-live="polite">{draft.to || "미선택"}</dd></div></dl>
    <div className="grid gap-6 sm:grid-cols-2"><CalendarMonth month={month} draft={draft} onSelect={date => setDraft(current => selectCalendarRange(current, date))} /><CalendarMonth month={shiftedMonth(month, 1)} draft={draft} onSelect={date => setDraft(current => selectCalendarRange(current, date))} /></div>
    <div className="mt-5 flex justify-end gap-2 border-t pt-4"><Button type="button" variant="outline" onClick={onClose}>취소</Button><Button type="button" disabled={!complete} onClick={() => onApply({ from: draft.from, to: draft.to })}>적용</Button></div>
  </Modal>;
}
