import { AsyncLocalStorage } from "node:async_hooks";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { cloudStorageEnabled } from "@/lib/storage/mode";
import { readPagedSnapshot, readSmallCloudLedger, readCloudVersions, salesDelta } from "./cloud-transfer";

export const ledgerCollections = ["sales", "product_mappings", "price_corrections", "manual_claims", "confirmed_fees"] as const;
export type LedgerCollection = typeof ledgerCollections[number];
export interface CloudSnapshot {
  revisions: Record<LedgerCollection, number>;
  collections: Record<LedgerCollection, unknown>;
  metadata?: Partial<Record<LedgerCollection,Record<string,unknown>>>;
}
type Transaction = CloudSnapshot & { dirty: Set<LedgerCollection> };
const context = new AsyncLocalStorage<Transaction>();
const localLocks = new AsyncLocalStorage<ReadonlySet<string>>();
const processStorage = globalThis as typeof globalThis & { hoonjangPendingReads?: Map<string, Promise<CloudSnapshot>> };
const pendingReads = processStorage.hoonjangPendingReads ??= new Map<string, Promise<CloudSnapshot>>();
const pagedProjects = new Set<string>();
export function hasCloudSnapshot(){return !!context.getStore();}
export function snapshotMetadata(collection:LedgerCollection){return context.getStore()?.metadata?.[collection];}

export async function withSnapshotMutation<T>(snapshot:CloudSnapshot,callback:()=>Promise<T>) {
  if(context.getStore())throw new Error('중첩된 저장 요청은 지원하지 않습니다.');
  const transaction:Transaction={...snapshot,collections:{...snapshot.collections},dirty:new Set()};
  return context.run(transaction,async()=>{
    const result=await callback();
    if(transaction.dirty.size)await saveCloudSnapshot(snapshot,Object.fromEntries([...transaction.dirty].map(key=>[key,transaction.collections[key]])));
    return result;
  });
}

export async function withScopedSalesMutation<T>(snapshot:CloudSnapshot,callback:()=>Promise<T>) {
  if(context.getStore())throw new Error('중첩된 부분 저장 요청은 지원하지 않습니다.');
  const transaction:Transaction={...snapshot,collections:{...snapshot.collections},dirty:new Set()};
  return context.run(transaction,async()=>{
    const result=await callback();
    if([...transaction.dirty].some(key=>key!=='sales'))throw new Error('부분 매출 저장 중 다른 자료는 변경할 수 없습니다.');
    if(transaction.dirty.has('sales'))await saveCloudSnapshot(snapshot,{sales:transaction.collections.sales});
    return result;
  });
}

export async function withScopedCloudRead<T>(loader:(versions:Awaited<ReturnType<typeof readCloudVersions>>)=>Promise<CloudSnapshot>,callback:(snapshot:CloudSnapshot)=>Promise<T>) {
  for(let attempt=0;attempt<2;attempt++){
    const before=await readCloudVersions(getSupabaseAdmin()),snapshot=await loader(before);
    const result=await context.run({...snapshot,dirty:new Set<LedgerCollection>()},()=>callback(snapshot));
    const after=await readCloudVersions(getSupabaseAdmin());
    if(JSON.stringify(before.map(row=>[row.collection,row.revision]))===JSON.stringify(after.map(row=>[row.collection,row.revision])))return result;
  }
  throw new StorageConflictError();
}

export class StorageConflictError extends Error {
  readonly status = 409;
  constructor() { super("다른 저장 작업이 먼저 완료됐습니다. 새로고침 후 다시 시도하세요. 이번 변경은 저장하지 않았습니다."); }
}

export class CloudWriteError extends Error {
  constructor(public readonly code: string, public readonly status: number) {
    const message = code === "57014"
      ? "클라우드 저장 처리 시간이 초과되어 이번 변경은 저장되지 않았습니다. 잠시 후 다시 시도해 주세요."
      : code === "42501" || status === 401 || status === 403
        ? "클라우드 저장 권한을 확인하지 못했습니다. 관리자에게 연결 설정 확인을 요청해 주세요."
        : code === "PGRST202" || code === "42883"
          ? "클라우드 저장 함수 설정을 찾지 못했습니다. 관리자 설정 확인이 필요합니다."
          : status === 0 || !code || !/^[0-9A-Z]{5}$/.test(code)
            ? "클라우드 저장 결과를 확인하지 못했습니다. 재등록 전에 업로드 내역을 확인해 주세요."
            : `클라우드 저장이 거절되었습니다. 이번 변경은 저장되지 않았습니다. 오류 코드: ${code}`;
    super(message);
  }
}

export async function fetchCloudSnapshot(): Promise<CloudSnapshot> {
  const project = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  let pending = pendingReads.get(project);
  if (!pending) {
    pending = readSnapshotWithRetry();
    pendingReads.set(project, pending);
  }
  try {
    // Share transport work, never mutable ledgers, between simultaneous requests.
    return structuredClone(await pending);
  } finally { if (pendingReads.get(project) === pending) pendingReads.delete(project); }
}

