import * as XLSX from "xlsx";
import { channelCodes, type ChannelCode } from "@/lib/types";

export type FileKind = "orders" | "ads" | "reference";

export interface DetectedFile {
  kind: FileKind;
  channelCode: ChannelCode | null;
  confidence: number;
  reason: string;
}

const orderSignatures: Array<{ channelCode: ChannelCode; required: string[]; optional: string[]; reason: string }> = [
  {
    channelCode: "naver",
    required: ["상품주문번호", "발송처리일"],
    optional: ["최종 상품별 총 주문금액", "스마트스토어", "배송현황관리"],
    reason: "네이버 스마트스토어 주문배송현황 열 구조"
  },
  {
    channelCode: "naver",
    required: ["상품주문번호", "발주확인일"],
    optional: ["최종 상품별 총 주문금액", "스마트스토어", "주문 유입경로"],
    reason: "네이버 스마트스토어 발주발송관리 열 구조"
  },
  {
    channelCode: "coupang",
    required: ["묶음배송번호", "구매수(수량)"],
    optional: ["Delivery", "결제액", "쿠팡 원 딜리버리", "등록상품명"],
    reason: "쿠팡 DeliveryList 열 구조"
  },
  {
    channelCode: "ebay",
    required: ["판매아이디", "판매금액"],
    optional: ["장바구니번호(결제번호)", "판매단가", "정산예정금액"],
    reason: "이베이 발송관리 열 구조"
  },
  {
    channelCode: "talkstore",
    required: ["결제번호", "정산기준금액"],
    optional: ["톡딜여부", "판매자쿠폰할인금액", "카카오"],
    reason: "카카오 톡스토어 주문 파일 열 구조"
  },
  {
    channelCode: "toss",
    required: ["주문상품번호", "주문금액"],
    optional: ["받은 혜택", "토스", "주문건수"],
    reason: "토스 주문배송관리 열 구조"
  },
  {
    channelCode: "selfmall",
    required: ["쇼핑몰", "발주일", "주문상품명"],
    optional: ["판매가", "자체품목코드", "옵션추가 가격"],
    reason: "자사몰 CSV 주문 파일 열 구조"
  }
];

function normalize(value: unknown) {
  return String(value ?? "").replace(/\s+/g, "").toLowerCase();
}

function scoreNeedles(haystack: string[], needles: string[]) {
  return needles.filter((needle) => haystack.some((value) => value.includes(normalize(needle)))).length;
}

function collectWorkbookTokens(buffer: Buffer, fileName: string) {
  if (/\.csv$/i.test(fileName)) {
    const workbook = XLSX.read(buffer, { type: "buffer", raw: false });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false });
    return matrix.slice(0, 8).flat().map(normalize).filter(Boolean);
  }

  const workbook = XLSX.read(buffer, { type: "buffer", raw: false });
  const sheetTokens = workbook.SheetNames.map(normalize);
  const rowTokens = workbook.SheetNames.flatMap((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false });
    return matrix.slice(0, 8).flat().map(normalize).filter(Boolean);
  });
  return [...sheetTokens, ...rowTokens, normalize(fileName)];
}

export function detectFile(buffer: Buffer, fileName: string, requestedChannel?: ChannelCode | "auto" | null): DetectedFile {
  if (requestedChannel && requestedChannel !== "auto" && channelCodes.includes(requestedChannel)) {
    return { kind: "orders", channelCode: requestedChannel, confidence: 1, reason: "사용자가 선택한 판매 채널" };
  }

  const tokens = collectWorkbookTokens(buffer, fileName);
  const compact = tokens.join("|");

  if (
    /backdata|백데이터/i.test(fileName) ||
    compact.includes(normalize("스마트스토어 매출")) ||
    compact.includes(normalize("스마트스토어 수량")) ||
    compact.includes(normalize("전체매출 총합")) ||
    compact.includes(normalize("백데이터"))
  ) {
    return { kind: "reference", channelCode: null, confidence: 0.9, reason: "참고용 통합 데이터 파일" };
  }

  if (compact.includes(normalize("광고통합")) || compact.includes(normalize("광고비")) || compact.includes(normalize("ROAS"))) {
    return { kind: "ads", channelCode: null, confidence: 0.95, reason: "광고비·ROAS 열 또는 광고 시트 감지" };
  }

  const best = orderSignatures
    .map((signature) => {
      const requiredScore = scoreNeedles(tokens, signature.required);
      const optionalScore = scoreNeedles(tokens, signature.optional);
      return {
        ...signature,
        score: requiredScore * 10 + optionalScore,
        requiredScore
      };
    })
    .sort((a, b) => b.score - a.score)[0];

  if (best && best.requiredScore === best.required.length) {
    return {
      kind: "orders",
      channelCode: best.channelCode,
      confidence: Math.min(0.99, 0.75 + best.score / 100),
      reason: best.reason
    };
  }

  return { kind: "orders", channelCode: null, confidence: 0.2, reason: "자동 판별 실패" };
}
