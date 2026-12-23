import Link from "next/link";
import { detectColumnMapping, channelLabels } from "@/lib/sales/columns";
import type { ChannelCode } from "@/lib/types";
import { selfmallPaymentReviewCode } from "@/lib/sales/selfmall";
import { UploadErrorRepair } from "./upload-error-repair";

export type UploadErrorDetail = { id?: string; rowNumber: number; message: string; code?: string; rawRow?: Record<string, unknown>; resolved?: boolean; resolution?: { kind: 'customer_cancelled'; confirmedAt: string } };
export function UploadErrorDetails({ errors, channel, uploadId, menus = [], onSaved }: { errors: UploadErrorDetail[]; channel?: ChannelCode; uploadId?: string; menus?: readonly string[]; onSaved?: () => void }) {
  return <div className="space-y-2">{errors.map((error, index) => {
    const raw = error.rawRow ?? {};
    const mapping = detectColumnMapping(Object.keys(raw), channel);
    const name = String(raw[mapping.productName ?? ""] ?? "");
    const option = String(raw[mapping.optionName ?? ""] ?? "");
    const query = new URLSearchParams({ channel: channel ?? "", name, option });
    return <details key={`${error.rowNumber}-${index}`} className="border-b py-2">
      <summary className={`cursor-pointer text-sm ${error.resolved ? "text-emerald-700" : error.code === selfmallPaymentReviewCode ? "text-amber-800" : "text-red-700"}`}>{error.rowNumber}행 · {error.resolution?.kind === 'customer_cancelled' ? '고객 취소 · 매출 제외' : <>{error.resolved ? "해결 완료 · " : ""}{error.message}</>}</summary>
      <div className="mt-3 space-y-3 pl-3">
        {uploadId && error.id && !error.resolved && error.code !== selfmallPaymentReviewCode && Object.keys(raw).length > 0 && onSaved && <UploadErrorRepair uploadId={uploadId} errorId={error.id} raw={raw} menus={menus} onSaved={onSaved}/>}
        {error.code === "unknown_product" && name && channel && <Link className="inline-block text-sm font-medium text-blue-700 underline" href={`/product-mappings?${query}`}>{channelLabels[channel]} 상품 매핑 수정</Link>}
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">{Object.entries(raw).map(([key, value]) => <div key={key} className="min-w-0 border-b pb-2"><dt className="text-xs text-gray-500">{key}</dt><dd className="mt-1 whitespace-pre-wrap break-words">{String(value ?? "") || "(빈 값)"}</dd></div>)}</dl>
        {!Object.keys(raw).length && <p className="text-sm text-gray-500">원본 행 정보가 없습니다.</p>}
      </div>
    </details>;
  })}</div>;
}