async function readSnapshotWithRetry(): Promise<CloudSnapshot> {
  const project=process.env.NEXT_PUBLIC_SUPABASE_URL??"";
  if(pagedProjects.has(project))return readPagedSnapshot(getSupabaseAdmin());
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error, status } = await getSupabaseAdmin().rpc("hoonjang_read_storage");
    if (!error && data?.revisions && data?.collections) {
      for (const key of ledgerCollections) {
        if (!Number.isSafeInteger(data.revisions[key]) || !(key in data.collections)) throw new Error("클라우드 저장소 응답이 올바르지 않습니다.");
      }
      const versions=await readCloudVersions(getSupabaseAdmin());
      if(versions.some(row=>Number(row.revision)!==data.revisions[row.collection]))continue;
      data.metadata=Object.fromEntries(versions.map(row=>[row.collection,row.metadata??{}]));
      data.collections.sales.settlementReviews=versions.find(row=>row.collection==='sales')?.metadata?.settlementReviews??[];
      return data as CloudSnapshot;
    }
    const retryable = error !== null && (status === 0 || status >= 500 || error.code === "57014");
    console.error("Cloud storage read failed", { code: error?.code ?? "invalid_response", status, attempt: attempt + 1 });
    if (error?.code === "57014") {
      pagedProjects.add(project);
      return readPagedSnapshot(getSupabaseAdmin());
    }
    if (!retryable || attempt === 2) break;
    await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
  }
  throw new Error("매출 자료를 불러오지 못했습니다. 잠시 후 다시 조회해 주세요. 저장된 자료는 삭제되지 않았습니다.");
}

export async function saveCloudSnapshot(snapshot: CloudSnapshot, changes: Partial<Record<LedgerCollection, unknown>>) {
  const delta = Object.hasOwn(changes, "sales");
  const { error, status } = await getSupabaseAdmin().rpc(delta ? "hoonjang_write_storage_delta" : "hoonjang_write_storage", {
    expected_revisions: snapshot.revisions,
    changes: delta ? { ...changes, sales: salesDelta(snapshot.collections.sales, changes.sales) } : changes
  });
  if (error?.code === "40001") throw new StorageConflictError();
  if (error) {
    console.error("Cloud storage write failed", {
      code: error.code || "unknown", status, collections: Object.keys(changes)
    });
    if(delta&&(error.code==='PGRST202'||error.code==='42883'))throw new Error("매출 저장 개선 설정이 아직 적용되지 않았습니다. Supabase에서 005_incremental_sales_storage.sql을 한 번 실행해 주세요. 이번 요청은 저장하지 않았습니다.");
    throw new CloudWriteError(error.code || "", status);
  }
}

export async function withCloudSnapshot<T>(callback: () => Promise<T>): Promise<T> {
  if (!cloudStorageEnabled() || context.getStore()) return callback();
  const snapshot = await fetchCloudSnapshot();
  return context.run({ ...snapshot, dirty: new Set() }, callback);
}

export async function withLedgerMutation<T>(collection: LedgerCollection, file: string, callback: () => Promise<T>): Promise<T> {
  if (cloudStorageEnabled()) {
    if (context.getStore()) return callback();
    const snapshot = await fetchCloudSnapshot();
    const transaction: Transaction = { ...snapshot, collections: { ...snapshot.collections }, dirty: new Set() };
    return context.run(transaction, async () => {
      const result = await callback();
      if (transaction.dirty.size) {
        const changes = Object.fromEntries([...transaction.dirty].map(key => [key, transaction.collections[key]]));
        await saveCloudSnapshot(snapshot, changes);
      }
      return result;
    });
  }
  if (localLocks.getStore()?.has(file)) return callback();
  await fs.mkdir(path.dirname(file), { recursive: true });
  let lock;
  try { lock = await fs.open(`${file}.lock`, "wx"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new StorageConflictError();
    throw error;
  }
  try { return await localLocks.run(new Set([...(localLocks.getStore() ?? []), file]), callback); }
  finally { await lock.close(); await fs.rm(`${file}.lock`, { force: true }); }
}

export async function readLedger<T>(collection: LedgerCollection, file: string, empty: T): Promise<T> {
  if (cloudStorageEnabled()) {
    if(!context.getStore()&&collection!=='sales')return await readSmallCloudLedger(getSupabaseAdmin(),collection) as T;
    const snapshot = context.getStore() ?? await fetchCloudSnapshot();
    return structuredClone(snapshot.collections[collection]) as T;
  }
  try { return JSON.parse(await fs.readFile(file, "utf8")) as T; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return structuredClone(empty);
    throw error;
  }
}

export async function writeLedger<T>(collection: LedgerCollection, file: string, value: T) {
  if (cloudStorageEnabled()) {
    const transaction = context.getStore();
    if (!transaction) throw new Error("클라우드 저장은 트랜잭션 안에서만 가능합니다.");
    transaction.collections[collection] = structuredClone(value);
    transaction.dirty.add(collection);
    return;
  }
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, JSON.stringify(value, null, 2), { flag: "wx" });
    await fs.rename(temp, file);
  } finally { await fs.rm(temp, { force: true }); }
}
