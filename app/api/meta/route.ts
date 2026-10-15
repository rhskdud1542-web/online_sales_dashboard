import { NextResponse } from "next/server";
import { channelLabels } from "@/lib/sales/columns";
import { channelCodes } from "@/lib/types";
import { readLocalDb } from "@/lib/sales/local-store";

export async function GET() {
  try {
    const db = await readLocalDb();
    const productMap = new Map(db.items.map((item) => [item.productId, { id: item.productId, name: item.productName, category: null }]));
    return NextResponse.json({
      channels: channelCodes.map((code) => ({ id: code, code, name: channelLabels[code] })),
      products: [...productMap.values()].sort((a, b) => a.name.localeCompare(b.name, "ko"))
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "메타 정보를 불러오지 못했습니다." }, { status: 500 });
  }
}
