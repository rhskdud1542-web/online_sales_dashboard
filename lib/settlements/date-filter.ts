import type { CurrentSettlement } from './model';
import type { SettlementLink } from './linking';

type DatedSettlement = CurrentSettlement & { link: SettlementLink };
export function settlementRowDate(row: DatedSettlement, basis: string): string | null {
  return basis === 'orderDate' ? row.link.orderDate : row[basis as 'basisDate' | 'expectedDate' | 'completedDate'];
}

export function coveredByPaymentPeriod(row: DatedSettlement, basis: string, from: string, to: string) {
  const period = row.paymentPeriod;
  return basis === 'orderDate' && !settlementRowDate(row, basis) && !!period && !!from && !!to &&
    from <= period.from && to >= period.to;
}

export function matchesSettlementPeriod(row: DatedSettlement, basis: string, from: string, to: string, includeUnknown = false) {
  if (!from && !to) return true;
  const date = settlementRowDate(row, basis);
  if (date) return (!from || date >= from) && (!to || date <= to);
  return includeUnknown || coveredByPaymentPeriod(row, basis, from, to);
}
