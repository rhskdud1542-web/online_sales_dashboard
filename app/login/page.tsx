"use client";

import { useState, type FormEvent } from "react";
import { Loader2, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function LoginPage() {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true); setError("");
    try {
      const response = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: form.get("email"), password: form.get("password") }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "로그인에 실패했습니다.");
      window.location.assign("/");
    } catch (error) { setError(error instanceof Error ? error.message : "연결 상태를 확인하세요."); setPending(false); }
  }
  return <section className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
    <h1 className="text-2xl font-bold text-slate-900">Sales Dashboard</h1>
    <p className="mt-2 text-sm font-medium text-slate-500">HOONJANG ONLINE</p>
    <form onSubmit={login} className="mt-8 space-y-5">
      <div><label htmlFor="email" className="mb-2 block text-sm font-medium">이메일</label>
        <input id="email" name="email" type="email" autoComplete="username" required disabled={pending} className="h-11 w-full rounded-md border bg-white px-3" /></div>
      <div><label htmlFor="password" className="mb-2 block text-sm font-medium">비밀번호</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required disabled={pending} className="h-11 w-full rounded-md border bg-white px-3" /></div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <Button type="submit" className="w-full" disabled={pending}>{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}로그인</Button>
    </form>
  </section>;
}
