"use client";
import { useState, type FormEvent } from "react";
import { Save } from "lucide-react";
import { Field, Modal, ChannelSelect, ProductSelect, ErrorNotice } from "./ui";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { costLabels, todayKst, type CostRule, type Expense, type ProductChoice } from "@/lib/operations/model";
type RuleDraft = Omit<CostRule, "id" | "revision" | "createdAt" | "updatedAt"> & Partial<Pick<CostRule, "id" | "revision">>;
type ExpenseDraft = Omit<Expense, "id" | "revision" | "createdAt" | "updatedAt"> & Partial<Pick<Expense, "id" | "revision">>;
export function CostEditor({ entity, record, products, saving, error, save, onClose }: { entity: "rule" | "expense"; record: CostRule | Expense | null; products: ProductChoice[]; saving: boolean; error: string; save: (value: unknown) => Promise<boolean>; onClose: () => void }) {
  const [rule, setRule] = useState<RuleDraft>(() => entity === "rule" && record ? record as CostRule : { kind: "product", channelCode: null, productKey: null, from: todayKst(), to: null, value: 0, unit: "quantity", vatIncluded: true, vatRate: null, note: "" });
  const [expense, setExpense] = useState<ExpenseDraft>(() => entity === "expense" && record ? record as Expense : { kind: "advertising", date: todayKst(), coverageTo: null, channelCode: null, productKey: null, amount: 0, allocation: "unallocated", vatIncluded: true, vatRate: null, note: "" });
  const draft = entity === "rule" ? rule : expense;
  function change(key: string, value: unknown) { if (entity === "rule") setRule(row => ({ ...row, [key]: value })); else setExpense(row => ({ ...row, [key]: value })); }
  async function submit(event: FormEvent) { event.preventDefault(); if (await save({ entity, id: draft.id, revision: draft.revision, values: draft })) onClose(); }
  return <Modal title={`${entity === "rule" ? "원가·기본 요율" : "실제 비용"} ${record ? "수정" : "등록"}`} onClose={onClose}><form onSubmit={submit}><fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2">
    <Field label="비용 항목"><Select value={draft.kind} onChange={e => { change("kind", e.target.value); if (entity === "rule") change("unit", e.target.value === "fee" ? "rate" : "quantity"); }}>{Object.entries(costLabels).filter(([key]) => key !== "discount" && (entity === "expense" ? key !== "fee" || record?.kind === "fee" : ["product", "fee", "shipping", "packaging"].includes(key))).map(([key, label]) => <option key={key} value={key}>{entity === "expense" && key === "fee" ? "플랫폼 수수료 (이전 입력)" : label}</option>)}</Select></Field>
    <Field label="플랫폼"><ChannelSelect value={draft.channelCode ?? ""} onChange={value => change("channelCode", value || null)} allLabel={entity === "rule" ? "전체 플랫폼 공통" : "공통 비용"} required={draft.kind === "fee"} /></Field>
    <Field label="상품·규격" className="sm:col-span-2"><ProductSelect value={draft.productKey ?? ""} products={products} onChange={value => change("productKey", value || null)} allLabel={entity === "rule" ? "전체 상품·규격" : "상품에 직접 연결 안 함"} /></Field>
    {entity === "rule" ? <><Field label="적용 시작일"><Input required type="date" value={rule.from} onChange={e => change("from", e.target.value)} /></Field><Field label="적용 종료일"><Input type="date" value={rule.to ?? ""} onChange={e => change("to", e.target.value || null)} /></Field>
      <Field label={rule.kind === "fee" ? "기본 수수료율 (%)" : "단위당 비용 (원)"}><Input required type="number" min="0" max={rule.kind === "fee" ? 100 : 1e12} step="any" value={rule.value} onChange={e => change("value", Number(e.target.value))} /></Field>
      <Field label="비용 단위"><Select value={rule.unit} onChange={e => change("unit", e.target.value)}>{rule.kind === "fee" ? <option value="rate">순매출 대비 % (VAT 변환 전)</option> : <><option value="quantity">주문 수량 1개당</option><option value="pack">판매 팩 1팩당</option><option value="row">주문 상품행 1행당</option></>}</Select></Field>
    </> : <><Field label="비용 반영일"><Input required type="date" value={expense.date} onChange={e => change("date", e.target.value)} /></Field><Field label="실제 금액 (원)"><Input required type="number" min="0" step="any" value={expense.amount} onChange={e => { change("amount", Number(e.target.value)); if (Number(e.target.value) !== 0) change("coverageTo", null); }} /></Field>
      {expense.amount === 0 && <Field label="0원 확인 종료일 (선택)"><Input type="date" min={expense.date} value={expense.coverageTo ?? ""} onChange={e => change("coverageTo", e.target.value || null)} /></Field>}
      <Field label="공통 비용 배분"><Select value={expense.allocation} onChange={e => change("allocation", e.target.value)}><option value="unallocated">미배분 유지</option><option value="revenue">반영일 순매출 비중</option><option value="quantity">반영일 판매수량 비중</option></Select></Field>
    </>}
    <Field label="입력 비용의 부가세"><Select value={draft.vatIncluded ? "included" : "excluded"} onChange={e => change("vatIncluded", e.target.value === "included")}><option value="included">부가세 포함 금액</option><option value="excluded">부가세 별도 금액</option></Select></Field>
    <Field label="해당 비용 세율"><Select value={draft.vatRate ?? ""} onChange={e => change("vatRate", e.target.value === "" ? null : Number(e.target.value))}><option value="">미확인 (임의 변환 안 함)</option><option value="0">0% / 면세</option><option value="10">10%</option></Select></Field>
    <Field label="메모" className="sm:col-span-2"><textarea className="min-h-20 w-full rounded-md border p-3" value={draft.note} onChange={e => change("note", e.target.value)} /></Field>
    <div className="sm:col-span-2"><ErrorNotice message={error} /><Button type="submit"><Save className="h-4 w-4" />{saving ? "저장 중" : "저장"}</Button></div>
  </fieldset></form></Modal>;
}
