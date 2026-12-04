import { NextResponse } from 'next/server';
import { getAegisOverview } from '@/lib/live-state';
import { getPublicOrigin } from '@/lib/public-origin';

export const dynamic = 'force-dynamic';

const TOOLS = [
  {
    name: 'get_fleet_status',
    description:
      'Returns live cross-chain telemetry across ENSv2 Sepolia, Hedera Testnet Mirror/HCS, and Sepolia Bloxchain BasicAccount.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'resolve_agent_ens',
    description:
      'Resolves ENSIP-25/26/28/31 metadata and Enhanced Access Control (EAC) status for a fleet ENS name.',
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Full ENSv2 name (e.g., oracle.aegisswarm-hq.eth or alpha-gen2.aegisswarm-hq.eth)',
        },
      },
    },
  },
  {
    name: 'query_hedera_ledger',
    description:
      'Queries live Hedera Consensus Service (HCS) ledger & decision audit messages and P&L from Mirror Node.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          enum: ['ledger', 'decision', 'all'],
        },
      },
    },
  },
  {
    name: 'inspect_bloxchain_guardrails',
    description:
      'Reads live Bloxchain GuardController whitelist targets, timelock period, and verified Allowed/Rejected/Review transactions.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
];

export async function GET(req: Request) {
  const origin = getPublicOrigin(req);
  return NextResponse.json({
    protocol: 'MCP',
    transport: 'http-json-rpc-2.0',
    endpoint: `${origin}/api/mcp`,
    serverInfo: { name: 'aegisswarm-mcp', version: '0.1.0' },
    tools: TOOLS,
  });
}

export async function POST(req: Request) {
  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
      { status: 400 },
    );
  }

  const id = body.id ?? null;
  const method = body.method as string;

  if (method === 'initialize') {
    return NextResponse.json({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'aegisswarm-mcp', version: '0.1.0' },
      },
    });
  }

  if (method === 'notifications/initialized') {
    return NextResponse.json({ jsonrpc: '2.0', id, result: {} });
  }

  if (method === 'tools/list') {
    return NextResponse.json({
      jsonrpc: '2.0',
      id,
      result: { tools: TOOLS },
    });
  }

  if (method === 'tools/call') {
    const toolName = body.params?.name as string;
    const args = (body.params?.arguments ?? {}) as Record<string, unknown>;
    const overview = await getAegisOverview();

    let payload: unknown;
    if (toolName === 'get_fleet_status') {
      payload = overview;
    } else if (toolName === 'resolve_agent_ens') {
      const target = String(args.name || overview.ens.rootName).toLowerCase();
      payload =
        overview.ens.nodes.find((n) => n.fqdn.toLowerCase() === target) || {
          error: `ENS node not found: ${target}`,
          availableNodes: overview.ens.nodes.map((n) => n.fqdn),
        };
    } else if (toolName === 'query_hedera_ledger') {
      const which = String(args.topic || 'all');
      payload = {
        ledgerTopicId: overview.hedera.ledgerTopicId,
        decisionTopicId: overview.hedera.decisionTopicId,
        pnl: overview.hedera.pnl,
        ledgerMessages: which === 'decision' ? [] : overview.hedera.ledgerMessages,
        decisionMessages: which === 'ledger' ? [] : overview.hedera.decisionMessages,
      };
    } else if (toolName === 'inspect_bloxchain_guardrails') {
      payload = overview.bloxchain;
    } else {
      return NextResponse.json({
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: `Unknown MCP tool: ${toolName}` },
      });
    }

    return NextResponse.json({
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        isError: false,
      },
    });
  }

  return NextResponse.json(
    { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } },
    { status: 404 },
  );
}
