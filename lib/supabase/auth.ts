import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export const accessCookie = "hoonjang-access";
export const refreshCookie = "hoonjang-refresh";

export function createAuthClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("로그인 연결 설정이 필요합니다.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

export async function isAdministrator(userId: string) {
  const { data, error } = await getSupabaseAdmin().from("hoonjang_admins").select("enabled").eq("user_id", userId).maybeSingle();
  if (error) throw new Error("관리자 권한을 확인하지 못했습니다.");
  return data?.enabled === true;
}

export function setSessionCookies(response: NextResponse, access: string, refresh: string) {
  const options = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: 60 * 60 * 24 * 30 };
  response.cookies.set(accessCookie, access, options);
  response.cookies.set(refreshCookie, refresh, options);
  response.headers.set("Cache-Control", "private, no-store");
}

export function clearSessionCookies(response: NextResponse) {
  for (const key of [accessCookie, refreshCookie]) response.cookies.set(key, "", {
    path: "/", httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 0
  });
}

export function requestOrigin(request: Request) {
  const url = new URL(request.url);
  // Next's local server can expose an internal localhost URL for a 127.0.0.1 request.
  const host = request.headers.get("host");
  if (host) url.host = host;
  return url.origin;
}

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || request.headers.get("sec-fetch-site") === "cross-site") return false;
  return origin === requestOrigin(request);
}

export async function authenticateAdministrator(request: NextRequest) {
  const client = createAuthClient();
  let access = request.cookies.get(accessCookie)?.value;
  let refresh = request.cookies.get(refreshCookie)?.value;
  let refreshed = false;
  if (!access && !refresh) return null;
  let user = access ? (await client.auth.getUser(access)).data.user : null;
  if (!user && refresh) {
    const result = await client.auth.refreshSession({ refresh_token: refresh });
    if (result.error || !result.data.session) return null;
    access = result.data.session.access_token;
    refresh = result.data.session.refresh_token;
    // Verify with Auth, not with an unverified cookie/session payload.
    user = (await client.auth.getUser(access)).data.user;
    refreshed = true;
  }
  if (!user || !access || !refresh || !await isAdministrator(user.id)) return null;
  return { access, refresh, refreshed };
}
