import crypto from 'node:crypto';
import {
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  encodeFunctionData,
  fallback,
  http,
  namehash,
  parseAbi,
  parseEventLogs,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { packetToBytes } from 'viem/ens';
import {
  ensureEnvLocalValue,
  loadRepoEnv,
  readDeployments,
  requireEnv,
  updateDeployments,
} from '@aegisswarm/shared';
import { runEnsCli, type EnsCliCalldata } from './cli.js';
import { assertErc7930TestVectors, concatErc7930Entries, encodeErc7930Evm } from './erc7930.js';
import {
  encodeAccountsChains,
  encodeChainAccounts,
  signEnsip28Consent,
} from './ensip28.js';

export const ROOT_ENS_NAME = 'aegisswarm-hq.eth';
export const ROOT_LABEL = 'aegisswarm-hq';
export const ETH_REGISTRY_ADDRESS: Address = '0xD4eBcbBdF463C9c45784603Db0dDD499BC44A8B4';
export const ETH_REGISTRAR_ADDRESS: Address = '0xf633e7FC17e2bbE0D0965D18ec1821dcB754a3d3';
export const ENS_PAYMENT_USDC: Address = '0x240b0316Df57887DBBE58b586508b19e633a14aa';
export const SEPOLIA_ERC8004_IDENTITY: Address = '0x8004A818BFB912233c491871b3d84c89A494BD9e';
export const SEPOLIA_ERC8004_REPUTATION: Address = '0x8004B663056A597Dffe9eCcC1965A193B7388713';
export const VERIFIABLE_FACTORY_ADDRESS: Address = '0xDa70306C98E97eCe36F997a21368e53298572991';

export const HEDERA_CHAIN_ID = 296n;
export const SEPOLIA_CHAIN_ID = 11155111n;

// Verified from RegistryRolesLib on Sepolia ETHRegistry/UserRegistry
export const ROLE_UNREGISTER = 1n << 12n;
export const ROLE_RENEW = 1n << 16n;
export const ROLE_SET_SUBREGISTRY = 1n << 20n;
export const ROLE_SET_RESOLVER = 1n << 24n;
export const AGENT_EAC_OPERATIONAL_ROLES = ROLE_SET_RESOLVER | ROLE_RENEW;

export const REGISTRY_ABI = parseAbi([
  'function findTokenId(string label) view returns (uint256)',
  'function findOwner(string label) view returns (address)',
  'function getOwner(uint256 anyId) view returns (address)',
  'function getResource(uint256 anyId) view returns (uint256)',
  'function getResolver(string label) view returns (address)',
  'function getSubregistry(string label) view returns (address)',
  'function grantRoles(uint256 anyId, uint256 roleBitmap, address account) returns (bool)',
  'function revokeRoles(uint256 anyId, uint256 roleBitmap, address account) returns (bool)',
  'function hasRoles(uint256 anyId, uint256 roleBitmap, address account) view returns (bool)',
  'function roles(uint256 anyId, address account) view returns (uint256)',
  'event EACRolesChanged(uint256 indexed resource, address indexed account, uint256 oldRoleBitmap, uint256 newRoleBitmap)',
]);

export const PAYMENT_USDC_ABI = parseAbi([
  'function balanceOf(address account) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function mint(address to, uint256 amount)',
  'function approve(address spender, uint256 amount) returns (bool)',
]);

export const RESOLVER_ABI = parseAbi([
  'function setAddress(bytes name, uint256 coinType, bytes addressBytes)',
  'function setText(bytes name, string key, string value)',
  'function setData(bytes name, string key, bytes value)',
  'function multicall(bytes[] calls) returns (bytes[])',
  'function resolve(bytes name, bytes data) view returns (bytes)',
]);

export const ERC8004_IDENTITY_ABI = parseAbi([
  'function register(string agentURI) returns (uint256 agentId)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function tokenURI(uint256 tokenId) view returns (string)',
  'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)',
  'event Registered(uint256 indexed agentId, string agentURI, address indexed owner)',
]);

export const VERIFIABLE_FACTORY_EVENTS_ABI = parseAbi([
  'event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)',
]);

export function sepoliaTxUrl(hash: string): string {
  return `https://sepolia.etherscan.io/tx/${hash}`;
}

export function sepoliaAddressUrl(addr: string): string {
  return `https://sepolia.etherscan.io/address/${addr}`;
}

export function dnsEncodeHex(name: string): Hex {
  return toHex(packetToBytes(name));
}

export function getEnsSepoliaEnv() {
  loadRepoEnv();
  const customRpc = process.env.SEPOLIA_RPC_URL?.trim();
  const rpcUrl = customRpc || 'https://ethereum-sepolia-rpc.publicnode.com';
  const transport = customRpc
    ? fallback(
        [
          http(customRpc),
          http('https://ethereum-sepolia-rpc.publicnode.com'),
          http('https://1rpc.io/sepolia'),
        ],
        { retryCount: 2 },
      )
    : fallback(
        [
          http('https://ethereum-sepolia-rpc.publicnode.com'),
          http('https://1rpc.io/sepolia'),
        ],
        { retryCount: 2 },
      );

  const ownerKey = requireEnv('HEDERA_OPERATOR_PRIVATE_KEY') as Hex;
  const oracleHederaKey = requireEnv('HEDERA_ORACLE_PRIVATE_KEY') as Hex;
  const alphaHederaKey = requireEnv('HEDERA_ALPHA_PRIVATE_KEY') as Hex;
  const guardianHederaKey = requireEnv('HEDERA_GUARDIAN_PRIVATE_KEY') as Hex;
  const alphaSepoliaKey = requireEnv('BLOXCHAIN_ALPHA_AGENT_KEY') as Hex;
  const guardianSepoliaKey = requireEnv('BLOXCHAIN_GUARDIAN_KEY') as Hex;
  const alphaGen2Key = ensureEnvLocalValue(
    'ENS_ALPHA_GEN2_KEY',
    () => `0x${crypto.randomBytes(32).toString('hex')}`,
  ) as Hex;

  const ownerAccount = privateKeyToAccount(ownerKey);
  const publicClient = createPublicClient({ chain: sepolia, transport });
  const ownerWallet = createWalletClient({
    account: ownerAccount,
    chain: sepolia,
    transport,
  });

  const publicAppUrl = (
    process.env.AEGIS_PUBLIC_URL?.trim() || 'https://aegisswarm-29729555494.us-central1.run.app'
  ).replace(/\/$/, '');

  return {
    rpcUrl,
    chain: sepolia,
    publicClient,
    ownerAccount,
    ownerWallet,
    ownerKey,
    oracleHederaKey,
    alphaHederaKey,
    guardianHederaKey,
    alphaSepoliaKey,
    guardianSepoliaKey,
    alphaGen2Key,
    publicAppUrl,
  };
}

export async function deployAndConfigureEnsFleet() {
  assertErc7930TestVectors();
  const env = getEnsSepoliaEnv();
  const { publicClient, ownerAccount, ownerWallet, rpcUrl, publicAppUrl } = env;

  const deployments = readDeployments();
  const hedera = (deployments.hedera ?? {}) as Record<string, any>;
  const bloxchain = (deployments.bloxchain ?? {}) as Record<string, any>;
  const existing = (deployments.ens ?? {}) as Record<string, any>;

  const governedTreasury = (bloxchain.governedAccountAddress ??
    ownerAccount.address) as Address;
  const alphaSepoliaAddr = privateKeyToAccount(env.alphaSepoliaKey).address;
  const guardianSepoliaAddr = privateKeyToAccount(env.guardianSepoliaKey).address;
  const oracleHederaAddr = privateKeyToAccount(env.oracleHederaKey).address;
  const alphaHederaAddr = privateKeyToAccount(env.alphaHederaKey).address;
  const guardianHederaAddr = privateKeyToAccount(env.guardianHederaKey).address;
  const alphaGen2Addr = privateKeyToAccount(env.alphaGen2Key).address;

  const hederaAgents = hedera.agents ?? {};
  const hederaErc8004 = hedera.erc8004 ?? {};

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const waitSync = async <T>(label: string, fn: () => Promise<T>, tries = 10): Promise<T> => {
    let lastErr: unknown;
    for (let i = 0; i < tries; i++) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;
        await sleep(1500);
      }
    }
    throw new Error(`${label} failed after ${tries} RPC sync attempts: ${String(lastErr)}`);
  };

  const SEPOLIA_FEES = {
    maxFeePerGas: 100_000_000n,
    maxPriorityFeePerGas: 50_000_000n,
  } as const;

  const sendRaw = async (to: Address, data: Hex, value = 0n, gas?: bigint) => {
    const hash = await ownerWallet.sendTransaction({
      to,
      data,
      value,
      ...SEPOLIA_FEES,
      ...(gas ? { gas } : {}),
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') {
      throw new Error(`Sepolia tx ${hash} reverted (to=${to})`);
    }
    return { hash, receipt };
  };

  // 1) Deploy OwnedResolver (PermissionedResolver proxy) if not yet deployed
  let resolverAddress = existing.resolverAddress as Address | undefined;
  let resolverDeployTxHash = existing.resolverDeployTxHash as string | undefined;

  const resolverCli = await runEnsCli<
    EnsCliCalldata & { resolver: Address; alreadyDeployed?: boolean }
  >(['resolver', 'deploy', ownerAccount.address], rpcUrl);
  resolverAddress = resolverCli.resolver;

  const resolverCode = await publicClient.getCode({ address: resolverAddress });
  if (!resolverCode || resolverCode === '0x') {
    console.log('1) Deploying ENSv2 OwnedResolver proxy at:', resolverAddress);
    const { hash } = await sendRaw(
      resolverCli.to,
      resolverCli.data,
      BigInt(resolverCli.value ?? '0'),
    );
    resolverDeployTxHash = hash;
    console.log('   OwnedResolver deployed:', resolverAddress, 'tx:', hash);
  } else {
    console.log('1) OwnedResolver already live at:', resolverAddress);
  }

  updateDeployments('ens', {
    rootName: ROOT_ENS_NAME,
    chainId: sepolia.id,
    ethRegistry: ETH_REGISTRY_ADDRESS,
    ethRegistrar: ETH_REGISTRAR_ADDRESS,
    paymentToken: ENS_PAYMENT_USDC,
    erc8004IdentityRegistry: SEPOLIA_ERC8004_IDENTITY,
    erc8004ReputationRegistry: SEPOLIA_ERC8004_REPUTATION,
    resolverAddress,
    resolverDeployTxHash,
  });

  // 2) Mint & approve Sepolia ENSv2 dummy USDC if name is not yet registered
  const currentRootOwner = await publicClient.readContract({
    address: ETH_REGISTRY_ADDRESS,
    abi: REGISTRY_ABI,
    functionName: 'findOwner',
    args: [ROOT_LABEL],
  });

  let commitTxHash = existing.registration?.commitTxHash as string | undefined;
  let revealTxHash = existing.registration?.revealTxHash as string | undefined;
  let regSecret = existing.registration?.secret as Hex | undefined;
  let commitTimestampMs = existing.registration?.commitTimestampMs as number | undefined;

  if (currentRootOwner.toLowerCase() !== ownerAccount.address.toLowerCase()) {
    const usdcBal = await publicClient.readContract({
      address: ENS_PAYMENT_USDC,
      abi: PAYMENT_USDC_ABI,
      functionName: 'balanceOf',
      args: [ownerAccount.address],
    });
    if (usdcBal < 10_000_000n) {
      console.log('2a) Minting 20 ENSv2 test USDC on Sepolia...');
      const mintHash = await ownerWallet.writeContract({
        address: ENS_PAYMENT_USDC,
        abi: PAYMENT_USDC_ABI,
        functionName: 'mint',
        args: [ownerAccount.address, 20_000_000n],
        ...SEPOLIA_FEES,
      });
      await publicClient.waitForTransactionReceipt({ hash: mintHash });
    }

    const allowance = await publicClient.readContract({
      address: ENS_PAYMENT_USDC,
      abi: PAYMENT_USDC_ABI,
      functionName: 'allowance',
      args: [ownerAccount.address, ETH_REGISTRAR_ADDRESS],
    });
    if (allowance < 10_000_000n) {
      console.log('2b) Approving ETHRegistrar to spend ENSv2 test USDC...');
      const approveHash = await ownerWallet.writeContract({
        address: ENS_PAYMENT_USDC,
        abi: PAYMENT_USDC_ABI,
        functionName: 'approve',
        args: [ETH_REGISTRAR_ADDRESS, 20_000_000n],
        ...SEPOLIA_FEES,
      });
      await publicClient.waitForTransactionReceipt({ hash: approveHash });
    }

    if (!commitTxHash || !regSecret) {
      console.log(`2c) Generating ENSv2 commitment for ${ROOT_ENS_NAME}...`);
      const commitCmd = await runEnsCli<EnsCliCalldata & { secret: Hex }>(
        [
          'register',
          'commit',
          ROOT_ENS_NAME,
          '--owner',
          ownerAccount.address,
          '--resolver',
          resolverAddress,
          '--payment-token',
          ENS_PAYMENT_USDC,
        ],
        rpcUrl,
      );
      regSecret = commitCmd.secret;
      updateDeployments('ens', {
        registration: {
          ...(existing.registration || {}),
          secret: regSecret,
          resolver: resolverAddress,
          paymentToken: ENS_PAYMENT_USDC,
        },
      });
      const { hash } = await sendRaw(
        commitCmd.to,
        commitCmd.data,
        BigInt(commitCmd.value ?? '0'),
      );
      commitTxHash = hash;
      commitTimestampMs = Date.now();
      updateDeployments('ens', {
        registration: {
          secret: regSecret,
          commitTxHash,
          commitTimestampMs,
          resolver: resolverAddress,
          paymentToken: ENS_PAYMENT_USDC,
        },
      });
      console.log('   Commit mined:', commitTxHash);
    }

    const elapsedMs = Date.now() - (commitTimestampMs ?? 0);
    if (elapsedMs < 65_000) {
      const waitMs = 65_000 - elapsedMs;
      console.log(`   Waiting ${Math.ceil(waitMs / 1000)}s for 60s commitment maturity...`);
      await new Promise((r) => setTimeout(r, waitMs));
    }

    console.log(`2d) Revealing ENSv2 registration for ${ROOT_ENS_NAME}...`);
    const revealCmd = await runEnsCli<EnsCliCalldata>(
      [
        'register',
        'reveal',
        ROOT_ENS_NAME,
        '--owner',
        ownerAccount.address,
        '--secret',
        regSecret,
        '--resolver',
        resolverAddress,
        '--payment-token',
        ENS_PAYMENT_USDC,
      ],
      rpcUrl,
    );
    const { hash: rHash } = await sendRaw(revealCmd.to, revealCmd.data, 0n);
    revealTxHash = rHash;
    console.log(`   ${ROOT_ENS_NAME} registered live on Sepolia! Tx:`, revealTxHash);
    await waitSync('root ownership sync', async () => {
      const ownerAfter = await publicClient.readContract({
        address: ETH_REGISTRY_ADDRESS,
        abi: REGISTRY_ABI,
        functionName: 'findOwner',
        args: [ROOT_LABEL],
      });
      if (ownerAfter.toLowerCase() !== ownerAccount.address.toLowerCase()) {
        throw new Error(`owner mismatch: ${ownerAfter}`);
      }
    });
    updateDeployments('ens', {
      registration: {
        secret: regSecret,
        commitTxHash,
        commitTimestampMs,
        revealTxHash,
        revealTxUrl: sepoliaTxUrl(revealTxHash),
        resolver: resolverAddress,
        paymentToken: ENS_PAYMENT_USDC,
      },
    });
  } else {
    console.log(`2) ${ROOT_ENS_NAME} already owned by ${currentRootOwner}`);
  }

  // 3) Deploy UserRegistry subregistry & bind on ETHRegistry if not yet bound
  let subregistryAddress = (await publicClient.readContract({
    address: ETH_REGISTRY_ADDRESS,
    abi: REGISTRY_ABI,
    functionName: 'getSubregistry',
    args: [ROOT_LABEL],
  })) as Address;
  let subregistryDeployTxHash = existing.subregistryDeployTxHash as string | undefined;
  let subregistrySetTxHash = existing.subregistrySetTxHash as string | undefined;

  if (subregistryAddress === zeroAddress) {
    let deployedProxy = existing.subregistryAddress as Address | undefined;
    if (!deployedProxy) {
      console.log(`3a) Deploying ENSv2 UserRegistry for ${ROOT_ENS_NAME}...`);
      const subregCmd = await runEnsCli<EnsCliCalldata>(
        ['subregistry', 'deploy', ROOT_ENS_NAME, '--deployer', ownerAccount.address],
        rpcUrl,
      );
      const { hash, receipt } = await sendRaw(
        subregCmd.to,
        subregCmd.data,
        BigInt(subregCmd.value ?? '0'),
      );
      subregistryDeployTxHash = hash;
      const logs = parseEventLogs({
        abi: VERIFIABLE_FACTORY_EVENTS_ABI,
        logs: receipt.logs,
        eventName: 'ProxyDeployed',
      });
      if (logs.length === 0) {
        throw new Error(`ProxyDeployed event missing in subregistry deploy tx ${hash}`);
      }
      deployedProxy = logs[0].args.proxyAddress;
      console.log('   UserRegistry deployed at:', deployedProxy, 'tx:', hash);
    }

    console.log(`3b) Binding UserRegistry ${deployedProxy} to ${ROOT_ENS_NAME}...`);
    const setSubregCmd = await runEnsCli<EnsCliCalldata>(
      ['subregistry', 'set', ROOT_ENS_NAME, '--registry', deployedProxy],
      rpcUrl,
    );
    const { hash: setHash } = await sendRaw(
      setSubregCmd.to,
      setSubregCmd.data,
      BigInt(setSubregCmd.value ?? '0'),
    );
    subregistrySetTxHash = setHash;
    subregistryAddress = deployedProxy;
    await waitSync('subregistry bind sync', async () => {
      const bound = await publicClient.readContract({
        address: ETH_REGISTRY_ADDRESS,
        abi: REGISTRY_ABI,
        functionName: 'getSubregistry',
        args: [ROOT_LABEL],
      });
      if (bound.toLowerCase() !== deployedProxy!.toLowerCase()) {
        throw new Error(`subregistry not yet bound across replicas: ${bound}`);
      }
    });
    console.log('   Subregistry bound! Tx:', setHash);
  } else {
    console.log('3) UserRegistry already bound:', subregistryAddress);
  }

  updateDeployments('ens', {
    subregistryAddress,
    subregistryUrl: sepoliaAddressUrl(subregistryAddress),
    subregistryDeployTxHash,
    subregistrySetTxHash,
  });

  // 4) Create subnames: oracle, alpha, guardian, alpha-gen2
  const subLabels = ['oracle', 'alpha', 'guardian', 'alpha-gen2'] as const;
  const subnameTxHashes: Record<string, string> = {
    ...(existing.subnames?.txHashes ?? {}),
  };

  for (const label of subLabels) {
    const fqdn = `${label}.${ROOT_ENS_NAME}`;
    const existingOwner = await publicClient.readContract({
      address: subregistryAddress,
      abi: REGISTRY_ABI,
      functionName: 'findOwner',
      args: [label],
    });
    if (existingOwner === zeroAddress) {
      console.log(`4) Creating subname ${fqdn}...`);
      const cmd = await runEnsCli<EnsCliCalldata>(
        [
          'subname',
          'create',
          fqdn,
          '--owner',
          ownerAccount.address,
          '--resolver',
          resolverAddress,
        ],
        rpcUrl,
      );
      const { hash } = await sendRaw(cmd.to, cmd.data, BigInt(cmd.value ?? '0'));
      subnameTxHashes[label] = hash;
      await waitSync(`subname ${fqdn} owner sync`, async () => {
        const ow = await publicClient.readContract({
          address: subregistryAddress,
          abi: REGISTRY_ABI,
          functionName: 'findOwner',
          args: [label],
        });
        if (ow === zeroAddress) {
          throw new Error(`subname ${fqdn} owner not synced yet`);
        }
      });
      console.log(`   Created ${fqdn} tx:`, hash);
    } else {
      console.log(`4) Subname ${fqdn} already exists (owner: ${existingOwner})`);
    }
  }

  // 5) Register Sepolia ERC-8004 identities for oracle, alpha, guardian, alpha-gen2
  const sepoliaErc8004: Record<string, { agentId: string; txHash: string; uri: string }> = {
    ...(existing.sepoliaErc8004 ?? {}),
  };

  for (const label of subLabels) {
    const fqdn = `${label}.${ROOT_ENS_NAME}`;
    const agentUri = `${publicAppUrl}/api/a2a?agent=${label}`;
    if (!sepoliaErc8004[label]?.agentId) {
      console.log(`5) Registering Sepolia ERC-8004 identity for ${fqdn}...`);
      const data = encodeFunctionData({
        abi: ERC8004_IDENTITY_ABI,
        functionName: 'register',
        args: [agentUri],
      });
      const { hash, receipt } = await sendRaw(SEPOLIA_ERC8004_IDENTITY, data, 0n);
      let agentId: string | undefined;
      for (const log of receipt.logs) {
        if (log.address.toLowerCase() !== SEPOLIA_ERC8004_IDENTITY.toLowerCase()) continue;
        try {
          const parsed = decodeEventLog({ abi: ERC8004_IDENTITY_ABI, ...log });
          if (parsed.eventName === 'Registered') {
            agentId = (parsed.args as { agentId: bigint }).agentId.toString();
            break;
          }
          if (parsed.eventName === 'Transfer') {
            agentId = (parsed.args as { tokenId: bigint }).tokenId.toString();
          }
        } catch {
          // ignore non-matching logs
        }
      }
      if (!agentId) {
        throw new Error(`Could not extract Sepolia ERC-8004 agentId for ${label} (tx ${hash})`);
      }
      sepoliaErc8004[label] = { agentId, txHash: hash, uri: agentUri };
      console.log(`   ERC-8004 Sepolia agentId[${label}] = ${agentId} tx: ${hash}`);
    }
  }

  updateDeployments('ens', {
    sepoliaErc8004,
    subnames: {
      ...(existing.subnames ?? {}),
      labels: [...subLabels],
      txHashes: subnameTxHashes,
    },
  });

  // 6) Prepare ERC-7930, ENSIP-25/26/28/31 records & batch via OwnedResolver.multicall
  const sepoliaReg7930 = encodeErc7930Evm(SEPOLIA_CHAIN_ID, SEPOLIA_ERC8004_IDENTITY);
  const hederaReg7930 = encodeErc7930Evm(
    HEDERA_CHAIN_ID,
    (hederaErc8004.registry as Address) ?? SEPOLIA_ERC8004_IDENTITY,
  );
  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 365 * 24 * 3600);

  const paymentPrefBlob = concatErc7930Entries([
    encodeErc7930Evm(HEDERA_CHAIN_ID, null), // Native HBAR on Hedera Testnet (296)
    encodeErc7930Evm(SEPOLIA_CHAIN_ID, ENS_PAYMENT_USDC), // Test USDC on Sepolia (11155111)
    encodeErc7930Evm(SEPOLIA_CHAIN_ID, null), // Native ETH on Sepolia (11155111)
  ]);

  interface FleetNodeConfig {
    fqdn: string;
    primaryAddr: Address;
    role: string;
    description: string;
    agentContext: string;
    hederaAccountId?: string;
    bloxchainRef: string;
    erc8004SepoliaId?: string;
    erc8004HederaId?: string;
    sepoliaSigners: Array<{ key: Hex; addr: Address }>;
    hederaSigners: Array<{ key: Hex; addr: Address }>;
    extraTexts?: Record<string, string>;
  }

  const fleetNodes: FleetNodeConfig[] = [
    {
      fqdn: ROOT_ENS_NAME,
      primaryAddr: governedTreasury,
      role: 'SWARM_TREASURY_HQ',
      description:
        'AegisSwarm HQ — Bloxchain-governed autonomous cross-chain DeFi & risk intelligence swarm.',
      agentContext:
        'Autonomous multi-agent market making & hedging fleet governed by Bloxchain RBAC on Sepolia and settled via x402/HCS on Hedera Testnet.',
      hederaAccountId: hedera.operator?.accountId,
      bloxchainRef: governedTreasury,
      sepoliaSigners: [
        { key: env.ownerKey, addr: ownerAccount.address },
        { key: env.alphaSepoliaKey, addr: alphaSepoliaAddr },
        { key: env.guardianSepoliaKey, addr: guardianSepoliaAddr },
      ],
      hederaSigners: [
        { key: env.oracleHederaKey, addr: oracleHederaAddr },
        { key: env.alphaHederaKey, addr: alphaHederaAddr },
        { key: env.guardianHederaKey, addr: guardianHederaAddr },
      ],
    },
    {
      fqdn: `oracle.${ROOT_ENS_NAME}`,
      primaryAddr: oracleHederaAddr,
      role: 'ORACLE_ALPHA_PRODUCER',
      description:
        'x402 paid alpha intelligence & pool reserve scanner settling micropayments via Blocky402 on Hedera Testnet.',
      agentContext:
        'Monitors SaucerSwap V2 liquidity pools and publishes verifiable alpha signals over HTTP 402 (Blocky402 Hedera Testnet) and HCS Ledger.',
      hederaAccountId: hederaAgents.oracle?.accountId,
      bloxchainRef: governedTreasury,
      erc8004SepoliaId: sepoliaErc8004.oracle.agentId,
      erc8004HederaId: hederaErc8004.oracleAgentId ? String(hederaErc8004.oracleAgentId) : undefined,
      sepoliaSigners: [{ key: env.ownerKey, addr: ownerAccount.address }],
      hederaSigners: [{ key: env.oracleHederaKey, addr: oracleHederaAddr }],
    },
    {
      fqdn: `alpha.${ROOT_ENS_NAME}`,
      primaryAddr: alphaSepoliaAddr,
      role: 'ALPHA_TRADER_V1_PRUNED',
      description:
        'Legacy v1 Alpha execution key — EAC operational privileges pruned via ENSv2 PermissionedRegistry after rotation.',
      agentContext:
        'Executes SaucerSwap swaps on Hedera and proposes Bloxchain GuardController calls on Sepolia; rotated out to alpha-gen2 via EAC revokeRoles.',
      hederaAccountId: hederaAgents.alpha?.accountId,
      bloxchainRef: governedTreasury,
      erc8004SepoliaId: sepoliaErc8004.alpha.agentId,
      erc8004HederaId: hederaErc8004.alphaAgentId ? String(hederaErc8004.alphaAgentId) : undefined,
      sepoliaSigners: [{ key: env.alphaSepoliaKey, addr: alphaSepoliaAddr }],
      hederaSigners: [{ key: env.alphaHederaKey, addr: alphaHederaAddr }],
      extraTexts: { 'com.aegisswarm.eac.status': 'PRUNED_V1' },
    },
    {
      fqdn: `guardian.${ROOT_ENS_NAME}`,
      primaryAddr: guardianSepoliaAddr,
      role: 'RISK_GUARDIAN_BROADCASTER',
      description:
        'Bloxchain meta-transaction broadcaster and circuit-breaker guardian enforcing target whitelists & review-before-settle.',
      agentContext:
        'Co-signs valid execution requests, triggers immediate on-chain cancellation of risky proposals, and enforces HCS decision audits.',
      hederaAccountId: hederaAgents.guardian?.accountId,
      bloxchainRef: governedTreasury,
      erc8004SepoliaId: sepoliaErc8004.guardian.agentId,
      sepoliaSigners: [{ key: env.guardianSepoliaKey, addr: guardianSepoliaAddr }],
      hederaSigners: [{ key: env.guardianHederaKey, addr: guardianHederaAddr }],
    },
    {
      fqdn: `alpha-gen2.${ROOT_ENS_NAME}`,
      primaryAddr: alphaSepoliaAddr,
      role: 'ALPHA_TRADER_GEN2_ACTIVE',
      description:
        'Active Gen-2 Alpha subname promoted via ENSv2 Enhanced Access Control (EAC) role rotation.',
      agentContext:
        'Successor autonomous trading subname inheriting active ENSv2 EAC resolver/renew capabilities after pruning alpha.aegisswarm-hq.eth.',
      hederaAccountId: hederaAgents.alpha?.accountId,
      bloxchainRef: governedTreasury,
      erc8004SepoliaId: sepoliaErc8004['alpha-gen2'].agentId,
      erc8004HederaId: hederaErc8004.alphaAgentId ? String(hederaErc8004.alphaAgentId) : undefined,
      sepoliaSigners: [
        { key: env.alphaSepoliaKey, addr: alphaSepoliaAddr },
        { key: env.alphaGen2Key, addr: alphaGen2Addr },
      ],
      hederaSigners: [{ key: env.alphaHederaKey, addr: alphaHederaAddr }],
      extraTexts: { 'com.aegisswarm.eac.status': 'ACTIVE_GEN2' },
    },
  ];

  const multicallItems: Hex[] = [];
  const nodeManifest: Record<string, any> = {};

  for (const nodeCfg of fleetNodes) {
    const dnsName = dnsEncodeHex(nodeCfg.fqdn);
    const encAddr = (addr: Address) =>
      encodeFunctionData({
        abi: RESOLVER_ABI,
        functionName: 'setAddress',
        args: [dnsName, 60n, addr.toLowerCase() as Hex],
      });
    const encText = (key: string, val: string) =>
      encodeFunctionData({
        abi: RESOLVER_ABI,
        functionName: 'setText',
        args: [dnsName, key, val],
      });
    const encData = (key: string, val: Hex) =>
      encodeFunctionData({
        abi: RESOLVER_ABI,
        functionName: 'setData',
        args: [dnsName, key, val],
      });

    multicallItems.push(encAddr(nodeCfg.primaryAddr));

    const textRecords: Record<string, string> = {
      description: nodeCfg.description,
      'agent-context': nodeCfg.agentContext,
      'agent-endpoint[mcp]': `${publicAppUrl}/api/mcp`,
      'agent-endpoint[a2a]': `${publicAppUrl}/api/a2a`,
      'agent-endpoint[web]': publicAppUrl,
      'com.aegisswarm.role': nodeCfg.role,
      'com.aegisswarm.bloxchain.account': nodeCfg.bloxchainRef,
      ...(nodeCfg.hederaAccountId
        ? { 'com.aegisswarm.hedera.account': nodeCfg.hederaAccountId }
        : {}),
      ...(nodeCfg.erc8004SepoliaId
        ? { [`agent-registration[${sepoliaReg7930}][${nodeCfg.erc8004SepoliaId}]`]: '1' }
        : {}),
      ...(nodeCfg.erc8004HederaId
        ? { [`agent-registration[${hederaReg7930}][${nodeCfg.erc8004HederaId}]`]: '1' }
        : {}),
      ...(nodeCfg.extraTexts ?? {}),
    };

    for (const [k, v] of Object.entries(textRecords)) {
      multicallItems.push(encText(k, v));
    }

    // ENSIP-31 payment-preference
    multicallItems.push(encData('payment-preference', paymentPrefBlob));

    // ENSIP-28 owned accounts + EIP-712 Consent signatures
    const sepAddresses = nodeCfg.sepoliaSigners.map((s) => s.addr.toLowerCase() as Address);
    const hedAddresses = nodeCfg.hederaSigners.map((s) => s.addr.toLowerCase() as Address);
    multicallItems.push(
      encData('accounts-chains', encodeAccountsChains([SEPOLIA_CHAIN_ID, HEDERA_CHAIN_ID])),
    );
    multicallItems.push(
      encData(`accounts[${SEPOLIA_CHAIN_ID}]`, encodeChainAccounts(sepAddresses)),
    );
    multicallItems.push(
      encData(`accounts[${HEDERA_CHAIN_ID}]`, encodeChainAccounts(hedAddresses)),
    );

    const consentSummaries: Record<string, string> = {};
    for (const signer of nodeCfg.sepoliaSigners) {
      const consent = await signEnsip28Consent({
        ensName: nodeCfg.fqdn,
        accountChainId: SEPOLIA_CHAIN_ID,
        accountPrivateKey: signer.key,
        expiresAt,
      });
      const proofKey = `accounts[${SEPOLIA_CHAIN_ID}][${consent.account}]`;
      multicallItems.push(encData(proofKey, consent.encodedProof));
      consentSummaries[proofKey] = consent.signature;
    }
    for (const signer of nodeCfg.hederaSigners) {
      const consent = await signEnsip28Consent({
        ensName: nodeCfg.fqdn,
        accountChainId: HEDERA_CHAIN_ID,
        accountPrivateKey: signer.key,
        expiresAt,
      });
      const proofKey = `accounts[${HEDERA_CHAIN_ID}][${consent.account}]`;
      multicallItems.push(encData(proofKey, consent.encodedProof));
      consentSummaries[proofKey] = consent.signature;
    }

    nodeManifest[nodeCfg.fqdn] = {
      namehash: namehash(nodeCfg.fqdn),
      primaryAddress: nodeCfg.primaryAddr,
      role: nodeCfg.role,
      erc8004SepoliaId: nodeCfg.erc8004SepoliaId ?? null,
      erc8004HederaId: nodeCfg.erc8004HederaId ?? null,
      ensip28SepoliaAccounts: sepAddresses,
      ensip28HederaAccounts: hedAddresses,
      ensip28ExpiresAt: expiresAt.toString(),
      textRecordKeys: Object.keys(textRecords),
    };
  }

  // Send in chunks of 15 calls so each multicall stays cleanly below RPC limits
  const multicallTxHashes: string[] = [];
  console.log(`6) Writing ${multicallItems.length} ENSIP-25/26/28/31 records to OwnedResolver...`);
  for (let i = 0; i < multicallItems.length; i += 15) {
    const chunk = multicallItems.slice(i, i + 15);
    const data = encodeFunctionData({
      abi: RESOLVER_ABI,
      functionName: 'multicall',
      args: [chunk],
    });
    const { hash } = await sendRaw(resolverAddress, data, 0n);
    multicallTxHashes.push(hash);
    console.log(`   Resolver multicall chunk ${Math.floor(i / 15) + 1} mined:`, hash);
  }

  // 7) Live ENSv2 Enhanced Access Control (EAC) Prune & Regrow Proof on UserRegistry
  console.log('7) Executing live ENSv2 EAC Prune & Regrow lifecycle on UserRegistry...');
  const [alphaTokenId, alphaGen2TokenId] = await Promise.all([
    publicClient.readContract({
      address: subregistryAddress,
      abi: REGISTRY_ABI,
      functionName: 'findTokenId',
      args: ['alpha'],
    }),
    publicClient.readContract({
      address: subregistryAddress,
      abi: REGISTRY_ABI,
      functionName: 'findTokenId',
      args: ['alpha-gen2'],
    }),
  ]);
  const [alphaResource, alphaGen2Resource] = await Promise.all([
    publicClient.readContract({
      address: subregistryAddress,
      abi: REGISTRY_ABI,
      functionName: 'getResource',
      args: [alphaTokenId],
    }),
    publicClient.readContract({
      address: subregistryAddress,
      abi: REGISTRY_ABI,
      functionName: 'getResource',
      args: [alphaGen2TokenId],
    }),
  ]);

  let eacGrantAlphaTxHash = existing.eacLifecycle?.grantAlphaTxHash as string | undefined;
  let eacPruneAlphaTxHash = existing.eacLifecycle?.pruneAlphaTxHash as string | undefined;
  let eacRegrowGen2TxHash = existing.eacLifecycle?.regrowGen2TxHash as string | undefined;

  const alphaHasBefore = await publicClient.readContract({
    address: subregistryAddress,
    abi: REGISTRY_ABI,
    functionName: 'hasRoles',
    args: [alphaResource, AGENT_EAC_OPERATIONAL_ROLES, alphaSepoliaAddr],
  });
  const gen2HasBefore = await publicClient.readContract({
    address: subregistryAddress,
    abi: REGISTRY_ABI,
    functionName: 'hasRoles',
    args: [alphaGen2Resource, AGENT_EAC_OPERATIONAL_ROLES, alphaSepoliaAddr],
  });

  if (!eacPruneAlphaTxHash || !eacRegrowGen2TxHash || alphaHasBefore || !gen2HasBefore) {
    // 7a) Ensure alpha initially holds EAC roles (if not pruned proof yet)
    if (!alphaHasBefore) {
      const grantData = encodeFunctionData({
        abi: REGISTRY_ABI,
        functionName: 'grantRoles',
        args: [alphaResource, AGENT_EAC_OPERATIONAL_ROLES, alphaSepoliaAddr],
      });
      const { hash } = await sendRaw(subregistryAddress, grantData, 0n);
      eacGrantAlphaTxHash = hash;
      console.log('   7a) Granted EAC roles on alpha.aegisswarm-hq.eth:', hash);
    }

    // Confirm true before pruning
    await waitSync('alpha EAC grant sync', async () => {
      const confirmed = await publicClient.readContract({
        address: subregistryAddress,
        abi: REGISTRY_ABI,
        functionName: 'hasRoles',
        args: [alphaResource, AGENT_EAC_OPERATIONAL_ROLES, alphaSepoliaAddr],
      });
      if (!confirmed) throw new Error('EAC grant on alpha not synced yet');
    });

    // 7b) Prune: revoke operational roles on alpha
    const revokeData = encodeFunctionData({
      abi: REGISTRY_ABI,
      functionName: 'revokeRoles',
      args: [alphaResource, AGENT_EAC_OPERATIONAL_ROLES, alphaSepoliaAddr],
    });
    const { hash: pruneHash } = await sendRaw(subregistryAddress, revokeData, 0n);
    eacPruneAlphaTxHash = pruneHash;
    await waitSync('alpha EAC prune sync', async () => {
      const stillHas = await publicClient.readContract({
        address: subregistryAddress,
        abi: REGISTRY_ABI,
        functionName: 'hasRoles',
        args: [alphaResource, AGENT_EAC_OPERATIONAL_ROLES, alphaSepoliaAddr],
      });
      if (stillHas) throw new Error('EAC prune on alpha not synced yet');
    });
    console.log('   7b) PRUNED EAC roles on alpha.aegisswarm-hq.eth:', pruneHash);

    // 7c) Regrow: grant operational roles on alpha-gen2
    if (!gen2HasBefore) {
      const regrowData = encodeFunctionData({
        abi: REGISTRY_ABI,
        functionName: 'grantRoles',
        args: [alphaGen2Resource, AGENT_EAC_OPERATIONAL_ROLES, alphaSepoliaAddr],
      });
      const { hash: regrowHash } = await sendRaw(subregistryAddress, regrowData, 0n);
      eacRegrowGen2TxHash = regrowHash;
      await waitSync('alpha-gen2 EAC regrow sync', async () => {
        const hasGen2 = await publicClient.readContract({
          address: subregistryAddress,
          abi: REGISTRY_ABI,
          functionName: 'hasRoles',
          args: [alphaGen2Resource, AGENT_EAC_OPERATIONAL_ROLES, alphaSepoliaAddr],
        });
        if (!hasGen2) throw new Error('EAC regrow on alpha-gen2 not synced yet');
      });
      console.log('   7c) REGROWN EAC roles on alpha-gen2.aegisswarm-hq.eth:', regrowHash);
    }
  } else {
    console.log('   EAC Prune & Regrow state already active (alpha=false, alpha-gen2=true).');
  }

  const finalManifest = updateDeployments('ens', {
    rootName: ROOT_ENS_NAME,
    chainId: sepolia.id,
    ethRegistry: ETH_REGISTRY_ADDRESS,
    ethRegistrar: ETH_REGISTRAR_ADDRESS,
    paymentToken: ENS_PAYMENT_USDC,
    erc8004IdentityRegistry: SEPOLIA_ERC8004_IDENTITY,
    erc8004ReputationRegistry: SEPOLIA_ERC8004_REPUTATION,
    erc7930Registries: {
      sepolia: sepoliaReg7930,
      hederaTestnet: hederaReg7930,
    },
    resolverAddress,
    resolverUrl: sepoliaAddressUrl(resolverAddress),
    subregistryAddress,
    subregistryUrl: sepoliaAddressUrl(subregistryAddress),
    multicallTxHashes,
    multicallTxUrls: multicallTxHashes.map(sepoliaTxUrl),
    nodes: nodeManifest,
    eacLifecycle: {
      roleBitmap: AGENT_EAC_OPERATIONAL_ROLES.toString(),
      alphaResource: alphaResource.toString(),
      alphaGen2Resource: alphaGen2Resource.toString(),
      targetAgent: alphaSepoliaAddr,
      grantAlphaTxHash: eacGrantAlphaTxHash,
      pruneAlphaTxHash: eacPruneAlphaTxHash,
      pruneAlphaTxUrl: eacPruneAlphaTxHash ? sepoliaTxUrl(eacPruneAlphaTxHash) : undefined,
      regrowGen2TxHash: eacRegrowGen2TxHash,
      regrowGen2TxUrl: eacRegrowGen2TxHash ? sepoliaTxUrl(eacRegrowGen2TxHash) : undefined,
    },
  });

  console.log('ENSv2 Fleet deployment complete!');
  return finalManifest.ens;
}

if (
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('deploy.ts')
) {
  deployAndConfigureEnsFleet().catch((err) => {
    console.error('deployAndConfigureEnsFleet failed:', err);
    process.exit(1);
  });
}
