import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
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
