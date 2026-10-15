import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ service: "hoonjang-sales", status: "ok" }, {
    headers: { "Cache-Control": "no-store" }
  });
}
