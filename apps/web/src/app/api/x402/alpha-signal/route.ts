import { handleHederaX402Get } from '@/lib/x402-route';
import { getAegisOverview } from '@/lib/live-state';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handleHederaX402Get(req, {
    routePattern: 'GET /api/x402/alpha-signal',
    endpointPath: '/api/x402/alpha-signal',
    amountTinybar: '500000',
    description:
      'AegisSwarm SaucerSwap V2 liquidity regime & HBAR-SAUCE quant alpha signal (0.005 HBAR via Blocky402)',
    async buildPayload({ settlementTx, payer, sellerAccountId, hcsReceiptTxId }) {
      const [overview, poolRes] = await Promise.all([
        getAegisOverview(),
        fetch('https://api.dexscreener.com/latest/dex/tokens/0.0.731861', {
          cache: 'no-store',
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);

      const pair = poolRes?.pairs?.[0];
      return {
        provider: 'oracle.aegisswarm-hq.eth',
        sellerAccountId,
        payer: payer || 'verified-payer',
        paymentSettlementTx: settlementTx,
        paymentHashscanUrl: `https://hashscan.io/testnet/transaction/${settlementTx}`,
        hcsLedgerReceiptTxId: hcsReceiptTxId,
        generatedAt: new Date().toISOString(),
        signal: {
          pair: pair ? `${pair.baseToken?.symbol}/${pair.quoteToken?.symbol}` : 'SAUCE/WHBAR',
          priceUsd: pair ? Number(pair.priceUsd) : null,
          liquidityUsd: pair?.liquidity?.usd ?? null,
          priceChange24hPct: pair?.priceChange?.h24 ?? null,
          recommendation: 'GUARDED_ACCUMULATE_WITH_BLOXCHAIN_WHITELIST',
          maxRecommendedTradeHbar: 0.25,
          fleetNetProfitHbar: overview.hedera.pnl.netProfitHbar,
        },
      };
    },
  });
}
