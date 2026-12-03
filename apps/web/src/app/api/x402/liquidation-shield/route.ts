import { handleHederaX402Get } from '@/lib/x402-route';
import { getAegisOverview } from '@/lib/live-state';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handleHederaX402Get(req, {
    routePattern: 'GET /api/x402/liquidation-shield',
    endpointPath: '/api/x402/liquidation-shield',
    amountTinybar: '200000',
    description:
      'AegisSwarm Bloxchain pre-trade whitelist & EAC revocation risk attestation (0.002 HBAR via Blocky402)',
    async buildPayload({ settlementTx, payer, sellerAccountId, hcsReceiptTxId }) {
      const overview = await getAegisOverview();
      return {
        provider: 'guardian.aegisswarm-hq.eth',
        sellerAccountId,
        payer: payer || 'verified-payer',
        paymentSettlementTx: settlementTx,
        paymentHashscanUrl: `https://hashscan.io/testnet/transaction/${settlementTx}`,
        hcsLedgerReceiptTxId: hcsReceiptTxId,
        generatedAt: new Date().toISOString(),
        shieldAttestation: {
          governedAccount: overview.bloxchain.governedAccountAddress,
          whitelistedTargets: overview.bloxchain.whitelistedDepositTargets,
          timeLockPeriodSec: overview.bloxchain.timeLockPeriodSec,
          alphaPruned: overview.ens.alphaEacPrunedHasRoles === false,
          alphaGen2Active: overview.ens.alphaGen2EacActiveHasRoles === true,
          decisionAuditTopicId: overview.hedera.decisionTopicId,
        },
      };
    },
  });
}
