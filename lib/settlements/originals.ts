import { createHash } from 'node:crypto';
import { readOriginalUpload, saveOriginalUpload } from '@/lib/sales/original-archive';
import type { SettlementUpload } from './model';
import { SettlementStoreError } from './store';

export async function archiveSettlementOriginals(files: Map<string,Buffer>) {
  for(const [hash,bytes] of files){
    if(createHash('sha256').update(bytes).digest('hex')!==hash)throw new SettlementStoreError('원본 파일 검증에 실패했습니다. 정산은 저장하지 않았습니다.');
    try{await saveOriginalUpload(hash,bytes);}
    catch{throw new SettlementStoreError('원본 파일 보관에 실패했습니다. 정산은 저장하지 않았습니다. 잠시 후 다시 시도하세요.',503);}
  }
}

export async function settlementOriginalResponse(upload:SettlementUpload) {
  if(!upload.originalStored)throw new SettlementStoreError('이 업로드는 원본 파일이 보관되지 않은 기록입니다.',404);
  const bytes=await readOriginalUpload(upload.fileHash);
  if(!bytes)throw new SettlementStoreError('보관된 원본 파일을 찾지 못했습니다.',404);
  if(createHash('sha256').update(bytes).digest('hex')!==upload.fileHash)throw new SettlementStoreError('원본 파일 검증에 실패했습니다. 관리자에게 문의하세요.',503);
  const safeName=upload.fileName.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').slice(0,180)||'settlement-original';
  const name=encodeURIComponent(safeName).replace(/['()*]/g,character=>`%${character.charCodeAt(0).toString(16)}`);
  return new Response(new Uint8Array(bytes),{headers:{
    'Content-Type':'application/octet-stream',
    'Content-Disposition':`attachment; filename*=UTF-8''${name}`,
    'Content-Length':String(bytes.length),
    'Cache-Control':'private, no-store',
    'X-Content-Type-Options':'nosniff'
  }});
}
