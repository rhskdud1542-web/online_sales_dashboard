import { createHash } from 'node:crypto';
import * as XLSX from 'xlsx';
import { z } from 'zod';
import { readLocalDb, commitLocalUpload } from './local-store';
import { errorIsResolved } from './error-status';
import { readProductMappings, saveProductMapping } from './product-mapping-store';
import { menuProductNames, type MenuProductName } from './products';
import { parseSalesFile } from './parser';
import { recoveryHash } from './recover-order-error';
import { sourceOrderIdentity } from './order-identity';
import { channelCodes, type ChannelCode } from '@/lib/types';
import { selfmallPaymentReviewCode } from './selfmall';
import { recalculateSales } from './toss-fees';
import { selfmallMoney } from './selfmall';

export class UploadRepairError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
const schema = z.object({ errorId: z.string(), fields: z.record(z.string(), z.union([z.string().max(10000), z.number().finite(), z.null()])), productName: z.string().optional(), reason: z.string().trim().min(1).max(1000), commit: z.boolean().default(false), previewToken: z.string().optional() });

export async function repairUploadError(uploadId: string, input: unknown) {
  const checked = schema.safeParse(input);
  if (!checked.success) throw new UploadRepairError('수정할 값과 사유를 확인하세요.');
  const value = checked.data, db = await readLocalDb();
  const error = db.errors.find(row => row.uploadId === uploadId && row.id === value.errorId);
  const upload = db.uploads.find(row => row.id === uploadId && row.status === 'completed');
  if (!error || !upload || !channelCodes.includes(error.channelCode as ChannelCode)) throw new UploadRepairError('수정할 오류를 찾지 못했습니다.', 404);
  if (errorIsResolved(db, error)) throw new UploadRepairError('이미 해결된 오류입니다. 새로고침하세요.', 409);
  if (error.errorCode === selfmallPaymentReviewCode) throw new UploadRepairError('0원 주문은 적립금 결제 또는 고객 취소 확인으로 처리하세요.');
  const keys = Object.keys(error.rawRow);
  if (!keys.length || Object.keys(value.fields).some(key => !keys.includes(key))) throw new UploadRepairError('원본에 있는 항목만 수정할 수 있습니다.');
  const raw = { ...error.rawRow, ...value.fields }, channel = error.channelCode as ChannelCode;
  const ledger = await readProductMappings();
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet([raw]), 'Sheet1');
  const bytes = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
  let parsed = parseSalesFile(bytes, 'repair.xlsx', channel, upload.mapping, null, ledger.mappings);
  const quantity = Number(String(raw[parsed.mapping.quantity ?? ''] ?? '').trim());
  if (!Number.isSafeInteger(quantity) || quantity <= 0) throw new UploadRepairError('판매수량은 1 이상의 정수로 입력하세요.');
  const amountColumns = new Set([parsed.mapping.paidAmount, parsed.mapping.listAmount, parsed.mapping.discountAmount, parsed.mapping.shippingFee, parsed.mapping.cancelAmount, parsed.mapping.refundAmount, ...keys.filter(key => /금액|판매가|결제액/.test(key))]);
  for (const key of amountColumns) {
    if (key && !Number.isFinite(selfmallMoney(raw[key], key !== parsed.mapping.paidAmount))) throw new UploadRepairError(`${key}: 올바른 금액을 입력하세요.`);
  }
  let proposed: { channelCode: string; originalName: string; optionName: string; productName: MenuProductName; updatedAt: string } | undefined;
  if (value.productName) {
    if (!menuProductNames.includes(value.productName as MenuProductName)) throw new UploadRepairError('연결할 메뉴를 확인하세요.');
    const originalName = String(raw[parsed.mapping.productName ?? ''] ?? '').trim(), optionName = String(raw[parsed.mapping.optionName ?? ''] ?? '').trim();
    proposed = { channelCode: channel, originalName, optionName, productName: value.productName as MenuProductName, updatedAt: '' };
    parsed = parseSalesFile(bytes, 'repair.xlsx', channel, upload.mapping, null, [proposed, ...ledger.mappings]);
  }
  if (parsed.missingFields.length || parsed.errors.length || parsed.rows.length !== 1) throw new UploadRepairError([...parsed.missingFields.map(name => `필수 열: ${name}`), ...parsed.errors.map(row => row.message)].join(' / ') || '등록 가능한 주문이 없습니다.');
  const row = { ...parsed.rows[0], sourceRowNumber: error.rowNumber };
  if (db.items.some(item => sourceOrderIdentity(item) === sourceOrderIdentity(row))) throw new UploadRepairError('같은 주문 상품이 이미 저장돼 있습니다. 기존 주문을 확인하세요.', 409);
  const token = createHash('sha256').update(JSON.stringify([error, raw, value.productName ?? '', value.reason, ledger, row])).digest('hex');
  const preview = { previewToken: token, orderNo: row.orderNo, date: row.orderDate, productName: proposed?.productName ?? row.productName, quantity: row.quantity, netSales: recalculateSales(row).netSales };
  if (!value.commit) return { preview };
  if (value.previewToken !== token) throw new UploadRepairError('수정 내용 또는 매핑이 변경됐습니다. 다시 검증하세요.', 409);
  if (proposed) {
    const previous = ledger.mappings.find(mapping => mapping.channelCode === channel && mapping.originalName === proposed.originalName && mapping.optionName === proposed.optionName);
    if (previous?.productName !== proposed.productName) await saveProductMapping({ ...proposed, expectedUpdatedAt: previous?.updatedAt ?? null });
  }
  const saved = await commitLocalUpload({ channelCode: channel, salesDate: null, fileName: error.fileName, fileHash: recoveryHash(uploadId, error.rowNumber), fileNote: `오류 ${error.rowNumber}행 수정 · ${value.reason}`, mode: 'append', duplicateAction: 'cancel', mapping: parsed.mapping, headers: parsed.headers, rows: [row], errors: [] });
  return { saved };
}
