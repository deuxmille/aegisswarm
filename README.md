# AegisSwarm

**Governed Self-Evolving Multi-Agent Quant & Risk Economy** — built from scratch for **ETHGlobal Agentic Markets** (Dec 3–10, 2026).

AegisSwarm unifies **ENSv2 Identity & Darwinian Fleet Control** (Sepolia), **Hedera Autonomous Agent Commerce** (`x402` via Blocky402, immutable HCS audit logs, ERC-8004, and SaucerSwap V2 execution on Hedera Testnet), and **Bloxchain Protocol On-Chain Guardrails** (`BasicAccount`, `GuardController`, `RuntimeRBAC` on Sepolia) inside a single real-time Next.js Mission Control Cockpit with native **MCP**, **A2A**, and **HTTP 402** endpoints.

## Empirical Verification & No-Wallet Live Judge Highlights

| Capability | Verified Measurement (Testnet Mainstream Proof) | Live Judge Access (No Wallet Needed) |
|---|---|---|
| **Rogue Agent Blocking (`GuardController`)** | Unwhitelisted call (`0x...dEaD`) **100% blocked on-chain** with deterministic `TargetNotWhitelisted` revert ([Proof Tx](https://sepolia.etherscan.io/tx/0xb9bb39691e9f59600c6ed76bea1ba993786668dc991df3e69ee24737d89a3ded)) vs. dual-role Allowed `WETH.deposit()` ([Proof Tx](https://sepolia.etherscan.io/tx/0x2f6a36ea96d398fe5e5942325907373a0b2bfeadd485f46dc913c4c31a3b64a6)) & Review Approve `#12` / Cancel `#13` | Click **Simulate Rogue Agent Attack** in the cockpit (`POST /api/actions/simulate-attack`) |
| **ENSv2 Native Fleet & ENSIP-25/26/28/31** | **15/15 cross-chain EIP-712 `Consent` proofs** verified across Sepolia (`11155111`) & Hedera (`296`) + **3 ERC-7930** `payment-preference` rails + dual ERC-8004 identities (`#11519`–`#11522` & Hedera `#207`/`#208`) | Live read directly from Sepolia `OwnedResolver` (`GET /api/overview`) |
| **ENSv2 EAC Pruning & Regrowth** | Live `UserRegistry` role rotation: `alpha.aegisswarm-hq.eth` **pruned (`hasRoles = false`)** -> `alpha-gen2` **active (`hasRoles = true`)** | Click **Verify Live UserRegistry EAC Roles** (`POST /api/actions/ens-eac`) |
| **Hedera x402 + SaucerSwap V2 + HCS** | Live `0.1 HBAR -> SAUCE` swap (`0.0.1414040`), live Blocky402 `x402` settlements, and immutable HCS P&L Ledger (`0.0.11716406`) + Decision Audit (`0.0.11716407`) | Probe `POST /api/mcp`, `GET /.well-known/agent-card.json`, and `GET /api/x402/alpha-signal` (HTTP `402`) directly in the browser |

---

## System Architecture

```mermaid
flowchart LR
  subgraph ENS["Sepolia ENSv2 Identity & EAC Fleet"]
    Root["aegisswarm-hq.eth (OwnedResolver)"]
    Subreg["UserRegistry Subregistry (EAC)"]
    OracleName["oracle.aegisswarm-hq.eth"]
    AlphaOld["alpha.aegisswarm-hq.eth (PRUNED)"]
    AlphaNew["alpha-gen2.aegisswarm-hq.eth (ACTIVE)"]
    GuardianName["guardian.aegisswarm-hq.eth"]
    Root --> Subreg
    Subreg --> OracleName
    Subreg -->|revokeRoles| AlphaOld
    Subreg -->|grantRoles| AlphaNew
    Subreg --> GuardianName
  end

  subgraph Hedera["Hedera Testnet Economy & DeFi"]
    X402["Blocky402 Facilitator (hedera:testnet)"]
    HCSLedger["HCS P&L Ledger (0.0.11716406)"]
    HCSAudit["HCS Decision Audit (0.0.11716407)"]
    Saucer["SaucerSwap V2 Router (0.0.1414040)"]
    X402 --> HCSLedger
    Saucer --> HCSAudit
  end

  subgraph Blox["Sepolia Bloxchain Protocol Guardrails"]
    Vault["Governed BasicAccount (0x9AB9...0ED0)"]
    Guard["GuardController Whitelist (WETH.deposit)"]
    RBAC["RuntimeRBAC (Owner / Alpha / Guardian)"]
    Vault --> Guard
    Vault --> RBAC
  end

  OracleName <-->|ENSIP-25/26/28/31 + MCP/A2A| X402
  AlphaNew <-->|Meta-Tx Propose / Sign| Guard
  GuardianName <-->|Approve / Cancel / Shield| RBAC
```

---

## Live Verified On-Chain Proofs (`deployments/testnet.json`)

### 1. ENSv2 on Ethereum Sepolia (ENSIP-25 / 26 / 28 / 31 + EAC)
| Component / Proof | Identifier / Status | Explorer Proof |
|---|---|---|
| Root ENSv2 Name | `aegisswarm-hq.eth` | [Reveal Tx](https://sepolia.etherscan.io/tx/0xf425168e8303f125050ffa9bbf9259489b0cbd83592c4d3a1e6945fce19bce87) |
| Custom `OwnedResolver` (`PermissionedResolver`) | `0x07EeFEe3AAc0ec24E0C1e43749656d6146Fe399e` | [Sepolia Etherscan](https://sepolia.etherscan.io/address/0x07EeFEe3AAc0ec24E0C1e43749656d6146Fe399e) |
| `UserRegistry` Subregistry | `0x38e732616671D6c4764ed510828fb290BE3091AB` (bound to `ETHRegistry`) | [Deploy Tx](https://sepolia.etherscan.io/tx/0x34d4c55ec3275025363154e986d10710d6c094eb548f4579543e0fac69819e4c) · [Bind Tx](https://sepolia.etherscan.io/tx/0x5272efec4aec8cbaea9cfddfcbb662a10f364f910156c11b18d5bdb48b2bdc12) |
| Subnames + Sepolia ERC-8004 IDs | `oracle` (`#11519`), `alpha` (`#11520`), `guardian` (`#11521`), `alpha-gen2` (`#11522`) | [Registry `0x8004A8...BD9e`](https://sepolia.etherscan.io/address/0x8004A818BFB912233c491871b3d84c89A494BD9e) |
| EAC Prune (`alpha.aegisswarm-hq.eth`) | `hasRoles = false` (`revokeRoles`) | [Prune Tx](https://sepolia.etherscan.io/tx/0x0b702b7d4cd54c5c1e147d9e90684cf4aba8ec9b73aa35086e8dd133c7ca96a5) |
| EAC Regrow (`alpha-gen2.aegisswarm-hq.eth`) | `hasRoles = true` (`grantRoles`) | [Regrow Tx](https://sepolia.etherscan.io/tx/0xd80c38dd6a7c73d436417ecca746024f9a44777dc5f76cede3a55f953f91fd7a) |

### 2. Hedera Testnet (x402 Blocky402, HCS, ERC-8004, SaucerSwap V2)
| Component / Proof | Identifier / Result | HashScan Link |
|---|---|---|
| Operator / Sub-Agents | `0.0.11708715` / `oracle: 0.0.11716403`, `alpha: 0.0.11716404`, `guardian: 0.0.11716405` | [Operator Account](https://hashscan.io/testnet/account/0.0.11708715) · [Oracle](https://hashscan.io/testnet/account/0.0.11716403) |
| HCS P&L Ledger Topic | `0.0.11716406` (Mirror Node verified) | [Topic on HashScan](https://hashscan.io/testnet/topic/0.0.11716406) |
| HCS Decision Audit Topic | `0.0.11716407` (Mirror Node verified) | [Topic on HashScan](https://hashscan.io/testnet/topic/0.0.11716407) |
| Hedera ERC-8004 Agent IDs | `oracle: #207`, `alpha: #208` | [Oracle NFT Tx](https://hashscan.io/testnet/transaction/0x9b8780a6bb105cf8aea61e2dd38fd8bfbdd35fc5b7e999e91858929587f840c9) · [Alpha NFT Tx](https://hashscan.io/testnet/transaction/0xa82524e9174ca10e8aa3f92938f35280e8c05706fc3cd8cf409827580709f87b) |
| Blocky402 x402 Settlements | Cost (`alpha` -> `oracle`) & Live Cockpit Signal Revenue -> HCS | [Initial x402 Tx](https://hashscan.io/testnet/transaction/0.0.7162784@1796318638.019170822) · [Live API x402 Tx](https://hashscan.io/testnet/transaction/0.0.7162784@1796321339.164145208) |
| SaucerSwap V2 Swap (`exactInputSingle`) | `0.1 HBAR -> SAUCE` via Router `0.0.1414040` + HCS Audit Seq #1 | [Swap Tx on HashScan](https://hashscan.io/testnet/transaction/0x9e95a2a51447f5d5d0a37d4a12b4744da9bf7914e8cc65f5c7313f9aaa8a1427) |

### 3. ParticleCS / Bloxchain Protocol on Ethereum Sepolia
| Guardrail / Flow | Contract / Outcome | Sepolia Etherscan |
|---|---|---|
| Governed `BasicAccount` (`BasicFactory` clone) | `0x9AB9f294a344d4900D9283110C32dA0D3a060ED0` (`86,400s` timelock) | [Address](https://sepolia.etherscan.io/address/0x9AB9f294a344d4900D9283110C32dA0D3a060ED0) · [Clone Tx](https://sepolia.etherscan.io/tx/0xce0aa81db750be56cf8d5a6a7550ae888a84ba5c37cb691a080929879db94c40) |
| Guard & RBAC Configuration Batches | Whitelisted `WETH.deposit()`, separated `ALPHA_TRADER_AGENT` & `RISK_GUARDIAN_AGENT` | [Guard Batch](https://sepolia.etherscan.io/tx/0x8cd29667c171ba80319e0e8f6abf3a11c5db67cb4dc5b1435d24d3155558be74) · [RBAC 1](https://sepolia.etherscan.io/tx/0xfd41835160a708ff74844c66e69991e3dfab56c6cf850e3f73191cdb702cf66f) · [RBAC 2](https://sepolia.etherscan.io/tx/0x3a841b04ffdff3f1ff4f35c3935c3b3be5158738fe21dfda7c81860aa8b08022) |
| **Allowed** Meta-Tx Execution | Alpha proposes `WETH.deposit()`, Guardian broadcasts (`+100000000000000` WETH wei) | [Allowed Tx](https://sepolia.etherscan.io/tx/0x2f6a36ea96d398fe5e5942325907373a0b2bfeadd485f46dc913c4c31a3b64a6) |
| **Rejected** Unwhitelisted Attack | Calls `0x...dEaD` -> deterministic EVM revert `TargetNotWhitelisted` | [Reverted Proof Tx](https://sepolia.etherscan.io/tx/0xb9bb39691e9f59600c6ed76bea1ba993786668dc991df3e69ee24737d89a3ded) |
| **Review-Before-Settle** Approve & Cancel | Dual-sig approve `txId #12` & Guardian cancel `txId #13` | [Approve Tx](https://sepolia.etherscan.io/tx/0x8187413979f796a1bfe0f1880728fe339c3019a436d762e3df5e86f448b1bfc2) · [Cancel Tx](https://sepolia.etherscan.io/tx/0xfcca40e6899e965fab1cc8ecf5e6f4068587e577cfb5337449bd9d852ed9fd7e) |

---

## Agent API Endpoints (`apps/web`)
| Route | Protocol | Purpose |
|---|---|---|
| `GET /api/overview` | REST JSON | Live cross-chain state across Mirror Node, Sepolia Bloxchain, and Sepolia ENSv2 |
| `POST /api/mcp` | MCP JSON-RPC 2.0 | Exposes `get_fleet_status`, `resolve_agent_ens`, `query_hedera_ledger`, `inspect_bloxchain_guardrails` |
| `GET / POST /api/a2a` & `GET /.well-known/agent-card.json` | A2A Discovery & Tasks | Agent Card + paid x402 endpoint discovery |
| `GET /api/x402/alpha-signal` | HTTP 402 (`@x402/hedera`) | `0.005 HBAR` paid SaucerSwap regime signal settled via Blocky402 + logged to HCS |
| `GET /api/x402/liquidation-shield` | HTTP 402 (`@x402/hedera`) | `0.002 HBAR` paid Bloxchain & ENSv2 EAC risk attestation via Blocky402 + logged to HCS |
| `POST /api/actions/simulate-attack` | Live `eth_call` | Live Sepolia simulation showing decoded `TargetNotWhitelisted` revert |

---

## Local Setup & Verification

```bash
cp .env.example .env.local
# Populate testnet-only keys in .env.local (never committed to git)

npm install

# Run full live E2E checks across all 3 chains / protocols
npm run hedera:verify
npm run bloxchain:verify
npm run ens:verify

# Build and start Mission Control Cockpit
npm run build -w apps/web
npm run dev -w apps/web
```

- [docs/SPEC.md](./docs/SPEC.md) — Architecture specification
- [docs/DEMO_SCRIPT.md](./docs/DEMO_SCRIPT.md) — 3:15 walkthrough recording script
- [docs/BLOXCHAIN_FEEDBACK.md](./docs/BLOXCHAIN_FEEDBACK.md) — ParticleCS / Bloxchain developer feedback
- `deployments/testnet.json` — Canonical live testnet registry & transaction index

---

## ETHGlobal AI Attribution Disclosure

All smart contract integrations, TypeScript SDK clients, verification scripts, and the Mission Control Next.js web application were engineered and deployed **from scratch strictly after hackathon kickoff (`Dec 3, 2026 12:00 PM EST`)** with transparent AI coding assistance (Google Antigravity / Gemini) directed by human architecture design, testnet operational key management, and live on-chain verification across Ethereum Sepolia and Hedera Testnet.
