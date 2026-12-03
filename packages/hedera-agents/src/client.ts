import {
  AccountBalanceQuery,
  AccountCreateTransaction,
  AccountId,
  Client,
  Hbar,
  PrivateKey,
} from '@hashgraph/sdk';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  ensureEnvLocalValue,
  loadRepoEnv,
  requireEnv,
} from '@aegisswarm/shared';

export const HEDERA_TESTNET_RPC =
  process.env.HEDERA_RPC_URL?.trim() || 'https://testnet.hashio.io/api';
export const HEDERA_MIRROR_NODE = 'https://testnet.mirrornode.hedera.com/api/v1';
export const BLOCKY402_FACILITATOR_URL =
  process.env.BLOCKY402_FACILITATOR_URL?.trim() ||
  'https://api.testnet.blocky402.com';

export const HEDERA_ERC8004_IDENTITY_REGISTRY: Address =
  '0x8004A818BFB912233c491871b3d84c89A494BD9e';

export const SAUCERSWAP_V2_ROUTER_ID = '0.0.1414040';
export const SAUCERSWAP_V2_ROUTER_EVM: Address =
  '0x0000000000000000000000000000000000159398';
export const HEDERA_WHBAR_TOKEN_ID = '0.0.15058';
export const HEDERA_WHBAR_EVM: Address =
  '0x0000000000000000000000000000000000003aD2';
export const HEDERA_SAUCE_TOKEN_ID = '0.0.1183558';
export const HEDERA_SAUCE_EVM: Address =
  '0x0000000000000000000000000000000000120f46';

export const hederaTestnetChain = defineChain({
  id: 296,
  name: 'Hedera Testnet',
  nativeCurrency: { name: 'HBAR', symbol: 'HBAR', decimals: 18 },
  rpcUrls: {
    default: { http: [HEDERA_TESTNET_RPC] },
  },
  blockExplorers: {
    default: { name: 'HashScan', url: 'https://hashscan.io/testnet' },
  },
  testnet: true,
});

export function hashscanAccountUrl(accountId: string): string {
  return `https://hashscan.io/testnet/account/${accountId}`;
}

export function hashscanTopicUrl(topicId: string): string {
  return `https://hashscan.io/testnet/topic/${topicId}`;
}

export function hashscanTxUrl(txIdOrHash: string): string {
  return `https://hashscan.io/testnet/transaction/${txIdOrHash}`;
}

export function normalizeHexKey(key: string): Hex {
  const clean = key.trim().replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    throw new Error('Expected 32-byte ECDSA hex private key');
  }
  return `0x${clean}` as Hex;
}

export function getOperatorConfig() {
  loadRepoEnv();
  const accountId = requireEnv('HEDERA_OPERATOR_ACCOUNT_ID');
  const rawHex = normalizeHexKey(requireEnv('HEDERA_OPERATOR_PRIVATE_KEY'));
  const privateKey = PrivateKey.fromStringECDSA(rawHex.slice(2));
  const evmAccount = privateKeyToAccount(rawHex);
  return { accountId, rawHex, privateKey, evmAddress: evmAccount.address };
}

export function createOperatorHederaClient(): {
  client: Client;
  accountId: string;
  privateKey: PrivateKey;
  evmAddress: Address;
  rawHex: Hex;
} {
  const op = getOperatorConfig();
  const client = Client.forTestnet();
  client.setOperator(AccountId.fromString(op.accountId), op.privateKey);
  client.setMaxAttempts(30);
  client.setMaxNodeAttempts(2);
  client.setRequestTimeout(30000);
  return { client, ...op };
}

export function createHederaPublicClient() {
  return createPublicClient({
    chain: hederaTestnetChain,
    transport: http(HEDERA_TESTNET_RPC),
  });
}

export function createHederaWalletClient(rawHexKey: Hex) {
  const account = privateKeyToAccount(rawHexKey);
  return createWalletClient({
    account,
    chain: hederaTestnetChain,
    transport: http(HEDERA_TESTNET_RPC),
  });
}

export type SubAgentRole = 'ORACLE' | 'ALPHA' | 'GUARDIAN';

export interface SubAgentCredentials {
  role: SubAgentRole;
  accountId: string;
  evmAddress: Address;
  rawHex: Hex;
  privateKey: PrivateKey;
}

export async function ensureSubAgentAccount(
  operatorClient: Client,
  role: SubAgentRole,
  initialHbar = 1.5,
): Promise<SubAgentCredentials> {
  loadRepoEnv();
  const keyEnv = `HEDERA_${role}_PRIVATE_KEY`;
  const acctEnv = `HEDERA_${role}_ACCOUNT_ID`;
  const evmEnv = `HEDERA_${role}_EVM_ADDRESS`;

  const rawHex = normalizeHexKey(
    ensureEnvLocalValue(keyEnv, () => {
      const generated = PrivateKey.generateECDSA();
      return `0x${generated.toStringRaw()}`;
    }),
  );
  const privateKey = PrivateKey.fromStringECDSA(rawHex.slice(2));
  const evmAddress = privateKeyToAccount(rawHex).address;
  ensureEnvLocalValue(evmEnv, () => evmAddress);

  const existingAcct = process.env[acctEnv]?.trim();
  if (existingAcct) {
    return { role, accountId: existingAcct, evmAddress, rawHex, privateKey };
  }

  // Check Mirror Node first in case account exists for this EVM address
  const mirrorRes = await fetch(
    `${HEDERA_MIRROR_NODE}/accounts/${evmAddress.toLowerCase()}`,
  );
  if (mirrorRes.ok) {
    const mirrorJson = (await mirrorRes.json()) as { account?: string };
    if (mirrorJson.account) {
      ensureEnvLocalValue(acctEnv, () => mirrorJson.account!);
      return {
        role,
        accountId: mirrorJson.account,
        evmAddress,
        rawHex,
        privateKey,
      };
    }
  }

  const tx = await new AccountCreateTransaction()
    .setECDSAKeyWithAlias(privateKey)
    .setInitialBalance(new Hbar(initialHbar))
    .setMaxAutomaticTokenAssociations(10)
    .setAccountMemo(`AegisSwarm ${role} Agent`)
    .execute(operatorClient);

  const receipt = await tx.getReceipt(operatorClient);
  if (!receipt.accountId) {
    throw new Error(`AccountCreateTransaction did not return accountId for ${role}`);
  }
  const accountId = receipt.accountId.toString();
  ensureEnvLocalValue(acctEnv, () => accountId);
  return { role, accountId, evmAddress, rawHex, privateKey };
}

export async function queryHbarBalance(
  _client: Client,
  accountId: string,
): Promise<number> {
  const res = await fetch(`${HEDERA_MIRROR_NODE}/accounts/${accountId}`);
  if (res.ok) {
    const data = (await res.json()) as { balance?: { balance?: number } };
    return (data.balance?.balance ?? 0) / 1e8;
  }
  const bal = await new AccountBalanceQuery()
    .setAccountId(AccountId.fromString(accountId))
    .execute(_client);
  return bal.hbars.toBigNumber().toNumber();
}
