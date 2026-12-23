import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { OperationError } from "./store";
import { StorageConflictError } from "@/lib/storage/ledger";
export function operationFailure(error: unknown) {
  if (error instanceof SyntaxError) return NextResponse.json({ error: "입력 형식이 올바르지 않습니다." }, { status: 400 });
  return NextResponse.json({ error: error instanceof ZodError ? error.issues.map(row => `${row.path.join(".")}: ${row.message}`).join(" / ") : error instanceof OperationError || error instanceof StorageConflictError ? error.message : "처리에 실패했습니다. 다시 시도하세요." },
    { status: error instanceof ZodError ? 400 : error instanceof OperationError || error instanceof StorageConflictError ? error.status : 500 });
}
