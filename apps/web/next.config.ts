import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

const nextConfig: NextConfig = {
  outputFileTracingRoot: repoRoot,
  outputFileTracingIncludes: {
    '/**': ['../../deployments/testnet.json'],
  },
  serverExternalPackages: [
    '@hashgraph/sdk',
    '@x402/hedera',
    '@x402/core',
    '@x402/fetch',
    '@bloxchain/sdk',
    '@bloxchain/contracts',
  ],
  transpilePackages: ['@aegisswarm/shared', '@aegisswarm/ens-fleet'],
};

export default nextConfig;
