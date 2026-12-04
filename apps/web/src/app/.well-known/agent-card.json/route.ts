import { NextResponse } from 'next/server';
import { buildA2AAgentCard } from '@/lib/a2a-card';
import { getPublicOrigin } from '@/lib/public-origin';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const origin = getPublicOrigin(req);
  return NextResponse.json(buildA2AAgentCard(origin));
}
