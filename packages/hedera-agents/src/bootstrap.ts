import { parseAbi, parseEventLogs, type Address, type Hex } from 'viem';
import {
  readDeployments,
  updateDeployments,
} from '@aegisswarm/shared';
import {
  HEDERA_ERC8004_IDENTITY_REGISTRY,
  createHederaPublicClient,
  createHederaWalletClient,
  createOperatorHederaClient,
  ensureSubAgentAccount,
  hashscanAccountUrl,
  hashscanTxUrl,
  queryHbarBalance,
} from './client.js';
import { createHcsTopic, publishLedgerEvent } from './hcs.js';

const ERC8004_ABI = parseAbi([
  'function register(string agentURI) returns (uint256)',
  'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)',
  'event Registered(uint256 indexed agentId, string agentURI, address indexed owner)',
]);

async function registerAgentOnHederaErc8004(
  rawHexKey: Hex,
  agentUri: string,
): Promise<{ agentId: string; txHash: Hex }> {
  const publicClient = createHederaPublicClient();
  const walletClient = createHederaWalletClient(rawHexKey);

  const hash = await walletClient.writeContract({
    address: HEDERA_ERC8004_IDENTITY_REGISTRY,
    abi: ERC8004_ABI,
    functionName: 'register',
    args: [agentUri],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') {
    throw new Error(`ERC-8004 registration reverted on Hedera: ${hash}`);
  }

  let agentId: string | undefined;
  const parsed = parseEventLogs({
    abi: ERC8004_ABI,
    logs: receipt.logs,
  });
  for (const log of parsed) {
    if (log.eventName === 'Registered') {
      agentId = log.args.agentId.toString();
      break;
    }
    if (log.eventName === 'Transfer') {
      agentId = log.args.tokenId.toString();
    }
  }
  if (!agentId) {
    throw new Error(`No Registered/Transfer event found in tx ${hash}`);
  }
  return { agentId, txHash: hash };
}

export async function bootstrapHedera() {
  const existing = readDeployments().hedera as Record<string, any>;
  const { client, accountId: operatorAccountId, evmAddress: operatorEvm } =
    createOperatorHederaClient();

  try {
    console.log('1) Checking operator balance:', operatorAccountId);
    const opBal = await queryHbarBalance(client, operatorAccountId);
    console.log('   Operator HBAR balance:', opBal);

    console.log('2) Ensuring sub-agent Hedera accounts (oracle, alpha, guardian)...');
    const oracle = await ensureSubAgentAccount(client, 'ORACLE', 1.2);
    const alpha = await ensureSubAgentAccount(client, 'ALPHA', 1.5);
    const guardian = await ensureSubAgentAccount(client, 'GUARDIAN', 1.0);

    console.log('   Accounts ready:', {
      oracle: oracle.accountId,
      alpha: alpha.accountId,
      guardian: guardian.accountId,
    });

    let ledgerTopicId = existing?.topics?.ledgerTopicId as string | undefined;
    let ledgerTopicTx = existing?.topics?.ledgerTopicTx as string | undefined;
    if (!ledgerTopicId) {
      console.log('3) Creating HCS Revenue & Cost Ledger Topic...');
      const res = await createHcsTopic(
        client,
        'AegisSwarm Revenue & Cost Ledger v1',
      );
      ledgerTopicId = res.topicId;
      ledgerTopicTx = res.transactionId;
      await publishLedgerEvent(client, ledgerTopicId, {
        kind: 'bootstrap',
        agent: 'aegisswarm-fleet',
        counterparty: operatorAccountId,
        asset: 'HBAR',
        amountTinybar: '0',
        amountHbar: 0,
        purpose: 'Initialize HCS Revenue & Cost Ledger Topic',
        settlementTx: res.transactionId,
        externalCounterparty: false,
      });
    }

    let decisionTopicId = existing?.topics?.decisionTopicId as string | undefined;
    let decisionTopicTx = existing?.topics?.decisionTopicTx as string | undefined;
    if (!decisionTopicId) {
      console.log('4) Creating HCS Decision Audit Trail Topic...');
      const res = await createHcsTopic(
        client,
        'AegisSwarm DeFi Decision Audit Trail v1',
      );
      decisionTopicId = res.topicId;
      decisionTopicTx = res.transactionId;
    }

    const erc8004 = existing?.erc8004 ?? {};
    if (!erc8004.oracleAgentId) {
      console.log('5) Registering oracle agent on Hedera Testnet ERC-8004...');
      const reg = await registerAgentOnHederaErc8004(
        oracle.rawHex,
        'https://aegisswarm.eth.limo/agents/oracle.json',
      );
      erc8004.oracleAgentId = reg.agentId;
      erc8004.oracleTxHash = reg.txHash;
      erc8004.oracleHashscanUrl = hashscanTxUrl(reg.txHash);
    }

    if (!erc8004.alphaAgentId) {
      console.log('6) Registering alpha agent on Hedera Testnet ERC-8004...');
      const reg = await registerAgentOnHederaErc8004(
        alpha.rawHex,
        'https://aegisswarm.eth.limo/agents/alpha.json',
      );
      erc8004.alphaAgentId = reg.agentId;
      erc8004.alphaTxHash = reg.txHash;
      erc8004.alphaHashscanUrl = hashscanTxUrl(reg.txHash);
    }

    const manifest = updateDeployments('hedera', {
      operator: {
        accountId: operatorAccountId,
        evmAddress: operatorEvm,
        hashscanUrl: hashscanAccountUrl(operatorAccountId),
      },
      agents: {
        oracle: {
          accountId: oracle.accountId,
          evmAddress: oracle.evmAddress,
          hashscanUrl: hashscanAccountUrl(oracle.accountId),
        },
        alpha: {
          accountId: alpha.accountId,
          evmAddress: alpha.evmAddress,
          hashscanUrl: hashscanAccountUrl(alpha.accountId),
        },
        guardian: {
          accountId: guardian.accountId,
          evmAddress: guardian.evmAddress,
          hashscanUrl: hashscanAccountUrl(guardian.accountId),
        },
      },
      topics: {
        ledgerTopicId,
        ledgerTopicTx,
        ledgerHashscanUrl: `https://hashscan.io/testnet/topic/${ledgerTopicId}`,
        decisionTopicId,
        decisionTopicTx,
        decisionHashscanUrl: `https://hashscan.io/testnet/topic/${decisionTopicId}`,
      },
      erc8004: {
        registry: HEDERA_ERC8004_IDENTITY_REGISTRY,
        ...erc8004,
      },
    });

    console.log('Hedera bootstrap complete:', JSON.stringify(manifest.hedera, null, 2));
    return manifest.hedera;
  } finally {
    client.close();
  }
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('bootstrap.ts')) {
  bootstrapHedera().catch((err) => {
    console.error('bootstrapHedera failed:', err);
    process.exit(1);
  });
}
