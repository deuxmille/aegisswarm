import { AccountId, Hbar, TransferTransaction } from '@hashgraph/sdk';
import {
  loadRepoEnv,
  requireEnv,
  updateDeployments,
} from '@aegisswarm/shared';
import { bootstrapHedera } from './bootstrap.js';
import {
  createOperatorHederaClient,
  hashscanTxUrl,
  normalizeHexKey,
  queryHbarBalance,
} from './client.js';
import {
  evaluateQuantAndGuardianDecision,
  executeSaucerSwapWhbarToSauce,
  fetchLiveMarketAndNews,
} from './defi.js';
import {
  publishDecisionTrace,
  publishLedgerEvent,
  readTopicMessages,
} from './hcs.js';
import { runX402BlockyLoopbackSettlement } from './x402.js';

export async function verifyHederaEndToEnd() {
  loadRepoEnv();
  const hedera = (await bootstrapHedera()) as Record<string, any>;

  const { client, accountId: operatorAccountId } = createOperatorHederaClient();
  try {
    const alphaAccountId = requireEnv('HEDERA_ALPHA_ACCOUNT_ID');
    const alphaRawHex = normalizeHexKey(requireEnv('HEDERA_ALPHA_PRIVATE_KEY'));
    const alphaEvm = hedera.agents.alpha.evmAddress as `0x${string}`;
    const ledgerTopicId = hedera.topics.ledgerTopicId as string;
    const decisionTopicId = hedera.topics.decisionTopicId as string;

    const currentAlphaBal = await queryHbarBalance(client, alphaAccountId);
    if (currentAlphaBal < 2.3) {
      const needed = Number((2.6 - currentAlphaBal).toFixed(2));
      console.log(`0) Topping up alpha (${alphaAccountId}) balance (${currentAlphaBal} HBAR) with +${needed} HBAR...`);
      const topUp = await new TransferTransaction()
        .addHbarTransfer(AccountId.fromString(operatorAccountId), new Hbar(-needed))
        .addHbarTransfer(AccountId.fromString(alphaAccountId), new Hbar(needed))
        .execute(client);
      await topUp.getReceipt(client);
    }

    // 1. Live x402 cost settlement via Blocky402 hosted facilitator (alpha pays upstream feed)
    console.log('1) Running live x402 Blocky402 cost settlement (alpha -> upstream feed)...');
    const x402Cost = await runX402BlockyLoopbackSettlement({
      buyerAccountId: alphaAccountId,
      buyerRawHexKey: alphaRawHex,
      sellerAccountId: operatorAccountId,
      amountTinybars: '1000000', // 0.01 HBAR upstream data fee
    });
    console.log('   Settled x402 transaction:', x402Cost.transaction);

    const ledgerReceipt = await publishLedgerEvent(client, ledgerTopicId, {
      kind: 'cost',
      agent: 'alpha.aegisswarm-hq.eth',
      counterparty: operatorAccountId,
      asset: '0.0.0',
      amountTinybar: '1000000',
      amountHbar: 0.01,
      purpose: 'Upstream market & liquidation feed via Blocky402 x402',
      settlementTx: x402Cost.transaction,
      externalCounterparty: false,
    });
    console.log('   HCS Ledger Seq:', ledgerReceipt.sequenceNumber);

    // 2. Live multi-agent market + news pipeline -> SaucerSwap V2 swap -> HCS Decision Audit
    console.log('2) Fetching live market data & news...');
    const snapshot = await fetchLiveMarketAndNews();
    const alphaBal = await queryHbarBalance(client, alphaAccountId);
    const decision = evaluateQuantAndGuardianDecision(snapshot, alphaBal, 0.25);
    console.log('   Decision:', decision);

    if (!decision.guardianApproved || decision.action !== 'SWAP_HBAR_TO_SAUCE') {
      throw new Error(`Expected approved swap decision, got: ${JSON.stringify(decision)}`);
    }

    console.log('3) Executing SaucerSwap V2 swap on Hedera Testnet...');
    const swap = await executeSaucerSwapWhbarToSauce({
      alphaRawHexKey: alphaRawHex,
      recipientEvmAddress: alphaEvm,
      amountHbar: decision.amountHbar,
      slippageBps: decision.maxSlippageBps,
    });
    console.log('   SaucerSwap Tx:', swap.txHash);

    const decisionReceipt = await publishDecisionTrace(client, decisionTopicId, {
      cycleId: `cycle-${Date.now()}`,
      oracleSignal: {
        hbarUsd: snapshot.hbarUsd,
        btcUsd: snapshot.btcUsd,
        volatility24hPct: snapshot.volatility24hPct,
        headline: snapshot.headline,
      },
      quantDecision: {
        action: decision.action,
        amountHbar: decision.amountHbar,
        maxSlippageBps: decision.maxSlippageBps,
        rationale: decision.rationale,
      },
      guardianCheck: {
        approved: decision.guardianApproved,
        capHbar: decision.guardianCapHbar,
        reason: decision.guardianReason,
      },
      executionTxHash: swap.txHash,
      amountOutRaw: swap.expectedAmountOutRaw,
    });
    console.log('   HCS Decision Audit Seq:', decisionReceipt.sequenceNumber);

    // 3. Wait briefly for Mirror Node indexing and verify both HCS topics are readable
    await new Promise((r) => setTimeout(r, 4000));
    const [ledgerMsgs, decisionMsgs] = await Promise.all([
      readTopicMessages(ledgerTopicId, 5),
      readTopicMessages(decisionTopicId, 5),
    ]);
    console.log('   Mirror Node HCS counts:', {
      ledgerCount: ledgerMsgs.length,
      decisionCount: decisionMsgs.length,
    });

    updateDeployments('hedera', {
      verification: {
        verifiedAt: new Date().toISOString(),
        x402CostTxId: x402Cost.transaction,
        x402CostHashscanUrl: hashscanTxUrl(x402Cost.transaction),
        ledgerHcsSeq: ledgerReceipt.sequenceNumber,
        ledgerHcsTxId: ledgerReceipt.transactionId,
        saucerSwapTxHash: swap.txHash,
        saucerSwapHashscanUrl: swap.hashscanUrl,
        decisionHcsSeq: decisionReceipt.sequenceNumber,
        decisionHcsTxId: decisionReceipt.transactionId,
        mirrorLedgerVisible: ledgerMsgs.length > 0,
        mirrorDecisionVisible: decisionMsgs.length > 0,
      },
    });

    console.log('HEDERA_E2E_VERIFIED=OK');
  } finally {
    client.close();
  }
}

verifyHederaEndToEnd().catch((err) => {
  console.error('verifyHederaEndToEnd failed:', err);
  process.exit(1);
});
