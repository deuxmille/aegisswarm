import { NextResponse } from 'next/server';
import { buildA2AAgentCard } from '@/lib/a2a-card';
import { getAegisOverview } from '@/lib/live-state';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const origin = new URL(req.url).origin;
  return NextResponse.json(buildA2AAgentCard(origin));
}

export async function POST(req: Request) {
  const origin = new URL(req.url).origin;
  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const overview = await getAegisOverview();
  return NextResponse.json({
    jsonrpc: '2.0',
    id: body.id ?? 'aegis-a2a-1',
    result: {
      agentCard: buildA2AAgentCard(origin),
      status: {
        state: 'completed',
        timestamp: overview.fetchedAt,
      },
      summary: {
        netProfitHbar: overview.hedera.pnl.netProfitHbar,
        externalRevenueCount: overview.hedera.pnl.externalRevenueCount,
        ensActiveNodes: overview.ens.nodes.length,
        bloxchainWhitelistedTargets: overview.bloxchain.whitelistedDepositTargets,
      },
      paidEndpoints: {
        alphaSignal: `${origin}/api/x402/alpha-signal`,
        liquidationShield: `${origin}/api/x402/liquidation-shield`,
      },
    },
  });
}
