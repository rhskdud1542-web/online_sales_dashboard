import { NextResponse } from "next/server";
import { readLocalDb, type LocalUpload } from "@/lib/sales/local-store";
import { readOriginalUpload } from "@/lib/sales/original-archive";
import { createZip } from "@/lib/sales/zip";
import { readCloudRows } from "@/lib/storage/cloud-transfer";
import { cloudStorageEnabled } from "@/lib/storage/mode";
import { getSupabaseAdmin } from "@/lib/supabase/server";

function safeName(name: string) {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/g, "").slice(0, 180) || "original-file";
}

function uniqueName(name: string, used: Set<string>) {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";
  let index = 2;
  while (used.has(`${base} (${index})${extension}`)) index += 1;
  const result = `${base} (${index})${extension}`;
  used.add(result);
  return result;
}

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const id = params.get("id");
    const month = params.get("month") ?? "";
    if (id !== null ? !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) : !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return NextResponse.json({ error: "다운로드할 파일 또는 월을 확인해 주세요." }, { status: 400 });
    }

    const records = cloudStorageEnabled()
      ? (await readCloudRows(getSupabaseAdmin(), "hoonjang_uploads", {
          select: "payload",
          equals: id ? [{ column: "id", value: id }] : undefined
        })).map((row) => row.payload as LocalUpload)
      : (await readLocalDb()).uploads;
    const uploads = records
      .filter((upload) => upload.status !== "deleted" && (id ? upload.id === id : (upload.salesDateFrom ?? upload.salesDate ?? "").startsWith(month)))
      .filter((upload) => /^[a-f0-9]{64}$/i.test(upload.fileHash))
      .sort((left, right) => (left.salesDateFrom ?? left.salesDate ?? "").localeCompare(right.salesDateFrom ?? right.salesDate ?? ""));
    if (id) {
      const upload = uploads[0];
      const data = upload && await readOriginalUpload(upload.fileHash);
      if (!data) return NextResponse.json({ error: "이 업로드의 보관된 원본 파일이 없습니다." }, { status: 404 });
      const name = encodeURIComponent(Buffer.from(safeName(upload.fileName)).toString()).replace(/['()*]/g, (character) => "%" + character.charCodeAt(0).toString(16));
      return new Response(new Uint8Array(data), {
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": `attachment; filename*=UTF-8''${name}`,
          "Content-Length": String(data.length),
          "Cache-Control": "private, no-store"
        }
      });
    }
    const used = new Set<string>();
    const entries: Parameters<typeof createZip>[0] = [];
    for (let index = 0; index < uploads.length; index += 4) {
      const batch = uploads.slice(index, index + 4);
      const files = await Promise.all(batch.map((upload) => readOriginalUpload(upload.fileHash)));
      files.forEach((data, offset) => {
        if (data) entries.push({ name: uniqueName(safeName(batch[offset].fileName), used), data });
      });
    }

    if (!entries.length) {
      return NextResponse.json({ error: "이 월에는 보관된 원본 파일이 없습니다. 원본 보관 기능 적용 이후 업로드한 파일부터 받을 수 있습니다." }, { status: 404 });
    }
    const zip = createZip(entries);
    return new Response(new Uint8Array(zip), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="HOONJANG-originals-${month}.zip"`,
        "Content-Length": String(zip.length),
        "Cache-Control": "private, no-store"
      }
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "원본 다운로드 중 오류가 발생했습니다." }, { status: 500 });
  }
}

