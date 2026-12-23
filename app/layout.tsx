import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3, FileUp, History, Tags, PackageOpen, CalendarDays, TrendingUp, CalendarRange, Menu, ReceiptText } from "lucide-react";
import "./globals.css";
import { authenticationRequired } from "@/lib/storage/mode";
import { LogoutButton } from "@/components/logout-button";

export const metadata: Metadata = {
  title: "온라인 월간 운영 대시보드",
  description: "온라인 쇼핑몰 채널별 매출 누적 관리 시스템"
};

const navItems = [
  { href: "/", label: "대시보드", icon: BarChart3 },
  { href: "/profit", label: "수익분석", icon: TrendingUp },
  { href: "/settlements", label: "정산관리", icon: ReceiptText },
  { href: "/promotions", label: "프로모션", icon: CalendarRange },
  { href: "/daily-sales", label: "일별 매출 상세", icon: CalendarDays },
  { href: "/product-mappings", label: "상품 매핑", icon: Tags },
  { href: "/claims", label: "취소·교환·반품", icon: PackageOpen },
  { href: "/upload", label: "파일 업로드", icon: FileUp },
  { href: "/uploads", label: "업로드 내역", icon: History }
];

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body className="min-h-screen antialiased">
        <div className="flex min-h-screen">
          <aside className="hidden w-52 shrink-0 border-r bg-white lg:block">
            <div className="border-b px-4 py-5 text-center">
              <Link href="/" aria-label="훈장 대시보드" className="mx-auto block w-32 max-w-full">
                <img src="/brand/hoonjang-logo.png" alt="HOONJANG" width={1942} height={809} className="block h-auto w-full" />
              </Link>
              <h1 className="mt-2 text-xs font-medium leading-5 text-gray-600">온라인 월간 운영 대시보드</h1>
            </div>
            <nav className="space-y-1 p-3">
              {navItems.map((item) => (
                <Link
                  className="flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium text-slate-700 hover:bg-slate-100"
                  href={item.href}
                  key={item.href}
                >
                  <item.icon className="h-4 w-4 text-blue-700" />
                  {item.label}
                </Link>
              ))}
            </nav>
            {authenticationRequired() && <LogoutButton />}
          </aside>
          <main className="min-w-0 flex-1">
            <details className="border-b bg-white p-3 lg:hidden">
              <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium"><Menu className="h-4 w-4" />메뉴</summary>
              <nav className="mt-3 grid grid-cols-2 gap-1">{navItems.map(item => <Link key={item.href} href={item.href} className="flex min-h-10 items-center gap-2 rounded-md px-2 text-sm hover:bg-gray-100"><item.icon className="h-4 w-4 shrink-0 text-blue-700" />{item.label}</Link>)}</nav>
              {authenticationRequired() && <LogoutButton />}
            </details>
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
