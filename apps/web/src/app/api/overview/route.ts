import { NextResponse } from 'next/server';
import { getAegisOverview } from '@/lib/live-state';

export const dynamic = 'force-dynamic';

export async function GET() {
  const overview = await getAegisOverview();
  return NextResponse.json(overview, {
    headers: { 'cache-control': 'no-store' },
  });
}
