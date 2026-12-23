export const importFields = { channelCode: "플랫폼", title: "행사명", applicationStart: "신청 시작일", deadline: "신청 마감일", start: "행사 시작일", end: "행사 종료일", productName: "대상 상품", spec: "규격", regularPrice: "정상가", salePrice: "행사가", conditions: "할인·쿠폰 조건", sellerCost: "판매자 부담 비용", proposal: "제안 여부", confirmation: "확정 상태", owner: "담당자", note: "메모·비고" } as const;
export type ImportField = keyof typeof importFields;
export type ImportMapping = Partial<Record<ImportField, number>>;
