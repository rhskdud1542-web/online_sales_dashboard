export type SettlementKind = '상품주문' | '배송비';
export type SettlementStatus = '일반정산' | '정산전 취소' | '정산후 취소';
export function normalizeSettlementStatus(value: unknown): SettlementStatus | null {
  const key=String(value??'').replace(/\s+/g,'');
  return key==='일반정산'?'일반정산':key==='정산전취소'?'정산전 취소':key==='정산후취소'?'정산후 취소':null;
}
export const isCancelledSettlement = (row: {status:SettlementStatus}) => row.status !== '일반정산';
export interface SettlementRow {
  key: string; orderNo: string; itemOrderNo: string; kind: SettlementKind; productName: string;
  status: SettlementStatus; basis: number; npay: number; linked: number; installment: number;
  basisDate: string | null; expectedDate: string | null; completedDate: string | null; taxDate: string | null;
  sourceRow: number;
}
export interface SettlementError { row: number; message: string }
export interface SettlementUpload {
  paymentPeriod?: { from: string; to: string };
  id: string; fileName: string; fileHash: string; uploadedAt: string; deletedAt: string | null;
  originalStored?: boolean;
  rows: SettlementRow[]; totalRows: number; duplicateRows: number; errors: SettlementError[];
}
export interface SettlementLedger { version: 1; revision: number; uploads: SettlementUpload[] }
export type CurrentSettlement = SettlementRow & { uploadId: string; uploadedAt: string; fileName: string; paymentPeriod?: { from: string; to: string } };
export const emptySettlements = (): SettlementLedger => ({ version: 1, revision: 0, uploads: [] });
export const settlementFee = (row: SettlementRow) => 0 - (row.npay + row.linked + row.installment);
export const settlementNet = (row: SettlementRow) => row.basis - settlementFee(row);
export function settlementBasisByKind(rows: readonly SettlementRow[]) {
  let product=0,shipping=0;
  for(const row of rows)if(row.status==='일반정산'){
    if(row.kind==='상품주문')product+=row.basis;else shipping+=row.basis;
  }
  return {product,shipping};
}
export function currentSettlements(ledger: SettlementLedger): CurrentSettlement[] {
  const rows = new Map<string, CurrentSettlement>();
  for (const upload of ledger.uploads) if (!upload.deletedAt) for (const row of upload.rows) {
    rows.set(row.key, { ...row, uploadId: upload.id, uploadedAt: upload.uploadedAt, fileName: upload.fileName, ...(upload.paymentPeriod ? { paymentPeriod: upload.paymentPeriod } : {}) });
  }
  return [...rows.values()];
}
export function summarizeSettlements(rows: SettlementRow[]) {
  const active = rows.filter(row => row.status === '일반정산');
  return {
    rows: rows.length, activeRows: active.length, cancelledRows: rows.length - active.length,
    basis: active.reduce((sum, row) => sum + row.basis, 0),
    fee: active.reduce((sum, row) => sum + settlementFee(row), 0),
    net: active.reduce((sum, row) => sum + settlementNet(row), 0),
    completed: active.filter(row => row.completedDate).reduce((sum, row) => sum + settlementNet(row), 0),
    undated: active.filter(row => !row.completedDate).length
  };
}
