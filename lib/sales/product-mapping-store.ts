import path from "node:path";
import { readLedger, writeLedger, withLedgerMutation } from "@/lib/storage/ledger";
import { channelCodes, type ChannelCode } from "@/lib/types";
import { menuProductNames, type ProductMapping, type MenuProductName } from "@/lib/sales/products";

const directory = path.join(process.cwd(), "work", "local-data");
const file = path.join(directory, "product-mappings.json");
type Ledger = { mappings: ProductMapping[]; history: ProductMapping[] };
export class MappingError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export async function readProductMappings(): Promise<Ledger> {
  try {
    const data = await readLedger<Ledger>("product_mappings", file, { mappings: [], history: [] });
    if (!Array.isArray(data.mappings) || !Array.isArray(data.history)) throw new Error("Invalid ledger");
    for (const row of [...data.mappings, ...data.history]) {
      if (!channelCodes.includes(row.channelCode as ChannelCode) || typeof row.originalName !== "string" || typeof row.optionName !== "string" || !menuProductNames.includes(row.productName)) throw new Error("Invalid mapping");
    }
    return data;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { mappings: [], history: [] };
    throw new MappingError("상품 매핑 파일을 읽지 못했습니다. 기존 자료는 변경하지 않았습니다.", 500);
  }
}
export async function saveProductMapping(input: unknown) {
  if (!input || typeof input !== "object") throw new MappingError("입력값을 확인하세요.");
  const data = input as Record<string, unknown>;
  if (!channelCodes.includes(data.channelCode as ChannelCode) || typeof data.originalName !== "string" || !data.originalName.trim() || data.originalName.length > 2000 || typeof data.optionName !== "string" || data.optionName.length > 2000 || !menuProductNames.includes(data.productName as MenuProductName)) throw new MappingError("플랫폼, 원본 상품명, 연결할 메뉴를 확인하세요.");
  const record: ProductMapping = { channelCode: data.channelCode as string, originalName: data.originalName.trim(), optionName: data.optionName.trim(), productName: data.productName as MenuProductName, updatedAt: new Date().toISOString() };
  return withLedgerMutation("product_mappings", file, async () => {
    const ledger = await readProductMappings();
    const index = ledger.mappings.findIndex(row => row.channelCode === record.channelCode && row.originalName === record.originalName && row.optionName === record.optionName);
    const previous = index >= 0 ? ledger.mappings[index] : undefined;
    if ((data.expectedUpdatedAt ?? null) !== (previous?.updatedAt ?? null)) throw new MappingError("다른 곳에서 수정된 매핑입니다. 새로고침 후 확인하세요.", 409);
    if (previous && record.updatedAt <= previous.updatedAt) record.updatedAt = new Date(new Date(previous.updatedAt).getTime() + 1).toISOString();
    if (index >= 0) ledger.mappings[index] = record;
    else ledger.mappings.push(record);
    ledger.history.push(record);
    await writeLedger("product_mappings", file, ledger);
    return record;
  });
}
