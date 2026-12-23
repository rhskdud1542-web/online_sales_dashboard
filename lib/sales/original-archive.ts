import { promises as fs } from "node:fs";
import path from "node:path";
import { cloudStorageEnabled } from "@/lib/storage/mode";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const bucket = "hoonjang-upload-originals";
const localRoot = path.join(process.cwd(), "work", "local-data", "upload-originals");

function objectPath(fileHash: string) {
  if (!/^[a-f0-9]{64}$/i.test(fileHash)) throw new Error("원본 파일 식별자가 올바르지 않습니다.");
  return `${fileHash.toLowerCase()}/source`;
}

async function ensureBucket() {
  const storage = getSupabaseAdmin().storage;
  const found = await storage.getBucket(bucket);
  if (!found.error) {
    if (found.data?.public) throw new Error("원본 보관함은 비공개여야 합니다.");
    return;
  }
  const created = await storage.createBucket(bucket, { public: false, fileSizeLimit: 20 * 1024 * 1024 });
  if (created.error && !/already exists/i.test(created.error.message)) throw created.error;
}

async function storeOriginalUpload(fileHash: string, buffer: Buffer) {
  const key = objectPath(fileHash);
  if (cloudStorageEnabled()) {
    await ensureBucket();
    const { error } = await getSupabaseAdmin().storage.from(bucket).upload(key, buffer, {
      contentType: "application/octet-stream",
      upsert: true
    });
    if (error) throw error;
    return;
  }

  const target = path.join(localRoot, ...key.split("/"));
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, buffer);
}

export async function saveOriginalUpload(fileHash: string, buffer: Buffer) {
  try {
    await storeOriginalUpload(fileHash, buffer);
  } catch (error) {
    const failure = error as { message?: string; code?: string; status?: number | string; statusCode?: number | string } | null;
    const status = Number(failure?.statusCode ?? failure?.status);
    const code = failure?.code ?? "";
    const message = failure?.message ?? "";
    let reason = "보관함 응답을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.";
    if (status === 413 || /maximum allowed size|too large|size limit/i.test(message)) reason = "파일이 보관함의 용량 제한을 초과했습니다.";
    else if (status === 401 || status === 403 || /^(EACCES|EPERM|EROFS)$/.test(code)) reason = "원본 보관함에 쓸 권한이 없습니다.";
    else if (code === "ENOSPC") reason = "보관 공간이 부족합니다.";
    else if (status === 404 || /bucket not found/i.test(message)) reason = "원본 보관함을 찾지 못했습니다.";
    else if (status === 429) reason = "보관 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.";
    else if (/fetch failed|network|timed? out|timeout/i.test(message) || /^(ECONNRESET|ETIMEDOUT|ENOTFOUND)$/.test(code)) reason = "원본 보관함 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.";
    else if (Number.isInteger(status) && status >= 400 && status <= 599) reason = `보관함에서 오류(${status})를 반환했습니다. 잠시 후 다시 시도해 주세요.`;
    console.error("Original upload storage failed", { status: Number.isFinite(status) ? status : undefined, code });
    throw new Error(`원본 보관 실패: ${reason} 이 파일의 매출은 반영되지 않았습니다.`);
  }
}

export async function readOriginalUpload(fileHash: string) {
  const key = objectPath(fileHash);
  if (cloudStorageEnabled()) {
    const { data, error } = await getSupabaseAdmin().storage.from(bucket).download(key);
    if (!error) return Buffer.from(await data.arrayBuffer());
    if (!/not found/i.test(error.message)) throw error;
    if (process.env.VERCEL) return null;
  }

  try {
    return await fs.readFile(path.join(localRoot, ...key.split("/")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

