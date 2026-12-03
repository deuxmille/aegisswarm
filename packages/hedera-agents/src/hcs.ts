import {
  Client,
  PrivateKey,
  TopicCreateTransaction,
  TopicId,
  TopicMessageSubmitTransaction,
} from '@hashgraph/sdk';
import {
  HEDERA_MIRROR_NODE,
  hashscanTopicUrl,
  hashscanTxUrl,
} from './client.js';

export interface HcsReceiptInfo {
  topicId: string;
  sequenceNumber: string;
  transactionId: string;
  hashscanTopicUrl: string;
  hashscanTxUrl: string;
}

export async function createHcsTopic(
  client: Client,
  memo: string,
  submitKey?: PrivateKey,
): Promise<{ topicId: string; transactionId: string; hashscanUrl: string }> {
  const txBuilder = new TopicCreateTransaction().setTopicMemo(memo);
  if (submitKey) {
    // Keep public topic or allow operator submission; omit submitKey for open auditability unless needed
    void submitKey;
  }
  const response = await txBuilder.execute(client);
  const receipt = await response.getReceipt(client);
  if (!receipt.topicId) {
    throw new Error(`Failed to create HCS topic: ${memo}`);
  }
  const topicId = receipt.topicId.toString();
  return {
    topicId,
    transactionId: response.transactionId.toString(),
    hashscanUrl: hashscanTopicUrl(topicId),
  };
}

export async function publishHcsMessage(
  client: Client,
  topicId: string,
  payload: Record<string, unknown>,
): Promise<HcsReceiptInfo> {
  const serialized = JSON.stringify({
    ...payload,
    ts: new Date().toISOString(),
  });
  const bytes = Buffer.from(serialized, 'utf8');
  if (bytes.length > 1000) {
    throw new Error(`HCS single-chunk payload too large (${bytes.length} bytes)`);
  }

  const response = await new TopicMessageSubmitTransaction()
    .setTopicId(TopicId.fromString(topicId))
    .setMessage(bytes)
    .execute(client);
  const receipt = await response.getReceipt(client);

  return {
    topicId,
    sequenceNumber: receipt.topicSequenceNumber?.toString() ?? '0',
    transactionId: response.transactionId.toString(),
    hashscanTopicUrl: hashscanTopicUrl(topicId),
    hashscanTxUrl: hashscanTxUrl(response.transactionId.toString()),
  };
}

export interface LedgerEntry {
  kind: 'revenue' | 'cost' | 'bootstrap';
  agent: string;
  counterparty: string;
  asset: string;
  amountTinybar: string;
  amountHbar: number;
  purpose: string;
  settlementTx: string;
  externalCounterparty: boolean;
}

export async function publishLedgerEvent(
  client: Client,
  topicId: string,
  entry: LedgerEntry,
): Promise<HcsReceiptInfo> {
  return publishHcsMessage(client, topicId, {
    schema: 'aegisswarm.ledger.v1',
    ...entry,
  });
}

export interface DecisionTraceEntry {
  cycleId: string;
  oracleSignal: {
    hbarUsd: number;
    btcUsd: number;
    volatility24hPct: number;
    headline: string;
  };
  quantDecision: {
    action: 'SWAP_HBAR_TO_SAUCE' | 'HOLD';
    amountHbar: number;
    maxSlippageBps: number;
    rationale: string;
  };
  guardianCheck: {
    approved: boolean;
    capHbar: number;
    reason: string;
  };
  executionTxHash: string;
  amountOutRaw: string;
}

export async function publishDecisionTrace(
  client: Client,
  topicId: string,
  trace: DecisionTraceEntry,
): Promise<HcsReceiptInfo> {
  return publishHcsMessage(client, topicId, {
    schema: 'aegisswarm.decision.v1',
    ...trace,
  });
}

export async function readTopicMessages(
  topicId: string,
  limit = 20,
): Promise<
  Array<{
    sequenceNumber: number;
    consensusTimestamp: string;
    message: unknown;
  }>
> {
  const res = await fetch(
    `${HEDERA_MIRROR_NODE}/topics/${topicId}/messages?limit=${limit}&order=desc`,
  );
  if (!res.ok) {
    throw new Error(`Mirror Node topic query failed: ${res.status}`);
  }
  const data = (await res.json()) as {
    messages?: Array<{
      sequence_number: number;
      consensus_timestamp: string;
      message: string;
    }>;
  };
  return (data.messages ?? []).map((m) => {
    const raw = Buffer.from(m.message, 'base64').toString('utf8');
    let parsed: unknown = raw;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // keep raw string
    }
    return {
      sequenceNumber: m.sequence_number,
      consensusTimestamp: m.consensus_timestamp,
      message: parsed,
    };
  });
}
