import Link from "next/link";
import { detectColumnMapping, channelLabels } from "@/lib/sales/columns";
import type { ChannelCode } from "@/lib/types";

export type UploadErrorDetail = { rowNumber: number; message: string; code?: string; rawRow?: Record<string, unknown>; resolved?: boolean };
export function UploadErrorDetails({ errors, channel }: { errors: UploadErrorDetail[]; channel?: ChannelCode }) {
  return <div className="space-y-2">{errors.map((error, index) => {
    const raw = error.rawRow ?? {};
    const mapping = detectColumnMapping(Object.keys(raw), channel);
    const name = String(raw[mapping.productName ?? ""] ?? "");
    const option = String(raw[mapping.optionName ?? ""] ?? "");
    const query = new URLSearchParams({ channel: channel ?? "", name, option });
    return <details key={`${error.rowNumber}-${index}`} className="border-b py-2">
      <summary className={`cursor-pointer text-sm ${error.resolved ? "text-emerald-700" : "text-red-700"}`}>{error.rowNumber}행 · {error.resolved ? "해결 완료 · " : ""}{error.message}</summary>
      <div className="mt-3 space-y-3 pl-3">
        {error.code === "unknown_product" && name && channel && <Link className="inline-block text-sm font-medium text-blue-700 underline" href={`/product-mappings?${query}`}>{channelLabels[channel]} 상품 매핑 수정</Link>}
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">{Object.entries(raw).map(([key, value]) => <div key={key} className="min-w-0 border-b pb-2"><dt className="text-xs text-gray-500">{key}</dt><dd className="mt-1 whitespace-pre-wrap break-words">{String(value ?? "") || "(빈 값)"}</dd></div>)}</dl>
        {!Object.keys(raw).length && <p className="text-sm text-gray-500">원본 행 정보가 없습니다.</p>}
      </div>
    </details>;
  })}</div>;
}
