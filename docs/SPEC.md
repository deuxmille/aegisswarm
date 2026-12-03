# AegisSwarm — Architecture & Execution Specification

> **Classic Track Compliance**: Hacking & repository initialization began strictly after official kickoff (`2026-12-04 01:00 CST` / `2026-12-03 12:00 PM EST`). All code, smart contract interactions, and specs in this repository are built from scratch during ETHGlobal Agentic Markets (Dec 3–10, 2026).

---

## 1. Project Positioning & Sponsor Matrix

- **Project Name**: **AegisSwarm** — *Governed Self-Evolving Multi-Agent Quant Economy*
- **Track**: `Building from Scratch` (Classic Track)
- **Target Partner Integrations (3 Slots + Finalist)**:
  1. **Hedera** (`Most Profitable Agent` + `Smartest DeFi Agent`): Autonomous self-funding quant & alpha service economy using `@x402/hedera` + Blocky402 (`https://api.testnet.blocky402.com`), Hedera Consensus Service (HCS) immutable revenue/cost ledger and DeFi decision audit trail, SaucerSwap on-chain execution, and ERC-8004 agent identity on Hedera Testnet.
  2. **ENS (ENSv2)** (`Best Integration of AI Agents with ENSv2`): Sepolia ENSv2 hierarchical fleet subnames (`oracle`, `alpha`, `guardian`, plus spawned generations), Enhanced Access Control (EAC) evolutionary pruning & regrowth (`revokeRoles` / `grantRoles`), and full on-chain support for ENSIP-25, ENSIP-26 (`agent-context`, MCP/A2A/Web endpoints), ENSIP-28 (EIP-712 consent proofs linking Hedera & Bloxchain accounts), and ENSIP-31 (ERC-7930 payment preferences).
  3. **ParticleCS (Bloxchain Protocol)** (`Best Governed Agentic App with Bloxchain Protocol`): Non-custodial governed `BasicAccount` deployed from official Sepolia `BasicFactory` (`0xd0b7fb73518a6f02a06213c909ecb9f410c48da8`), programmatic `RuntimeRBAC` + `GuardController` multi-actor separation (`ALPHA_TRADER_AGENT`, `RISK_GUARDIAN_AGENT`, `HUMAN_OWNER`), and verifiable on-chain **Allowed**, **Rejected (GuardController Revert)**, and **Review-before-settle** time-lock flows.

---

## 2. Live-Verified Testnet Contracts & Infrastructure (2026-12-03 / 12-04)

| Network | Protocol / Component | Official Address / ID / Endpoint |
| :--- | :--- | :--- |
| **Ethereum Sepolia** (`11155111`) | ENSv2 `ETHRegistry` | `0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4` |
| **Ethereum Sepolia** (`11155111`) | ENSv2 `ETHRegistrar` | `0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3` |
| **Ethereum Sepolia** (`11155111`) | ERC-8004 `IdentityRegistry` | `0x8004A818BFB912233c491871b3d84c89A494BD9e` |
| **Ethereum Sepolia** (`11155111`) | ERC-8004 `ReputationRegistry` | `0x8004B663056A597Dffe9eCcC1965A193B7388713` |
| **Ethereum Sepolia** (`11155111`) | Bloxchain `BasicFactory` (`createx-v1.1.0`) | `0xd0b7fb73518a6f02a06213c909ecb9f410c48da8` |
| **Hedera Testnet** (`296`) | ERC-8004 `IdentityRegistry` | `0x8004A818BFB912233c491871b3d84c89A494BD9e` |
| **Hedera Testnet** | Blocky402 Facilitator | `https://api.testnet.blocky402.com` |
| **Hedera Testnet** | SaucerSwap V2 Router | `0.0.1414040` (`0x0000000000000000000000000000000000159398`) |
| **Hedera Testnet** | WHBAR / Circle Testnet USDC | `0.0.15058` / `0.0.429274` |

---

## 3. Three-Layer Architecture

```mermaid
flowchart TD
    UserOrPeer["External Agent / User / Peer Team"] -->|"1. Resolve ENSIP-26 MCP/A2A & ENSIP-31 Payment Pref"| ENSFleet["Layer 1: ENSv2 Fleet Control Plane (Sepolia + ERC-8004)"]
    ENSFleet -->|"ENSIP-25 Verify agentId & ENSIP-28 EIP-712 Account Proofs"| OracleAgent["Oracle Scout Agent (oracle.aegisswarm.eth)"]
    UserOrPeer -->|"2. Request Alpha/Risk Signal -> HTTP 402 -> Blocky402 x402 Pay"| OracleAgent
    OracleAgent -->|"Revenue + Live Market & News Feed"| AlphaAgent["Alpha Quant Agent (alpha.aegisswarm.eth)"]
    AlphaAgent -->|"3. Pay Compute/Data via x402 Client"| Blocky["Blocky402 Facilitator (hedera:testnet)"]
    AlphaAgent -->|"4. Propose Rebalance / Trade Action"| Guard["Layer 2: Bloxchain Governed Account (Sepolia BasicFactory)"]
    Guard -->|"Allowed: Whitelisted & Within Cap"| Saucer["Layer 3: SaucerSwap Router on Hedera Testnet"]
    Guard -->|"Rogue/Over-Limit -> GuardController Revert (Rejected)"| Cockpit["Next.js Live Mission Control Cockpit (Public URL)"]
    Guard -->|"Sensitive Move -> Time-Lock Queue (Review-Before-Settle)"| GuardianAgent["Risk Guardian / Human Owner (guardian.aegisswarm.eth)"]
    GuardianAgent -->|"Approve or Cancel"| Guard
    Saucer -->|"Tx Hash"| HCS["Hedera HCS Topics: Revenue/Cost Ledger & Decision Audit"]
    Blocky -->|"Settlement Receipt"| HCS
    HCS -->|"HashScan Proofs & Real-Time Net PnL"| Cockpit
    Cockpit -->|"Drawdown Breach -> ENSv2 EAC revokeRoles (Prune) & grantRoles (Regrow)"| ENSFleet
```

---

## 4. Monorepo Layout & Spec-Driven AI Attribution

- `docs/SPEC.md` — Architecture specification & transparent AI workflow log
- `packages/hedera-agents/` — Hedera Testnet HCS ledger/decision topics, Blocky402 x402 server & client, ERC-8004 identity registration, SaucerSwap DeFi executor
- `packages/bloxchain-guard/` — `@bloxchain/sdk` + `@bloxchain/contracts` `BasicAccount` deployer, `RuntimeRBAC` + `GuardController` programmatic policy engine, Allowed/Rejected/Review-before-settle runners
- `packages/ens-fleet/` — ENSv2 Sepolia subname & EAC pruning controller + ENSIP-25/26/28/31 encoders & live RPC resolver
- `apps/web/` — Next.js App Router real-time Mission Control Cockpit, `/api/mcp`, `/api/a2a`, and `/api/x402/*` endpoints
