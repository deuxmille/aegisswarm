import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import bundledDeployments from '../../../deployments/testnet.json' with { type: 'json' };

export function findRepoRoot(startDir = process.cwd()): string {
  let dir = path.resolve(startDir);
  for (let i = 0; i < 8; i++) {
    if (
      fs.existsSync(path.join(dir, 'deployments', 'testnet.json')) ||
      fs.existsSync(path.join(dir, '.env.local'))
    ) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(startDir);
}

export function loadRepoEnv(repoRoot = findRepoRoot()): string {
  const envLocalPath = path.join(repoRoot, '.env.local');
  if (fs.existsSync(envLocalPath)) {
    dotenv.config({ path: envLocalPath, override: false, quiet: true } as dotenv.DotenvConfigOptions);
  }
  const envPath = path.join(repoRoot, '.env');
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false, quiet: true } as dotenv.DotenvConfigOptions);
  }
  return repoRoot;
}

export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/**
 * Safely persists a testnet-only key/value into `.env.local` if not already set,
 * without ever printing the value to stdout or logs.
 */
export function ensureEnvLocalValue(
  key: string,
  generateValue: () => string,
  repoRoot = findRepoRoot(),
): string {
  const existing = process.env[key]?.trim();
  if (existing) return existing;

  const envLocalPath = path.join(repoRoot, '.env.local');
  const content = fs.existsSync(envLocalPath)
    ? fs.readFileSync(envLocalPath, 'utf8')
    : '';

  const lineRegex = new RegExp(`^${key}=(.+)$`, 'm');
  const match = content.match(lineRegex);
  if (match && match[1].trim()) {
    process.env[key] = match[1].trim();
    return process.env[key]!;
  }

  const value = generateValue();
  const emptyRegex = new RegExp(`^${key}=\\s*$`, 'm');
  let nextContent: string;
  if (emptyRegex.test(content)) {
    nextContent = content.replace(emptyRegex, `${key}=${value}`);
  } else {
    const prefix = content.length > 0 && !content.endsWith('\n') ? '\n' : '';
    nextContent = `${content}${prefix}${key}=${value}\n`;
  }
  fs.writeFileSync(envLocalPath, nextContent, 'utf8');
  process.env[key] = value;
  return value;
}

export interface DeploymentManifest {
  network: {
    hedera: string;
    evm: string;
  };
  hedera: Record<string, unknown>;
  bloxchain: Record<string, unknown>;
  ens: Record<string, unknown>;
  updatedAt?: string;
}

export function readDeployments(repoRoot = findRepoRoot()): DeploymentManifest {
  const p = path.join(repoRoot, 'deployments', 'testnet.json');
  if (fs.existsSync(p)) {
    return JSON.parse(fs.readFileSync(p, 'utf8')) as DeploymentManifest;
  }
  return bundledDeployments as unknown as DeploymentManifest;
}

export function updateDeployments(
  section: 'hedera' | 'bloxchain' | 'ens',
  patch: Record<string, unknown>,
  repoRoot = findRepoRoot(),
): DeploymentManifest {
  const p = path.join(repoRoot, 'deployments', 'testnet.json');
  const current = readDeployments(repoRoot);
  current[section] = {
    ...(current[section] || {}),
    ...patch,
  };
  current.updatedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(current, null, 2) + '\n', 'utf8');
  return current;
}
