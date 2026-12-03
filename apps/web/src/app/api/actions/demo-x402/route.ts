import { x402Client, x402HTTPClient } from '@x402/core/client';
import { wrapFetchWithPayment } from '@x402/fetch';
import {
  ExactHederaScheme as ExactHederaClientScheme,
  PrivateKey as HieroPrivateKey,
  createClientHederaSigner,
} from '@x402/hedera';
import { NextResponse } from 'next/server';
import { loadRepoEnv, readDeployments } from '@aegisswarm/shared';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  loadRepoEnv();
  const dep = readDeployments();
  const hedera = (dep.hedera ?? {}) as Record<string, any>;
  const alphaAccountId = hedera.agents?.alpha?.accountId as string | undefined;
  const alphaKeyHex = process.env.HEDERA_ALPHA_PRIVATE_KEY?.trim();

  if (!alphaAccountId || !alphaKeyHex) {
    return NextResponse.json(
      {
        ok: false,
        readOnly: true,
        message:
          'Local buyer private key is disabled in public read-only deployments. External agents can pay GET /api/x402/alpha-signal directly via Blocky402.',
      },
      { status: 200 },
    );
  }

  try {
    const signer = createClientHederaSigner(
      alphaAccountId,
      HieroPrivateKey.fromStringECDSA(alphaKeyHex.replace(/^0x/i, '')),
      { network: 'hedera:testnet' },
    );
    const client = new x402Client()
      .register('hedera:testnet', new ExactHederaClientScheme(signer))
      .setSpendControls({
        allowedAssets: [
          {
            network: 'hedera:testnet',
            asset: '0.0.0',
            maxAmountPerPayment: '5000000',
          },
        ],
      });

    const fetchWithPayment = wrapFetchWithPayment(fetch, client);
    const httpClient = new x402HTTPClient(client);

    const reqUrl = new URL(req.url);
    const origin =
      reqUrl.hostname === 'localhost' || reqUrl.hostname === '127.0.0.1'
        ? reqUrl.origin
        : `http://127.0.0.1:${process.env.PORT || '3000'}`;

    const res = await fetchWithPayment(`${origin}/api/x402/alpha-signal`, {
      method: 'GET',
      cache: 'no-store',
    });
    const text = await res.text();
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: `x402 call failed (${res.status}): ${text}` },
        { status: 500 },
      );
    }

    const settle = httpClient.getPaymentSettleResponse((name) =>
      res.headers.get(name),
    );

    return NextResponse.json({
      ok: true,
      transaction: settle.transaction,
      payer: settle.payer,
      network: settle.network,
      hashscanUrl: `https://hashscan.io/testnet/transaction/${settle.transaction}`,
      payload: JSON.parse(text),
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'x402 live cycle failed' },
      { status: 500 },
    );
  }
}
