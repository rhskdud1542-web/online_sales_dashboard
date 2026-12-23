import crypto from "node:crypto";
import officeCrypto from "officecrypto-tool";
import { detectFile } from "@/lib/sales/file-detect";
import { channelLabels } from "@/lib/sales/columns";
import type { ChannelCode } from "@/lib/types";

export async function openUploadFile(file: File, password: string, requestedChannel?: ChannelCode | "auto" | null) {
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) throw new Error("xlsx, xls, csv 파일만 지원합니다.");
  if (file.size > 20 * 1024 * 1024) throw new Error("파일당 최대 20MB까지 업로드할 수 있습니다.");
  const original = Buffer.from(await file.arrayBuffer());
  let buffer: Buffer = original;
  if (!/\.csv$/i.test(file.name) && officeCrypto.isEncrypted(original)) {
    if (!password) throw new Error("암호화된 엑셀입니다. 파일 비밀번호를 입력하세요.");
    try {
      buffer = await officeCrypto.decrypt(original, { password });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "";
      if (reason === "The password is incorrect") {
        throw new Error("엑셀 비밀번호가 일치하지 않습니다. 앞뒤 공백과 입력 언어를 확인하세요.");
      }
      if (reason === "Unsupported encryption algorithms") {
        throw new Error("지원하지 않는 엑셀 암호화 방식입니다. Excel에서 xlsx로 다시 저장한 뒤 업로드하세요.");
      }
      throw new Error("엑셀 암호 해제 중 파일 처리 오류가 발생했습니다. 비밀번호 오류로 확인된 것은 아닙니다. 파일을 다시 다운로드해 주세요.");
    }
  }
  const detected = detectFile(buffer, file.name);
  if (requestedChannel && requestedChannel !== "auto") {
    if (detected.kind !== "orders") throw new Error("선택한 주문 양식과 다른 자료입니다.");
    if (detected.channelCode && detected.channelCode !== requestedChannel) {
      throw new Error(`${channelLabels[detected.channelCode]} 파일입니다. 선택한 플랫폼을 확인하세요.`);
    }
    detected.channelCode = requestedChannel;
  }
  return { original, buffer, detected, fileHash: crypto.createHash("sha256").update(original).digest("hex") };
}
