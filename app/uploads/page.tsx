"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CalendarDays, ChevronDown, Download, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, Td, Th } from "@/components/ui/table";
import { ErrorState } from "@/components/error-state";
import { formatWon } from "@/lib/utils";

type Upload = {
  id: string;
  created_at: string;
  sales_date: string | null;
  sales_date_from?: string | null;
  sales_date_to?: string | null;
  file_name: string;
  total_rows: number;
  inserted_rows: number;
  duplicate_rows: number;
  duplicate_breakdown?: { previousUpload: number; withinFile: number } | null;
  error_rows: number;
  error_counts?: { total: number; resolved: number; pending: number };
  gross_sales: number;
  status: string;
  channels?: { name: string } | null;
};

type UploadMonth = {
  key: string;
  label: string;
  uploads: Upload[];
  insertedRows: number;
  grossSales: number;
};

function salesDateKey(upload: Upload) {
  return upload.sales_date_from ?? upload.sales_date ?? "";
}

function uploadMonthKey(upload: Upload) {
  const date = salesDateKey(upload);
  return /^\d{4}-\d{2}/.test(date) ? date.slice(0, 7) : "undated";
}

function monthLabel(key: string) {
  if (key === "undated") return "날짜 미확인";
  const [year, month] = key.split("-");
  return `${year}년 ${Number(month)}월`;
}

function formatSalesDate(upload: Upload) {
  const from = upload.sales_date_from ?? upload.sales_date;
  const to = upload.sales_date_to ?? upload.sales_date;
  if (!from || !to) return "-";
  return from === to ? from : `${from} ~ ${to}`;
}

function platformName(upload: Upload) {
  return upload.channels?.name?.trim() || "미분류";
}

function monthDownloadHref(key: string) {
  const [year, month] = key.split("-").map(Number);
  const lastDay = new Date(year, month, 0).getDate();
  const from = `${key}-01`;
  const to = `${key}-${String(lastDay).padStart(2, "0")}`;
  return `/api/download?period=custom&from=${from}&to=${to}`;
}

