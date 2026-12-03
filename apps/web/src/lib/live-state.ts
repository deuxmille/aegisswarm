import { basicAccountAbi } from '@bloxchain/sdk/abi';
import {
  createPublicClient,
  decodeAbiParameters,
  encodeFunctionData,
  fallback,
  formatEther,
  http,
  keccak256,
  parseAbi,
  parseAbiParameters,
  toBytes,
  toFunctionSelector,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem';
import { sepolia } from 'viem/chains';
import { packetToBytes } from 'viem/ens';
import { loadRepoEnv, readDeployments } from '@aegisswarm/shared';
import { decodeErc7930List } from '@aegisswarm/ens-fleet/erc7930';
import {
  decodeAccountsChains,
  decodeChainAccounts,
  verifyEnsip28Proof,
} from '@aegisswarm/ens-fleet/ensip28';

const MIRROR_NODE = 'https://testnet.mirrornode.hedera.com/api/v1';
const SEPOLIA_WETH: Address = '0x7b79995e5f793A07Bc00c21412e50Ecae098E7f9';
const ETH_REGISTRY: Address = '0xD4eBcbBdF463C9c45784603Db0dDD499BC44A8B4';
const WETH_DEPOSIT_SELECTOR: Hex = toFunctionSelector('deposit()');
const AGENT_EAC_ROLES = (1n << 24n) | (1n << 16n);

const RESOLVER_ABI = parseAbi([
  'function resolve(bytes name, bytes data) view returns (bytes)',
]);
const INNER_RESOLVER_ABI = parseAbi([
  'function addr(bytes32 node) view returns (address)',
  'function text(bytes32 node, string key) view returns (string)',
  'function data(bytes32 node, string key) view returns (bytes)',
]);
const REGISTRY_ABI = parseAbi([
  'function findTokenId(string label) view returns (uint256)',
  'function getResource(uint256 anyId) view returns (uint256)',
  'function getSubregistry(string label) view returns (address)',
  'function hasRoles(uint256 anyId, uint256 roleBitmap, address account) view returns (bool)',
]);
const ERC20_ABI = parseAbi([
  'function balanceOf(address owner) view returns (uint256)',
]);

export function getSepoliaPublicClient() {
  loadRepoEnv();
  const customRpc = process.env.SEPOLIA_RPC_URL?.trim();
  const transport = customRpc
    ? fallback(
        [
          http(customRpc),
          http('https://ethereum-sepolia-rpc.publicnode.com'),
          http('https://1rpc.io/sepolia'),
        ],
        { retryCount: 1 },
      )
    : fallback(
        [
          http('https://ethereum-sepolia-rpc.publicnode.com'),
          http('https://1rpc.io/sepolia'),
        ],
        { retryCount: 1 },
      );

  return createPublicClient({ chain: sepolia, transport });
}

export interface LiveMirrorAccount {
  label: string;
  accountId: string;
  evmAddress: string;
  hbarBalance: number;
  tinybarBalance: string;
  sauceRawBalance: string;
  hashscanUrl: string;
}

export interface LiveHcsMessage {
  sequenceNumber: number;
  consensusTimestamp: string;
  payload: Record<string, unknown>;
}

export interface LiveEnsNodeState {
  fqdn: string;
  role: string;
  resolvedAddress: string;
  expectedAddress: string;
  eacStatus: 'PRUNED' | 'ACTIVE_EAC' | 'ROOT_AUTHORITY' | 'REGISTERED';
  erc8004SepoliaId: string | null;
  erc8004HederaId: string | null;
  ensip25Verified: boolean;
  ensip26Context: string;
  ensip26McpUrl: string;
  ensip26A2aUrl: string;
  ensip28VerifiedCount: number;
  ensip28Chains: string[];
  ensip31PaymentRails: Array<{ chainId: string; asset: string | null; raw: string }>;
}

export interface AegisOverview {
  fetchedAt: string;
  hasWriteSignerInEnv: boolean;
  hedera: {
    status: 'live' | 'degraded';
    error?: string;
    accounts: LiveMirrorAccount[];
    ledgerTopicId: string;
    decisionTopicId: string;
    ledgerMessages: LiveHcsMessage[];
    decisionMessages: LiveHcsMessage[];
    pnl: {
      totalRevenueHbar: number;
      externalRevenueHbar: number;
      internalRevenueHbar: number;
      totalCostHbar: number;
      netProfitHbar: number;
      externalRevenueCount: number;
      internalSettlementCount: number;
      decisionAuditCount: number;
    };
    verification: Record<string, unknown>;
    erc8004: Record<string, unknown>;
  };
  bloxchain: {
    status: 'live' | 'degraded';
    error?: string;
    governedAccountAddress: string;
    governedAccountUrl: string;
    ethBalance: string;
    wethBalance: string;
    timeLockPeriodSec: number;
    whitelistedDepositTargets: string[];
    supportedRolesCount: number;
    pendingTxIds: string[];
    recentTxRecords: Array<{
      txId: string;
      status: number;
      statusLabel: string;
      requester: string;
      target: string;
      selector: string;
      valueEth: string;
    }>;
    proofs: Record<string, unknown>;
  };
  ens: {
    status: 'live' | 'degraded';
    error?: string;
    rootName: string;
    resolverAddress: string;
    subregistryAddress: string;
    subregistryBound: boolean;
    alphaEacPrunedHasRoles: boolean | null;
    alphaGen2EacActiveHasRoles: boolean | null;
    nodes: LiveEnsNodeState[];
    eacLifecycle: Record<string, unknown>;
    registration: Record<string, unknown>;
  };
}

const TX_STATUS_NAMES: Record<number, string> = {
  0: 'UNDEFINED',
  1: 'PENDING',
  2: 'EXECUTING',
  3: 'PROCESSING_PAYMENT',
  4: 'CANCELLED',
  5: 'COMPLETED',
  6: 'FAILED',
  7: 'REJECTED',
};

async function fetchMirrorAccount(
  label: string,
  accountId: string,
  fallbackEvm: string,
): Promise<LiveMirrorAccount> {
  const res = await fetch(`${MIRROR_NODE}/accounts/${accountId}`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Mirror Node account ${accountId} HTTP ${res.status}`);
  }
  const j = (await res.json()) as {
    evm_address?: string;
    balance?: {
      balance?: number;
      tokens?: Array<{ token_id: string; balance: number }>;
    };
  };
  const tinybars = BigInt(j.balance?.balance ?? 0);
  const sauce = (j.balance?.tokens ?? []).find((t) => t.token_id === '0.0.1183558');
  return {
    label,
    accountId,
    evmAddress: j.evm_address || fallbackEvm,
    hbarBalance: Number(tinybars) / 1e8,
    tinybarBalance: tinybars.toString(),
    sauceRawBalance: String(sauce?.balance ?? 0),
    hashscanUrl: `https://hashscan.io/testnet/account/${accountId}`,
  };
}

async function fetchMirrorTopic(topicId: string, limit = 25): Promise<LiveHcsMessage[]> {
  if (!topicId) return [];
  const res = await fetch(
    `${MIRROR_NODE}/topics/${topicId}/messages?limit=${limit}&order=desc`,
    { cache: 'no-store' },
  );
  if (!res.ok) {
    throw new Error(`Mirror Node topic ${topicId} HTTP ${res.status}`);
  }
  const j = (await res.json()) as {
    messages?: Array<{
      sequence_number: number;
      consensus_timestamp: string;
      message: string;
    }>;
  };
  return (j.messages ?? []).map((m) => {
    const raw = Buffer.from(m.message, 'base64').toString('utf8');
    let payload: Record<string, unknown> = { raw };
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') payload = parsed as Record<string, unknown>;
    } catch {
      // keep raw
    }
    return {
      sequenceNumber: m.sequence_number,
      consensusTimestamp: m.consensus_timestamp,
      payload,
    };
  });
}

