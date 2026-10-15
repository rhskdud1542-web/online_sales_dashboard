import { NextResponse } from "next/server";
import { createAuthClient, isAdministrator, sameOrigin, setSessionCookies } from "@/lib/supabase/auth";
import { authenticationRequired } from "@/lib/storage/mode";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "허용되지 않은 요청입니다." }, { status: 403 });
  if (!authenticationRequired()) return NextResponse.json({ error: "현재는 로컬 모드입니다." }, { status: 400 });
  let credentials: unknown;
  try { credentials = await request.json(); } catch { return NextResponse.json({ error: "입력값을 확인하세요." }, { status: 400 }); }
  const input = credentials as { email?: unknown; password?: unknown } | null;
  if (!input || typeof input.email !== "string" || typeof input.password !== "string" || !input.email.trim() || input.email.length > 254 || !input.password || input.password.length > 1024) {
    return NextResponse.json({ error: "이메일과 비밀번호를 입력하세요." }, { status: 400 });
  }
  try {
    const client = createAuthClient();
    const { data, error } = await client.auth.signInWithPassword({ email: input.email.trim(), password: input.password });
    if (error || !data.session || !data.user) return NextResponse.json({ error: "이메일 또는 비밀번호를 확인하세요." }, { status: error?.status === 429 ? 429 : 401 });
    if (!await isAdministrator(data.user.id)) {
      await client.auth.signOut({ scope: "local" });
      return NextResponse.json({ error: "관리자 접근 권한이 없습니다." }, { status: 403 });
    }
    const response = NextResponse.json({ ok: true });
    setSessionCookies(response, data.session.access_token, data.session.refresh_token);
    return response;
  } catch { return NextResponse.json({ error: "로그인 서비스에 연결하지 못했습니다." }, { status: 503 }); }
}
