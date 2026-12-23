"use client";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CalendarDays, ChevronDown, Download, Plus, Pencil, Trash2, Settings2, Save, Search, X } from "lucide-react";
import { useOperations, PageHeader, Field, ChannelSelect, ProductSelect, Badge, Modal, ConfirmDelete, ErrorNotice } from "@/components/operations/ui";
import { CostEditor } from "@/components/operations/cost-editor";
import { FeeManagement } from "@/components/operations/fee-management";
import { ComparisonCalendar } from "@/components/operations/comparison-calendar";
import { ProfitReadiness, ProfitSummary, ProfitTrend } from "@/components/operations/profit-comparison";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Table, Td, Th } from "@/components/ui/table";
import { LoadingState } from "@/components/loading-state";
import { resolveDateRange, comparisonRange } from "@/lib/sales/date-range";
import { costLabels, dateSchema, todayKst, type CostRule, type Expense, type Operations } from "@/lib/operations/model";
import type { MonthlySalesCosts } from "@/lib/operations/monthly-sales-costs";
import type { analyzeProfit, compareProfit, ProfitMetric } from "@/lib/operations/profit";
import { channelLabels } from "@/lib/sales/columns";
import { channelCodes } from "@/lib/types";
import { formatWon } from "@/lib/utils";
type Result = ReturnType<typeof analyzeProfit> & { previous: ReturnType<typeof analyzeProfit> | null; comparison: ReturnType<typeof compareProfit> | null; comparisonEnabled: boolean; settings: Operations["settings"]; requestKey: string };
const rate = (value: number | null) => value === null ? "-" : `${value.toFixed(1)}%`;
const costAmount = (value: ProfitMetric) => value.cost === 0 && value.missing.some(issue => issue.endsWith("미입력")) ? "미입력" : formatWon(Math.round(value.cost));
const detailTabs = [["channels", "플랫폼별"], ["products", "상품·규격별"], ["costs", "비용 구성"], ["unallocated", "미배분 비용"]] as const;
export default function ProfitPage() {
  const api = useOperations(), [range, setRange] = useState(() => resolveDateRange("thisMonth")), [compareMode, setCompareMode] = useState("none"), [compare, setCompare] = useState(() => comparisonRange(resolveDateRange("thisMonth"), "previous"));
  const [grain, setGrain] = useState("day"), [channel, setChannel] = useState(""), [product, setProduct] = useState(""), [result, setData] = useState<Result | null>(null), [loading, setLoading] = useState(false), [error, setError] = useState(""), [refresh, setRefresh] = useState(0);
  const [editor, setEditor] = useState<{ entity: "rule" | "expense"; record: CostRule | Expense | null } | null>(null), [deleting, setDeleting] = useState<{ entity: "rule" | "expense"; record: CostRule | Expense } | null>(null), [settings, setSettings] = useState<Operations["settings"] | null>(null);
  const [monthlyMonth,setMonthlyMonth]=useState(()=>todayKst().slice(0,7)),[monthly,setMonthly]=useState<MonthlySalesCosts|null>(null),[monthlyLoading,setMonthlyLoading]=useState(false),[monthlyError,setMonthlyError]=useState('');
  const rangeValid = dateSchema.safeParse(range.from).success && dateSchema.safeParse(range.to).success && range.from <= range.to;
  const previousRange = rangeValid ? comparisonRange(range, "previous") : compare;
  const compareRange = compareMode === "custom" ? compare : previousRange;
  const comparing = compareMode !== "none";
  const [compareOpen, setCompareOpen] = useState(false);
  const [detailTab, setDetailTab] = useState<string>("channels"), [managerOpen, setManagerOpen] = useState(false);
  const [sourceFilters, setSourceFilters] = useState({ productId: "", status: "", region: "" });
  useEffect(() => {
    const params = new URLSearchParams(window.location.search), from = params.get("from"), to = params.get("to"), selectedChannel = params.get("channel");
    if (dateSchema.safeParse(from).success && dateSchema.safeParse(to).success && from! <= to!) setRange({ from: from!, to: to! });
    if (selectedChannel && channelCodes.includes(selectedChannel as typeof channelCodes[number])) setChannel(selectedChannel);
    setSourceFilters({ productId: params.get("productId") ?? "", status: params.get("status") ?? "", region: params.get("region") ?? "" });
  }, []);
  useEffect(() => { if (product) setSourceFilters(current => current.productId ? { ...current, productId: "" } : current); }, [product]);
  const valid = rangeValid && (!comparing || !!compareRange.from && !!compareRange.to && compareRange.from <= compareRange.to);
  const query = useMemo(() => new URLSearchParams({ ...range, grain, channel, product, compare: comparing ? "period" : "none", ...(comparing ? { compareFrom: compareRange.from, compareTo: compareRange.to } : {}), ...Object.fromEntries(Object.entries(sourceFilters).filter(([, value]) => value)) }).toString(), [range, grain, channel, product, comparing, compareRange.from, compareRange.to, sourceFilters]);
  const data = result?.requestKey === query ? result : null;
  const costsPanel = useRef<HTMLDetailsElement>(null), feesPanel = useRef<HTMLDetailsElement>(null);
  const operationsLoaded=useRef(false);
  useEffect(()=>{
    if(!api.data)return;
    if(operationsLoaded.current)setRefresh(value=>value+1);
    operationsLoaded.current=true;
  },[api.data]);
  function openPanel(panel: "costs" | "fees") { setManagerOpen(true); const ref = panel === "costs" ? costsPanel : feesPanel; if (ref.current) ref.current.open = true; }
  useEffect(() => {
    function revealHash() { if (window.location.hash === "#fee-settlements") openPanel("fees"); if (window.location.hash === "#cost-settings") openPanel("costs"); }
    revealHash(); window.addEventListener("hashchange", revealHash);
    return () => window.removeEventListener("hashchange", revealHash);
  }, []);
  useEffect(() => { if (managerOpen) document.getElementById("profit-cost-management")?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [managerOpen]);
  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController(); setLoading(true); setError("");
    fetch(`/api/profit?${query}`, { signal: controller.signal, cache: "no-store" }).then(async response => { const result = await response.json(); if (!response.ok) throw new Error(result.error || "수익 조회에 실패했습니다."); if (!controller.signal.aborted) setData({ ...result, requestKey: query }); })
      .catch(error => { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "조회 실패"); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, refresh, valid]);
  async function saveSettings(event: FormEvent) { event.preventDefault(); if (settings && await api.save({ entity: "settings", revision: settings.revision, values: settings })) setSettings(null); }
  async function loadMonthly(){
    if(!/^\d{4}-\d{2}$/.test(monthlyMonth))return;setMonthlyLoading(true);setMonthlyError('');
    try{const response=await fetch(`/api/monthly-sales-costs?month=${encodeURIComponent(monthlyMonth)}`,{cache:'no-store'}),body=await response.json();if(!response.ok)throw new Error(body.error||'월간 자료를 불러오지 못했습니다.');setMonthly(body);}
    catch(cause){setMonthlyError(cause instanceof Error?cause.message:'조회 실패');}finally{setMonthlyLoading(false);}
  }
  function groupDifference(row: ProfitMetric & { id: string }, productTable: boolean) {
    const previous = (productTable ? data?.previous?.products : data?.previous?.channels)?.find(value => value.id === row.id);
    if (!previous) return { margin: "비교 자료 없음", rate: "-" };
    const change = row.rate !== null && previous.rate !== null ? row.rate - previous.rate : null;
    return { margin: formatWon(Math.round(row.margin - previous.margin)), rate: change === null ? "-" : `${change > 0 ? "+" : ""}${change.toFixed(1)}%p` };
  }
  function profitTable(rows: (ProfitMetric & { id: string; name: string; spec?: string })[], productTable: boolean) {
    return <div className="overflow-x-auto"><Table><thead><tr><Th>{productTable ? "상품·규격" : "플랫폼"}</Th><Th>매출액</Th><Th>확인된 비용</Th><Th>마진액</Th><Th>수익률</Th>{comparing && <><Th>비교 마진액 차이</Th><Th>수익률 차이</Th></>}<Th>반영 상태</Th></tr></thead><tbody>{rows.map(row => <tr key={row.id}><Td className="min-w-44 max-w-80 break-words">{row.name}{row.spec && <p className="text-xs text-gray-500">{row.spec}</p>}</Td><Td>{formatWon(Math.round(row.revenue))}</Td><Td>{costAmount(row)}</Td><Td className={row.margin < 0 ? "text-red-700" : ""}>{formatWon(Math.round(row.margin))}</Td><Td>{rate(row.rate)}</Td>{comparing && <><Td>{groupDifference(row, productTable).margin}</Td><Td>{groupDifference(row, productTable).rate}</Td></>}<Td><Badge tone={row.provisional ? "amber" : "green"}>{row.provisional ? "잠정 수익" : "입력 기준 확정"}</Badge>{row.missing.length > 0 && <details className="mt-1 text-xs text-gray-500"><summary>확인 항목 {row.missing.length}</summary>{row.missing.join(" / ")}</details>}</Td></tr>)}{!rows.length && <tr><Td colSpan={comparing ? 8 : 6} className="py-6 text-center text-gray-500">조회된 매출이 없습니다.</Td></tr>}</tbody></Table></div>;
  }
  return <div className="mx-auto max-w-screen-2xl p-4 lg:p-8"><div className="flex flex-wrap items-start justify-between gap-3"><PageHeader title="수익분석" /><Button variant="outline" aria-expanded={managerOpen} aria-controls="profit-cost-management" onClick={() => { setManagerOpen(value => !value); }}><Settings2 className="h-4 w-4" />비용 관리</Button></div><ErrorNotice message={api.error || error} retry={() => { void api.load(); setRefresh(value => value + 1); }} />
    <section className="mb-5 grid gap-3 border-y py-4 md:grid-cols-3 xl:grid-cols-6"><Field label="시작일"><Input type="date" value={range.from} onChange={e => setRange(row => ({ ...row, from: e.target.value }))} /></Field><Field label="종료일"><Input type="date" value={range.to} onChange={e => setRange(row => ({ ...row, to: e.target.value }))} /></Field><Field label="집계 단위"><Select value={grain} onChange={e => setGrain(e.target.value)}><option value="day">일별</option><option value="week">주별 (월요일 시작)</option><option value="month">월별</option></Select></Field><Field label="비교 기간"><div className="flex gap-1"><Button variant="outline" className="h-auto min-h-10 min-w-0 flex-1 justify-start px-2 text-left" aria-label="비교 기간 선택" onClick={() => setCompareOpen(true)}><CalendarDays className="h-4 w-4 shrink-0" /><span className="min-w-0 text-xs">{comparing ? <><span className="block">{compareRange.from.slice(2).replaceAll("-", ".")}</span><span className="block whitespace-nowrap">~ {compareRange.to.slice(2).replaceAll("-", ".")}</span></> : "비교 안 함"}</span></Button>{comparing && <Button variant="ghost" size="icon" title="비교 해제" aria-label="비교 해제" onClick={() => setCompareMode("none")}><X className="h-4 w-4" /></Button>}</div></Field><Field label="플랫폼"><ChannelSelect value={channel} onChange={setChannel} /></Field><Field label="상품·규격"><ProductSelect value={product} onChange={setProduct} products={api.data?.products ?? []} /></Field>
    </section>
    {Object.values(sourceFilters).some(Boolean) && <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-gray-600"><span>대시보드 추가 필터: {[sourceFilters.productId ? "선택 상품 전체 규격" : "", sourceFilters.status, sourceFilters.region].filter(Boolean).join(" · ")}</span><Button variant="ghost" size="sm" onClick={() => setSourceFilters({ productId: "", status: "", region: "" })}><X className="h-3 w-3" />해제</Button></div>}
    {!valid && <p className="mb-4 text-sm text-red-700">조회·비교 기간의 시작일과 종료일을 확인하세요.</p>}
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500"><span>{api.data?.settings.vatBasis === "excluded" ? "부가세 제외 기준" : "부가세 포함 기준"} · 취소·환불 반영</span><Button variant="ghost" size="sm" onClick={() => { if (api.data) setSettings(structuredClone(api.data.settings)); }}><Settings2 className="h-4 w-4" />반영 기준</Button></div>
    {(loading || api.loading) && !data ? <LoadingState /> : valid && !error && data && <>
      <ProfitSummary current={data} previous={data.previous} />
      <section className="mb-6 border-y py-4" aria-labelledby="monthly-sales-costs-title">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 id="monthly-sales-costs-title" className="font-semibold">월간 플랫폼 매출·비용</h2><p className="mt-1 text-xs text-gray-500">광고비·인건비·배송비·포장비 제외</p></div><div className="flex flex-wrap items-end gap-2"><Field label="조회 월"><Input type="month" value={monthlyMonth} onChange={event=>setMonthlyMonth(event.target.value)}/></Field><Button type="button" variant="outline" disabled={monthlyLoading} onClick={()=>void loadMonthly()}><Search className="h-4 w-4"/>{monthlyLoading?'조회 중':'조회'}</Button>{monthly?.month===monthlyMonth&&<a href={`/api/monthly-sales-costs?month=${encodeURIComponent(monthlyMonth)}&format=xlsx`}><Button type="button" variant="outline"><Download className="h-4 w-4"/>엑셀</Button></a>}</div></div>
        {monthlyError&&<p className="mt-3 text-sm text-red-700">{monthlyError}</p>}
        {monthly?.month===monthlyMonth&&<div className="mt-4 overflow-x-auto"><Table><thead><tr><Th>플랫폼</Th><Th>월매출</Th><Th>상품원가</Th><Th>수수료</Th><Th>남는 금액</Th></tr></thead><tbody>{monthly.rows.map(row=><tr key={row.channel}><Td>{row.platform}</Td><Td>{formatWon(Math.round(row.sales))}</Td><Td>{row.productCostMissing&&row.productCost===0?<span className="text-amber-700">미입력</span>:formatWon(Math.round(row.productCost))}</Td><Td>{row.feeMissing&&row.fee===0?<span className="text-amber-700">미입력</span>:formatWon(Math.round(row.fee))}</Td><Td className={row.remaining<0?'text-red-700 font-semibold':'font-semibold'}>{formatWon(Math.round(row.remaining))}</Td></tr>)}<tr className="border-t-2 font-semibold"><Td>합계</Td><Td>{formatWon(Math.round(monthly.total.sales))}</Td><Td>{formatWon(Math.round(monthly.total.productCost))}{monthly.total.productCostMissing&&<span className="ml-1 text-xs font-normal text-amber-700">일부 미입력</span>}</Td><Td>{formatWon(Math.round(monthly.total.fee))}{monthly.total.feeMissing&&<span className="ml-1 text-xs font-normal text-amber-700">일부 미입력</span>}</Td><Td className={monthly.total.remaining<0?'text-red-700':''}>{formatWon(Math.round(monthly.total.remaining))}</Td></tr>{!monthly.rows.length&&<tr><Td colSpan={5} className="py-6 text-center text-gray-500">해당 월의 매출이 없습니다.</Td></tr>}</tbody></Table></div>}
      </section>
      <div className="mb-4 flex flex-wrap gap-x-8 gap-y-2 border-y py-3 text-sm"><span>판매자 부담 할인 <strong>{formatWon(Math.round(data.summary.costs.discount))}</strong></span><span>적립금 사용 <strong>{formatWon(Math.round(data.summary.pointDiscount??0))}</strong></span><span>수수료 <strong>{data.summary.costs.fee===0&&data.summary.missing.includes("플랫폼 수수료 미입력")?"미입력":formatWon(Math.round(data.summary.costs.fee))}</strong></span><span className="text-xs text-gray-500">적립금은 판매자 부담 할인에 포함 · 수익률은 할인 후 순매출 기준</span></div>
      <ProfitReadiness current={data} previous={data.previous} onCosts={() => openPanel("costs")} onFees={() => openPanel("fees")} />
      {data.previous && !data.comparison?.available && <p className="mb-4 text-sm text-gray-500">비교할 데이터가 없습니다.</p>}{loading && <p className="mb-4 text-sm text-gray-500">갱신 중</p>}
      <ProfitTrend current={data} previous={data.previous} grain={grain} />
      <div role="tablist" aria-label="수익 상세" className="mb-4 flex overflow-x-auto border-b" onKeyDown={event => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
        const index = detailTabs.findIndex(([id]) => id === detailTab);
        const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
        setDetailTab(detailTabs[next][0]); tabs[next]?.focus();
      }}>{detailTabs.map(([id, label]) => <button type="button" role="tab" key={id} id={`profit-tab-${id}`} aria-controls={`profit-panel-${id}`} aria-selected={detailTab === id} tabIndex={detailTab === id ? 0 : -1} onClick={() => setDetailTab(id)} className={`shrink-0 border-b-2 px-4 py-3 text-sm ${detailTab === id ? "border-gray-800 font-semibold text-gray-900" : "border-transparent text-gray-500 hover:text-gray-900"}`}>{label}</button>)}</div>
      <div id="profit-panel-costs" role="tabpanel" aria-labelledby="profit-tab-costs" hidden={detailTab !== "costs"}>
      <section className="mb-7"><h2 className="mb-3 font-semibold">비용 구성</h2><dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{Object.entries(costLabels).map(([key, label]) => <div key={key} className="border-l pl-3"><dt className="text-xs text-gray-500">{label}</dt><dd className="mt-1 font-semibold">{data.summary.missing.includes(`${label} 미입력`) && data.summary.costs[key as keyof typeof costLabels] === 0 ? "미입력" : formatWon(Math.round(data.summary.costs[key as keyof typeof costLabels]))}{data.summary.missing.includes(`${label} 미입력`) && data.summary.costs[key as keyof typeof costLabels] > 0 && <span className="block text-xs font-normal text-amber-700">일부 미입력</span>}</dd></div>)}</dl></section>
      </div>
      <section id="profit-panel-channels" role="tabpanel" aria-labelledby="profit-tab-channels" hidden={detailTab !== "channels"} className="mb-7">{profitTable(data.channels, false)}</section>
      <section id="profit-panel-products" role="tabpanel" aria-labelledby="profit-tab-products" hidden={detailTab !== "products"} className="mb-7">{profitTable(data.products, true)}</section>
      <div id="profit-panel-unallocated" role="tabpanel" aria-labelledby="profit-tab-unallocated" hidden={detailTab !== "unallocated"}>
      <section className="mb-7"><h2 className="mb-3 font-semibold">미배분 비용 · {formatWon(Math.round(data.unallocated.reduce((sum, row) => sum + row.amount, 0)))}</h2><div className="overflow-x-auto"><Table><thead><tr><Th>반영일</Th><Th>비용</Th><Th>플랫폼</Th><Th>금액</Th><Th>반영 위치</Th><Th>메모</Th></tr></thead><tbody>{data.unallocated.map(row => <tr key={row.id}><Td>{row.date}</Td><Td>{costLabels[row.kind]}</Td><Td>{row.channelCode ? channelLabels[row.channelCode as keyof typeof channelLabels] : "공통"}</Td><Td>{formatWon(Math.round(row.amount))}</Td><Td>{row.excludedByFilter ? "필터 수익에는 미차감" : "전체 비용에 차감 · 상품별 미배분"}</Td><Td className="max-w-80 break-words">{row.note}</Td></tr>)}{!data.unallocated.length && <tr><Td colSpan={6} className="py-6 text-center text-gray-500">미배분 비용이 없습니다.</Td></tr>}</tbody></Table></div></section>
      </div>
    </>}
    <section id="profit-cost-management" hidden={!managerOpen} className="scroll-mt-6 border-t pt-5" aria-label="비용 관리">
    <div className="mb-4 flex items-center justify-between"><h2 className="font-semibold">비용 관리</h2><Button variant="ghost" size="icon" title="비용 관리 닫기" aria-label="비용 관리 닫기" onClick={() => setManagerOpen(false)}><X className="h-4 w-4" /></Button></div>
    <details id="cost-settings" ref={costsPanel} className="group mb-5 scroll-mt-6 border-y"><summary className="flex cursor-pointer items-center justify-between gap-3 py-4"><span className="font-semibold">원가·비용 설정</span><ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" /></summary><div className="pb-5">
    <section className="mb-7"><div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">원가·기본 요율 설정</h2><Button variant="outline" onClick={() => setEditor({ entity: "rule", record: null })}><Plus className="h-4 w-4" />원가·요율 등록</Button></div><div className="overflow-x-auto"><Table><thead><tr><Th>항목</Th><Th>대상</Th><Th>적용 기간</Th><Th>비용·단위</Th><Th>VAT</Th><Th>관리</Th></tr></thead><tbody>{api.data?.rules.map(row => <tr key={row.id}><Td>{costLabels[row.kind]}</Td><Td className="min-w-44 max-w-80 break-words">{row.channelCode ? channelLabels[row.channelCode] : "전체 플랫폼"}<p className="text-xs">{api.data?.products.find(product => product.key === row.productKey)?.name ?? (row.productKey ? "저장된 상품" : "전체 상품")} {api.data?.products.find(product => product.key === row.productKey)?.spec}</p></Td><Td className="whitespace-nowrap">{row.from} ~ {row.to ?? "계속"}</Td><Td>{row.unit === "rate" ? `${row.value}% (잠정)` : `${formatWon(row.value)} / ${{ quantity: "수량", pack: "팩", row: "상품행" }[row.unit]}`}</Td><Td>{row.vatIncluded ? "포함" : "별도"} · {row.vatRate === null ? "세율 미확인" : `${row.vatRate}%`}</Td><Td><div className="flex gap-1"><Button variant="ghost" size="icon" title="설정 수정" onClick={() => setEditor({ entity: "rule", record: row })}><Pencil className="h-4 w-4" /></Button><Button variant="ghost" size="icon" title="설정 삭제" onClick={() => setDeleting({ entity: "rule", record: row })}><Trash2 className="h-4 w-4" /></Button></div></Td></tr>)}{!api.data?.rules.length && <tr><Td colSpan={6} className="py-6 text-center text-gray-500">원가·요율이 미입력 상태입니다.</Td></tr>}</tbody></Table></div></section>
    <section className="border-t pt-5"><div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">실제 비용 입력</h2><div className="flex gap-2"><a className="py-2 text-sm text-blue-700 underline" href="#fee-settlements" onClick={() => openPanel("fees")}>수수료·정산 관리</a><Button variant="outline" onClick={() => setEditor({ entity: "expense", record: null })}><Plus className="h-4 w-4" />비용 등록</Button></div></div><div className="overflow-x-auto"><Table><thead><tr><Th>반영일</Th><Th>항목</Th><Th>플랫폼</Th><Th>금액</Th><Th>배분</Th><Th>메모</Th><Th>관리</Th></tr></thead><tbody>{api.data?.expenses.map(row => <tr key={row.id}><Td className="whitespace-nowrap">{row.date}{row.coverageTo ? ` ~ ${row.coverageTo}` : ""}</Td><Td>{row.kind === "fee" ? "플랫폼 수수료 (이전 입력)" : costLabels[row.kind]}</Td><Td>{row.channelCode ? channelLabels[row.channelCode] : "공통"}</Td><Td>{formatWon(row.amount)}</Td><Td>{{ unallocated: "미배분", revenue: "반영일 순매출 비중", quantity: "반영일 수량 비중" }[row.allocation]}</Td><Td className="max-w-60 break-words">{row.note}</Td><Td><div className="flex gap-1"><Button variant="ghost" size="icon" title="비용 수정" onClick={() => setEditor({ entity: "expense", record: row })}><Pencil className="h-4 w-4" /></Button><Button variant="ghost" size="icon" title="비용 삭제" onClick={() => setDeleting({ entity: "expense", record: row })}><Trash2 className="h-4 w-4" /></Button></div></Td></tr>)}{!api.data?.expenses.length && <tr><Td colSpan={7} className="py-6 text-center text-gray-500">실제 비용이 미입력 상태입니다. 비용이 없으면 0원으로 확인 등록할 수 있습니다.</Td></tr>}</tbody></Table></div></section>
    </div></details>
    <details id="fee-settlements" ref={feesPanel} className="group mb-5 scroll-mt-6 border-y"><summary className="flex cursor-pointer items-center justify-between gap-3 py-4"><span className="font-semibold">수수료·정산 관리</span><ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" /></summary><FeeManagement embedded onSaved={() => setRefresh(value => value + 1)} /></details>
    </section>
    {compareOpen && <ComparisonCalendar value={compareRange} previous={previousRange} onClose={() => setCompareOpen(false)} onApply={value => { setCompare(value); setCompareMode("custom"); setCompareOpen(false); }} onPrevious={() => { setCompareMode("previous"); setCompareOpen(false); }} onNone={() => { setCompareMode("none"); setCompareOpen(false); }} />}
    {editor && <CostEditor {...editor} products={api.data?.products ?? []} saving={api.saving} error={api.error} save={api.save} onClose={() => setEditor(null)} />}
    {deleting && <ConfirmDelete name={costLabels[deleting.record.kind]} saving={api.saving} onCancel={() => setDeleting(null)} onConfirm={() => void api.save({ entity: deleting.entity, id: deleting.record.id, revision: deleting.record.revision, action: "delete" }).then(ok => { if (ok) setDeleting(null); })} />}
    {settings && <Modal title="수익 반영 기준" onClose={() => setSettings(null)}><form onSubmit={saveSettings}><fieldset disabled={api.saving} className="grid gap-4 sm:grid-cols-2"><Field label="수익 표시 금액"><Select value={settings.vatBasis} onChange={e => setSettings(row => row ? { ...row, vatBasis: e.target.value as typeof settings.vatBasis } : row)}><option value="included">부가세 포함</option><option value="excluded">부가세 제외</option></Select></Field><Field label="매출 세율"><Select value={settings.salesVatRate ?? ""} onChange={e => setSettings(row => row ? { ...row, salesVatRate: e.target.value === "" ? null : Number(e.target.value) } : row)}><option value="">미확인 (변환하지 않고 잠정)</option><option value="0">0% / 면세</option><option value="10">10%</option></Select></Field>
      <p className="text-sm text-gray-600 sm:col-span-2">매출 세율은 조회 대상 전체에 적용됩니다. 과세·면세 상품이 섞인 경우 부가세 포함 기준을 사용하세요. 취소·환불은 기존 순매출에서 한 번만 반영합니다. 수수료 우선순위: 직접 입력 실제 금액 → 수수료·정산 확정액 → 원본 수수료 → 기본 요율. 배송·포장은 주문 건당이 아닌 선택한 수량·팩·상품행 단위입니다.</p>
      {channelCodes.map(code => <Field key={code} label={`${channelLabels[code]} 판매자 할인`}><Select value={settings.discountTreatment[code] ?? "unknown"} onChange={e => setSettings(row => row ? { ...row, discountTreatment: { ...row.discountTreatment, [code]: e.target.value as "included" | "subtract" | "unknown" } } : row)}><option value="unknown">원본 반영 여부 미확인</option><option value="included">매출에 이미 반영 (추가 차감 안 함)</option><option value="subtract">매출에 미반영 (추가 차감)</option></Select></Field>)}
      <div className="sm:col-span-2"><ErrorNotice message={api.error} /><Button type="submit"><Save className="h-4 w-4" />저장</Button></div>
    </fieldset></form></Modal>}
  </div>;
}
