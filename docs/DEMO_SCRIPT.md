# AegisSwarm — 3:15 Demo Walkthrough Script (Human-Voiced, >=720p Screen Recording)

> Target length: **3 minutes 15 seconds** (strictly within ETHGlobal's 2–4 minute rule). Record external Chrome (`https://aegisswarm-29729555494.us-central1.run.app` or `http://localhost:3000`) with clear English narration, clicking real HashScan & Sepolia Etherscan proof links inline.

---

## Scene 1 — 0:00 to 0:45 · Problem & ENSv2 Multi-Agent Fleet Identity
- **Screen**: Mission Control Header + Left Panel (**ENSv2 Fleet & EAC Governance**).
- **Narration**:
  > "Autonomous AI agents today operate in three broken silos: ephemeral hex addresses with no lifecycle governance, unpriced API calls with opaque off-chain logs, and raw private keys with zero on-chain guardrails.
  > **AegisSwarm** unifies **ENSv2**, **Hedera**, and **Bloxchain Protocol** into one self-evolving quant and risk swarm.
  > Look at the left panel — our root identity `aegisswarm-hq.eth` is registered natively on Sepolia ENSv2 with a custom `OwnedResolver` and `UserRegistry` subregistry (`0x38e7...91AB`). Each subname — `oracle`, `alpha`, `guardian`, and `alpha-gen2` — carries live **ENSIP-25** verification linking Sepolia & Hedera ERC-8004 identities, **ENSIP-26** MCP/A2A service endpoints, **ENSIP-28** EIP-712 cross-chain Consent proofs, and **ENSIP-31** ERC-7930 multi-chain payment preferences."
- **Action (0:30)**: Click **Verify Live UserRegistry EAC Roles**. Point to `alpha.aegisswarm-hq.eth` = `PRUNED` (`hasRoles: false`) and `alpha-gen2` = `ACTIVE_EAC` (`hasRoles: true`), and open either Sepolia Etherscan EAC tx briefly.

---

## Scene 2 — 0:45 to 1:40 · Hedera x402 Agent Economy, HCS Audit & SaucerSwap V2
- **Screen**: Center Panel (**Hedera x402 Economy & DeFi**).
- **Narration**:
  > "Next, every agent sub-account settles real economic work on **Hedera Testnet**. Here you see live Mirror Node balances across our operator, `oracle`, `alpha`, and `guardian` accounts, alongside two immutable **Hedera Consensus Service** topics: our **P&L Ledger** (`0.0.11716406`) and our **Decision Audit** (`0.0.11716407`).
  > Earlier, `alpha` settled an HTTP `402` intelligence purchase via the **Blocky402** Hedera Testnet facilitator and executed a real **SaucerSwap V2** `exactInputSingle` swap from HBAR to SAUCE — verifiable directly on HashScan."
- **Action (1:15)**: Click **Trigger Live x402 Cycle (`alpha -> oracle + HCS Log`)**. Show the live JSON response containing the new Blocky402 settlement transaction ID and newly appended HCS revenue sequence ID, then click **Refresh** to show live HCS Ledger update.

---

## Scene 3 — 1:40 to 2:35 · Bloxchain On-Chain Guardrails (Allowed / Blocked / Review)
- **Screen**: Right Panel (**Bloxchain RBAC Guardrails**).
- **Narration**:
  > "How do we prevent a rogue or hallucinating agent from draining funds? Our swarm treasury is a Bloxchain **BasicAccount** (`0x9AB9...0ED0`) combining **GuardController** and **RuntimeRBAC** on Sepolia.
  > We prove all three mandatory execution paths on-chain:
  > 1. **Allowed Execution**: `ALPHA_TRADER_AGENT` signs a whitelisted Sepolia `WETH.deposit()`, executed atomically via `RISK_GUARDIAN_AGENT` meta-transaction.
  > 2. **Attack Rejected On-Chain**: When Alpha attempts to call an unwhitelisted target (`0x...dEaD`), `GuardController` deterministically reverts on-chain with `TargetNotWhitelisted`.
  > 3. **Review-Before-Settle**: Pending time-locked proposals can either be fast-tracked via dual meta-signature approve (`txId #12`) or blocked immediately by Guardian (`txId #13`)."
- **Action (2:15)**: Click **Simulate Rogue Agent Attack (`0x...dEaD`)** and point to the decoded live EVM revert `TargetNotWhitelisted`. Briefly open the reverted Sepolia Etherscan proof link in a new tab to show real on-chain enforcement.

---

## Scene 4 — 2:35 to 3:15 · Live MCP / A2A / HTTP 402 Interoperability & Close
- **Screen**: Bottom Panel (**Live Agent Protocol Endpoints**).
- **Narration**:
  > "Finally, any external agent can discover and hire AegisSwarm automatically. Clicking `/.well-known/agent-card.json` exposes our A2A card; `POST /api/mcp` serves live cross-chain tools over JSON-RPC 2.0; and `GET /api/x402/alpha-signal` returns a genuine HTTP **402 Payment Required** challenge with Blocky402 Hedera payment headers.
  > All code, contracts, and transactions were built cleanly from scratch for ETHGlobal Agentic Markets. Thanks for watching!"
- **Action (2:45–3:05)**: Click `POST /api/mcp (tools/list)`, then `GET /.well-known/agent-card.json`, then `GET /api/x402/alpha-signal (HTTP 402)` showing the live `httpStatus: 402` and `PAYMENT-REQUIRED` header.
