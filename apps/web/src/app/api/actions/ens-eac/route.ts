import { zeroAddress, type Address } from 'viem';
import { NextResponse } from 'next/server';
import { readDeployments } from '@aegisswarm/shared';
import {
  AGENT_EAC_ROLES,
  REGISTRY_ABI,
  getSepoliaPublicClient,
} from '@/lib/live-state';

export const dynamic = 'force-dynamic';

export async function POST() {
  const dep = readDeployments();
  const ens = (dep.ens ?? {}) as Record<string, any>;
  const blox = (dep.bloxchain ?? {}) as Record<string, any>;
  const subregistryAddress = (ens.subregistryAddress || zeroAddress) as Address;
  const targetAgent = (ens.eacLifecycle?.targetAgent ||
    blox.actors?.alphaAgent ||
    zeroAddress) as Address;

  if (subregistryAddress === zeroAddress || targetAgent === zeroAddress) {
    return NextResponse.json(
      { ok: false, error: 'ENSv2 UserRegistry not deployed yet' },
      { status: 400 },
    );
  }

  const client = getSepoliaPublicClient();
  const [alphaId, gen2Id] = await Promise.all([
    client.readContract({
      address: subregistryAddress,
      abi: REGISTRY_ABI,
      functionName: 'findTokenId',
      args: ['alpha'],
    }),
    client.readContract({
      address: subregistryAddress,
      abi: REGISTRY_ABI,
      functionName: 'findTokenId',
      args: ['alpha-gen2'],
    }),
  ]);
  const [alphaRes, gen2Res] = await Promise.all([
    client.readContract({
      address: subregistryAddress,
      abi: REGISTRY_ABI,
      functionName: 'getResource',
      args: [alphaId],
    }),
    client.readContract({
      address: subregistryAddress,
      abi: REGISTRY_ABI,
      functionName: 'getResource',
      args: [gen2Id],
    }),
  ]);
  const [alphaHasRoles, alphaGen2HasRoles] = await Promise.all([
    client.readContract({
      address: subregistryAddress,
      abi: REGISTRY_ABI,
      functionName: 'hasRoles',
      args: [alphaRes, AGENT_EAC_ROLES, targetAgent],
    }),
    client.readContract({
      address: subregistryAddress,
      abi: REGISTRY_ABI,
      functionName: 'hasRoles',
      args: [gen2Res, AGENT_EAC_ROLES, targetAgent],
    }),
  ]);

  return NextResponse.json({
    ok: true,
    checkedAt: new Date().toISOString(),
    subregistryAddress,
    targetAgent,
    alpha: {
      fqdn: `alpha.${ens.rootName || 'aegisswarm-hq.eth'}`,
      resource: alphaRes.toString(),
      hasOperationalRoles: alphaHasRoles,
      status: alphaHasRoles ? 'ACTIVE_EAC' : 'PRUNED',
    },
    alphaGen2: {
      fqdn: `alpha-gen2.${ens.rootName || 'aegisswarm-hq.eth'}`,
      resource: gen2Res.toString(),
      hasOperationalRoles: alphaGen2HasRoles,
      status: alphaGen2HasRoles ? 'ACTIVE_EAC' : 'PRUNED',
    },
  });
}
