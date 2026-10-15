import path from "node:path";
import { randomUUID } from "node:crypto";
import { readLedger, writeLedger, withLedgerMutation } from "@/lib/storage/ledger";
import { channelCodes, type ChannelCode } from "@/lib/types";

export interface FeeValues {
  channelCode: ChannelCode;
  from: string;
  to: string;
  fee: number;
  settlement: number | null;
  settlementDate: string | null;
  note: string;
}
export interface FeeRecord extends FeeValues {
  id: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  history: Array<FeeValues & { revision: number; savedAt: string }>;
}
export class FeeError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
const directory = path.join(process.cwd(), "work", "local-data");
const filePath = path.join(directory, "confirmed-fees.json");
function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function validateFee(input: unknown): FeeValues {
  if (!input || typeof input !== "object") throw new FeeError("입력값을 확인하세요.");
  const row = input as Record<string, unknown>;
  if (!channelCodes.includes(row.channelCode as ChannelCode)) throw new FeeError("판매 플랫폼을 선택하세요.");
  if (!validDate(row.from) || !validDate(row.to) || row.from > row.to) throw new FeeError("대상 기간을 확인하세요.");
  const money = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && Math.abs(value) <= 1_000_000_000_000;
  if (!money(row.fee) || row.fee < 0) throw new FeeError("확정 수수료는 0 이상의 정수 금액이어야 합니다.");
  if (row.settlement !== null && !money(row.settlement)) throw new FeeError("실제 정산금액을 확인하세요.");
  if (row.settlementDate !== null && !validDate(row.settlementDate)) throw new FeeError("정산일을 확인하세요.");
  if (typeof row.note !== "string" || row.note.length > 2000) throw new FeeError("메모는 2,000자 이내로 입력하세요.");
  return { channelCode: row.channelCode as ChannelCode, from: row.from, to: row.to, fee: row.fee,
    settlement: row.settlement as number | null, settlementDate: row.settlementDate as string | null, note: row.note.trim() };
}
export async function readFees(): Promise<FeeRecord[]> {
  try {
    const data: unknown = await readLedger("confirmed_fees", filePath, []);
    if (!Array.isArray(data)) throw new Error("Invalid ledger");
    for (const record of data) {
      validateFee(record);
      if (!record.id || !Number.isSafeInteger(record.revision) || !Array.isArray(record.history)) throw new Error("Invalid ledger");
    }
    return data as FeeRecord[];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new FeeError("수수료 저장 파일을 읽지 못했습니다. 기존 자료는 변경하지 않았습니다.", 500);
  }
}
export async function saveFee(input: unknown): Promise<FeeRecord> {
  const values = validateFee(input);
  const request = input as Record<string, unknown>;
  if (request.id !== undefined && typeof request.id !== "string") throw new FeeError("수정할 내역을 확인하세요.");
  return withLedgerMutation("confirmed_fees", filePath, async () => {
    const records = await readFees();
    const previous = request.id ? records.find(row => row.id === request.id) : undefined;
    if (request.id && !previous) throw new FeeError("수정할 내역을 찾을 수 없습니다.", 404);
    if (previous && request.revision !== previous.revision) throw new FeeError("다른 곳에서 수정된 내역입니다. 새로고침 후 다시 확인하세요.", 409);
    if (records.some(row => row.id !== previous?.id && row.channelCode === values.channelCode && row.from <= values.to && row.to >= values.from)) {
      throw new FeeError("같은 플랫폼의 대상 기간이 겹칩니다. 기존 내역을 수정하거나 기간을 나눠 주세요.", 409);
    }
    const now = new Date().toISOString();
    const revision = (previous?.revision ?? 0) + 1;
    const record: FeeRecord = { ...values, id: previous?.id ?? randomUUID(), revision,
      createdAt: previous?.createdAt ?? now, updatedAt: now,
      history: [...(previous?.history ?? []), { ...values, revision, savedAt: now }] };
    if (previous) records[records.indexOf(previous)] = record;
    else records.push(record);
    await writeLedger("confirmed_fees", filePath, records);
    return record;
  });
}
