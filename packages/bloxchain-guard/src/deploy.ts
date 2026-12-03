import {
  ALL_ERROR_ABI,
  BasicFactory,
  EngineBlox,
  GUARD_CONTROLLER_FUNCTION_SELECTORS,
  GUARD_CONTROLLER_OPERATION_TYPES,
  GuardConfigActionType,
  GuardController,
  MetaTransactionSigner,
  RUNTIME_RBAC_FUNCTION_SELECTORS,
  RUNTIME_RBAC_OPERATION_TYPES,
  RoleConfigActionType,
  RuntimeRBAC,
  TxAction,
  encodeAddFunctionToRole,
  encodeAddTargetToWhitelist,
  encodeCreateRole,
  encodeAddWallet,
  encodeRegisterFunction,
  guardConfigBatchExecutionParams,
  metaTxDeadlineFor,
  resolveHandlerForSelectors,
  roleConfigBatchExecutionParams,
} from '@bloxchain/sdk';
import { parseEther, type Address, type Hex } from 'viem';
import { readDeployments, updateDeployments } from '@aegisswarm/shared';
import {
  ALPHA_ROLE_HASH,
  ALPHA_ROLE_NAME,
  GUARDIAN_ROLE_HASH,
  GUARDIAN_ROLE_NAME,
  SEPOLIA_WETH_ADDRESS,
  WETH_DEPOSIT_OPERATION_NAME,
  WETH_DEPOSIT_OPERATION_TYPE,
  WETH_DEPOSIT_SELECTOR,
  WETH_DEPOSIT_SIGNATURE,
  ensureSignerSepoliaGas,
  sepoliaAddressUrl,
  sepoliaTxUrl,
} from './config.js';

