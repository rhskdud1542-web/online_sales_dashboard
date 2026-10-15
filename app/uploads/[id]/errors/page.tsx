"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import { UploadErrorDetails, type UploadErrorDetail } from "@/components/upload-error-details";
import { LoadingState } from "@/components/loading-state";
import type { ChannelCode } from "@/lib/types";

export default function UploadErrorsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [data, setData] = useState<{ fileName: string; channel: ChannelCode; errors: UploadErrorDetail[]; counts: { total: number; resolved: number; pending: number } } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/upload-errors/${encodeURIComponent(id)}?format=json`, { signal: controller.signal }).then(async response => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setData(body);
    }).catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "오류 내역을 불러오지 못했습니다."); });
    return () => controller.abort();
  }, [id]);
  return <div className="mx-auto max-w-6xl p-4 lg:p-8"><Link className="text-sm text-blue-700 underline" href="/uploads">업로드 내역</Link><h1 className="mt-4 text-2xl font-bold">업로드 오류 상세</h1>
    {error ? <p role="alert" className="mt-5 text-red-700">{error}</p> : !data ? <LoadingState /> : <>
      <p className="mt-3 break-all text-sm">{data.fileName}</p>
      <div className="my-5 flex flex-wrap justify-between gap-3"><div className="flex flex-wrap gap-4 font-medium"><p>오류 기록 {data.counts.total}행</p><p className={data.counts.pending ? "text-red-700" : "text-gray-500"}>미해결 {data.counts.pending}행</p><p className="text-emerald-700">해결 완료 {data.counts.resolved}행</p></div><a className="inline-flex items-center gap-2 text-sm text-blue-700 underline" href={`/api/upload-errors/${encodeURIComponent(id)}`}><Download className="h-4 w-4" />오류 기록 다운로드</a></div>
      {data.errors.length ? <UploadErrorDetails errors={data.errors} channel={data.channel} /> : <p className="text-sm text-gray-500">오류 데이터가 없습니다.</p>}
    </>}
  </div>;
}
