"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, Td, Th } from "@/components/ui/table";
import { ErrorState } from "@/components/error-state";
import { formatWon } from "@/lib/utils";

type OrderRow = {
  id: string;
  order_date: string;
  order_no: string | null;
  product_name: string;
  original_product_name: string;
  option_name: string | null;
  quantity: number | string;
  paid_amount: number;
  net_sales: number;
  order_status: string | null;
  buyer_name: string | null;
  region: string | null;
  channels?: { name: string } | null;
};

function OrdersContent() {
  const date = useSearchParams().get("date");
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/orders${date ? `?date=${date}` : ""}`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error);
        setOrders(body.orders);
      })
      .catch((err: Error) => setError(err.message));
  }, [date]);

  return (
    <div className="p-4 lg:p-8">
      <h1 className="text-2xl font-bold">주문 상세</h1>
      <p className="mt-1 text-sm text-slate-500">{date ? `${date} 주문 데이터` : "최근 주문 데이터"}</p>
      {error ? <div className="mt-5"><ErrorState message={error} /></div> : null}
      <Card className="mt-6">
        <CardHeader><CardTitle>주문 목록</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <Table>
            <thead><tr><Th>날짜</Th><Th>채널</Th><Th>주문번호</Th><Th>대표 상품명</Th><Th>원본 상품명</Th><Th>옵션</Th><Th className="text-right">수량</Th><Th className="text-right">총매출</Th><Th className="text-right">순매출</Th><Th>상태</Th><Th>지역</Th></tr></thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.id}>
                  <Td>{order.order_date}</Td>
                  <Td>{order.channels?.name ?? "-"}</Td>
                  <Td>{order.order_no ?? "-"}</Td>
                  <Td className="min-w-80">{order.product_name}</Td>
                  <Td className="min-w-96 text-slate-500">{order.original_product_name}</Td>
                  <Td>{order.option_name ?? "-"}</Td>
                  <Td className="text-right">{order.quantity}</Td>
                  <Td className="text-right">{formatWon(order.paid_amount)}</Td>
                  <Td className="text-right">{formatWon(order.net_sales)}</Td>
                  <Td>{order.order_status ?? "-"}</Td>
                  <Td>{order.region ?? "-"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

export default function OrdersPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">주문 데이터를 불러오는 중입니다.</div>}>
      <OrdersContent />
    </Suspense>
  );
}
