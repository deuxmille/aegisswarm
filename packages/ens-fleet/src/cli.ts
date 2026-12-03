import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import type { Address, Hex } from 'viem';

const execAsync = promisify(exec);

export const ENS_CLI_PKG = 'https://pkg.pr.new/ensdomains/ens-cli/@ensdomains/cli@main';
export const DEFAULT_SEPOLIA_RPC = 'https://ethereum-sepolia-rpc.publicnode.com';

export interface EnsCliCalldata {
  to: Address;
  data: Hex;
  value?: string;
  [key: string]: unknown;
}

export async function runEnsCli<T = Record<string, unknown>>(
  args: string[],
  rpcUrl = process.env.SEPOLIA_RPC_URL?.trim() || DEFAULT_SEPOLIA_RPC,
): Promise<T> {
  const command = [
    'npx',
    '--yes',
    ENS_CLI_PKG,
    ...args,
    '--chain',
    'sepolia',
    '--rpc',
    rpcUrl,
    '--format',
    'json',
  ].join(' ');
  const { stdout, stderr } = await execAsync(command, {
    maxBuffer: 4 * 1024 * 1024,
  });
  const trimmed = stdout.trim();
  const jsonStart = trimmed.indexOf('{');
  const arrayStart = trimmed.indexOf('[');
  const idx =
    jsonStart === -1
      ? arrayStart
      : arrayStart === -1
        ? jsonStart
        : Math.min(jsonStart, arrayStart);
  if (idx === -1) {
    throw new Error(`ens-cli returned non-JSON output: ${trimmed}\nstderr: ${stderr}`);
  }
  return JSON.parse(trimmed.slice(idx)) as T;
}
