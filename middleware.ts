import { NextResponse, type NextRequest } from "next/server";
import { authenticationRequired } from "@/lib/storage/mode";
import { accessCookie, refreshCookie, authenticateAdministrator, clearSessionCookies, requestOrigin, sameOrigin, setSessionCookies } from "@/lib/supabase/auth";

export async function middleware(request: NextRequest) {
  if (!authenticationRequired()) return NextResponse.next();
  const pathname = request.nextUrl.pathname;
  const mutating = !["GET", "HEAD", "OPTIONS"].includes(request.method);
  if (mutating && !sameOrigin(request)) return NextResponse.json({ error: "허용되지 않은 요청입니다." }, { status: 403 });
  if (pathname === "/login" || pathname === "/api/auth/login" || (pathname === "/api/health" && request.method === "GET")) return NextResponse.next();
  try {
    const session = await authenticateAdministrator(request);
    if (!session) {
      const response = pathname.startsWith("/api/")
        ? NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 })
        : NextResponse.redirect(new URL("/login", requestOrigin(request)));
      clearSessionCookies(response);
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    request.cookies.set(accessCookie, session.access);
    request.cookies.set(refreshCookie, session.refresh);
    const headers = new Headers(request.headers);
    headers.set("cookie", request.cookies.toString());
    const response = NextResponse.next({ request: { headers } });
    if (session.refreshed) setSessionCookies(response, session.access, session.refresh);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json({ error: "로그인 연결을 확인할 수 없습니다. 잠시 후 다시 시도하세요." }, { status: 503 });
  }
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
