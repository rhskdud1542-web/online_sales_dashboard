import type { ChannelCode, ColumnMapping, StandardField } from "@/lib/types";

export const channelLabels: Record<ChannelCode, string> = {
  naver: "네이버 스마트스토어",
  talkstore: "카카오 톡스토어",
  ebay: "이베이",
  coupang: "쿠팡",
  toss: "토스",
  selfmall: "자사몰"
};

export const sampleFileHints: Record<ChannelCode, { sheet?: string; headerRow: number; dataStartRow: number }> = {
  naver: { sheet: "발주발송관리", headerRow: 2, dataStartRow: 3 },
  talkstore: { sheet: "Sheet0", headerRow: 1, dataStartRow: 2 },
  ebay: { sheet: "Sheet 1", headerRow: 1, dataStartRow: 2 },
  coupang: { sheet: "Delivery", headerRow: 1, dataStartRow: 2 },
  toss: { sheet: "주문내역", headerRow: 2, dataStartRow: 4 },
  selfmall: { headerRow: 1, dataStartRow: 2 }
};

export const canonicalLabels: Record<StandardField, string> = {
  orderDate: "결제일",
  orderNo: "주문번호",
  productName: "상품명",
  optionName: "옵션명",
  quantity: "판매수량",
  listAmount: "정상 판매금액",
  discountAmount: "할인금액",
  shippingFee: "배송비",
  paidAmount: "실결제금액",
  cancelAmount: "취소금액",
  refundAmount: "환불금액",
  orderStatus: "주문상태",
  buyerId: "구매자 ID",
  buyerName: "구매자명",
  region: "지역"
};

const synonyms: Record<StandardField, string[]> = {
  orderDate: ["결제일", "결제일자", "결제일시", "결제완료일", "결제완료일자", "결제완료일시"],
  orderNo: ["주문번호", "주문 ID", "주문ID", "결제번호", "상품주문번호", "주문상품번호"],
  productName: ["상품명", "제품명", "주문상품명", "등록상품명", "노출상품명(옵션명)", "옵션상품명"],
  optionName: ["옵션명", "옵션", "옵션정보", "등록옵션명"],
  quantity: ["수량", "주문수량", "구매수량", "구매수(수량)", "주문건수"],
  listAmount: ["정상 판매금액", "상품가격", "상품금액", "판매단가", "판매가", "옵션판매가(판매단가)"],
  discountAmount: ["할인금액", "쿠폰할인", "판매자할인", "판매자할인금액", "판매자쿠폰할인", "구매쿠폰적용금액", "최종 상품별 할인액"],
  shippingFee: ["배송비", "구매자부담배송비", "배송비 금액", "배송비 합계", "기본배송비 금액"],
  paidAmount: ["실결제금액", "매출", "결제금액", "판매금액", "총결제금액", "최종 상품별 총 주문금액", "정산기준금액", "결제액", "주문금액"],
  cancelAmount: ["취소금액", "취소 금액"],
  refundAmount: ["환불금액", "환불 금액"],
  orderStatus: ["주문상태", "주문세부상태"],
  buyerId: ["구매자ID", "구매자아이디", "구매자 ID"],
  buyerName: ["구매자명", "주문자", "구매자"],
  region: ["지역", "주소", "배송지주소", "수취인 주소", "통합배송지", "기본배송지", "배송지"]
};

