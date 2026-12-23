import crypto from 'node:crypto';
import * as XLSX from 'xlsx';
import { parsePaymentDate } from '@/lib/sales/parser';
import { normalizeColumnName } from '@/lib/sales/columns';
import { selfmallMoney } from '@/lib/sales/selfmall';
import type { SettlementRow, SettlementError } from './model';
import { normalizeSettlementStatus } from './model';

export interface SettlementPreview { fileName: string; fileHash: string; rows: SettlementRow[]; errors: SettlementError[]; totalRows: number; duplicateRows: number }
export const settlementColumns = ['주문번호','상품주문번호','구분','상품명','정산기준금액(A)','Npay 수수료(B)','매출연동 수수료 합계(C)','무이자할부 수수료(D)','정산상태'];
export function parseSettlementFile(bytes: Buffer, fileName: string): SettlementPreview {
  if (!/\.(xlsx|xls|csv)$/i.test(fileName)) throw new Error('xlsx, xls, csv 파일을 선택하세요.');
  const book = XLSX.read(bytes, { type: 'buffer', cellDates: true });
  const result: SettlementPreview = { fileName, fileHash: crypto.createHash('sha256').update(bytes).digest('hex'), rows: [], errors: [], totalRows: 0, duplicateRows: 0 };
  let found = false;
  const seen = new Map<string, SettlementRow>(), conflicts = new Set<string>();
  for (const sheetName of book.SheetNames) {
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[sheetName], { header: 1, defval: null, raw: true });
    const index = matrix.slice(0, 10).findIndex(row => settlementColumns.every(name => row.some(cell => normalizeColumnName(String(cell ?? '')) === normalizeColumnName(name))));
    if (index < 0) continue;
    found = true;
    const headers = matrix[index].map(cell => normalizeColumnName(String(cell ?? '')));
    const valueAt = (values: unknown[], name: string) => values[headers.indexOf(normalizeColumnName(name))];
    const normalKeys = new Set(matrix.slice(index + 1).filter(values => normalizeSettlementStatus(valueAt(values, '정산상태')) === '일반정산').map(values => `${valueAt(values, '구분')}|${valueAt(values, '상품주문번호')}`));
    for (let i = index + 1; i < matrix.length; i++) {
      const values = matrix[i]; if (!values.some(cell => cell !== null && cell !== '')) continue;
      result.totalRows++;
      if (result.totalRows > 50000) throw new Error('정산 파일은 한 번에 최대 50,000행까지 처리합니다.');
      const get = (name: string) => values[headers.indexOf(normalizeColumnName(name))];
      try {
        const id = (name: string) => {
          const value = get(name), text = String(value ?? '').trim();
          if (!/^\d+$/.test(text) || typeof value === 'number' && !Number.isSafeInteger(value)) throw new Error(`${name}이 없거나 숫자 정밀도를 확인할 수 없습니다.`);
          return text;
        };
        const kind = String(get('구분') ?? '').trim(), status = normalizeSettlementStatus(get('정산상태'));
        if (kind !== '상품주문' && kind !== '배송비') throw new Error(`지원하지 않는 구분: ${kind || '값 없음'}`);
        if (!status) throw new Error(`확인할 정산상태: ${String(get('정산상태')??'값 없음')}`);
        const money = (name: string) => { const value = selfmallMoney(get(name)); if (!Number.isSafeInteger(value) || Math.abs(value) > 1e12) throw new Error(`${name} 금액을 확인하세요.`); return value; };
        const date = (name: string) => { const value = get(name); if (value == null || value === '') return null; const parsed = parsePaymentDate(value); if (!parsed) throw new Error(`${name} 날짜를 확인하세요.`); return parsed; };
        const itemOrderNo = id('상품주문번호');
        // A post-settlement reversal is a separate event, not a conflicting original payment.
        const row: SettlementRow = { key: `naver|${kind}|${itemOrderNo}${status === '정산후 취소' && normalKeys.has(`${kind}|${itemOrderNo}`) ? '|정산후 취소' : ''}`, orderNo: id('주문번호'), itemOrderNo, kind, status,
          productName: String(get('상품명') ?? '').trim(), basis: money('정산기준금액(A)'), npay: money('Npay 수수료(B)'), linked: money('매출연동 수수료 합계(C)'), installment: money('무이자할부 수수료(D)'),
          basisDate: date('정산기준일'), expectedDate: date('정산예정일'), completedDate: date('정산완료일'), taxDate: date('세금신고기준일'), sourceRow: i + 1 };
        const previous = seen.get(row.key);
        if (previous) {
          const comparable = ({ sourceRow: _source, ...rest }: SettlementRow) => JSON.stringify(rest);
          if (comparable(previous) !== comparable(row)) {
            if(!conflicts.has(row.key))result.errors.push({row:previous.sourceRow,message:'같은 상품주문번호의 정산 값이 파일 안에서 서로 다릅니다.'});
            conflicts.add(row.key);throw new Error('같은 상품주문번호의 정산 값이 파일 안에서 서로 다릅니다.');
          }
          result.duplicateRows++; continue;
        }
        seen.set(row.key, row); result.rows.push(row);
      } catch (error) { result.errors.push({ row: i + 1, message: error instanceof Error ? error.message : '행을 읽지 못했습니다.' }); }
    }
  }
  if (!found) throw new Error(`네이버 정산 필수 열을 찾지 못했습니다: ${settlementColumns.join(', ')}`);
  result.rows=result.rows.filter(row=>!conflicts.has(row.key));
  return result;
}
