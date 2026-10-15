import { NextResponse, type NextRequest } from "next/server";
import { accessCookie, clearSessionCookies, sameOrigin } from "@/lib/supabase/auth";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "허용되지 않은 요청입니다." }, { status: 403 });
  const token = request.cookies.get(accessCookie)?.value;
  try {
    if (token) {
      const { error } = await getSupabaseAdmin().auth.admin.signOut(token, "local");
      if (error) return NextResponse.json({ error: "로그아웃 처리에 실패했습니다. 다시 시도하세요." }, { status: 503 });
    }
    const response = NextResponse.json({ ok: true });
    clearSessionCookies(response);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch { return NextResponse.json({ error: "로그아웃 처리에 실패했습니다." }, { status: 503 }); }
}
