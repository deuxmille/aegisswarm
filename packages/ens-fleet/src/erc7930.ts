import { concatHex, hexToBytes, isAddress, type Address, type Hex } from 'viem';

export interface DecodedErc7930 {
  version: number;
  chainType: Hex;
  chainId: bigint;
  address: Address | null;
  raw: Hex;
}

/**
 * Encodes an EIP-155 chainId and optional 20-byte address into an ERC-7930 v1
 * interoperable address (`0x0001 | 0x0000 | chainRefLen | chainRef | addrLen | addr`).
 */
export function encodeErc7930Evm(
  chainId: bigint | number,
  address?: Address | null,
): Hex {
  const cid = BigInt(chainId);
  if (cid <= 0n) {
    throw new Error(`ERC-7930 EIP-155 chainId must be > 0, got ${cid.toString()}`);
  }

  let chainHex = cid.toString(16);
  if (chainHex.length % 2 !== 0) chainHex = `0${chainHex}`;
  const chainRefLen = (chainHex.length / 2).toString(16).padStart(2, '0');

  let addrLenHex = '00';
  let addrBodyHex = '';
  if (address) {
    if (!isAddress(address, { strict: false })) {
      throw new Error(`Invalid EVM address for ERC-7930: ${address}`);
    }
    addrLenHex = '14';
    addrBodyHex = address.toLowerCase().slice(2);
  }

  return `0x00010000${chainRefLen}${chainHex}${addrLenHex}${addrBodyHex}`.toLowerCase() as Hex;
}

/**
 * Encodes multiple ERC-7930 v1 entries by raw byte concatenation (ENSIP-31 format).
 */
export function concatErc7930Entries(entries: Hex[]): Hex {
  if (entries.length === 0) return '0x';
  return concatHex(entries);
}

/**
 * Decodes concatenated ERC-7930 v1 entries (used by ENSIP-31 `payment-preference`).
 */
export function decodeErc7930List(blob: Hex): DecodedErc7930[] {
  const bytes = hexToBytes(blob);
  const out: DecodedErc7930[] = [];
  let offset = 0;

  while (offset < bytes.length) {
    if (offset + 6 > bytes.length) {
      throw new Error(`Truncated ERC-7930 header at offset ${offset}`);
    }
    const version = (bytes[offset] << 8) | bytes[offset + 1];
    if (version !== 1) {
      throw new Error(`Unsupported ERC-7930 version ${version}`);
    }
    const chainType = `0x${Buffer.from(bytes.slice(offset + 2, offset + 4)).toString('hex')}` as Hex;
    const chainRefLen = bytes[offset + 4];
    const chainStart = offset + 5;
    const chainEnd = chainStart + chainRefLen;
    if (chainEnd >= bytes.length) {
      throw new Error(`Truncated ERC-7930 chainRef at offset ${offset}`);
    }
    const chainHex = Buffer.from(bytes.slice(chainStart, chainEnd)).toString('hex') || '00';
    const chainId = BigInt(`0x${chainHex}`);
    const addrLen = bytes[chainEnd];
    const addrStart = chainEnd + 1;
    const addrEnd = addrStart + addrLen;
    if (addrEnd > bytes.length) {
      throw new Error(`Truncated ERC-7930 address at offset ${offset}`);
    }
    const address =
      addrLen === 0
        ? null
        : (`0x${Buffer.from(bytes.slice(addrStart, addrEnd)).toString('hex')}` as Address);
    const raw = `0x${Buffer.from(bytes.slice(offset, addrEnd)).toString('hex')}` as Hex;
    out.push({ version, chainType, chainId, address, raw });
    offset = addrEnd;
  }

  return out;
}

/**
 * Verifies against official ENSIP-25 and ENSIP-31 ERC-7930 test vectors.
 */
export function assertErc7930TestVectors(): void {
  const ethErc8004 = encodeErc7930Evm(1n, '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432');
  const expectedEth8004 = '0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432';
  if (ethErc8004 !== expectedEth8004) {
    throw new Error(`ERC-7930 vector mismatch (ENSIP-25): ${ethErc8004} !== ${expectedEth8004}`);
  }

  const ethUsdc = encodeErc7930Evm(1n, '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48');
  const expectedEthUsdc = '0x00010000010114a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
  if (ethUsdc !== expectedEthUsdc) {
    throw new Error(`ERC-7930 vector mismatch (ETH USDC): ${ethUsdc} !== ${expectedEthUsdc}`);
  }

  const baseUsdc = encodeErc7930Evm(8453n, '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913');
  const expectedBaseUsdc = '0x0001000002210514833589fcd6edb6e08f4c7c32d4f71b54bda02913';
  if (baseUsdc !== expectedBaseUsdc) {
    throw new Error(`ERC-7930 vector mismatch (Base USDC): ${baseUsdc} !== ${expectedBaseUsdc}`);
  }

  const nativeEth = encodeErc7930Evm(1n, null);
  const expectedNativeEth = '0x00010000010100';
  if (nativeEth !== expectedNativeEth) {
    throw new Error(`ERC-7930 vector mismatch (Native ETH): ${nativeEth} !== ${expectedNativeEth}`);
  }

  const decoded = decodeErc7930List(concatErc7930Entries([ethUsdc, baseUsdc, nativeEth]));
  if (
    decoded.length !== 3 ||
    decoded[0].chainId !== 1n ||
    decoded[1].chainId !== 8453n ||
    decoded[2].address !== null
  ) {
    throw new Error('ERC-7930 round-trip decode mismatch');
  }
}
