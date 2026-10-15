"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Download, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

export default function UploadsPage() {
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [error, setError] = useState("");

  async function load() {
    const res = await fetch("/api/uploads");
    const body = await res.json();
    if (!res.ok) setError(body.error);
    else setUploads(body.uploads);
  }

  useEffect(() => { void load(); }, []);

  async function remove(id: string) {
    if (!window.confirm("해당 업로드 데이터와 연결된 주문 데이터를 삭제할까요?")) return;
    const res = await fetch(`/api/uploads/${id}`, { method: "DELETE" });
    if (!res.ok) setError((await res.json()).error);
    else void load();
  }

  return (
    <div className="p-4 lg:p-8">
      <h1 className="text-2xl font-bold">업로드 내역 관리</h1>
      <p className="mt-1 text-sm text-slate-500">업로드 상세 확인, 오류 다운로드, 삭제를 관리합니다.</p>
      {error ? <div className="mt-5"><ErrorState message={error} /></div> : null}
      <Card className="mt-6">
        <CardHeader><CardTitle>최근 업로드</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <Table>
            <thead>
              <tr>
                <Th>업로드 일시</Th><Th>매출 기준일</Th><Th>채널</Th><Th>파일명</Th><Th className="text-right">등록</Th><Th className="text-right">기등록 · 재집계 제외</Th><Th className="text-right">오류</Th><Th className="text-right">등록 매출</Th><Th>상태</Th><Th>관리</Th>
              </tr>
            </thead>
            <tbody>
              {uploads.map((upload) => (
                <tr key={upload.id}>
                  <Td>{new Date(upload.created_at).toLocaleString("ko-KR")}</Td>
                  <Td>{upload.sales_date_from && upload.sales_date_to ? upload.sales_date_from === upload.sales_date_to ? upload.sales_date_from : `${upload.sales_date_from} ~ ${upload.sales_date_to}` : upload.sales_date ?? "-"}</Td>
                  <Td>{upload.channels?.name ?? "-"}</Td>
                  <Td className="max-w-72 truncate">{upload.file_name}</Td>
                  <Td className="text-right">{upload.inserted_rows}</Td>
                  <Td className="text-right">{upload.duplicate_rows}{upload.duplicate_breakdown && <span className="mt-1 block whitespace-nowrap text-xs text-gray-500">이전 파일 기등록 {upload.duplicate_breakdown.previousUpload}행</span>}{upload.duplicate_rows > 0 && !upload.duplicate_breakdown && <span className="mt-1 block whitespace-nowrap text-xs text-gray-500">이전 기록 · 구분 정보 없음</span>}</Td>
                  <Td className="text-right">{upload.error_rows > 0 || (upload.error_counts?.total ?? 0) > 0 ? <Link className="inline-block underline underline-offset-4" href={`/uploads/${upload.id}/errors`}>{(upload.error_counts?.pending ?? upload.error_rows) > 0 && <span className="block text-red-700">미해결 {upload.error_counts?.pending ?? upload.error_rows}행</span>}{(upload.error_counts?.resolved ?? 0) > 0 && <span className="block font-medium text-emerald-700">해결 완료 {upload.error_counts?.resolved}행</span>}</Link> : 0}</Td>
                  <Td className="text-right">{formatWon(upload.gross_sales)}</Td>
                  <Td>{upload.status}</Td>
                  <Td>
                    <div className="flex gap-1">
                      <a href={`/api/upload-errors/${upload.id}`}><Button size="icon" variant="ghost" title="오류 데이터 다운로드"><Download className="h-4 w-4" /></Button></a>
                      <Button size="icon" variant="ghost" title="업로드 데이터 삭제" onClick={() => void remove(upload.id)}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
