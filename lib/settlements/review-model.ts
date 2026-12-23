export type ReviewAction = 'add_sale' | 'refund' | 'reship' | 'adjust_amount' | 'hold';
export type ReviewState = 'pending' | 'resolved' | 'deferred' | 'matched';
export type ReviewReason = 'missing_order' | 'amount_difference' | 'cancellation' | 'status_conflict' | 'ambiguous' | 'payment_date_missing' | 'source_changed' | 'matched';
export interface ReviewHistory {
  action: ReviewAction; note: string; savedAt: string; before: number; after: number; eventDate: string | null;
}
export interface SettlementReview {
  key: string; revision: number; state: 'resolved' | 'deferred'; action: ReviewAction;
  sourceFingerprint: string; orderFingerprint: string; itemId: string | null;
  exclusionFingerprint?: string; history: ReviewHistory[];
}
export interface ReviewCase {
  paymentDate?: string | null;
  key: string; reason: ReviewReason; state: ReviewState; fingerprint: string; revision: number;
  source: { itemOrderNo: string; orderNo: string; productName: string; status: string; basis: number; fee: number; sourceRow: number; fileName: string; uploadId: string; paymentPeriod?: {from:string;to:string} };
  order: { id: string; orderNo: string | null; date: string; productName: string; optionName: string | null; quantity: number | null; netSales: number; paidAmount: number; refundTotal: number; status: string | null; excluded: boolean; buyerName: string | null } | null;
  difference: number; actions: ReviewAction[]; history: ReviewHistory[];
}
export const reviewReasonLabels: Record<ReviewReason,string> = {missing_order:'매출 주문 미등록',amount_difference:'금액 차이',cancellation:'취소·환불 확인',status_conflict:'매출 상태 차이',ambiguous:'주문 연결 확인',payment_date_missing:'결제일 확인 필요',source_changed:'처리 후 자료 변경',matched:'금액 일치'};
export const reviewActionLabels: Record<ReviewAction,string> = {add_sale:'매출 추가',refund:'환불 반영',reship:'추가 결제 없는 재배송',adjust_amount:'정산 기준금액 반영',hold:'확인 보류'};
