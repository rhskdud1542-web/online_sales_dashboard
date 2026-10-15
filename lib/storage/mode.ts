export function cloudStorageEnabled() {
  if (process.env.VERCEL && process.env.SALES_STORAGE !== "supabase") {
    throw new Error("Vercel에서는 SALES_STORAGE=supabase 설정이 필요합니다. 로컬 파일로 대체 저장하지 않습니다.");
  }
  return process.env.SALES_STORAGE === "supabase";
}

export function authenticationRequired() {
  return Boolean(process.env.VERCEL) || process.env.SALES_STORAGE === "supabase";
}