export async function getAegisOverview(): Promise<AegisOverview> {
  loadRepoEnv();
  const deployments = readDeployments();
  const hederaDep = (deployments.hedera ?? {}) as Record<string, any>;
  const bloxDep = (deployments.bloxchain ?? {}) as Record<string, any>;
  const ensDep = (deployments.ens ?? {}) as Record<string, any>;

  const hasWriteSignerInEnv = Boolean(process.env.HEDERA_OPERATOR_PRIVATE_KEY?.trim());
  const client = getSepoliaPublicClient();

  // 1. Live Hedera Mirror Node
  const hederaPromise = (async (): Promise<AegisOverview['hedera']> => {
    const ledgerTopicId = (hederaDep.topics?.ledgerTopicId as string) || '';
    const decisionTopicId = (hederaDep.topics?.decisionTopicId as string) || '';
    try {
      const accountSpecs: Array<[string, string, string]> = [];
      if (hederaDep.operator?.accountId) {
        accountSpecs.push(['operator', hederaDep.operator.accountId, hederaDep.operator.evmAddress || '']);
      }
      for (const name of ['oracle', 'alpha', 'guardian'] as const) {
        const a = hederaDep.agents?.[name];
        if (a?.accountId) {
          accountSpecs.push([name, a.accountId, a.evmAddress || '']);
        }
      }
      const [accounts, ledgerMessages, decisionMessages] = await Promise.all([
        Promise.all(accountSpecs.map(([l, id, evm]) => fetchMirrorAccount(l, id, evm))),
        fetchMirrorTopic(ledgerTopicId, 25),
        fetchMirrorTopic(decisionTopicId, 20),
      ]);

      let totalRevenueHbar = 0;
      let externalRevenueHbar = 0;
      let internalRevenueHbar = 0;
      let totalCostHbar = 0;
      let externalRevenueCount = 0;
      let internalSettlementCount = 0;

      for (const msg of ledgerMessages) {
        const p = msg.payload;
        const hbar = typeof p.amountHbar === 'number' ? p.amountHbar : Number(p.amountTinybar || 0) / 1e8;
        if (p.kind === 'revenue') {
          totalRevenueHbar += hbar;
          if (p.externalCounterparty) {
            externalRevenueHbar += hbar;
            externalRevenueCount++;
          } else {
            internalRevenueHbar += hbar;
            internalSettlementCount++;
          }
        } else if (p.kind === 'cost') {
          totalCostHbar += hbar;
          internalSettlementCount++;
        }
      }

      return {
        status: 'live',
        accounts,
        ledgerTopicId,
        decisionTopicId,
        ledgerMessages,
        decisionMessages,
        pnl: {
          totalRevenueHbar: Number(totalRevenueHbar.toFixed(6)),
          externalRevenueHbar: Number(externalRevenueHbar.toFixed(6)),
          internalRevenueHbar: Number(internalRevenueHbar.toFixed(6)),
          totalCostHbar: Number(totalCostHbar.toFixed(6)),
          netProfitHbar: Number((totalRevenueHbar - totalCostHbar).toFixed(6)),
          externalRevenueCount,
          internalSettlementCount,
          decisionAuditCount: decisionMessages.length,
        },
        verification: (hederaDep.verification ?? {}) as Record<string, unknown>,
        erc8004: (hederaDep.erc8004 ?? {}) as Record<string, unknown>,
      };
    } catch (err: any) {
      return {
        status: 'degraded',
        error: err?.message || 'Mirror Node unreachable',
        accounts: [],
        ledgerTopicId,
        decisionTopicId,
        ledgerMessages: [],
        decisionMessages: [],
        pnl: {
          totalRevenueHbar: 0,
          externalRevenueHbar: 0,
          internalRevenueHbar: 0,
          totalCostHbar: 0,
          netProfitHbar: 0,
          externalRevenueCount: 0,
          internalSettlementCount: 0,
          decisionAuditCount: 0,
        },
        verification: (hederaDep.verification ?? {}) as Record<string, unknown>,
        erc8004: (hederaDep.erc8004 ?? {}) as Record<string, unknown>,
      };
    }
  })();

  // 2. Live Sepolia Bloxchain
  const bloxchainPromise = (async (): Promise<AegisOverview['bloxchain']> => {
    const accountAddr = (bloxDep.governedAccountAddress || zeroAddress) as Address;
    const ownerAddr = (bloxDep.actors?.owner || zeroAddress) as Address;
    try {
      if (accountAddr === zeroAddress) {
        throw new Error('Governed BasicAccount not deployed yet');
      }
      const [ethBal, wethBal, timeLock, whitelist, roles, pendingIds] = await Promise.all([
        client.getBalance({ address: accountAddr }),
        client.readContract({
          address: SEPOLIA_WETH,
          abi: ERC20_ABI,
          functionName: 'balanceOf',
          args: [accountAddr],
        }),
        client.readContract({
          address: accountAddr,
          abi: basicAccountAbi,
          functionName: 'getTimeLockPeriodSec',
          account: ownerAddr,
        }),
        client.readContract({
          address: accountAddr,
          abi: basicAccountAbi,
          functionName: 'getFunctionWhitelistTargets',
          args: [WETH_DEPOSIT_SELECTOR],
          account: ownerAddr,
        }),
        client.readContract({
          address: accountAddr,
          abi: basicAccountAbi,
          functionName: 'getSupportedRoles',
          account: ownerAddr,
        }),
        client.readContract({
          address: accountAddr,
          abi: basicAccountAbi,
          functionName: 'getPendingTransactions',
          account: ownerAddr,
        }),
      ]);

      let recentTxRecords: AegisOverview['bloxchain']['recentTxRecords'] = [];
      try {
        const hist = (await client.readContract({
          address: accountAddr,
          abi: basicAccountAbi,
          functionName: 'getTransactionHistory',
          args: [1n, 20n],
          account: ownerAddr,
        })) as Array<{
          txId: bigint;
          status: number | bigint;
          params: {
            requester: Address;
            target: Address;
            value: bigint;
            executionSelector: Hex;
          };
        }>;
        recentTxRecords = hist
          .filter((r) => r.txId > 0n)
          .slice(-8)
          .reverse()
          .map((r) => ({
            txId: r.txId.toString(),
            status: Number(r.status),
            statusLabel: TX_STATUS_NAMES[Number(r.status)] || `STATUS_${r.status}`,
            requester: r.params.requester,
            target: r.params.target,
            selector: r.params.executionSelector,
            valueEth: formatEther(r.params.value),
          }));
      } catch {
        recentTxRecords = [];
      }

      const whitelistArr = whitelist as readonly Address[];
      const rolesArr = roles as readonly Hex[];
      const pendingArr = pendingIds as readonly bigint[];

      return {
        status: 'live',
        governedAccountAddress: accountAddr,
        governedAccountUrl: `https://sepolia.etherscan.io/address/${accountAddr}`,
        ethBalance: formatEther(ethBal),
        wethBalance: formatEther(wethBal),
        timeLockPeriodSec: Number(timeLock),
        whitelistedDepositTargets: [...whitelistArr],
        supportedRolesCount: rolesArr.length,
        pendingTxIds: pendingArr.map((x) => x.toString()),
        recentTxRecords,
        proofs: (bloxDep.verification ?? {}) as Record<string, unknown>,
      };
    } catch (err: any) {
      return {
        status: 'degraded',
        error: err?.message || 'Bloxchain RPC read failed',
        governedAccountAddress: accountAddr,
        governedAccountUrl: `https://sepolia.etherscan.io/address/${accountAddr}`,
        ethBalance: '0',
        wethBalance: '0',
        timeLockPeriodSec: 86400,
        whitelistedDepositTargets: [],
        supportedRolesCount: 0,
        pendingTxIds: [],
        recentTxRecords: [],
        proofs: (bloxDep.verification ?? {}) as Record<string, unknown>,
      };
    }
  })();

  // 3. Live Sepolia ENSv2
  const ensPromise = (async (): Promise<AegisOverview['ens']> => {
    const rootName = (ensDep.rootName as string) || 'aegisswarm-hq.eth';
    const resolverAddress = (ensDep.resolverAddress || zeroAddress) as Address;
    const subregistryAddress = (ensDep.subregistryAddress || zeroAddress) as Address;
    const nodesCfg = (ensDep.nodes ?? {}) as Record<string, any>;
    const eacDep = (ensDep.eacLifecycle ?? {}) as Record<string, any>;

    try {
      if (resolverAddress === zeroAddress || subregistryAddress === zeroAddress) {
        throw new Error('ENSv2 resolver/subregistry not deployed yet');
      }

      const [boundSubreg, alphaTokenId, alphaGen2TokenId] = await Promise.all([
        client.readContract({
          address: ETH_REGISTRY,
          abi: REGISTRY_ABI,
          functionName: 'getSubregistry',
          args: [rootName.replace(/\.eth$/i, '')],
        }),
        client.readContract({
          address: subregistryAddress,
          abi: REGISTRY_ABI,
          functionName: 'findTokenId',
          args: ['alpha'],
        }),
        client.readContract({
          address: subregistryAddress,
          abi: REGISTRY_ABI,
          functionName: 'findTokenId',
          args: ['alpha-gen2'],
        }),
      ]);

      const [alphaRes, gen2Res] = await Promise.all([
        client.readContract({
          address: subregistryAddress,
          abi: REGISTRY_ABI,
          functionName: 'getResource',
          args: [alphaTokenId],
        }),
        client.readContract({
          address: subregistryAddress,
          abi: REGISTRY_ABI,
          functionName: 'getResource',
          args: [alphaGen2TokenId],
        }),
      ]);

      const targetAgent = (eacDep.targetAgent || bloxDep.actors?.alphaAgent || zeroAddress) as Address;
      const [alphaHasRoles, gen2HasRoles] = await Promise.all([
        client.readContract({
          address: subregistryAddress,
          abi: REGISTRY_ABI,
          functionName: 'hasRoles',
          args: [alphaRes, AGENT_EAC_ROLES, targetAgent],
        }),
        client.readContract({
          address: subregistryAddress,
          abi: REGISTRY_ABI,
          functionName: 'hasRoles',
          args: [gen2Res, AGENT_EAC_ROLES, targetAgent],
        }),
      ]);

      const readResolved = async (fqdn: string, innerData: Hex): Promise<Hex> => {
        const dnsName = toHex(packetToBytes(fqdn));
        return client.readContract({
          address: resolverAddress,
          abi: RESOLVER_ABI,
          functionName: 'resolve',
          args: [dnsName, innerData],
        });
      };

      const nodeStates: LiveEnsNodeState[] = await Promise.all(
        Object.keys(nodesCfg).map(async (fqdn): Promise<LiveEnsNodeState> => {
          const cfg = nodesCfg[fqdn];
          const nodeHash = cfg.namehash as Hex;
          const [rawAddr, rawCtx, rawMcp, rawA2a, rawChains, rawPref] = await Promise.all([
            readResolved(
              fqdn,
              encodeFunctionData({
                abi: INNER_RESOLVER_ABI,
                functionName: 'addr',
                args: [nodeHash],
              }),
            ),
            readResolved(
              fqdn,
              encodeFunctionData({
                abi: INNER_RESOLVER_ABI,
                functionName: 'text',
                args: [nodeHash, 'agent-context'],
              }),
            ),
            readResolved(
              fqdn,
              encodeFunctionData({
                abi: INNER_RESOLVER_ABI,
                functionName: 'text',
                args: [nodeHash, 'agent-endpoint[mcp]'],
              }),
            ),
            readResolved(
              fqdn,
              encodeFunctionData({
                abi: INNER_RESOLVER_ABI,
                functionName: 'text',
                args: [nodeHash, 'agent-endpoint[a2a]'],
              }),
            ),
            readResolved(
              fqdn,
              encodeFunctionData({
                abi: INNER_RESOLVER_ABI,
                functionName: 'data',
                args: [nodeHash, 'accounts-chains'],
              }),
            ),
            readResolved(
              fqdn,
              encodeFunctionData({
                abi: INNER_RESOLVER_ABI,
                functionName: 'data',
                args: [nodeHash, 'payment-preference'],
              }),
            ),
          ]);

          const [resolvedAddress] = decodeAbiParameters(parseAbiParameters('address'), rawAddr);
          const [ensip26Context] = decodeAbiParameters(parseAbiParameters('string'), rawCtx);
          const [ensip26McpUrl] = decodeAbiParameters(parseAbiParameters('string'), rawMcp);
          const [ensip26A2aUrl] = decodeAbiParameters(parseAbiParameters('string'), rawA2a);
          const [chainsBlob] = decodeAbiParameters(parseAbiParameters('bytes'), rawChains);
          const [prefBlob] = decodeAbiParameters(parseAbiParameters('bytes'), rawPref);

          const chainIds = decodeAccountsChains(chainsBlob);
          let verifiedConsents = 0;
          for (const cid of chainIds) {
            const rawAccts = await readResolved(
              fqdn,
              encodeFunctionData({
                abi: INNER_RESOLVER_ABI,
                functionName: 'data',
                args: [nodeHash, `accounts[${cid}]`],
              }),
            );
            const [acctsBlob] = decodeAbiParameters(parseAbiParameters('bytes'), rawAccts);
            const accts = decodeChainAccounts(acctsBlob);
            for (const acct of accts) {
              const rawProof = await readResolved(
                fqdn,
                encodeFunctionData({
                  abi: INNER_RESOLVER_ABI,
                  functionName: 'data',
                  args: [nodeHash, `accounts[${cid}][${acct.toLowerCase()}]`],
                }),
              );
              const [proofBlob] = decodeAbiParameters(parseAbiParameters('bytes'), rawProof);
              const res = await verifyEnsip28Proof({
                ensName: fqdn,
                accountChainId: cid,
                account: acct,
                encodedProof: proofBlob,
              });
              if (res.valid) verifiedConsents++;
            }
          }

          let ensip25Verified = false;
          const regKey = (cfg.textRecordKeys as string[] | undefined)?.find((k) =>
            k.startsWith('agent-registration['),
          );
          if (regKey) {
            const rawReg = await readResolved(
              fqdn,
              encodeFunctionData({
                abi: INNER_RESOLVER_ABI,
                functionName: 'text',
                args: [nodeHash, regKey],
              }),
            );
            const [regVal] = decodeAbiParameters(parseAbiParameters('string'), rawReg);
            ensip25Verified = regVal === '1';
          }

          const prefs = decodeErc7930List(prefBlob).map((p) => ({
            chainId: p.chainId.toString(),
            asset: p.address,
            raw: p.raw,
          }));

          let eacStatus: LiveEnsNodeState['eacStatus'] = 'REGISTERED';
          if (fqdn === rootName) eacStatus = 'ROOT_AUTHORITY';
          else if (fqdn.startsWith('alpha.')) eacStatus = alphaHasRoles ? 'ACTIVE_EAC' : 'PRUNED';
          else if (fqdn.startsWith('alpha-gen2.')) eacStatus = gen2HasRoles ? 'ACTIVE_EAC' : 'PRUNED';

          return {
            fqdn,
            role: cfg.role,
            resolvedAddress,
            expectedAddress: cfg.primaryAddress,
            eacStatus,
            erc8004SepoliaId: cfg.erc8004SepoliaId ?? null,
            erc8004HederaId: cfg.erc8004HederaId ?? null,
            ensip25Verified,
            ensip26Context,
            ensip26McpUrl,
            ensip26A2aUrl,
            ensip28VerifiedCount: verifiedConsents,
            ensip28Chains: chainIds.map((c) => c.toString()),
            ensip31PaymentRails: prefs,
          };
        }),
      );

      return {
        status: 'live',
        rootName,
        resolverAddress,
        subregistryAddress,
        subregistryBound: boundSubreg.toLowerCase() === subregistryAddress.toLowerCase(),
        alphaEacPrunedHasRoles: alphaHasRoles,
        alphaGen2EacActiveHasRoles: gen2HasRoles,
        nodes: nodeStates,
        eacLifecycle: eacDep,
        registration: (ensDep.registration ?? {}) as Record<string, unknown>,
      };
    } catch (err: any) {
      return {
        status: 'degraded',
        error: err?.message || 'ENSv2 RPC read failed',
        rootName,
        resolverAddress,
        subregistryAddress,
        subregistryBound: false,
        alphaEacPrunedHasRoles: null,
        alphaGen2EacActiveHasRoles: null,
        nodes: [],
        eacLifecycle: eacDep,
        registration: (ensDep.registration ?? {}) as Record<string, unknown>,
      };
    }
  })();

  const [hedera, bloxchain, ens] = await Promise.all([
    hederaPromise,
    bloxchainPromise,
    ensPromise,
  ]);

  return {
    fetchedAt: new Date().toISOString(),
    hasWriteSignerInEnv,
    hedera,
    bloxchain,
    ens,
  };
}

export const SEPOLIA_UNTRUSTED_TARGET: Address =
  '0x000000000000000000000000000000000000dEaD';

export const SEPOLIA_WETH_TARGET: Address = SEPOLIA_WETH;
export const WETH_OP_TYPE: Hex = keccak256(toBytes('TREASURY_WETH_DEPOSIT'));
export const WETH_SELECTOR: Hex = WETH_DEPOSIT_SELECTOR;
export { AGENT_EAC_ROLES, REGISTRY_ABI };