export const channelMappings: Record<ChannelCode, ColumnMapping> = {
  naver: {
    orderDate: "결제일",
    orderNo: "주문번호",
    productName: "상품명",
    optionName: "옵션정보",
    quantity: "수량",
    listAmount: "상품가격",
    discountAmount: "최종 상품별 할인액",
    shippingFee: "배송비 합계",
    paidAmount: "최종 상품별 총 주문금액",
    orderStatus: "주문상태",
    buyerId: "구매자ID",
    buyerName: "구매자명",
    region: "배송지"
  },
  talkstore: {
    orderDate: "주문일",
    orderNo: "주문번호",
    productName: "상품명",
    optionName: "옵션",
    quantity: "수량",
    listAmount: "상품금액",
    discountAmount: "판매자할인금액",
    shippingFee: "기본배송비 금액",
    paidAmount: "정산기준금액",
    orderStatus: "주문상태",
    buyerName: "수령인명",
    region: "배송지주소"
  },
  ebay: {
    orderDate: "결제일",
    orderNo: "주문번호",
    productName: "상품명",
    optionName: "옵션",
    quantity: "수량",
    listAmount: "판매단가",
    discountAmount: "판매자쿠폰할인",
    shippingFee: "배송비 금액",
    paidAmount: "판매금액",
    orderStatus: "주문상태",
    buyerId: "구매자아이디",
    buyerName: "구매자명",
    region: "주소"
  },
  coupang: {
    orderDate: "주문일",
    orderNo: "주문번호",
    productName: "등록상품명",
    optionName: "등록옵션명",
    quantity: "구매수(수량)",
    listAmount: "옵션판매가(판매단가)",
    shippingFee: "배송비",
    paidAmount: "결제액",
    buyerName: "구매자",
    region: "수취인 주소"
  },
  toss: {
    orderDate: "주문일시",
    orderNo: "주문상품번호",
    productName: "상품명",
    optionName: "옵션명",
    quantity: "주문건수",
    shippingFee: "배송비 합계",
    paidAmount: "주문금액",
    orderStatus: "주문상태",
    buyerName: "구매자명",
    region: "배송지"
  },
  selfmall: {
    orderDate: "주문번호",
    orderNo: "주문번호",
    productName: "주문상품명",
    optionName: "옵션",
    quantity: "수량",
    listAmount: "판매가",
    paidAmount: "판매가",
    buyerName: "주문자",
    region: "주소"
  }
};

export function normalizeColumnName(value: string) {
  return value.replace(/\s+/g, "").replace(/[()[\]{}·ㆍ._/-]/g, "").toLowerCase();
}

export function isPaymentDateColumn(value: string) {
  return synonyms.orderDate.some((column) => normalizeColumnName(column) === normalizeColumnName(value));
}

const coupangOrderDates = ["주문일", "주문일자", "주문일시"];
export function salesDateLabel(channelCode?: ChannelCode) {
  if (channelCode === "talkstore") return "주문일";
  return channelCode === "selfmall" ? "주문번호 앞 날짜" : channelCode === "coupang" ? "주문일" : channelCode === "toss" ? "주문일시" : "결제일";
}
export function isSalesDateColumn(value: string, channelCode?: ChannelCode) {
  if (channelCode === "talkstore") return normalizeColumnName(value) === normalizeColumnName("주문일");
  if (channelCode === "selfmall") return normalizeColumnName(value) === normalizeColumnName("주문번호");
  if (channelCode === "toss") return normalizeColumnName(value) === normalizeColumnName("주문일시");
  return channelCode === "coupang"
    ? coupangOrderDates.some(column => normalizeColumnName(column) === normalizeColumnName(value))
    : isPaymentDateColumn(value);
}

export function detectColumnMapping(headers: string[], channelCode?: ChannelCode): ColumnMapping {
  const mapping: ColumnMapping = {};
  const configured = channelCode ? channelMappings[channelCode] : {};

  for (const field of Object.keys(canonicalLabels) as StandardField[]) {
    const configuredColumn = configured[field];
    if (configuredColumn && headers.includes(configuredColumn)) {
      mapping[field] = configuredColumn;
      continue;
    }

    const candidates = (field === "orderDate" && channelCode === "talkstore" ? ["주문일"] : field === "orderDate" && channelCode === "selfmall" ? ["주문번호"] : field === "orderDate" && channelCode === "coupang" ? coupangOrderDates : field === "orderDate" && channelCode === "toss" ? ["주문일시"] : synonyms[field]).map(normalizeColumnName);
    const hit = headers.find((header) => candidates.includes(normalizeColumnName(header)));
    if (hit) mapping[field] = hit;
  }

  return mapping;
}

export function missingRequiredFields(mapping: ColumnMapping, channelCode?: ChannelCode) {
  const required: StandardField[] = ["orderDate", "productName", "quantity", "paidAmount"];
  return required.filter((field) => !mapping[field]).map((field) => field === "orderDate" ? salesDateLabel(channelCode) : canonicalLabels[field]);
}
