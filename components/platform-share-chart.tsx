"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { formatWon } from "@/lib/utils";

export const platformColors: Record<string, string> = {
  naver: "#16a34a",
  coupang: "#dc2626",
  selfmall: "#ea580c",
  ebay: "#9333ea",
  toss: "#2563eb",
  talkstore: "#eab308"
};

type ChannelRow = Record<string, number | string | null>;

export function platformShareRows(channels: ChannelRow[]) {
  const total = channels.reduce((sum, row) => sum + Math.max(0, Number(row.netSales) || 0), 0);
  return channels.map(row => {
    const amount = Math.max(0, Number(row.netSales) || 0);
    return {
      channelId: String(row.channelId),
      channelName: String(row.channelName),
      amount,
      share: total ? amount / total * 100 : 0,
      color: platformColors[String(row.channelId)] ?? "#64748b"
    };
  });
}

export function PlatformShareChart({ channels }: { channels: ChannelRow[] }) {
  const rows = platformShareRows(channels);
  return <div className="min-w-0">
    <div className="h-52 w-full">
      <ResponsiveContainer width="100%" height="100%"><PieChart>
        <Pie data={rows} dataKey="amount" nameKey="channelName" innerRadius={58} outerRadius={88} paddingAngle={2}>
          {rows.map(row => <Cell fill={row.color} key={row.channelId} />)}
        </Pie>
        <Tooltip content={({ active, payload }) => {
          const row = payload?.[0]?.payload as typeof rows[number] | undefined;
          if (!active || !row) return null;
          return <div className="rounded-md border bg-white px-3 py-2 text-sm shadow-sm">
            <p className="font-medium">{row.channelName}</p>
            <p>{formatWon(row.amount)} · {row.share.toFixed(1)}%</p>
          </div>;
        }} />
      </PieChart></ResponsiveContainer>
    </div>
    <ul aria-label="플랫폼별 매출 비중" className="mt-2 grid gap-x-5 gap-y-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))" }}>
      {rows.map(row => <li key={row.channelId} className="grid min-w-0 grid-cols-[8px_minmax(0,1fr)_auto] items-center gap-2 text-sm">
        <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: row.color }} />
        <span className="break-keep">{row.channelName}</span>
        <span className="font-semibold tabular-nums">{row.share.toFixed(1)}%</span>
      </li>)}
    </ul>
  </div>;
}
