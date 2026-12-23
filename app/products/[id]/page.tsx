"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/error-state";
import { formatPercent, formatWon } from "@/lib/utils";

type ProductAnalytics = {
  productName: string | null;
  kpi: { grossSales: number; netSales: number; quantity: number; unknownQuantityRows?: number; averageOrderValue: number; cancelRefundAmount: number; netSalesChangeRate: number | null };
  trend: Array<Record<string, number | string | null>>;
  channels: Array<Record<string, number | string | null>>;
  products: Array<Record<string, number | string | null>>;
};

function ProductDetailContent() {
  const { id } = useParams<{ id: string }>();
  const name = useSearchParams().get("name");
  const [data, setData] = useState<ProductAnalytics | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/products/${id}?name=${encodeURIComponent(name ?? "")}`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error);
        setData(body);
      })
      .catch((err: Error) => setError(err.message));
  }, [id, name]);

  const title = data?.productName ?? name ?? "상품 상세";

  return (
    <div className="p-4 lg:p-8">
      <h1 className="text-2xl font-bold">{title}</h1>
      <p className="mt-1 text-sm text-slate-500">최근 3개월 상품별 판매 추이와 채널 실적입니다.</p>
      {error ? <div className="mt-5"><ErrorState message={error} /></div> : null}
      {data ? (
        <div className="mt-6 space-y-5">
          <div className="grid gap-3 md:grid-cols-5">
            <Card><CardContent className="p-4"><p className="text-xs text-slate-500">총매출</p><p className="mt-2 text-xl font-bold">{formatWon(data.kpi.grossSales)}</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-xs text-slate-500">순매출</p><p className="mt-2 text-xl font-bold">{formatWon(data.kpi.netSales)}</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-xs text-slate-500">판매수량</p><p className="mt-2 text-xl font-bold">{data.kpi.quantity.toLocaleString("ko-KR")}개</p>{!!data.kpi.unknownQuantityRows&&<p className="mt-1 text-xs text-amber-700">수량 미확인 {data.kpi.unknownQuantityRows}건 별도</p>}</CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-xs text-slate-500">평균 판매단가</p><p className="mt-2 text-xl font-bold">{formatWon(data.kpi.averageOrderValue)}</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-xs text-slate-500">이전 대비</p><p className="mt-2 text-xl font-bold">{formatPercent(data.kpi.netSalesChangeRate)}</p></CardContent></Card>
          </div>
          <div className="grid gap-5 xl:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>일별 판매 추이</CardTitle></CardHeader>
              <CardContent className="h-80">
                <ResponsiveContainer width="100%" height="100%"><AreaChart data={data.trend}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" /><YAxis /><Tooltip formatter={(value) => formatWon(Number(value))} /><Area dataKey="netSales" name="순매출" stroke="#1d4ed8" fill="#bfdbfe" /></AreaChart></ResponsiveContainer>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>채널별 판매 실적</CardTitle></CardHeader>
              <CardContent className="h-80">
                <ResponsiveContainer width="100%" height="100%"><BarChart data={data.channels}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="channelName" /><YAxis /><Tooltip formatter={(value) => formatWon(Number(value))} /><Bar dataKey="netSales" name="순매출" fill="#1d4ed8" /></BarChart></ResponsiveContainer>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function ProductDetailPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">상품 데이터를 불러오는 중입니다.</div>}>
      <ProductDetailContent />
    </Suspense>
  );
}
