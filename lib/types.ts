export const channelCodes = ["naver", "talkstore", "ebay", "coupang", "toss", "selfmall"] as const;

export type ChannelCode = (typeof channelCodes)[number];

export type StandardField =
  | "orderDate"
  | "orderNo"
  | "productName"
  | "optionName"
  | "quantity"
  | "listAmount"
  | "discountAmount"
  | "shippingFee"
  | "paidAmount"
  | "cancelAmount"
  | "refundAmount"
  | "orderStatus"
  | "buyerId"
  | "buyerName"
  | "region";

export type ColumnMapping = Partial<Record<StandardField, string>>;

export interface ParsedSalesRow {
  sourceItemId?: string | null;
  inflowPath?: string | null;
  platformFee?: number | null;
  expectedSettlement?: number | null;
  orderDate: string;
  orderNo: string | null;
  channelCode: ChannelCode;
  productName: string;
  optionName: string | null;
  quantity: number;
  packCount: number;
  listAmount: number;
  discountAmount: number;
  shippingFee: number;
  paidAmount: number;
  cancelAmount: number;
  refundAmount: number;
  isCancelled: boolean;
  orderStatus: string | null;
  buyerId: string | null;
  buyerName: string | null;
  region: string | null;
  rawRow: Record<string, unknown>;
  sourceRowNumber: number;
}

export interface RowValidationError {
  rowNumber: number;
  code: string;
  message: string;
  rawRow: Record<string, unknown>;
}

export interface UploadSummary {
  totalRows: number;
  insertedRows: number;
  duplicateRows: number;
  errorRows: number;
  grossSales: number;
  netSales: number;
}

export interface ParsedAdRow {
  adDate: string;
  platform: "naver" | "coupang" | "unknown";
  adType: string;
  campaignName: string | null;
  impressions: number;
  clicks: number;
  orders: number;
  adCost: number;
  adSales: number;
  roas: number | null;
  rawRow: Record<string, unknown>;
  sourceRowNumber: number;
}
