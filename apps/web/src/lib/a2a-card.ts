import { readDeployments } from '@aegisswarm/shared';

export function buildA2AAgentCard(origin: string) {
  const dep = readDeployments();
  const hedera = (dep.hedera ?? {}) as Record<string, any>;
  const blox = (dep.bloxchain ?? {}) as Record<string, any>;
  const ens = (dep.ens ?? {}) as Record<string, any>;

  const oracleAccountId = (hedera.agents?.oracle?.accountId as string) || '0.0.11716403';

  return {
    name: 'AegisSwarm Intelligence & Risk Fleet',
    description:
      'ENSv2-named autonomous multi-agent quant & risk swarm governed on-chain by Bloxchain RBAC on Sepolia and settled over Hedera x402 (Blocky402) + HCS.',
    url: `${origin}/api/a2a`,
    version: '0.1.0',
    identity: {
      ensRoot: (ens.rootName as string) || 'aegisswarm-hq.eth',
      ensResolver: ens.resolverAddress ?? null,
      ensSubregistry: ens.subregistryAddress ?? null,
      erc8004SepoliaRegistry: ens.erc8004IdentityRegistry ?? null,
      erc8004HederaRegistry: hedera.erc8004?.registry ?? null,
      governedTreasury: blox.governedAccountAddress ?? null,
    },
    capabilities: {
      streaming: false,
      pushNotifications: false,
      x402Payments: true,
    },
    protocols: {
      mcp: `${origin}/api/mcp`,
      a2a: `${origin}/api/a2a`,
      x402: [
        {
          endpoint: `${origin}/api/x402/alpha-signal`,
          network: 'hedera:testnet',
          payTo: oracleAccountId,
          asset: '0.0.0',
          amountTinybars: '500000',
          priceHbar: 0.005,
          facilitator: 'https://api.testnet.blocky402.com',
        },
        {
          endpoint: `${origin}/api/x402/liquidation-shield`,
          network: 'hedera:testnet',
          payTo: oracleAccountId,
          asset: '0.0.0',
          amountTinybars: '200000',
          priceHbar: 0.002,
          facilitator: 'https://api.testnet.blocky402.com',
        },
      ],
    },
    skills: [
      {
        id: 'alpha-signal',
        name: 'Cross-Venue Alpha & Volatility Signal',
        description: 'Live SaucerSwap V2 liquidity regime and HBAR momentum signal metered via x402 on Hedera Testnet.',
      },
      {
        id: 'liquidation-shield',
        name: 'Pre-Trade Guardrail & Risk Shield',
        description: 'Bloxchain RBAC whitelist and HCS decision audit verification.',
      },
      {
        id: 'ens-fleet-resolution',
        name: 'ENSv2 Fleet & EAC Resolution',
        description: 'Resolves ENSIP-25/26/28/31 + EAC status across aegisswarm-hq.eth subnames.',
      },
    ],
  };
}
