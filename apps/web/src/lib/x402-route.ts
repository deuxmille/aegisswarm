import {
  HTTPFacilitatorClient,
  x402HTTPResourceServer,
  x402ResourceServer,
  type HTTPAdapter,
  type RoutesConfig,
} from '@x402/core/server';
import { ExactHederaScheme as ExactHederaServerScheme } from '@x402/hedera/exact/server';
import {
  Client,
  PrivateKey,
  TopicId,
  TopicMessageSubmitTransaction,
} from '@hashgraph/sdk';
import { NextResponse } from 'next/server';
import { loadRepoEnv, readDeployments } from '@aegisswarm/shared';
import { getPublicOrigin } from './public-origin';

export const BLOCKY402_FACILITATOR_URL = 'https://api.testnet.blocky402.com';
export const HEDERA_TESTNET_CAIP = 'hedera:testnet';

function toWebRequestAdapter(req: Request): HTTPAdapter {
  const urlObj = new URL(req.url);
  const publicOrigin = getPublicOrigin(req);
  const queryParams: Record<string, string | string[]> = {};
  urlObj.searchParams.forEach((v, k) => {
    queryParams[k] = v;
  });

  return {
    getHeader(name: string) {
      return req.headers.get(name) ?? undefined;
    },
    getMethod() {
      return req.method.toUpperCase();
    },
    getPath() {
      return urlObj.pathname;
    },
    getUrl() {
      return `${publicOrigin}${urlObj.pathname}${urlObj.search}`;
    },
    getAcceptHeader() {
      return req.headers.get('accept') || 'application/json';
    },
    getUserAgent() {
      return req.headers.get('user-agent') || 'aegisswarm-x402-client';
    },
    getQueryParams() {
      return queryParams;
    },
    getQueryParam(name: string) {
      return queryParams[name];
    },
    getBody() {
      return undefined;
    },
  };
}

async function recordExternalX402RevenueToHcs(params: {
  endpointPath: string;
  amountTinybar: string;
  settlementTx: string;
  payer?: string;
  sellerAccountId: string;
}): Promise<string | null> {
  loadRepoEnv();
  const deployments = readDeployments();
  const hedera = (deployments.hedera ?? {}) as Record<string, any>;
  const operatorId =
    process.env.HEDERA_OPERATOR_ACCOUNT_ID?.trim() ||
    (hedera.operator?.accountId as string | undefined);
  const operatorKeyHex = process.env.HEDERA_OPERATOR_PRIVATE_KEY?.trim();
  const ledgerTopicId = hedera.topics?.ledgerTopicId as string | undefined;

  if (!operatorId || !operatorKeyHex || !ledgerTopicId) {
    return null;
  }

  const client = Client.forTestnet();
  client.setOperator(
    operatorId,
    PrivateKey.fromStringECDSA(operatorKeyHex.replace(/^0x/i, '')),
  );
  client.setMaxAttempts(30);
  client.setMaxNodeAttempts(2);
  try {
    const payerAddr = params.payer || 'external-counterparty';
    const isExternal =
      payerAddr !== hedera.operator?.accountId &&
      payerAddr !== hedera.agents?.alpha?.accountId &&
      payerAddr !== hedera.agents?.oracle?.accountId &&
      payerAddr !== hedera.agents?.guardian?.accountId;

    const payload = JSON.stringify({
      schema: 'aegisswarm.ledger.v1',
      kind: 'revenue',
      agent: 'oracle.aegisswarm-hq.eth',
      counterparty: payerAddr,
      asset: 'HBAR',
      amountTinybar: params.amountTinybar,
      amountHbar: Number(params.amountTinybar) / 1e8,
      purpose: `x402 API sale: ${params.endpointPath}`,
      settlementTx: params.settlementTx,
      externalCounterparty: isExternal,
      ts: new Date().toISOString(),
    });
    const tx = await new TopicMessageSubmitTransaction()
      .setTopicId(TopicId.fromString(ledgerTopicId))
      .setMessage(Buffer.from(payload, 'utf8'))
      .execute(client);
    await tx.getReceipt(client);
    return tx.transactionId.toString();
  } catch {
    return null;
  } finally {
    client.close();
  }
}

export interface PaidEndpointSpec {
  routePattern: string;
  endpointPath: string;
  amountTinybar: string;
  description: string;
  buildPayload: (args: {
    settlementTx: string;
    payer?: string;
    sellerAccountId: string;
    hcsReceiptTxId: string | null;
  }) => Promise<Record<string, unknown>>;
}

export async function handleHederaX402Get(
  req: Request,
  spec: PaidEndpointSpec,
): Promise<Response> {
  loadRepoEnv();
  const deployments = readDeployments();
  const hedera = (deployments.hedera ?? {}) as Record<string, any>;
  const sellerAccountId =
    (hedera.agents?.oracle?.accountId as string | undefined) ||
    (hedera.operator?.accountId as string | undefined) ||
    process.env.HEDERA_OPERATOR_ACCOUNT_ID?.trim() ||
    '0.0.11716403';

  const routes: RoutesConfig = {
    [spec.routePattern]: {
      accepts: {
        scheme: 'exact',
        network: HEDERA_TESTNET_CAIP,
        payTo: sellerAccountId,
        price: {
          asset: '0.0.0',
          amount: spec.amountTinybar,
        },
      },
      description: spec.description,
      mimeType: 'application/json',
    },
  };

  const facilitator = new HTTPFacilitatorClient({
    url: BLOCKY402_FACILITATOR_URL,
  });
  const resourceServer = new x402ResourceServer(facilitator).register(
    HEDERA_TESTNET_CAIP,
    new ExactHederaServerScheme(),
  );
  const httpServer = new x402HTTPResourceServer(resourceServer, routes);
  await httpServer.initialize();

  const adapter = toWebRequestAdapter(req);
  const context = {
    adapter,
    path: adapter.getPath(),
    method: adapter.getMethod(),
    paymentHeader:
      adapter.getHeader('PAYMENT-SIGNATURE') ||
      adapter.getHeader('X-PAYMENT'),
  };

  const result = await httpServer.processHTTPRequest(context);
  if (result.type === 'payment-error') {
    const body =
      typeof result.response.body === 'string'
        ? result.response.body
        : JSON.stringify(result.response.body ?? { error: 'Payment Required' });
    return new NextResponse(body, {
      status: result.response.status,
      headers: result.response.headers as HeadersInit,
    });
  }

  if (result.type === 'payment-verified') {
    const settle = await httpServer.processSettlement(
      result.paymentPayload,
      result.paymentRequirements,
      result.declaredExtensions,
    );
    if (!settle.success) {
      return NextResponse.json(
        settle.response.body ?? { error: settle.errorReason || 'Settlement failed' },
        {
          status: settle.response.status,
          headers: settle.response.headers as HeadersInit,
        },
      );
    }

    const txId = settle.transaction || 'settled';
    const hcsReceiptTxId = await recordExternalX402RevenueToHcs({
      endpointPath: spec.endpointPath,
      amountTinybar: spec.amountTinybar,
      settlementTx: txId,
      payer: settle.payer,
      sellerAccountId,
    });

    const data = await spec.buildPayload({
      settlementTx: txId,
      payer: settle.payer,
      sellerAccountId,
      hcsReceiptTxId,
    });

    return NextResponse.json(data, {
      status: 200,
      headers: {
        'content-type': 'application/json',
        ...settle.headers,
      },
    });
  }

  return NextResponse.json({ error: 'Unhandled x402 route' }, { status: 404 });
}
