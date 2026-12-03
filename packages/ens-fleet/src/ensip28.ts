import {
  concatHex,
  decodeAbiParameters,
  encodeAbiParameters,
  namehash,
  padHex,
  parseAbiParameters,
  sliceHex,
  verifyTypedData,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

export const ENSIP28_DOMAIN = {
  name: 'ENS Name Owned Accounts',
  version: '1',
  chainId: 11155111,
} as const;

export const ENSIP28_TYPES = {
  Consent: [
    { name: 'node', type: 'bytes32' },
    { name: 'accountChainId', type: 'uint256' },
    { name: 'account', type: 'address' },
    { name: 'expiresAt', type: 'uint256' },
  ],
} as const;

/**
 * ENSIP-28 specifies consecutive 32-byte ABI words without a dynamic array header:
 * `abi.encode(uint256 chainId1, uint256 chainId2, ...)`
 */
export function encodeAccountsChains(chainIds: bigint[]): Hex {
  if (chainIds.length === 0) return '0x';
  return concatHex(
    chainIds.map((id) => encodeAbiParameters([{ type: 'uint256' }], [id])),
  );
}

export function decodeAccountsChains(blob: Hex): bigint[] {
  if (!blob || blob === '0x') return [];
  const hex = blob.slice(2);
  if (hex.length % 64 !== 0) {
    throw new Error(`Invalid ENSIP-28 accounts-chains byte length: ${hex.length / 2}`);
  }
  const out: bigint[] = [];
  for (let i = 0; i < hex.length; i += 64) {
    const word = `0x${hex.slice(i, i + 64)}` as Hex;
    const [val] = decodeAbiParameters([{ type: 'uint256' }], word);
    out.push(val);
  }
  return out;
}

/**
 * ENSIP-28 specifies consecutive 32-byte ABI words for addresses:
 * `abi.encode(address account1, address account2, ...)`
 */
export function encodeChainAccounts(addresses: Address[]): Hex {
  if (addresses.length === 0) return '0x';
  return concatHex(
    addresses.map((addr) => padHex(addr.toLowerCase() as Hex, { size: 32 })),
  );
}

export function decodeChainAccounts(blob: Hex): Address[] {
  if (!blob || blob === '0x') return [];
  const hex = blob.slice(2);
  if (hex.length % 64 !== 0) {
    throw new Error(`Invalid ENSIP-28 accounts byte length: ${hex.length / 2}`);
  }
  const out: Address[] = [];
  for (let i = 0; i < hex.length; i += 64) {
    const word = `0x${hex.slice(i, i + 64)}` as Hex;
    out.push(sliceHex(word, 12, 32).toLowerCase() as Address);
  }
  return out;
}

const PROOF_PARAMS = parseAbiParameters('uint256 expiresAt, bytes signature');

export function encodeConsentProof(expiresAt: bigint, signature: Hex): Hex {
  return encodeAbiParameters(PROOF_PARAMS, [expiresAt, signature]);
}

export function decodeConsentProof(blob: Hex): { expiresAt: bigint; signature: Hex } {
  const [expiresAt, signature] = decodeAbiParameters(PROOF_PARAMS, blob);
  return { expiresAt, signature };
}

export async function signEnsip28Consent(params: {
  ensName: string;
  accountChainId: bigint;
  accountPrivateKey: Hex;
  expiresAt: bigint;
  nameRecordsChainId?: number;
}): Promise<{ account: Address; signature: Hex; encodedProof: Hex }> {
  const signer = privateKeyToAccount(params.accountPrivateKey);
  const node = namehash(params.ensName);
  const signature = await signer.signTypedData({
    domain: {
      ...ENSIP28_DOMAIN,
      chainId: params.nameRecordsChainId ?? ENSIP28_DOMAIN.chainId,
    },
    types: ENSIP28_TYPES,
    primaryType: 'Consent',
    message: {
      node,
      accountChainId: params.accountChainId,
      account: signer.address,
      expiresAt: params.expiresAt,
    },
  });

  return {
    account: signer.address.toLowerCase() as Address,
    signature,
    encodedProof: encodeConsentProof(params.expiresAt, signature),
  };
}

export async function verifyEnsip28Proof(params: {
  ensName: string;
  accountChainId: bigint;
  account: Address;
  encodedProof: Hex;
  nameRecordsChainId?: number;
}): Promise<{ valid: boolean; expiresAt: bigint }> {
  const { expiresAt, signature } = decodeConsentProof(params.encodedProof);
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  if (expiresAt === 0n || nowSec >= expiresAt) {
    return { valid: false, expiresAt };
  }
  const valid = await verifyTypedData({
    address: params.account,
    domain: {
      ...ENSIP28_DOMAIN,
      chainId: params.nameRecordsChainId ?? ENSIP28_DOMAIN.chainId,
    },
    types: ENSIP28_TYPES,
    primaryType: 'Consent',
    message: {
      node: namehash(params.ensName),
      accountChainId: params.accountChainId,
      account: params.account,
      expiresAt,
    },
    signature,
  });
  return { valid, expiresAt };
}
