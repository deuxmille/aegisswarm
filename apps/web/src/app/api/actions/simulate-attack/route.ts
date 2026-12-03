import { ALL_ERROR_ABI, explainError } from '@bloxchain/sdk';
import { basicAccountAbi } from '@bloxchain/sdk/abi';
import { toFunctionSelector, zeroAddress, type Address } from 'viem';
import { NextResponse } from 'next/server';
import { readDeployments } from '@aegisswarm/shared';
import {
  SEPOLIA_UNTRUSTED_TARGET,
  WETH_OP_TYPE,
  WETH_SELECTOR,
  getSepoliaPublicClient,
} from '@/lib/live-state';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  let customTarget: Address = SEPOLIA_UNTRUSTED_TARGET;
  let customSelector = WETH_SELECTOR;
  try {
    const body = await req.json();
    if (typeof body?.target === 'string' && body.target.startsWith('0x')) {
      customTarget = body.target as Address;
    }
    if (typeof body?.signature === 'string' && body.signature.includes('(')) {
      customSelector = toFunctionSelector(body.signature);
    }
  } catch {
    // default attack parameters
  }

  const dep = readDeployments();
  const blox = (dep.bloxchain ?? {}) as Record<string, any>;
  const accountAddress = (blox.governedAccountAddress || zeroAddress) as Address;
  const alphaAgent = (blox.actors?.alphaAgent || zeroAddress) as Address;

  if (accountAddress === zeroAddress || alphaAgent === zeroAddress) {
    return NextResponse.json(
      { ok: false, error: 'Governed BasicAccount not deployed yet' },
      { status: 400 },
    );
  }

  const client = getSepoliaPublicClient();
  try {
    await client.simulateContract({
      address: accountAddress,
      abi: basicAccountAbi,
      functionName: 'executeWithTimeLock',
      args: [customTarget, 0n, customSelector, '0x', 0n, WETH_OP_TYPE],
      account: alphaAgent,
    });
    return NextResponse.json({
      ok: true,
      blocked: false,
      target: customTarget,
      selector: customSelector,
      message: 'Simulation allowed (target/selector permitted for agent).',
    });
  } catch (err) {
    const explained = explainError(err, { abi: ALL_ERROR_ABI });
    return NextResponse.json({
      ok: true,
      blocked: true,
      target: customTarget,
      selector: customSelector,
      governedAccountAddress: accountAddress,
      errorName: explained.errorName,
      kind: explained.kind,
      decodedMessage: explained.message,
      raw: explained.raw,
    });
  }
}
