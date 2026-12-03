# AegisSwarm

**Governed Self-Evolving Multi-Agent Quant Economy** — built from scratch for **ETHGlobal Agentic Markets** (Dec 3–10, 2026).

AegisSwarm unifies three core layers into a single autonomous financial fleet:
1. **Hedera Testnet (Self-Funding x402 Economy + Smartest DeFi)**:
   - `Oracle Scout` monetizes live quant regime & liquidation-risk signals via **Blocky402 (`@x402/hedera`)**, while `Alpha Quant` pays for upstream data/inference over x402 and executes volatility-sized swaps on **SaucerSwap** backed by real market & headline feeds.
   - All inflows, outflows, and structured multi-agent decision traces are immutably anchored on **Hedera Consensus Service (HCS)** topics and verified on **HashScan**, with **ERC-8004** on-chain agent identity.
2. **ENSv2 on Sepolia (Identity, Discovery & Darwinian EAC Fleet Control)**:
   - Manages the agent fleet as an ENSv2 subtree with **Enhanced Access Control (EAC)** (`grantRoles` / `revokeRoles` to prune underperforming agents and regrow new generations).
   - Implements **ENSIP-25** (ERC-8004 verification), **ENSIP-26** (`agent-context` & MCP/A2A/Web endpoints), **ENSIP-28** (EIP-712 signed consent linking Bloxchain & Hedera accounts), and **ENSIP-31** (ERC-7930 payment preferences).
3. **ParticleCS / Bloxchain Protocol on Sepolia (On-Chain Guardrails)**:
   - Deploys a non-custodial governed `BasicAccount` via official `BasicFactory`, enforcing three-way separation (`ALPHA_TRADER_AGENT`, `RISK_GUARDIAN_AGENT`, `HUMAN_OWNER`).
   - Enforces whitelisted execution (**Allowed**), on-chain GuardController reverts on prompt-injected/unwhitelisted calls (**Rejected**), and time-locked **Review-before-settle** approvals.

## Repository Structure

- [docs/SPEC.md](./docs/SPEC.md) — Architecture specification & transparent AI planning artifact
- `packages/hedera-agents/` — Hedera HCS, Blocky402 x402, ERC-8004, and SaucerSwap DeFi execution
- `packages/bloxchain-guard/` — Bloxchain `BasicAccount` deployment, RBAC/Guard setup, and on-chain policy proofs
- `packages/ens-fleet/` — ENSv2 fleet registry, EAC pruning, and ENSIP-25/26/28/31 resolution
- `apps/web/` — Live Next.js Mission Control Cockpit + MCP/A2A/x402 HTTP routes
- `deployments/testnet.json` — Live verified testnet contract addresses, topic IDs, agent IDs, and tx hashes

## Setup

```bash
cp .env.example .env.local
# Populate testnet-only private keys and RPC URLs in .env.local
npm install
npm run hedera:bootstrap
npm run bloxchain:deploy
npm run ens:deploy
```

## AI Tooling Attribution

Built with transparent spec-driven AI assistance (planning spec archived in [docs/SPEC.md](./docs/SPEC.md)) alongside human architecture direction, security boundary enforcement, live testnet deployment verification, and end-to-end demo recording.
