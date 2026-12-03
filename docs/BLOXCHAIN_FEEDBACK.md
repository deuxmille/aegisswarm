# ParticleCS / Bloxchain Protocol Developer Feedback (`@bloxchain/sdk@2.0.2`)

> Ready to submit via the official Bloxchain Feedback Form: `https://forms.gle/DKkTisEkeEeh7nay7`

## 1. What We Built with Bloxchain
In **AegisSwarm**, our multi-agent treasury is governed by an official `@bloxchain/contracts@2.0.0` **`BasicAccount`** (`0x9AB9f294a344d4900D9283110C32dA0D3a060ED0`) cloned deterministically via Sepolia `BasicFactory` (`0xd0B7fb73518a6F02A06213c909EcB9F410C48Da8`), with **`GuardController`** enforcing per-selector target whitelists (`deposit() -> WETH9`) and **`RuntimeRBAC`** separating `OWNER_ROLE`, `BROADCASTER_ROLE`, `ALPHA_TRADER_AGENT`, and `RISK_GUARDIAN_AGENT`.

---

## 2. Specific Technical Findings & Constructive Feedback

### A. Glamsterdam Sepolia `BasicFactory` Gas (`~76.7M`) & Public RPC Caps
- **Observation**: Cloning a `BasicAccount` on post-Glamsterdam Ethereum Sepolia actually consumed **`76,742,283` gas** (`cloneTx gas: 100,000,000`). While `@bloxchain/sdk` already includes the thoughtful `basicFactorySendGasLimit` Sepolia `100M` overlay, `https://ethereum-sepolia-rpc.publicnode.com` rejects `eth_call`/`eth_estimateGas` above 50M gas with a confusing `OperationFailed()` pre-flight simulation error, whereas `https://1rpc.io/sepolia` allows the full `100M` estimation.
- **Suggestion**: Document recommended Sepolia RPC providers (or detect >50M gas simulation failures inside `BasicFactory.cloneBloxDeterministic` and automatically emit a hint to use an RPC with >80M `eth_call` cap / `simulationMode: 'lenient'`).

### B. The `EngineBlox` Caught-Inner-OOG + `eth_estimateGas` Trap (Biggest DX Discovery!)
- **Observation**: When calling `guardConfigBatchRequestAndApprove` or `roleConfigBatchRequestAndApprove` without an explicit `options.gas`, `viem` runs `eth_estimateGas`. Inside `EngineBlox._executeFromStorage`, the inner low-level `record.params.target.call{gas: gas}(txData)` is **caught**: if the inner call runs out of gas on Glamsterdam SSTOREs (~5.7M outer gas -> inner OOG returning `0x`), `_completeTransaction` emits `TxStatus.FAILED` cleanly and the **outer transaction still succeeds without reverting**. Because the outer tx doesn't revert, `eth_estimateGas` binary search settles on an outer gas limit (`~5.74M`) that is **guaranted to cause inner OOG (`InnerTransactionFailedError` with `result: 0x`)**!
- Passing `{ gasLimit: 0n }` in `TxParams` (forwarding `gasleft()`) **AND** explicit `options.gas: 15_000_000n` / `35_000_000n` (supported natively by `BaseStateMachine.js`!) fixed every batch on the first try.
- **Suggestion**:
  1. In SDK helper wrappers (`guardConfigBatchRequestAndApprove`, `roleConfigBatchRequestAndApprove`, `requestAndApproveExecution`), consider adding an automatic outer gas safety buffer or estimating the inner `target.call` gas separately whenever `options.gas` is omitted.
  2. When `waitForTransactionAndAssertInner` catches `InnerTransactionFailedError` with `raw === '0x'` and `receipt.gasUsed` is close to `tx.gas`, add a hint in the error message pointing to `options.gas` + EIP-150 63/64 forwarding!

### C. What Worked Exceptionally Well
- **`resolveHandlerForSelectors`**: Pre-flight checking `handlerForSelectors` prevented costly on-chain `HandlerForSelectorMismatch` mistakes when wiring self-referenced `deposit()` vs macro selectors (`executeWithTimeLock`, `requestAndApproveExecution`).
- **`explainError(err, { abi: ALL_ERROR_ABI })`**: Cleanly decoded `TargetNotWhitelisted(0x...dEaD, 0xd0e30db0)` and `InvalidNonce(2, 3)` during both testing and our live Mission Control UI simulator.
- **`waitForTransactionAndAssertInner`**: Saved us from ever misreading an outer receipt `"success"` with a failed inner execution — huge security win for production SDK integrators.

---

## 3. Verification Artifacts (All Live on Sepolia)
- Cloned `BasicAccount`: `0x9AB9f294a344d4900D9283110C32dA0D3a060ED0`
- GuardConfig Batch Tx: `0x8cd29667c171ba80319e0e8f6abf3a11c5db67cb4dc5b1435d24d3155558be74`
- Allowed WETH Deposit Tx: `0x2f6a36ea96d398fe5e5942325907373a0b2bfeadd485f46dc913c4c31a3b64a6`
- Blocked Attack Revert Tx (`TargetNotWhitelisted`): `0xb9bb39691e9f59600c6ed76bea1ba993786668dc991df3e69ee24737d89a3ded`
- Review-Before-Settle Approved (#12) & Cancelled (#13): `0x8187413979f796a1bfe0f1880728fe339c3019a436d762e3df5e86f448b1bfc2` / `0xfcca40e6899e965fab1cc8ecf5e6f4068587e577cfb5337449bd9d852ed9fd7e`
