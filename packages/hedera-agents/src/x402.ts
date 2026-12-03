import http from 'node:http';
import { x402Client, x402HTTPClient } from '@x402/core/client';
import {
  HTTPFacilitatorClient,
  x402HTTPResourceServer,
  x402ResourceServer,
  type HTTPAdapter,
  type RoutesConfig,
} from '@x402/core/server';
import { wrapFetchWithPayment } from '@x402/fetch';
import {
  ExactHederaScheme as ExactHederaClientScheme,
  PrivateKey as HieroPrivateKey,
  createClientHederaSigner,
} from '@x402/hedera';
import { ExactHederaScheme as ExactHederaServerScheme } from '@x402/hedera/exact/server';
import { BLOCKY402_FACILITATOR_URL } from './client.js';

export function createHederaX402ResourceServer(routes: RoutesConfig) {
  const facilitator = new HTTPFacilitatorClient({
    url: BLOCKY402_FACILITATOR_URL,
  });
  const resourceServer = new x402ResourceServer(facilitator).register(
    'hedera:testnet',
    new ExactHederaServerScheme(),
  );
  return new x402HTTPResourceServer(resourceServer, routes);
}

export function createNodeHttpAdapter(
  req: http.IncomingMessage,
  urlPath: string,
  body?: unknown,
): HTTPAdapter {
  const host = req.headers.host || '127.0.0.1';
  const fullUrl = `http://${host}${req.url || urlPath}`;
  const urlObj = new URL(fullUrl);
  const queryParams: Record<string, string | string[]> = {};
  urlObj.searchParams.forEach((v, k) => {
    queryParams[k] = v;
  });

  return {
    getHeader(name: string) {
      const val = req.headers[name.toLowerCase()];
      return Array.isArray(val) ? val[0] : val;
    },
    getMethod() {
      return (req.method || 'GET').toUpperCase();
    },
    getPath() {
      return urlObj.pathname;
    },
    getUrl() {
      return fullUrl;
    },
    getAcceptHeader() {
      return (req.headers.accept as string) || 'application/json';
    },
    getUserAgent() {
      return (req.headers['user-agent'] as string) || 'aegisswarm-x402-client';
    },
    getQueryParams() {
      return queryParams;
    },
    getQueryParam(name: string) {
      return queryParams[name];
    },
    getBody() {
      return body;
    },
  };
}

export function createWebRequestAdapter(req: Request, body?: unknown): HTTPAdapter {
  const urlObj = new URL(req.url);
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
      return req.url;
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
      return body;
    },
  };
}

export function createHederaX402Buyer(
  payerAccountId: string,
  rawHexPrivateKey: string,
  maxTinybarPerPayment = '5000000',
) {
  const signer = createClientHederaSigner(
    payerAccountId,
    HieroPrivateKey.fromStringECDSA(rawHexPrivateKey.replace(/^0x/i, '')),
    { network: 'hedera:testnet' },
  );

  const client = new x402Client()
    .register('hedera:testnet', new ExactHederaClientScheme(signer))
    .setSpendControls({
      allowedAssets: [
        {
          network: 'hedera:testnet',
          asset: '0.0.0',
          maxAmountPerPayment: maxTinybarPerPayment,
        },
      ],
    });

  return {
    fetchWithPayment: wrapFetchWithPayment(fetch, client),
    httpClient: new x402HTTPClient(client),
  };
}

export async function runX402BlockyLoopbackSettlement(params: {
  buyerAccountId: string;
  buyerRawHexKey: string;
  sellerAccountId: string;
  amountTinybars: string;
}): Promise<{
  transaction: string;
  payer?: string;
  network: string;
  payload: unknown;
}> {
  const routes: RoutesConfig = {
    'GET /api/upstream-feed': {
      accepts: {
        scheme: 'exact',
        network: 'hedera:testnet',
        payTo: params.sellerAccountId,
        price: {
          asset: '0.0.0',
          amount: params.amountTinybars,
        },
      },
      description: 'Upstream market regime & liquidation risk feed (x402 metered)',
      mimeType: 'application/json',
    },
  };

  const httpServer = createHederaX402ResourceServer(routes);
  await httpServer.initialize();

  const server = http.createServer(async (req, res) => {
    try {
      const adapter = createNodeHttpAdapter(req, req.url || '/');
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
        res.writeHead(result.response.status, result.response.headers);
        res.end(
          typeof result.response.body === 'string'
            ? result.response.body
            : JSON.stringify(result.response.body ?? {}),
        );
        return;
      }

      if (result.type === 'payment-verified') {
        const settle = await httpServer.processSettlement(
          result.paymentPayload,
          result.paymentRequirements,
          result.declaredExtensions,
        );
        if (!settle.success) {
          res.writeHead(settle.response.status, settle.response.headers);
          res.end(JSON.stringify(settle.response.body ?? { error: settle.errorReason }));
          return;
        }
        res.writeHead(200, {
          'content-type': 'application/json',
          ...settle.headers,
        });
        res.end(
          JSON.stringify({
            feed: 'aegisswarm-upstream-oracle',
            regime: 'TREND_VOL_MODERATE',
            riskScore: 0.24,
            timestamp: new Date().toISOString(),
          }),
        );
        return;
      }

      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
    } catch (e: any) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: e?.message || 'Internal error' }));
    }
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('Failed to bind ephemeral x402 server');
  }

  try {
    const { fetchWithPayment, httpClient } = createHederaX402Buyer(
      params.buyerAccountId,
      params.buyerRawHexKey,
      '10000000',
    );
    const url = `http://127.0.0.1:${address.port}/api/upstream-feed`;
    const response = await fetchWithPayment(url, { method: 'GET' });
    const bodyText = await response.text();
    if (!response.ok) {
      throw new Error(`x402 buyer call failed (${response.status}): ${bodyText}`);
    }
    const paymentRespHeader = response.headers.get('PAYMENT-RESPONSE');
    if (!paymentRespHeader) {
      throw new Error('Missing PAYMENT-RESPONSE header from x402 server');
    }
    const settlement = httpClient.getPaymentSettleResponse((name) =>
      response.headers.get(name),
    );
    return {
      transaction: settlement.transaction,
      payer: settlement.payer,
      network: settlement.network,
      payload: JSON.parse(bodyText),
    };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
