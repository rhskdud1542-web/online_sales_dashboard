"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, FileText } from "lucide-react";
export function AgendaNavigation(){
  const pathname=usePathname();
  return <nav aria-label="업무관리 화면" className="agenda-navigation flex gap-5 border-b px-4 pt-3 lg:px-8">{[{href:'/agenda',label:'업무 관리',icon:ClipboardList},{href:'/agenda/reports',label:'주간보고서',icon:FileText}].map(({href,label,icon:Icon})=><Link key={href} href={href} aria-current={pathname===href?'page':undefined} className={`flex items-center gap-2 border-b-2 py-3 text-sm ${pathname===href?'border-gray-800 font-semibold text-gray-900':'border-transparent text-gray-500 hover:text-gray-900'}`}><Icon className="h-4 w-4"/>{label}</Link>)}</nav>;
}
