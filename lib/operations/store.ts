import path from "node:path";
import { randomUUID } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { cloudStorageEnabled } from "@/lib/storage/mode";
import { readLedger, writeLedger, withLedgerMutation, StorageConflictError, snapshotMetadata } from "@/lib/storage/ledger";
import { emptyOperations, promotionValues, taskValues, ruleValues, expenseValues, settingsSchema, recordBaseSchema, type Operations, type RecordBase, type Promotion, type Task, type CostRule, type Expense } from "./model";
import { weeklyReportValues } from "./report-model";
import { readSettlements } from '@/lib/settlements/store';
import { currentSettlements } from '@/lib/settlements/model';

const file = path.join(process.cwd(), "work", "local-data", "business-operations.json");
export class OperationError extends Error { constructor(message: string, public status = 400) { super(message); } }
function validate(data: Operations): Operations {
  if (data.version !== 1 || !Array.isArray(data.audit)) throw new OperationError("업무 자료의 저장 형식을 확인하세요.", 500);
  settingsSchema.parse(data.settings);
  data.reports ??= [];
  for (const report of data.reports) { weeklyReportValues.parse(report); recordBaseSchema.parse(report); }
  for (const [rows, schema] of [[data.promotions, promotionValues], [data.tasks, taskValues], [data.rules, ruleValues], [data.expenses, expenseValues]] as const) {
    if (!Array.isArray(rows)) throw new OperationError("업무 자료가 손상되었습니다.", 500);
    for (const row of rows) { schema.parse(row); recordBaseSchema.parse(row); }
  }
  return data;
}
async function cloudSnapshot() {
  // Existing fee writes update the revision but preserve metadata. This namespace
  // therefore persists without altering the existing sales RPC or fee payloads.
  const { data, error } = await getSupabaseAdmin().from("hoonjang_storage_revisions").select("revision,metadata").eq("collection", "confirmed_fees").single();
  if (error || !data) throw new OperationError("업무 저장소에 연결하지 못했습니다.", 503);
  return { revision: Number(data.revision), metadata: data.metadata as Record<string, unknown>, state: validate((data.metadata?.businessOperations ?? emptyOperations()) as Operations) };
}
export async function readOperations(options:{includeSettlements?:boolean}={}): Promise<Operations> {
  const cached=snapshotMetadata('confirmed_fees');
  const state=cloudStorageEnabled()?cached?validate((cached.businessOperations??emptyOperations()) as Operations):(await cloudSnapshot()).state:validate(await readLedger("confirmed_fees", file, emptyOperations()));
  return options.includeSettlements===false?state:{...state,settlementRows:currentSettlements(await readSettlements())};
}
export async function mutateOperations<T>(callback: (state: Operations) => T): Promise<T> {
  if (cloudStorageEnabled()) {
    const snapshot = await cloudSnapshot();
    const result = callback(snapshot.state);
    validate(snapshot.state);
    const { data, error } = await getSupabaseAdmin().from("hoonjang_storage_revisions")
      .update({ revision: snapshot.revision + 1, metadata: { ...snapshot.metadata, businessOperations: snapshot.state }, updated_at: new Date().toISOString() })
      .eq("collection", "confirmed_fees").eq("revision", snapshot.revision).select("revision");
    if (error) throw new OperationError("업무 자료를 저장하지 못했습니다.", 503);
    if (data?.length !== 1) throw new StorageConflictError();
    return result;
  }
  return withLedgerMutation("confirmed_fees", file, async () => {
    const state = await readOperations(); const result = callback(state); validate(state);
    const {settlementRows:_derivedSettlements,...stored}=state;
    await writeLedger("confirmed_fees", file, stored); return result;
  });
}
export type Entity = "promotion" | "task" | "rule" | "expense";
const collections = { promotion: "promotions", task: "tasks", rule: "rules", expense: "expenses" } as const;
export function applyOperation(state: Operations, input: Record<string, unknown>) {
  const now = new Date().toISOString();
  if (input.entity === "settings") {
    if (input.revision !== state.settings.revision) throw new StorageConflictError();
    const before = state.settings;
    state.settings = settingsSchema.parse({ ...(input.values as object), revision: before.revision + 1 });
    state.audit.push({ entity: "settings", id: "settings", at: now, before, after: state.settings });
    return state.settings;
  }
  if (!Object.hasOwn(collections, String(input.entity))) throw new OperationError("대상 항목을 확인하세요.");
  const entity = input.entity as Entity;
  const rows = state[collections[entity]] as Array<Promotion | Task | CostRule | Expense>;
  const index = rows.findIndex(row => row.id === input.id), before = index < 0 ? null : rows[index];
  if (input.id && !before) throw new OperationError("항목을 찾을 수 없습니다.", 404);
  if (before && input.revision !== before.revision) throw new StorageConflictError();
  if (input.action === "delete") {
    if (!before) throw new OperationError("삭제할 항목을 선택하세요.");
    if (entity === "promotion" && state.tasks.some(row => row.promotionId === before.id)) throw new OperationError("업무관리에서 연결된 업무의 행사 연결을 해제한 뒤 삭제하세요.", 409);
    rows.splice(index, 1); state.audit.push({ entity, id: before.id, at: now, before, after: null }); return { deleted: true };
  }
  const values = { ...(before ?? {}), ...(input.values as object) };
  const schema = entity === "promotion" ? promotionValues : entity === "task" ? taskValues : entity === "rule" ? ruleValues : expenseValues;
  const parsed = schema.parse(values);
  if (entity === "task") {
    const task = parsed as Task;
    if (task.promotionId && !state.promotions.some(row => row.id === task.promotionId)) throw new OperationError("연결할 행사를 찾을 수 없습니다.");
  }
  if (entity === "rule") {
    const rule = parsed as CostRule;
    if (state.rules.some(row => row.id !== before?.id && row.kind === rule.kind && row.channelCode === rule.channelCode && row.productKey === rule.productKey && row.from <= (rule.to ?? "9999-12-31") && (row.to ?? "9999-12-31") >= rule.from)) throw new OperationError("동일 대상의 원가·요율 적용 기간이 겹칩니다.", 409);
  }
  const record = { ...parsed, id: before?.id ?? randomUUID(), revision: (before?.revision ?? 0) + 1, createdAt: before?.createdAt ?? now, updatedAt: now,
    ...(entity === "task" ? { completedAt: (parsed as Task).status === "done" ? ((before as Task | null)?.completedAt ?? now) : null } : {}) } as typeof rows[number];
  if (index < 0) rows.push(record); else rows[index] = record;
  state.audit.push({ entity, id: record.id, at: now, before, after: record }); return record;
}
export async function saveOperation(input: unknown) {
  if (!input || typeof input !== "object") throw new OperationError("입력값을 확인하세요.");
  return mutateOperations(state => applyOperation(state, input as Record<string, unknown>));
}
