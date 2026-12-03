import { NextResponse } from 'next/server';
import { buildA2AAgentCard } from '@/lib/a2a-card';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const origin = new URL(req.url).origin;
  return NextResponse.json(buildA2AAgentCard(origin));
}
