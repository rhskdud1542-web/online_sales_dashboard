import { NextResponse } from "next/server";
import { parsePromotionFile, promotionIdentity, type ImportMapping } from "@/lib/operations/promotion-import";
import { readOperations, mutateOperations, applyOperation, OperationError } from "@/lib/operations/store";
import { operationFailure } from "@/lib/operations/http";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    const form = await request.formData(), file = form.get("file");
    if (!(file instanceof File) || !/\.(xlsx|xls|csv)$/i.test(file.name) || file.size > 4 * 1024 * 1024) throw new OperationError("4MB 이하의 xlsx, xls, csv 파일을 선택하세요.");
    const options = { headerRow: Number(form.get("headerRow") || "1"), sheet: String(form.get("sheet") || ""), mapping: form.get("mapping") ? JSON.parse(String(form.get("mapping"))) as ImportMapping : undefined, channel: String(form.get("channel") || "") };
    const buffer = Buffer.from(await file.arrayBuffer());
    if (form.get("action") !== "commit") return NextResponse.json(parsePromotionFile(buffer, options, (await readOperations()).promotions));
    const action = String(form.get("duplicateAction") || "skip");
    if (!["add", "update", "skip"].includes(action)) throw new OperationError("중복 처리 방법을 선택하세요.");
    const expected = JSON.parse(String(form.get("expected") || "[]")) as Array<{ rowNumber: number; duplicate: { id: string; revision: number } | null }>;
    const actions = JSON.parse(String(form.get("actions") || "{}")) as Record<string, string>;
    const result = await mutateOperations(state => {
      const parsed = parsePromotionFile(buffer, options, state.promotions);
      let added = 0, updated = 0, skipped = 0;
      if (parsed.missing.length) throw new OperationError(`필수 열 누락: ${parsed.missing.join(", ")}`);
      for (const row of parsed.rows) {
        const duplicate = state.promotions.find(promotion => promotionIdentity(promotion) === promotionIdentity(row.values));
        const choice = actions[String(row.rowNumber)] || action;
        if (!["add", "update", "skip"].includes(choice)) throw new OperationError("행별 중복 처리 방법을 확인하세요.");
        if (duplicate && choice === "skip") { skipped++; continue; }
        if (duplicate && choice === "update") {
          const preview = expected.find(value => value.rowNumber === row.rowNumber)?.duplicate;
          if (!preview || preview.id !== duplicate.id || preview.revision !== duplicate.revision) throw new OperationError("미리보기 이후 행사 정보가 변경됐습니다. 다시 미리보기를 실행하세요.", 409);
          applyOperation(state, { entity: "promotion", id: duplicate.id, revision: duplicate.revision, values: row.values }); updated++;
        } else { applyOperation(state, { entity: "promotion", values: row.values }); added++; }
      }
      return { added, updated, skipped, errors: parsed.errors, totalRows: parsed.totalRows };
    });
    return NextResponse.json(result);
  } catch (error) { return operationFailure(error); }
}
