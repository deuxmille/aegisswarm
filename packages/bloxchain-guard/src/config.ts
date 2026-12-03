import crypto from 'node:crypto';
import official from '@bloxchain/contracts/official-deployed-addresses.json' with { type: 'json' };
import {
  basicFactorySendGasLimit,
  getOfficialAddress,
  getOfficialBasicMint,
  resolveOfficialNetwork,
  type OfficialAddressesFile,
} from '@bloxchain/sdk';
import {
  createPublicClient,
  createWalletClient,
  fallback,
  http,
  keccak256,
  parseEther,
  toBytes,
  toFunctionSelector,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import {
  ensureEnvLocalValue,
  loadRepoEnv,
  requireEnv,
} from '@aegisswarm/shared';

export const SEPOLIA_RPC_URL =
  process.env.SEPOLIA_RPC_URL?.trim() ||
  'https://ethereum-sepolia-rpc.publicnode.com';

export const SEPOLIA_WETH_ADDRESS: Address =
  '0x7b79995e5f793A07Bc00c21412e50Ecae098E7f9';
export const UNTRUSTED_ATTACK_TARGET: Address =
  '0x000000000000000000000000000000000000dEaD';

export const WETH_DEPOSIT_SIGNATURE = 'deposit()';
export const WETH_DEPOSIT_SELECTOR: Hex = toFunctionSelector(WETH_DEPOSIT_SIGNATURE);
export const WETH_DEPOSIT_OPERATION_NAME = 'TREASURY_WETH_DEPOSIT';
export const WETH_DEPOSIT_OPERATION_TYPE: Hex = keccak256(
  toBytes(WETH_DEPOSIT_OPERATION_NAME),
);

export const ALPHA_ROLE_NAME = 'ALPHA_TRADER_AGENT';
export const ALPHA_ROLE_HASH: Hex = keccak256(toBytes(ALPHA_ROLE_NAME));
export const GUARDIAN_ROLE_NAME = 'RISK_GUARDIAN_AGENT';
export const GUARDIAN_ROLE_HASH: Hex = keccak256(toBytes(GUARDIAN_ROLE_NAME));

export function sepoliaTxUrl(hash: string): string {
  return `https://sepolia.etherscan.io/tx/${hash}`;
}

export function sepoliaAddressUrl(addr: string): string {
  return `https://sepolia.etherscan.io/address/${addr}`;
}

function randomHexKey(): Hex {
  return `0x${crypto.randomBytes(32).toString('hex')}` as Hex;
}

export function getBloxchainSepoliaEnv() {
  loadRepoEnv();
  const customRpc = process.env.SEPOLIA_RPC_URL?.trim();
  const rpcUrl = customRpc || 'https://ethereum-sepolia-rpc.publicnode.com';
  const transport = customRpc
    ? fallback([http(customRpc), http('https://ethereum-sepolia-rpc.publicnode.com'), http('https://1rpc.io/sepolia')], { retryCount: 2 })
    : fallback([http('https://ethereum-sepolia-rpc.publicnode.com'), http('https://1rpc.io/sepolia')], { retryCount: 2 });

  const ownerKey = requireEnv('HEDERA_OPERATOR_PRIVATE_KEY') as Hex;
  const alphaKey = ensureEnvLocalValue('BLOXCHAIN_ALPHA_AGENT_KEY', randomHexKey) as Hex;
  const guardianKey = ensureEnvLocalValue('BLOXCHAIN_GUARDIAN_KEY', randomHexKey) as Hex;

  const ownerAccount = privateKeyToAccount(ownerKey);
  const alphaAccount = privateKeyToAccount(alphaKey);
  const guardianAccount = privateKeyToAccount(guardianKey);

  const publicClient = createPublicClient({
    chain: sepolia,
    transport,
  });

  const makeWallet = (account: ReturnType<typeof privateKeyToAccount>) =>
    createWalletClient({
      account,
      chain: sepolia,
      transport,
    });

  const officialFile = official as unknown as OfficialAddressesFile;
  const resolvedNetwork = resolveOfficialNetwork(officialFile, sepolia.id);
  const { factory: basicFactoryAddress, implementation: basicAccountImpl } =
    getOfficialBasicMint(resolvedNetwork);
  const runtimeRBACDefinitions = getOfficialAddress(
    resolvedNetwork,
    'RuntimeRBACDefinitions',
  );
  const guardControllerDefinitions = getOfficialAddress(
    resolvedNetwork,
    'GuardControllerDefinitions',
  );
  const factorySendGasLimit = basicFactorySendGasLimit(resolvedNetwork);

  return {
    rpcUrl,
    chain: sepolia,
    publicClient,
    ownerAccount,
    alphaAccount,
    guardianAccount,
    ownerKey,
    alphaKey,
    guardianKey,
    ownerWallet: makeWallet(ownerAccount),
    alphaWallet: makeWallet(alphaAccount),
    guardianWallet: makeWallet(guardianAccount),
    basicFactoryAddress,
    basicAccountImpl,
    runtimeRBACDefinitions,
    guardControllerDefinitions,
    factorySendGasLimit,
  };
}

export async function ensureSignerSepoliaGas() {
  const ctx = getBloxchainSepoliaEnv();
  const topUpAmount = parseEther('0.005');

  for (const [label, target, minThreshold] of [
    ['alpha', ctx.alphaAccount.address, parseEther('0.003')],
    ['guardian', ctx.guardianAccount.address, parseEther('0.006')],
  ] as const) {
    const bal = await ctx.publicClient.getBalance({ address: target });
    if (bal < minThreshold) {
      console.log(`Funding ${label} (${target}) with 0.005 Sepolia ETH...`);
      const hash = await ctx.ownerWallet.sendTransaction({
        to: target,
        value: topUpAmount,
      });
      await ctx.publicClient.waitForTransactionReceipt({ hash });
    }
  }
  return ctx;
}
