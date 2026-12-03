import {
  decodeAbiParameters,
  encodeFunctionData,
  parseAbi,
  parseAbiParameters,
  type Address,
  type Hex,
} from 'viem';
import { readDeployments, updateDeployments } from '@aegisswarm/shared';
import {
  AGENT_EAC_OPERATIONAL_ROLES,
  ETH_REGISTRY_ADDRESS,
  REGISTRY_ABI,
  RESOLVER_ABI,
  ROOT_ENS_NAME,
  ROOT_LABEL,
  deployAndConfigureEnsFleet,
  dnsEncodeHex,
  getEnsSepoliaEnv,
} from './deploy.js';
import { assertErc7930TestVectors, decodeErc7930List } from './erc7930.js';
import {
  decodeAccountsChains,
  decodeChainAccounts,
  verifyEnsip28Proof,
} from './ensip28.js';

const INNER_RESOLVER_ABI = parseAbi([
  'function addr(bytes32 node) view returns (address)',
  'function text(bytes32 node, string key) view returns (string)',
  'function data(bytes32 node, string key) view returns (bytes)',
]);

export async function verifyEnsFleetLive() {
  await deployAndConfigureEnsFleet();
  assertErc7930TestVectors();

  const { publicClient } = getEnsSepoliaEnv();
  const ens = (readDeployments().ens ?? {}) as Record<string, any>;
  const resolverAddress = ens.resolverAddress as Address;
  const subregistryAddress = ens.subregistryAddress as Address;
  const nodes = ens.nodes as Record<string, any>;
  const eac = ens.eacLifecycle as Record<string, any>;

  if (!resolverAddress || !subregistryAddress || !nodes) {
    throw new Error('Missing ENS deployment fields in deployments/testnet.json');
  }

  // 1) Verify root subregistry binding on Sepolia ETHRegistry
  const onChainSubreg = await publicClient.readContract({
    address: ETH_REGISTRY_ADDRESS,
    abi: REGISTRY_ABI,
    functionName: 'getSubregistry',
    args: [ROOT_LABEL],
  });
  if (onChainSubreg.toLowerCase() !== subregistryAddress.toLowerCase()) {
    throw new Error(`ETHRegistry subregistry mismatch: ${onChainSubreg} !== ${subregistryAddress}`);
  }
  console.log('1) Verified ETHRegistry subregistry binding:', onChainSubreg);

  const resolveAddr = async (fqdn: string): Promise<Address> => {
    const dnsName = dnsEncodeHex(fqdn);
    const inner = encodeFunctionData({
      abi: INNER_RESOLVER_ABI,
      functionName: 'addr',
      args: [nodes[fqdn].namehash as Hex],
    });
    const raw = await publicClient.readContract({
      address: resolverAddress,
      abi: RESOLVER_ABI,
      functionName: 'resolve',
      args: [dnsName, inner],
    });
    const [addr] = decodeAbiParameters(parseAbiParameters('address'), raw);
    return addr;
  };

  const resolveText = async (fqdn: string, key: string): Promise<string> => {
    const dnsName = dnsEncodeHex(fqdn);
    const inner = encodeFunctionData({
      abi: INNER_RESOLVER_ABI,
      functionName: 'text',
      args: [nodes[fqdn].namehash as Hex, key],
    });
    const raw = await publicClient.readContract({
      address: resolverAddress,
      abi: RESOLVER_ABI,
      functionName: 'resolve',
      args: [dnsName, inner],
    });
    const [val] = decodeAbiParameters(parseAbiParameters('string'), raw);
    return val;
  };

  const resolveData = async (fqdn: string, key: string): Promise<Hex> => {
    const dnsName = dnsEncodeHex(fqdn);
    const inner = encodeFunctionData({
      abi: INNER_RESOLVER_ABI,
      functionName: 'data',
      args: [nodes[fqdn].namehash as Hex, key],
    });
    const raw = await publicClient.readContract({
      address: resolverAddress,
      abi: RESOLVER_ABI,
      functionName: 'resolve',
      args: [dnsName, inner],
    });
    const [val] = decodeAbiParameters(parseAbiParameters('bytes'), raw);
    return val;
  };

  const verifiedNodes: Record<string, any> = {};

  for (const fqdn of Object.keys(nodes)) {
    const cfg = nodes[fqdn];
    const resolvedAddress = await resolveAddr(fqdn);
    if (resolvedAddress.toLowerCase() !== cfg.primaryAddress.toLowerCase()) {
      throw new Error(`Forward addr mismatch for ${fqdn}: ${resolvedAddress} !== ${cfg.primaryAddress}`);
    }

    // ENSIP-25 check (all subnames have Sepolia ERC-8004, oracle/alpha also have Hedera ERC-8004)
    const ensip25SepoliaKey = cfg.textRecordKeys.find((k: string) =>
      k.startsWith('agent-registration[0x0001000003aa36a7'),
    );
    const ensip25HederaKey = cfg.textRecordKeys.find((k: string) =>
      k.startsWith('agent-registration[0x00010000020128'),
    );
    const ensip25SepoliaVal = ensip25SepoliaKey
      ? await resolveText(fqdn, ensip25SepoliaKey)
      : null;
    const ensip25HederaVal = ensip25HederaKey
      ? await resolveText(fqdn, ensip25HederaKey)
      : null;
    if (ensip25SepoliaKey && ensip25SepoliaVal !== '1') {
      throw new Error(`ENSIP-25 Sepolia check failed for ${fqdn}`);
    }
    if (ensip25HederaKey && ensip25HederaVal !== '1') {
      throw new Error(`ENSIP-25 Hedera check failed for ${fqdn}`);
    }

    // ENSIP-26 check
    const [agentCtx, mcpUrl, a2aUrl, role] = await Promise.all([
      resolveText(fqdn, 'agent-context'),
      resolveText(fqdn, 'agent-endpoint[mcp]'),
      resolveText(fqdn, 'agent-endpoint[a2a]'),
      resolveText(fqdn, 'com.aegisswarm.role'),
    ]);
    if (!agentCtx || !mcpUrl.includes('/api/mcp') || !a2aUrl.includes('/api/a2a')) {
      throw new Error(`ENSIP-26 endpoint check failed for ${fqdn}`);
    }

    // ENSIP-28 check: verify chains, addresses, and EIP-712 Consent signatures
    const chainsBlob = await resolveData(fqdn, 'accounts-chains');
    const chains = decodeAccountsChains(chainsBlob);
    let verifiedConsentCount = 0;
    for (const cid of chains) {
      const acctsBlob = await resolveData(fqdn, `accounts[${cid}]`);
      const accts = decodeChainAccounts(acctsBlob);
      for (const acct of accts) {
        const proofBlob = await resolveData(fqdn, `accounts[${cid}][${acct.toLowerCase()}]`);
        const check = await verifyEnsip28Proof({
          ensName: fqdn,
          accountChainId: cid,
          account: acct,
          encodedProof: proofBlob,
        });
        if (!check.valid) {
          throw new Error(`ENSIP-28 EIP-712 Consent failed for ${fqdn} chain=${cid} acct=${acct}`);
        }
        verifiedConsentCount++;
      }
    }

    // ENSIP-31 payment-preference check
    const prefBlob = await resolveData(fqdn, 'payment-preference');
    const prefs = decodeErc7930List(prefBlob);
    if (prefs.length < 3 || prefs[0].chainId !== 296n) {
      throw new Error(`ENSIP-31 payment-preference check failed for ${fqdn}`);
    }

    verifiedNodes[fqdn] = {
      resolvedAddress,
      role,
      ensip25SepoliaVerified: Boolean(ensip25SepoliaVal === '1'),
      ensip25HederaVerified: Boolean(ensip25HederaVal === '1'),
      ensip26McpUrl: mcpUrl,
      ensip28VerifiedConsents: verifiedConsentCount,
      ensip31PaymentRails: prefs.length,
    };
    console.log(
      `2) Verified ${fqdn} -> addr=${resolvedAddress}, ENSIP-28 consents=${verifiedConsentCount}, ENSIP-31 rails=${prefs.length}`,
    );
  }

  // 3) Live ENSv2 UserRegistry EAC check (alpha pruned=false, alpha-gen2 active=true)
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
  const [alphaRes, gen2Res] = await Promise.all([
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
  const targetAgent = eac.targetAgent as Address;
  const [alphaHasRoles, gen2HasRoles] = await Promise.all([
    publicClient.readContract({
      address: subregistryAddress,
      abi: REGISTRY_ABI,
      functionName: 'hasRoles',
      args: [alphaRes, AGENT_EAC_OPERATIONAL_ROLES, targetAgent],
    }),
    publicClient.readContract({
      address: subregistryAddress,
      abi: REGISTRY_ABI,
      functionName: 'hasRoles',
      args: [gen2Res, AGENT_EAC_OPERATIONAL_ROLES, targetAgent],
    }),
  ]);
  if (alphaHasRoles !== false || gen2HasRoles !== true) {
    throw new Error(
      `EAC Prune & Regrow mismatch: alpha.hasRoles=${alphaHasRoles}, alpha-gen2.hasRoles=${gen2HasRoles}`,
    );
  }
  console.log(
    `3) Verified ENSv2 EAC Prune & Regrow: alpha.${ROOT_ENS_NAME}=${alphaHasRoles}, alpha-gen2.${ROOT_ENS_NAME}=${gen2HasRoles}`,
  );

  updateDeployments('ens', {
    verification: {
      verifiedAt: new Date().toISOString(),
      erc7930VectorsPassed: true,
      subregistryBound: true,
      nodes: verifiedNodes,
      eacVerified: {
        alphaPrunedHasRoles: alphaHasRoles,
        alphaGen2ActiveHasRoles: gen2HasRoles,
      },
    },
  });

  console.log('ENS_E2E_VERIFIED=OK');
}

verifyEnsFleetLive().catch((err) => {
  console.error('verifyEnsFleetLive failed:', err);
  process.exit(1);
});
