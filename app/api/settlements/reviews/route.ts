import { NextResponse } from 'next/server';
import { listSettlementReviews, handleSettlementReview } from '@/lib/settlements/reviews';
import { SettlementStoreError } from '@/lib/settlements/store';
import { StorageConflictError } from '@/lib/storage/ledger';
import { ManualClaimError } from '@/lib/sales/manual-claims';
import { PriceError } from '@/lib/sales/price-corrections';
export const runtime='nodejs';
export const dynamic='force-dynamic';
function failure(error:unknown){
  const known=error instanceof SettlementStoreError||error instanceof StorageConflictError||error instanceof ManualClaimError||error instanceof PriceError;
  return NextResponse.json({error:error instanceof SyntaxError?'입력 형식을 확인하세요.':known?error.message:'대조 자료를 처리하지 못했습니다. 저장 결과는 새로 조회해 확인하세요.'},{status:error instanceof SyntaxError?400:known?error.status:503});
}
export async function GET(){try{return NextResponse.json(await listSettlementReviews(),{headers:{'Cache-Control':'private, no-store'}});}catch(error){return failure(error);}}
export async function POST(request:Request){try{return NextResponse.json(await handleSettlementReview(await request.json()));}catch(error){return failure(error);}}
