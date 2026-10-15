import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3, FileUp, History, Receipt, Tags, PackageOpen, CalendarDays } from "lucide-react";
import "./globals.css";
import { authenticationRequired } from "@/lib/storage/mode";
import { LogoutButton } from "@/components/logout-button";

export const metadata: Metadata = {
  title: "일일 매출 대시보드",
  description: "온라인 쇼핑몰 채널별 매출 누적 관리 시스템"
};

const navItems = [
  { href: "/", label: "대시보드", icon: BarChart3 },
  { href: "/daily-sales", label: "일별 매출 상세", icon: CalendarDays },
  { href: "/upload", label: "파일 업로드", icon: FileUp },
  { href: "/claims", label: "취소·교환·반품", icon: PackageOpen },
  { href: "/product-mappings", label: "상품 매핑", icon: Tags },
  { href: "/fees", label: "수수료·정산", icon: Receipt },
  { href: "/uploads", label: "업로드 내역", icon: History }
];

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body className="min-h-screen antialiased">
        <div className="flex min-h-screen">
          <aside className="hidden w-64 border-r bg-white lg:block">
            <div className="border-b px-6 py-5">
              <p className="text-sm font-semibold text-blue-700">SalesOps</p>
              <h1 className="mt-1 text-xl font-bold">일일 매출 관리</h1>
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
          <main className="min-w-0 flex-1">{children}</main>
        </div>
      </body>
    </html>
  );
}