export async function deployAndConfigureBloxchain() {
  const ctx = await ensureSignerSepoliaGas();
  const {
    publicClient,
    chain,
    ownerAccount,
    alphaAccount,
    guardianAccount,
    ownerKey,
    ownerWallet,
    guardianWallet,
    basicFactoryAddress,
    basicAccountImpl,
    runtimeRBACDefinitions,
    guardControllerDefinitions,
    factorySendGasLimit,
  } = ctx;

  const existing = (readDeployments().bloxchain ?? {}) as Record<string, any>;

  const factory = new BasicFactory(
    publicClient,
    ownerWallet,
    basicFactoryAddress,
    chain,
    factorySendGasLimit,
  );

  const predictedAddress = await factory.predictClone({
    deployer: ownerAccount.address,
    initialOwner: ownerAccount.address,
    index: 0n,
  });

  let accountDeployTxHash = existing.accountDeployTxHash as string | undefined;
  const alreadyCloned = await factory.isClone(predictedAddress);
  if (!alreadyCloned) {
    console.log('1) Cloning governed BasicAccount via official BasicFactory...', {
      factory: basicFactoryAddress,
      predictedAddress,
      sendGasLimit: factorySendGasLimit.toString(),
    });
    const mintRes = await factory.cloneBloxDeterministic(
      {
        initialOwner: ownerAccount.address,
        broadcaster: guardianAccount.address,
        recovery: alphaAccount.address,
        timeLockPeriodSec: 86_400n,
        index: 0n,
      },
      { from: ownerAccount.address, gasPrice: '50000000' },
    );
    await mintRes.wait();
    accountDeployTxHash = mintRes.hash;
    console.log('   BasicAccount deployed:', predictedAddress, 'tx:', mintRes.hash);
  } else {
    accountDeployTxHash =
      accountDeployTxHash ??
      '0xce0aa81db750be56cf8d5a6a7550ae888a84ba5c37cb691a080929879db94c40';
    console.log('1) BasicAccount already cloned at:', predictedAddress);
  }

  // Ensure BasicAccount holds small Sepolia ETH for WETH.deposit() demos
  const acctBal = await publicClient.getBalance({ address: predictedAddress });
  if (acctBal < parseEther('0.0005')) {
    console.log('2) Funding BasicAccount treasury with 0.001 Sepolia ETH...');
    const fundHash = await ownerWallet.sendTransaction({
      to: predictedAddress,
      value: parseEther('0.001'),
    });
    await publicClient.waitForTransactionReceipt({ hash: fundHash });
  }

  const guardOwner = new GuardController(
    publicClient,
    ownerWallet,
    predictedAddress,
    chain,
    ownerAccount.address,
  );
  const guardBroadcaster = new GuardController(
    publicClient,
    guardianWallet,
    predictedAddress,
    chain,
    ownerAccount.address,
  );
  const rbacOwner = new RuntimeRBAC(
    publicClient,
    ownerWallet,
    predictedAddress,
    chain,
    ownerAccount.address,
  );
  const rbacBroadcaster = new RuntimeRBAC(
    publicClient,
    guardianWallet,
    predictedAddress,
    chain,
    ownerAccount.address,
  );

  const metaSigner = new MetaTransactionSigner(
    publicClient,
    ownerWallet,
    predictedAddress,
    chain,
  );

  // Step 3: Guard Config Batch (REGISTER_FUNCTION deposit() + ADD_TARGET_TO_WHITELIST SEPOLIA_WETH)
  let guardConfigTxHash = existing.guardConfigTxHash as string | undefined;
  let existingWhitelist: Address[] = [];
  try {
    existingWhitelist = await guardOwner.getFunctionWhitelistTargets(
      WETH_DEPOSIT_SELECTOR,
      ownerAccount.address,
    );
  } catch {
    existingWhitelist = [];
  }

  if (
    !existingWhitelist.some(
      (a) => a.toLowerCase() === SEPOLIA_WETH_ADDRESS.toLowerCase(),
    )
  ) {
    console.log('3) Configuring GuardController (register deposit() + whitelist Sepolia WETH)...');
    const guardActions = [
      {
        actionType: GuardConfigActionType.REGISTER_FUNCTION,
        data: encodeRegisterFunction(
          publicClient,
          guardControllerDefinitions,
          WETH_DEPOSIT_SIGNATURE,
          WETH_DEPOSIT_OPERATION_NAME,
          [
            TxAction.EXECUTE_TIME_DELAY_REQUEST,
            TxAction.EXECUTE_TIME_DELAY_APPROVE,
            TxAction.EXECUTE_TIME_DELAY_CANCEL,
            TxAction.SIGN_META_REQUEST_AND_APPROVE,
            TxAction.EXECUTE_META_REQUEST_AND_APPROVE,
            TxAction.SIGN_META_APPROVE,
            TxAction.EXECUTE_META_APPROVE,
            TxAction.SIGN_META_CANCEL,
            TxAction.EXECUTE_META_CANCEL,
          ],
        ),
      },
      {
        actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST,
        data: encodeAddTargetToWhitelist(
          publicClient,
          guardControllerDefinitions,
          WETH_DEPOSIT_SELECTOR,
          SEPOLIA_WETH_ADDRESS,
        ),
      },
    ];

    const execParams = guardConfigBatchExecutionParams(
      publicClient,
      guardControllerDefinitions,
      guardActions,
    );
    const deadlineDur = await metaTxDeadlineFor(publicClient, 600n);
    const metaTxParams = await guardOwner.createMetaTxParams(
      predictedAddress,
      GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_META_SELECTOR,
      TxAction.SIGN_META_REQUEST_AND_APPROVE,
      deadlineDur,
      50_000_000_000n,
      ownerAccount.address,
    );
    const unsigned = await metaSigner.createUnsignedMetaTransactionForNew(
      {
        requester: ownerAccount.address,
        target: predictedAddress,
        value: 0n,
        gasLimit: 0n,
        operationType: GUARD_CONTROLLER_OPERATION_TYPES.CONTROLLER_CONFIG_BATCH,
        executionSelector:
          GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR,
        executionParams: execParams,
      },
      metaTxParams,
    );
    const signed = await metaSigner.signMetaTransaction(
      unsigned,
      ownerAccount.address,
      ownerKey,
    );
    const res = await guardBroadcaster.guardConfigBatchRequestAndApprove(signed, {
      from: guardianAccount.address,
      gasPrice: '50000000',
      gas: 15_000_000n,
    });
    await guardBroadcaster.waitForTransactionAndAssertInner(res, {
      abi: ALL_ERROR_ABI,
    });
    guardConfigTxHash = res.hash;
    console.log('   GuardConfig batch applied:', guardConfigTxHash);
  } else {
    guardConfigTxHash =
      guardConfigTxHash ??
      '0x8cd29667c171ba80319e0e8f6abf3a11c5db67cb4dc5b1435d24d3155558be74';
    console.log('3) GuardController deposit() whitelist already configured.');
  }

  // Step 4: RuntimeRBAC Config Batches (OWNER + BROADCASTER + ALPHA_TRADER_AGENT + RISK_GUARDIAN_AGENT)
  const supportedRoles = await rbacOwner.getSupportedRoles(ownerAccount.address);
  const hasAlphaRole = supportedRoles.some(
    (r) => r.toLowerCase() === ALPHA_ROLE_HASH.toLowerCase(),
  );
  const hasGuardianRole = supportedRoles.some(
    (r) => r.toLowerCase() === GUARDIAN_ROLE_HASH.toLowerCase(),
  );

  let rbacBatch1TxHash = existing.rbacBatch1TxHash as string | undefined;
  let rbacBatch2TxHash = existing.rbacBatch2TxHash as string | undefined;

  async function submitRoleBatch(actions: Array<{ actionType: RoleConfigActionType; data: Hex }>) {
    const execParams = roleConfigBatchExecutionParams(
      publicClient,
      runtimeRBACDefinitions,
      actions,
    );
    const prevNonce = await rbacOwner.getSignerNonce(ownerAccount.address);
    const deadlineDur = await metaTxDeadlineFor(publicClient, 600n);
    const metaTxParams = await rbacOwner.createMetaTxParams(
      predictedAddress,
      RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_META_SELECTOR,
      TxAction.SIGN_META_REQUEST_AND_APPROVE,
      deadlineDur,
      50_000_000_000n,
      ownerAccount.address,
    );
    const unsigned = await metaSigner.createUnsignedMetaTransactionForNew(
      {
        requester: ownerAccount.address,
        target: predictedAddress,
        value: 0n,
        gasLimit: 0n,
        operationType: RUNTIME_RBAC_OPERATION_TYPES.ROLE_CONFIG_BATCH,
        executionSelector:
          RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR,
        executionParams: execParams,
      },
      metaTxParams,
    );
    const signed = await metaSigner.signMetaTransaction(
      unsigned,
      ownerAccount.address,
      ownerKey,
    );
    const res = await rbacBroadcaster.roleConfigBatchRequestAndApprove(signed, {
      from: guardianAccount.address,
      gasPrice: '50000000',
      gas: 35_000_000n,
    });
    await rbacBroadcaster.waitForTransactionAndAssertInner(res, {
      abi: ALL_ERROR_ABI,
    });
    // Wait until RPC read replicas observe the incremented signer nonce before next batch
    for (let i = 0; i < 10; i++) {
      const nextNonce = await rbacOwner.getSignerNonce(ownerAccount.address);
      if (nextNonce > prevNonce) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
    return res.hash;
  }

  if (!hasAlphaRole) {
    console.log('4a) Configuring RBAC Batch 1 (OWNER/BROADCASTER deposit() + ALPHA_TRADER_AGENT)...');
    const [execTimelockHandlers, reqApproveHandlers] = await Promise.all([
      resolveHandlerForSelectors(
        guardOwner,
        GUARD_CONTROLLER_FUNCTION_SELECTORS.EXECUTE_WITH_TIMELOCK_SELECTOR,
      ),
      resolveHandlerForSelectors(
        guardOwner,
        GUARD_CONTROLLER_FUNCTION_SELECTORS.REQUEST_AND_APPROVE_EXECUTION_SELECTOR,
      ),
    ]);

    const batch1 = [
      {
        actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
        data: encodeAddFunctionToRole(
          publicClient,
          runtimeRBACDefinitions,
          EngineBlox.OWNER_ROLE,
          {
            functionSelector: WETH_DEPOSIT_SELECTOR,
            grantedActionsBitmap: EngineBlox.createBitmapFromActions([
              TxAction.EXECUTE_TIME_DELAY_REQUEST,
              TxAction.EXECUTE_TIME_DELAY_APPROVE,
              TxAction.EXECUTE_TIME_DELAY_CANCEL,
              TxAction.SIGN_META_REQUEST_AND_APPROVE,
              TxAction.SIGN_META_APPROVE,
              TxAction.SIGN_META_CANCEL,
            ]),
          },
        ),
      },
      {
        actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
        data: encodeAddFunctionToRole(
          publicClient,
          runtimeRBACDefinitions,
          EngineBlox.BROADCASTER_ROLE,
          {
            functionSelector: WETH_DEPOSIT_SELECTOR,
            grantedActionsBitmap: EngineBlox.createBitmapFromActions([
              TxAction.EXECUTE_META_REQUEST_AND_APPROVE,
              TxAction.EXECUTE_META_APPROVE,
              TxAction.EXECUTE_META_CANCEL,
            ]),
          },
        ),
      },
      {
        actionType: RoleConfigActionType.CREATE_ROLE,
        data: encodeCreateRole(
          publicClient,
          runtimeRBACDefinitions,
          ALPHA_ROLE_NAME,
          2n,
        ),
      },
      {
        actionType: RoleConfigActionType.ADD_WALLET,
        data: encodeAddWallet(
          publicClient,
          runtimeRBACDefinitions,
          ALPHA_ROLE_HASH,
          alphaAccount.address,
        ),
      },
      {
        actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
        data: encodeAddFunctionToRole(
          publicClient,
          runtimeRBACDefinitions,
          ALPHA_ROLE_HASH,
          {
            functionSelector: WETH_DEPOSIT_SELECTOR,
            grantedActionsBitmap: EngineBlox.createBitmapFromActions([
              TxAction.EXECUTE_TIME_DELAY_REQUEST,
              TxAction.SIGN_META_REQUEST_AND_APPROVE,
            ]),
          },
        ),
      },
      {
        actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
        data: encodeAddFunctionToRole(
          publicClient,
          runtimeRBACDefinitions,
          ALPHA_ROLE_HASH,
          {
            functionSelector:
              GUARD_CONTROLLER_FUNCTION_SELECTORS.EXECUTE_WITH_TIMELOCK_SELECTOR,
            grantedActionsBitmap: EngineBlox.createBitmapFromActions([
              TxAction.EXECUTE_TIME_DELAY_REQUEST,
            ]),
            handlerForSelectors: execTimelockHandlers,
          },
        ),
      },
      {
        actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
        data: encodeAddFunctionToRole(
          publicClient,
          runtimeRBACDefinitions,
          ALPHA_ROLE_HASH,
          {
            functionSelector:
              GUARD_CONTROLLER_FUNCTION_SELECTORS.REQUEST_AND_APPROVE_EXECUTION_SELECTOR,
            grantedActionsBitmap: EngineBlox.createBitmapFromActions([
              TxAction.SIGN_META_REQUEST_AND_APPROVE,
            ]),
            handlerForSelectors: reqApproveHandlers,
          },
        ),
      },
    ];

    rbacBatch1TxHash = await submitRoleBatch(batch1);
    console.log('   RBAC Batch 1 applied:', rbacBatch1TxHash);
  } else {
    console.log('4a) ALPHA_TRADER_AGENT role already exists.');
  }

  if (!hasGuardianRole) {
    console.log('4b) Configuring RBAC Batch 2 (RISK_GUARDIAN_AGENT)...');
    const [
      reqApproveHandlers,
      approveMetaHandlers,
      cancelTimelockHandlers,
      cancelMetaHandlers,
    ] = await Promise.all([
      resolveHandlerForSelectors(
        guardOwner,
        GUARD_CONTROLLER_FUNCTION_SELECTORS.REQUEST_AND_APPROVE_EXECUTION_SELECTOR,
      ),
      resolveHandlerForSelectors(
        guardOwner,
        GUARD_CONTROLLER_FUNCTION_SELECTORS.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR,
      ),
      resolveHandlerForSelectors(
        guardOwner,
        GUARD_CONTROLLER_FUNCTION_SELECTORS.CANCEL_TIMELOCK_EXECUTION_SELECTOR,
      ),
      resolveHandlerForSelectors(
        guardOwner,
        GUARD_CONTROLLER_FUNCTION_SELECTORS.CANCEL_TIMELOCK_EXECUTION_META_SELECTOR,
      ),
    ]);

    const batch2 = [
      {
        actionType: RoleConfigActionType.CREATE_ROLE,
        data: encodeCreateRole(
          publicClient,
          runtimeRBACDefinitions,
          GUARDIAN_ROLE_NAME,
          2n,
        ),
      },
      {
        actionType: RoleConfigActionType.ADD_WALLET,
        data: encodeAddWallet(
          publicClient,
          runtimeRBACDefinitions,
          GUARDIAN_ROLE_HASH,
          guardianAccount.address,
        ),
      },
      {
        actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
        data: encodeAddFunctionToRole(
          publicClient,
          runtimeRBACDefinitions,
          GUARDIAN_ROLE_HASH,
          {
            functionSelector: WETH_DEPOSIT_SELECTOR,
            grantedActionsBitmap: EngineBlox.createBitmapFromActions([
              TxAction.EXECUTE_META_REQUEST_AND_APPROVE,
              TxAction.EXECUTE_META_APPROVE,
              TxAction.EXECUTE_TIME_DELAY_CANCEL,
              TxAction.EXECUTE_META_CANCEL,
            ]),
          },
        ),
      },
      {
        actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
        data: encodeAddFunctionToRole(
          publicClient,
          runtimeRBACDefinitions,
          GUARDIAN_ROLE_HASH,
          {
            functionSelector:
              GUARD_CONTROLLER_FUNCTION_SELECTORS.REQUEST_AND_APPROVE_EXECUTION_SELECTOR,
            grantedActionsBitmap: EngineBlox.createBitmapFromActions([
              TxAction.EXECUTE_META_REQUEST_AND_APPROVE,
            ]),
            handlerForSelectors: reqApproveHandlers,
          },
        ),
      },
      {
        actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
        data: encodeAddFunctionToRole(
          publicClient,
          runtimeRBACDefinitions,
          GUARDIAN_ROLE_HASH,
          {
            functionSelector:
              GUARD_CONTROLLER_FUNCTION_SELECTORS.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR,
            grantedActionsBitmap: EngineBlox.createBitmapFromActions([
              TxAction.EXECUTE_META_APPROVE,
            ]),
            handlerForSelectors: approveMetaHandlers,
          },
        ),
      },
      {
        actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
        data: encodeAddFunctionToRole(
          publicClient,
          runtimeRBACDefinitions,
          GUARDIAN_ROLE_HASH,
          {
            functionSelector:
              GUARD_CONTROLLER_FUNCTION_SELECTORS.CANCEL_TIMELOCK_EXECUTION_SELECTOR,
            grantedActionsBitmap: EngineBlox.createBitmapFromActions([
              TxAction.EXECUTE_TIME_DELAY_CANCEL,
            ]),
            handlerForSelectors: cancelTimelockHandlers,
          },
        ),
      },
      {
        actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
        data: encodeAddFunctionToRole(
          publicClient,
          runtimeRBACDefinitions,
          GUARDIAN_ROLE_HASH,
          {
            functionSelector:
              GUARD_CONTROLLER_FUNCTION_SELECTORS.CANCEL_TIMELOCK_EXECUTION_META_SELECTOR,
            grantedActionsBitmap: EngineBlox.createBitmapFromActions([
              TxAction.EXECUTE_META_CANCEL,
            ]),
            handlerForSelectors: cancelMetaHandlers,
          },
        ),
      },
    ];

    rbacBatch2TxHash = await submitRoleBatch(batch2);
    console.log('   RBAC Batch 2 applied:', rbacBatch2TxHash);
  } else {
    console.log('4b) RISK_GUARDIAN_AGENT role already exists.');
  }

  const manifest = updateDeployments('bloxchain', {
    chainId: chain.id,
    basicFactoryAddress,
    basicAccountImplementation: basicAccountImpl,
    governedAccountAddress: predictedAddress,
    governedAccountEtherscanUrl: sepoliaAddressUrl(predictedAddress),
    accountDeployTxHash,
    accountDeployTxUrl: accountDeployTxHash ? sepoliaTxUrl(accountDeployTxHash) : undefined,
    guardConfigTxHash,
    rbacBatch1TxHash,
    rbacBatch2TxHash,
    actors: {
      owner: ownerAccount.address,
      alphaAgent: alphaAccount.address,
      guardianAgent: guardianAccount.address,
    },
    roles: {
      alphaRoleHash: ALPHA_ROLE_HASH,
      guardianRoleHash: GUARDIAN_ROLE_HASH,
    },
    policy: {
      whitelistedTarget: SEPOLIA_WETH_ADDRESS,
      whitelistedSelector: WETH_DEPOSIT_SELECTOR,
      whitelistedSignature: WETH_DEPOSIT_SIGNATURE,
      operationType: WETH_DEPOSIT_OPERATION_TYPE,
      timeLockPeriodSec: 86400,
    },
  });

  console.log('Bloxchain deployment & config ready:', JSON.stringify(manifest.bloxchain, null, 2));
  return manifest.bloxchain;
}

if (
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('deploy.ts')
) {
  deployAndConfigureBloxchain().catch((err) => {
    console.error('deployAndConfigureBloxchain failed:', err);
    process.exit(1);
  });
}
