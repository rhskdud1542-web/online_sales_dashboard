import { NextResponse } from "next/server";
import { channelLabels } from "@/lib/sales/columns";
import { channelCodes } from "@/lib/types";
import { readProductChoices } from "@/lib/operations/product-choices";

export async function GET() {
  try {
    const choices=await readProductChoices();
    const productMap = new Map(choices.map((item) => {
      const [productId] = JSON.parse(item.key) as [string, string];
      return [productId, { id: productId, name: item.name, category: null }];
    }));
    return NextResponse.json({
      channels: channelCodes.map((code) => ({ id: code, code, name: channelLabels[code] })),
      products: [...productMap.values()].sort((a, b) => a.name.localeCompare(b.name, "ko"))
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "메타 정보를 불러오지 못했습니다." }, { status: 500 });
  }
}
