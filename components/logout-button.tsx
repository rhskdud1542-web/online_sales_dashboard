"use client";
import { useState } from "react";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";

export function LogoutButton() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  return <div className="border-t p-3"><Button variant="ghost" className="w-full justify-start" disabled={pending} onClick={async () => {
    setPending(true); setError("");
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error();
      window.location.assign("/login");
    } catch { setError("로그아웃에 실패했습니다. 다시 시도하세요."); setPending(false); }
  }}><LogOut className="h-4 w-4" />로그아웃</Button>{error && <p role="alert" className="px-3 text-xs text-red-700">{error}</p>}</div>;
}
