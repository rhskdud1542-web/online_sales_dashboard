import { createHash } from 'node:crypto';
import { commitLocalUpload } from './local-store';
import { parseSalesFile } from './parser';
import { readProductMappings } from './product-mapping-store';

export class PointConfirmationError extends Error {}

export async function prepareSelfmallPointOrder(bytes: Buffer, fileName: string, orderNo: string) {
  if (!/^\d{8}[\d-]+$/.test(orderNo)) throw new PointConfirmationError('자사몰 주문번호를 확인하세요.');
  const { mappings } = await readProductMappings();
  const parsed = parseSalesFile(bytes, fileName, 'selfmall', undefined, null, mappings, orderNo);
  if (parsed.missingFields.length || parsed.errors.length || !parsed.rows.length || parsed.rows.some(row => row.orderNo !== orderNo || row.isCancelled || row.cancelAmount || row.refundAmount) || !parsed.rows.some(row => (row.pointAmount ?? 0) > 0)) {
    throw new PointConfirmationError('주문 전체를 반영할 수 없습니다. 원본 결제 상태와 상품 매핑을 확인하세요.');
  }
  return parsed;
}

export function saveSelfmallPointOrder(parsed: Awaited<ReturnType<typeof prepareSelfmallPointOrder>>, fileName: string) {
  const orderNo = parsed.rows[0].orderNo;
  const fileHash = createHash('sha256').update(JSON.stringify(['selfmall-points', parsed.fileHash, orderNo])).digest('hex');
  return commitLocalUpload({ channelCode: 'selfmall', salesDate: parsed.rows[0].orderDate, fileName: `적립금 결제 확인 · ${fileName}`, fileHash,
    fileNote: `주문 ${orderNo} · 사용자 확인: 전액 적립금 결제 완료`, mode: 'append', duplicateAction: 'skip', mapping: parsed.mapping, headers: parsed.headers, rows: parsed.rows, errors: [] });
}