export default function UploadsPage() {
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [openMonths, setOpenMonths] = useState<Set<string>>(new Set());
  const [platformByMonth, setPlatformByMonth] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [downloadingOriginal, setDownloadingOriginal] = useState<string | null>(null);
  const [originalError, setOriginalError] = useState<{ id: string; message: string } | null>(null);
  const loadRequest = useRef<AbortController | null>(null);

  async function downloadOriginal(upload: Upload) {
    setDownloadingOriginal(upload.id);
    setOriginalError(null);
    try {
      const response = await fetch(`/api/uploads/originals?id=${encodeURIComponent(upload.id)}`);
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || "원본을 받지 못했습니다. 다시 시도해 주세요.");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = upload.file_name;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setOriginalError({ id: upload.id, message: error instanceof Error ? error.message : "원본을 받지 못했습니다." });
    } finally {
      setDownloadingOriginal(null);
    }
  }

  async function load() {
    loadRequest.current?.abort();
    const controller = new AbortController();
    loadRequest.current = controller;
    const { signal } = controller;
    setLoading(true);
    try {
      const res = await fetch("/api/uploads", { signal });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "업로드 내역을 불러오지 못했습니다.");
      if (signal.aborted) return;
      setError("");
      setUploads(body.uploads);
      if (body.uploads.some((upload: Upload) => upload.error_rows > 0)) {
        void fetch("/api/uploads?details=errors", { signal }).then(async (response) => {
          if (!response.ok) return;
          const { counts } = await response.json();
          if (signal.aborted) return;
          setUploads((current) => current.map((upload) => ({
            ...upload,
            error_counts: counts[upload.id]?.total ? counts[upload.id] : undefined
          })));
        }).catch(() => { /* Keep recorded error counts when resolution status is unavailable. */ });
      }
    } catch (error) {
      if (!signal.aborted) setError(error instanceof Error ? error.message : "업로드 내역을 불러오지 못했습니다.");
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    return () => loadRequest.current?.abort();
  }, []);

  async function remove(id: string) {
    if (!window.confirm("해당 업로드 데이터와 연결된 주문 데이터를 삭제할까요?")) return;
    const res = await fetch(`/api/uploads/${id}`, { method: "DELETE" });
    if (!res.ok) setError((await res.json()).error);
    else void load();
  }

  const months = useMemo<UploadMonth[]>(() => {
    const groups = new Map<string, Upload[]>();
    uploads.forEach((upload) => {
      const key = uploadMonthKey(upload);
      groups.set(key, [...(groups.get(key) ?? []), upload]);
    });

    return [...groups.entries()]
      .sort(([left], [right]) => {
        if (left === "undated") return 1;
        if (right === "undated") return -1;
        return right.localeCompare(left);
      })
      .map(([key, monthUploads]) => {
        const sorted = [...monthUploads].sort((left, right) => {
          const bySalesDate = salesDateKey(left).localeCompare(salesDateKey(right));
          if (bySalesDate !== 0) return bySalesDate;
          return new Date(left.created_at).getTime() - new Date(right.created_at).getTime();
        });
        return {
          key,
          label: monthLabel(key),
          uploads: sorted,
          insertedRows: sorted.reduce((sum, upload) => sum + upload.inserted_rows, 0),
          grossSales: sorted.reduce((sum, upload) => sum + upload.gross_sales, 0)
        };
      });
  }, [uploads]);

  useEffect(() => {
    if (!months.length) return;
    setOpenMonths((current) => current.size ? current : new Set([months[0].key]));
  }, [months]);

  function toggleMonth(key: string) {
    setOpenMonths((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <div className="p-4 lg:p-8">
      <h1 className="text-2xl font-bold">업로드 내역 관리</h1>
      <p className="mt-1 text-sm text-slate-500">매출 기준 월별로 묶어 날짜순으로 확인합니다.</p>
      {error ? <div className="mt-5"><ErrorState message={error} /></div> : null}
      {loading ? <p className="mt-8 text-sm text-slate-500">업로드 내역을 불러오는 중입니다.</p> : null}
      {!loading && months.length === 0 && !error ? <p className="mt-8 text-sm text-slate-500">저장된 업로드 내역이 없습니다.</p> : null}
      <div className="mt-7 divide-y border-y border-slate-300">
        {months.map((month) => {
          const isOpen = openMonths.has(month.key);
          const platforms = isOpen ? [...new Set(month.uploads.map(platformName))].sort((a, b) => a.localeCompare(b, "ko")) : [];
          const preferredPlatform = platformByMonth[month.key];
          const platform = platforms.includes(preferredPlatform) ? preferredPlatform : "";
          const visibleUploads = platform ? month.uploads.filter((upload) => platformName(upload) === platform) : month.uploads;
          return (
          <section key={month.key} aria-labelledby={`upload-month-${month.key}`}>
            <div className="flex min-h-16 flex-wrap items-center justify-between gap-3 py-3">
              <button className="flex min-w-48 items-center gap-2 text-left" type="button" aria-expanded={isOpen} aria-controls={`upload-month-content-${month.key}`} onClick={() => toggleMonth(month.key)}>
                <ChevronDown className={`h-5 w-5 text-slate-500 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                <CalendarDays className="h-5 w-5 text-blue-700" />
                <h2 className="text-lg font-bold" id={`upload-month-${month.key}`}>{month.label}</h2>
              </button>
              <div className="flex flex-wrap items-center justify-end gap-3">
                <p className="text-sm text-slate-600">파일 {month.uploads.length}개 · 등록 {month.insertedRows.toLocaleString("ko-KR")}행 · {formatWon(month.grossSales)}</p>
                {month.key !== "undated" ? <>
                  <a href={`/api/uploads/originals?month=${month.key}`}><Button size="sm" variant="outline"><Download className="h-4 w-4" />원본 ZIP</Button></a>
                  <a href={monthDownloadHref(month.key)}><Button size="sm" variant="outline"><Download className="h-4 w-4" />월 전체 엑셀</Button></a>
                </> : null}
              </div>
            </div>
            {isOpen ? <div className="border-t border-slate-200" id={`upload-month-content-${month.key}`}>
              <div className="flex flex-wrap items-center gap-2 py-3" role="group" aria-label={`${month.label} 플랫폼 필터`}>
                {["", ...platforms].map((name) => (
                  <Button key={name} type="button" size="sm" variant={platform === name ? "default" : "outline"} aria-pressed={platform === name}
                    onClick={() => setPlatformByMonth((current) => ({ ...current, [month.key]: name }))}>{name || "전체"}</Button>
                ))}
                <span className="text-sm text-slate-500" role="status">파일 {visibleUploads.length.toLocaleString("ko-KR")}개</span>
              </div>
              <div className="overflow-x-auto">
              <Table>
                <thead>
                  <tr>
                    <Th>매출 기준일</Th><Th>업로드 일시</Th><Th>채널</Th><Th>파일명</Th><Th className="text-right">등록</Th><Th className="text-right">기등록 · 재집계 제외</Th><Th className="text-right">오류</Th><Th className="text-right">등록 매출</Th><Th>상태</Th><Th>관리</Th>
                  </tr>
                </thead>
                <tbody>
                  {visibleUploads.map((upload) => (
                    <tr key={upload.id}>
                      <Td className="whitespace-nowrap font-medium">{formatSalesDate(upload)}</Td>
                      <Td className="whitespace-nowrap">{new Date(upload.created_at).toLocaleString("ko-KR")}</Td>
                      <Td className="whitespace-nowrap">{platformName(upload)}</Td>
                      <Td className="max-w-72 truncate" title={upload.file_name}>{upload.file_name}</Td>
                      <Td className="text-right">{upload.inserted_rows.toLocaleString("ko-KR")}</Td>
                      <Td className="text-right">{upload.duplicate_rows.toLocaleString("ko-KR")}{upload.duplicate_breakdown && <span className="mt-1 block whitespace-nowrap text-xs text-gray-500">이전 파일 기등록 {upload.duplicate_breakdown.previousUpload.toLocaleString("ko-KR")}행</span>}{upload.duplicate_rows > 0 && !upload.duplicate_breakdown && <span className="mt-1 block whitespace-nowrap text-xs text-gray-500">이전 기록 · 구분 정보 없음</span>}</Td>
                      <Td className="text-right">{upload.error_rows > 0 || (upload.error_counts?.total ?? 0) > 0 ? <Link className="inline-block underline underline-offset-4" href={`/uploads/${upload.id}/errors`}>{!upload.error_counts && <span className="block">오류 기록 {upload.error_rows}행</span>}{(upload.error_counts?.pending ?? 0) > 0 && <span className="block text-red-700">미해결 {upload.error_counts?.pending}행</span>}{(upload.error_counts?.resolved ?? 0) > 0 && <span className="block font-medium text-emerald-700">해결 완료 {upload.error_counts?.resolved}행</span>}</Link> : 0}</Td>
                      <Td className="whitespace-nowrap text-right">{formatWon(upload.gross_sales)}</Td>
                      <Td>{upload.status}</Td>
                      <Td>
                        <div className="flex items-center gap-2 whitespace-nowrap">
                          <Button type="button" variant="outline" size="sm" disabled={downloadingOriginal !== null} onClick={() => void downloadOriginal(upload)}><Download className="h-4 w-4" aria-hidden="true" />{downloadingOriginal === upload.id ? "받는 중" : "원본 받기"}</Button>
                          {(upload.error_rows > 0 || (upload.error_counts?.total ?? 0) > 0) && <a className="inline-flex items-center gap-1 text-sm text-slate-700 hover:underline" href={`/api/upload-errors/${upload.id}`} download>오류 파일</a>}
                          <Button size="icon" variant="ghost" title="업로드 데이터 삭제" onClick={() => void remove(upload.id)}><Trash2 className="h-4 w-4" /></Button>
                        </div>
                        {originalError?.id === upload.id && <p className="mt-1 max-w-64 text-sm text-red-700" role="alert">{originalError.message}</p>}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              </div>
            </div> : null}
          </section>
          );
        })}
      </div>
      <p className="mt-8 text-xs text-slate-500">원본 ZIP은 원본 보관 기능 적용 이후 업로드한 파일부터 포함됩니다.</p>
    </div>
  );
}
