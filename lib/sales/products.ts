export const menuProductNames = [
  "돼지왕구이",
  "한돈양념구이",
  "양념LA갈비",
  "소왕갈비",
  "소양념구이",
  "한우소불고기",
  "명장 갈비탕",
  "명장 한우설렁탕",
  "명장 한우 사골곰탕",
  "명장 꼬리곰탕",
  "훈장 소곱창전골",
  "훈장골&촌장골 떡갈비",
  "양념돼지목살왕구이 4.8kg",
  "한돈 국내산양념목살구이 4.8kg",
  "국내산 칼집구이 4.8kg",
  "훈장 소왕갈비 4.8kg",
  "훈장 소양념구이 4.8kg",
  "양념LA갈비 4.3kg",
  "보리열무김치",
  "유러피안채소",
  "가리비젓갈",
  "오징어젓갈",
  "우거지감자탕"
] as const;

export type MenuProductName = (typeof menuProductNames)[number];

const aliasRules: Array<{ productName: MenuProductName; keywords: string[] }> = [
  { productName: "보리열무김치", keywords: ["보리열무김치", "보리 열무김치"] },
  { productName: "유러피안채소", keywords: ["유러피안채소", "유러피안 채소"] },
  { productName: "가리비젓갈", keywords: ["가리비젓갈", "가리비 젓갈"] },
  { productName: "오징어젓갈", keywords: ["오징어젓갈", "오징어 젓갈"] },
  { productName: "우거지감자탕", keywords: ["우거지감자탕", "우거지 감자탕"] },
  {
    productName: "양념돼지목살왕구이 4.8kg",
    keywords: ["양념돼지목살왕구이 4.8", "돼지목살왕구이 4.8", "목살왕구이 4.8", "양념 돼지 목살 왕구이"]
  },
  {
    productName: "한돈 국내산양념목살구이 4.8kg",
    keywords: ["한돈 국내산양념목살구이 4.8", "국내산양념목살구이 4.8", "양념목살구이 4.8", "한돈 양념목살"]
  },
  {
    productName: "국내산 칼집구이 4.8kg",
    keywords: ["국내산 칼집구이 4.8", "칼집구이 4.8", "칼집구이"]
  },
  {
    productName: "훈장 소왕갈비 4.8kg",
    keywords: ["훈장 소왕갈비 4.8", "소왕갈비 4.8"]
  },
  {
    productName: "훈장 소양념구이 4.8kg",
    keywords: ["훈장 소양념구이 4.8", "소양념구이 4.8"]
  },
  {
    productName: "양념LA갈비 4.3kg",
    keywords: ["양념la갈비 4.3", "la갈비 4.3"]
  },
  {
    productName: "훈장골&촌장골 떡갈비",
    keywords: ["훈장골촌장골 떡갈비", "훈장골&촌장골 떡갈비", "떡갈비", "갈비패티", "함박스테이크"]
  },
  {
    productName: "훈장 소곱창전골",
    keywords: ["소곱창전골", "곱창전골"]
  },
  {
    productName: "명장 한우 사골곰탕",
    keywords: ["한우 사골곰탕", "사골곰탕"]
  },
  {
    productName: "명장 한우설렁탕",
    keywords: ["한우설렁탕", "설렁탕"]
  },
  {
    productName: "명장 꼬리곰탕",
    keywords: ["꼬리곰탕"]
  },
  {
    productName: "명장 갈비탕",
    keywords: ["명장 갈비탕", "갈비탕"]
  },
  {
    productName: "한우소불고기",
    keywords: ["한우소불고기", "한우 소불고기", "소불고기"]
  },
  {
    productName: "한돈양념구이",
    keywords: ["한돈양념구이", "한돈 양념구이"]
  },
  {
    productName: "양념LA갈비",
    keywords: ["양념la갈비", "la갈비"]
  },
  {
    productName: "소왕갈비",
    keywords: ["소왕갈비"]
  },
  {
    productName: "소양념구이",
    keywords: ["소양념구이"]
  },
  {
    productName: "돼지왕구이",
    keywords: ["돼지왕구이", "돼지 왕구이", "갈비명가 양념 돼지왕구이"]
  }
];

function normalize(value: string) {
  return value
    .toLowerCase()
    .replace(/\[[^\]]+\]/g, " ")
    .replace(/[()[\],x×/&+-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface ProductMapping {
  channelCode: string;
  originalName: string;
  optionName: string;
  productName: MenuProductName;
  updatedAt: string;
}

export function resolveProductName(productName: string, channelCode?: string, optionName?: string | null, mappings: ProductMapping[] = []) {
  const trimmed = productName.trim();
  const custom = mappings.find(row => row.channelCode === channelCode && row.originalName === trimmed && row.optionName === (optionName ?? "").trim());
  if (custom) return { productName: custom.productName, matched: true };
  const normalized = normalize(trimmed);
  const exact = menuProductNames.find((name) => normalize(name) === normalized);
  if (exact) return { productName: exact, matched: true };

  const match = aliasRules.find((rule) => rule.keywords.some((keyword) => normalized.includes(normalize(keyword))));
  return {
    productName: match?.productName ?? trimmed,
    matched: Boolean(match)
  };
}

export function toCanonicalProductName(productName: string) {
  return resolveProductName(productName).productName;
}

export function inferPackCount(productName: string, optionName: string | null, quantity: number) {
  const combined = `${productName} ${optionName ?? ""}`;
  const packMatch = combined.match(/(\d+(?:\.\d+)?)\s*(?:팩|pack|봉|개입)/i);
  const piecesPerOrder = packMatch ? Number(packMatch[1]) : 1;
  const safeQuantity = Number.isFinite(quantity) ? quantity : 0;
  return safeQuantity * (Number.isFinite(piecesPerOrder) && piecesPerOrder > 0 ? piecesPerOrder : 1);
}
