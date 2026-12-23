import { NextResponse } from 'next/server';
import { readSettlements, saveSettlementFiles, deleteSettlementUpload, SettlementStoreError } from '@/lib/settlements/store';
import { summarizeSettlements } from '@/lib/settlements/model';
import { parseSettlementFile, type SettlementPreview } from '@/lib/settlements/parser';
import { readSettlementOrders } from '@/lib/settlements/orders';
import { linkSettlements } from '@/lib/settlements/linking';
import { StorageConflictError } from '@/lib/storage/ledger';
import { archiveSettlementOriginals, settlementOriginalResponse } from '@/lib/settlements/originals';
import { parsePaymentDate } from '@/lib/sales/parser';
import { readSettlementView } from '@/lib/settlements/view';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
function failure(error: unknown) {
  if(error instanceof SyntaxError)return NextResponse.json({error:'입력 형식이 올바르지 않습니다.'},{status:400});
  const known = error instanceof SettlementStoreError || error instanceof StorageConflictError;
  return NextResponse.json({ error: known ? error.message : '정산 자료를 처리하지 못했습니다. 기존 자료는 유지됩니다.' }, { status: known ? error.status : 500 });
}
function revision(value: unknown) {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < 0) throw new SettlementStoreError('저장 버전을 확인하세요. 새로고침 후 다시 시도하세요.');
  return number;
}
export async function GET(request: Request) {
  try {
    const params=new URL(request.url).searchParams, errorId = params.get('errors');
    if (!params.has('original') && !errorId) return NextResponse.json(await readSettlementView());
    const ledger = await readSettlements();
    if(params.has('original')){
      const upload=ledger.uploads.find(row=>row.id===params.get('original'));
      if(!upload)throw new SettlementStoreError('다운로드할 업로드를 찾지 못했습니다.',404);
      return await settlementOriginalResponse(upload);
    }
    if (errorId) {
      const upload = ledger.uploads.find(row => row.id === errorId); if (!upload) throw new SettlementStoreError('업로드를 찾지 못했습니다.',404);
      const quote = (value: string | number) => `"${String(value).replaceAll('"','""')}"`;
      const csv = '\uFEFF' + [['행','오류 내용'],...upload.errors.map(row => [row.row,row.message])].map(row => row.map(value => quote(value)).join(',')).join('\r\n');
      return new NextResponse(csv,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="settlement-errors.csv"','Cache-Control':'no-store'}});
    }
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  try {
    if (request.headers.get('content-type')?.includes('application/json')) {
      const input = await request.json();
      if (input.action !== 'delete' || typeof input.id !== 'string') throw new SettlementStoreError('삭제할 업로드를 확인하세요.');
      return NextResponse.json(await deleteSettlementUpload(input.id,revision(input.revision)));
    }
    const form = await request.formData(), files = form.getAll('files');
    if (!files.length || files.length > 5 || files.some(file => !(file instanceof File))) throw new SettlementStoreError('정산 파일을 1~5개 선택하세요.');
    if ((files as File[]).some(file => file.size > 10 * 1024 * 1024) || (files as File[]).reduce((sum,file)=>sum+file.size,0)>30*1024*1024) throw new SettlementStoreError('파일당 10MB, 전체 30MB 이내로 선택하세요.');
    const action = form.get('action'); if (action !== 'preview' && action !== 'commit') throw new SettlementStoreError('처리 방식을 확인하세요.');
    const mode = form.get('mode'); if (mode !== 'update' && mode !== 'skip') throw new SettlementStoreError('중복 처리 방식을 확인하세요.');
    const paymentFrom=String(form.get('paymentFrom')??''),paymentTo=String(form.get('paymentTo')??'');
    if((paymentFrom||paymentTo)&&(parsePaymentDate(paymentFrom)!==paymentFrom||parsePaymentDate(paymentTo)!==paymentTo||paymentFrom>paymentTo))throw new SettlementStoreError('파일 결제기간의 시작일과 종료일을 확인하세요.');
    const paymentPeriod=paymentFrom&&paymentTo?{from:paymentFrom,to:paymentTo}:undefined;
    const parsed: SettlementPreview[] = [], failed: {fileName:string;error:string}[] = [], originals=new Map<string,Buffer>();
    for (const file of files as File[]) {
      try { const bytes=Buffer.from(await file.arrayBuffer()),preview=parseSettlementFile(bytes,file.name);parsed.push(preview);originals.set(preview.fileHash,bytes); }
      catch (error) { failed.push({fileName:file.name,error:error instanceof Error?error.message:'파일을 읽지 못했습니다.'}); }
    }
    if (action === 'preview') {
      const ledger = await readSettlements(), rows = parsed.flatMap(file=>file.rows), links = linkSettlements(rows,await readSettlementOrders(rows));
      return NextResponse.json({revision:ledger.revision,failed,previews:parsed.map(file=>({fileName:file.fileName,totalRows:file.totalRows,validRows:file.rows.length,errors:file.errors,duplicateRows:file.duplicateRows,fileDuplicate:ledger.uploads.some(upload=>!upload.deletedAt&&upload.fileHash===file.fileHash),linked:file.rows.filter(row=>links.get(row.key)?.state==='linked').length,summary:summarizeSettlements(file.rows)}))});
    }
    if (!parsed.length) throw new SettlementStoreError('저장할 수 있는 파일이 없습니다. 파일 구조를 확인하세요.');
    const expectedRevision=revision(form.get('revision'));
    if((await readSettlements()).revision!==expectedRevision)throw new StorageConflictError();
    await archiveSettlementOriginals(originals);
    return NextResponse.json({results:await saveSettlementFiles(parsed,mode,expectedRevision,[...originals.keys()],paymentPeriod),failed});
  } catch (error) { return failure(error); }
}
