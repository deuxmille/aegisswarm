import {
  ALL_ERROR_ABI,
  GuardController,
  GUARD_CONTROLLER_FUNCTION_SELECTORS,
  MetaTransactionSigner,
  TxAction,
  TxStatus,
  explainError,
  metaTxDeadlineFor,
} from '@bloxchain/sdk';
import { basicAccountAbi } from '@bloxchain/sdk/abi';
import {
  encodeFunctionData,
  parseAbi,
  parseEther,
  type Address,
  type Hex,
} from 'viem';
import { updateDeployments } from '@aegisswarm/shared';
import {
  SEPOLIA_WETH_ADDRESS,
  UNTRUSTED_ATTACK_TARGET,
  WETH_DEPOSIT_OPERATION_TYPE,
  WETH_DEPOSIT_SELECTOR,
  ensureSignerSepoliaGas,
  sepoliaTxUrl,
} from './config.js';
import { deployAndConfigureBloxchain } from './deploy.js';

const ERC20_BAL_ABI = parseAbi([
  'function balanceOf(address owner) view returns (uint256)',
]);

export async function verifyBloxchainGuardrails() {
  await deployAndConfigureBloxchain();
  const ctx = await ensureSignerSepoliaGas();
  const {
    publicClient,
    chain,
    ownerAccount,
    alphaAccount,
    guardianAccount,
    ownerKey,
    alphaKey,
    ownerWallet,
    alphaWallet,
    guardianWallet,
  } = ctx;

  const { readDeployments } = await import('@aegisswarm/shared');
  const blox = readDeployments().bloxchain as Record<string, any>;
  const accountAddress = blox.governedAccountAddress as Address;

  const guardAlpha = new GuardController(
    publicClient,
    alphaWallet,
    accountAddress,
    chain,
    alphaAccount.address,
  );
  const guardGuardian = new GuardController(
    publicClient,
    guardianWallet,
    accountAddress,
    chain,
    guardianAccount.address,
  );
  const guardOwner = new GuardController(
    publicClient,
    ownerWallet,
    accountAddress,
    chain,
    ownerAccount.address,
  );
  const metaSigner = new MetaTransactionSigner(
    publicClient,
    alphaWallet,
    accountAddress,
    chain,
  );
  const metaSignerOwner = new MetaTransactionSigner(
    publicClient,
    ownerWallet,
    accountAddress,
    chain,
  );

  // 1. ALLOWED ACTION: Alpha signs whitelisted SEPOLIA_WETH.deposit(), Guardian (Broadcaster) executes
  console.log('1) Executing ALLOWED ACTION (whitelisted Sepolia WETH.deposit)...');
  const wethBefore = await publicClient.readContract({
    address: SEPOLIA_WETH_ADDRESS,
    abi: ERC20_BAL_ABI,
    functionName: 'balanceOf',
    args: [accountAddress],
  });

  const depositVal = parseEther('0.0001');
  const deadline1 = await metaTxDeadlineFor(publicClient, 600n);
  const metaParams1 = await guardAlpha.createMetaTxParams(
    accountAddress,
    GUARD_CONTROLLER_FUNCTION_SELECTORS.REQUEST_AND_APPROVE_EXECUTION_SELECTOR,
    TxAction.SIGN_META_REQUEST_AND_APPROVE,
    deadline1,
    50_000_000_000n,
    alphaAccount.address,
  );
  const unsignedAllowed = await metaSigner.createUnsignedMetaTransactionForNew(
    {
      requester: alphaAccount.address,
      target: SEPOLIA_WETH_ADDRESS,
      value: depositVal,
      gasLimit: 0n,
      operationType: WETH_DEPOSIT_OPERATION_TYPE,
      executionSelector: WETH_DEPOSIT_SELECTOR,
      executionParams: '0x',
    },
    metaParams1,
  );
  const signedAllowed = await metaSigner.signMetaTransaction(
    unsignedAllowed,
    alphaAccount.address,
    alphaKey,
  );
  const allowedRes = await guardGuardian.requestAndApproveExecution(
    signedAllowed,
    { from: guardianAccount.address, gasPrice: '50000000', gas: 5_000_000n },
  );
  await guardGuardian.waitForTransactionAndAssertInner(allowedRes, {
    abi: ALL_ERROR_ABI,
  });

  const wethAfter = await publicClient.readContract({
    address: SEPOLIA_WETH_ADDRESS,
    abi: ERC20_BAL_ABI,
    functionName: 'balanceOf',
    args: [accountAddress],
  });
  if (wethAfter <= wethBefore) {
    throw new Error(`Expected WETH balance increase, before=${wethBefore}, after=${wethAfter}`);
  }
  console.log('   ALLOWED ACTION verified! Tx:', allowedRes.hash, 'WETH gained:', (wethAfter - wethBefore).toString());

  // 2. REJECTED ACTION: Rogue Alpha attempts unwhitelisted UNTRUSTED_ATTACK_TARGET -> GuardController reverts on-chain!
  console.log('2) Simulating & sending on-chain REJECTED ACTION (unwhitelisted target attack)...');
  let rejectedReason = 'GuardController rejected unwhitelisted target';
  try {
    await publicClient.simulateContract({
      address: accountAddress,
      abi: basicAccountAbi,
      functionName: 'executeWithTimeLock',
      args: [
        UNTRUSTED_ATTACK_TARGET,
        0n,
        WETH_DEPOSIT_SELECTOR,
        '0x',
        100_000n,
        WETH_DEPOSIT_OPERATION_TYPE,
      ],
      account: alphaAccount.address,
    });
    throw new Error('Unexpected: unwhitelisted simulation did not revert!');
  } catch (err) {
    const explained = explainError(err, { abi: ALL_ERROR_ABI });
    rejectedReason = `${explained.kind}: ${explained.errorName} (${explained.message})`;
    console.log('   Pre-flight revert decoded:', rejectedReason);
  }

  // Send raw tx with explicit gas limit so Etherscan records an actual reverted tx proof on-chain
  const attackCalldata = encodeFunctionData({
    abi: basicAccountAbi,
    functionName: 'executeWithTimeLock',
    args: [
      UNTRUSTED_ATTACK_TARGET,
      0n,
      WETH_DEPOSIT_SELECTOR,
      '0x',
      100_000n,
      WETH_DEPOSIT_OPERATION_TYPE,
    ],
  });
  const rejectedTxHash = await alphaWallet.sendTransaction({
    to: accountAddress,
    data: attackCalldata,
    gas: 1_500_000n,
    maxFeePerGas: 50_000_000n,
    maxPriorityFeePerGas: 50_000_000n,
  });
  const rejectedReceipt = await publicClient.waitForTransactionReceipt({
    hash: rejectedTxHash,
  });
  if (rejectedReceipt.status !== 'reverted') {
    throw new Error(`Expected rejected tx to revert on-chain, got ${rejectedReceipt.status}`);
  }
  console.log('   REJECTED ACTION on-chain revert verified! Tx:', rejectedTxHash);

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const waitRetry = async <T>(label: string, fn: () => Promise<T>, tries = 8): Promise<T> => {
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

  // 3. REVIEW-BEFORE-SETTLE:
  // 3a) Alpha proposes time-locked execution -> lands PENDING -> Owner + Guardian approve via MetaTx
  console.log('3a) Creating time-locked request for Guardian/Owner Review-Before-Settle APPROVE...');
  const pendingBeforeA = await guardOwner.getPendingTransactions(ownerAccount.address);
  const reqApproveRes = await guardAlpha.executeWithTimeLock(
    SEPOLIA_WETH_ADDRESS,
    depositVal,
    WETH_DEPOSIT_SELECTOR,
    '0x',
    0n,
    WETH_DEPOSIT_OPERATION_TYPE,
    { from: alphaAccount.address, gasPrice: '50000000', gas: 5_000_000n },
  );
  const reqApproveReceipt = await reqApproveRes.wait();
  const txIdToApprove = await waitRetry('pending txIdToApprove', async () => {
    const ids = await guardOwner.getPendingTransactions(ownerAccount.address);
    if (ids.length <= pendingBeforeA.length) {
      throw new Error('pending ids not updated across replicas yet');
    }
    const id = ids[ids.length - 1];
    const rec = await guardOwner.getTransaction(id, ownerAccount.address);
    if (Number(rec.status) !== TxStatus.PENDING) {
      throw new Error(`Expected PENDING status, got ${rec.status}`);
    }
    return id;
  });

  const { signedApprove } = await waitRetry('sign approve meta-tx', async () => {
    const deadlineApprove = await metaTxDeadlineFor(publicClient, 600n);
    const metaParamsApprove = await guardOwner.createMetaTxParams(
      accountAddress,
      GUARD_CONTROLLER_FUNCTION_SELECTORS.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR,
      TxAction.SIGN_META_APPROVE,
      deadlineApprove,
      50_000_000_000n,
      ownerAccount.address,
    );
    const unsignedApprove = await metaSignerOwner.createUnsignedMetaTransactionForExisting(
      txIdToApprove,
      metaParamsApprove,
    );
    const signed = await metaSignerOwner.signMetaTransaction(
      unsignedApprove,
      ownerAccount.address,
      ownerKey,
    );
    return { signedApprove: signed };
  });
  const approveRes = await waitRetry('approveTimeLockExecutionWithMetaTx', async () => {
    return await guardGuardian.approveTimeLockExecutionWithMetaTx(
      signedApprove,
      { from: guardianAccount.address, gasPrice: '50000000', gas: 5_000_000n },
    );
  });
  await guardGuardian.waitForTransactionAndAssertInner(approveRes, {
    abi: ALL_ERROR_ABI,
  });
  console.log('   Review-Before-Settle APPROVED on-chain! Tx:', approveRes.hash, 'txId:', txIdToApprove.toString());

  // 3b) Alpha proposes second time-locked request -> lands PENDING -> Guardian cancels on-chain!
  console.log('3b) Creating second time-locked request for Guardian CANCEL...');
  const pendingBeforeB = await waitRetry('pendingBeforeB', async () => {
    return await guardOwner.getPendingTransactions(ownerAccount.address);
  });
  const reqCancelRes = await guardAlpha.executeWithTimeLock(
    SEPOLIA_WETH_ADDRESS,
    depositVal,
    WETH_DEPOSIT_SELECTOR,
    '0x',
    0n,
    WETH_DEPOSIT_OPERATION_TYPE,
    { from: alphaAccount.address, gasPrice: '50000000', gas: 5_000_000n },
  );
  await reqCancelRes.wait();
  const txIdToCancel = await waitRetry('pending txIdToCancel', async () => {
    const ids = await guardOwner.getPendingTransactions(ownerAccount.address);
    const candidate = ids.find((id) => id > txIdToApprove && !pendingBeforeB.includes(id)) ?? ids[ids.length - 1];
    if (candidate === undefined || candidate <= txIdToApprove) {
      throw new Error('second pending txId not visible across replicas yet');
    }
    const rec = await guardOwner.getTransaction(candidate, ownerAccount.address);
    if (Number(rec.status) !== TxStatus.PENDING) {
      throw new Error(`Expected PENDING, got ${rec.status}`);
    }
    return candidate;
  });
  const cancelRes = await waitRetry('cancelTimeLockExecution', async () => {
    return await guardGuardian.cancelTimeLockExecution(txIdToCancel, {
      from: guardianAccount.address,
      gasPrice: '50000000',
      gas: 5_000_000n,
    });
  });
  await cancelRes.wait();
  await waitRetry('cancelled status', async () => {
    const rec = await guardOwner.getTransaction(txIdToCancel, ownerAccount.address);
    if (Number(rec.status) !== TxStatus.CANCELLED) {
      throw new Error(`Expected CANCELLED status, got ${rec.status}`);
    }
    return rec;
  });
  console.log('   Review-Before-Settle CANCELLED on-chain! Tx:', cancelRes.hash, 'txId:', txIdToCancel.toString());

  updateDeployments('bloxchain', {
    verification: {
      verifiedAt: new Date().toISOString(),
      allowedAction: {
        txHash: allowedRes.hash,
        etherscanUrl: sepoliaTxUrl(allowedRes.hash),
        wethGainedWei: (wethAfter - wethBefore).toString(),
      },
      rejectedAction: {
        txHash: rejectedTxHash,
        etherscanUrl: sepoliaTxUrl(rejectedTxHash),
        target: UNTRUSTED_ATTACK_TARGET,
        status: rejectedReceipt.status,
        decodedReason: rejectedReason,
      },
      reviewBeforeSettle: {
        approvedRequestTxHash: reqApproveReceipt.transactionHash,
        approvedSettleTxHash: approveRes.hash,
        approvedSettleUrl: sepoliaTxUrl(approveRes.hash),
        approvedTxId: txIdToApprove.toString(),
        cancelledRequestTxHash: reqCancelRes.hash,
        cancelledTxHash: cancelRes.hash,
        cancelledUrl: sepoliaTxUrl(cancelRes.hash),
        cancelledTxId: txIdToCancel.toString(),
      },
    },
  });

  console.log('BLOXCHAIN_E2E_VERIFIED=OK');
}

verifyBloxchainGuardrails().catch((err) => {
  console.error('verifyBloxchainGuardrails failed:', err);
  process.exit(1);
});
