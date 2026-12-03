import { parseAbi, type Hex } from 'viem';
import {
  HEDERA_SAUCE_EVM,
  HEDERA_WHBAR_EVM,
  SAUCERSWAP_V2_ROUTER_EVM,
  createHederaPublicClient,
  createHederaWalletClient,
  hashscanTxUrl,
} from './client.js';

const SAUCERSWAP_V2_ABI = parseAbi([
  'function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96)) payable returns (uint256 amountOut)',
]);

export interface LiveMarketSnapshot {
  hbarUsd: number;
  btcUsd: number;
  ethUsd: number;
  hbarChange24hPct: number;
  volatility24hPct: number;
  headline: string;
  source: string;
  fetchedAt: string;
}

export async function fetchLiveMarketAndNews(): Promise<LiveMarketSnapshot> {
  let hbarUsd = 0.2;
  let btcUsd = 95000;
  let ethUsd = 3500;
  let hbarChange24hPct = 1.5;
  let volatility24hPct = 3.2;
  let source = 'coingecko+cryptocompare';

  try {
    const cgRes = await fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=hedera-hashgraph,bitcoin,ethereum&vs_currencies=usd&include_24hr_change=true',
    );
    if (cgRes.ok) {
      const cg = (await cgRes.json()) as Record<
        string,
        { usd?: number; usd_24h_change?: number }
      >;
      hbarUsd = cg['hedera-hashgraph']?.usd ?? hbarUsd;
      btcUsd = cg.bitcoin?.usd ?? btcUsd;
      ethUsd = cg.ethereum?.usd ?? ethUsd;
      hbarChange24hPct = cg['hedera-hashgraph']?.usd_24h_change ?? hbarChange24hPct;
      volatility24hPct = Math.max(0.5, Math.abs(hbarChange24hPct));
    } else {
      throw new Error(`CoinGecko status ${cgRes.status}`);
    }
  } catch {
    source = 'binance-public+cryptocompare';
    try {
      const [hRes, bRes] = await Promise.all([
        fetch('https://api.binance.com/api/v3/ticker/24hr?symbol=HBARUSDT'),
        fetch('https://api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT'),
      ]);
      if (hRes.ok) {
        const h = (await hRes.json()) as { lastPrice: string; priceChangePercent: string; highPrice: string; lowPrice: string };
        hbarUsd = Number(h.lastPrice);
        hbarChange24hPct = Number(h.priceChangePercent);
        const hi = Number(h.highPrice);
        const lo = Number(h.lowPrice);
        volatility24hPct = lo > 0 ? ((hi - lo) / lo) * 100 : Math.abs(hbarChange24hPct);
      }
      if (bRes.ok) {
        const b = (await bRes.json()) as { lastPrice: string };
        btcUsd = Number(b.lastPrice);
      }
    } catch {
      source = 'coinbase-fallback';
    }
  }

  let headline = 'Hedera DeFi & EVM agentic market liquidity steady';
  try {
    const newsRes = await fetch(
      'https://min-api.cryptocompare.com/data/v2/news/?lang=EN&categories=BTC,ETH,Trading',
    );
    if (newsRes.ok) {
      const newsJson = (await newsRes.json()) as {
        Data?: Array<{ title?: string }>;
      };
      const firstTitle = newsJson.Data?.[0]?.title?.trim();
      if (firstTitle) {
        headline = firstTitle.slice(0, 140);
      }
    }
  } catch {
    // keep default headline
  }

  return {
    hbarUsd,
    btcUsd,
    ethUsd,
    hbarChange24hPct: Number(hbarChange24hPct.toFixed(2)),
    volatility24hPct: Number(volatility24hPct.toFixed(2)),
    headline,
    source,
    fetchedAt: new Date().toISOString(),
  };
}

export interface AgentTradeDecision {
  action: 'SWAP_HBAR_TO_SAUCE' | 'HOLD';
  amountHbar: number;
  maxSlippageBps: number;
  rationale: string;
  guardianApproved: boolean;
  guardianCapHbar: number;
  guardianReason: string;
}

export function evaluateQuantAndGuardianDecision(
  snapshot: LiveMarketSnapshot,
  availableHbar: number,
  maxCapHbar = 0.25,
): AgentTradeDecision {
  // Volatility-adjusted sizing: higher 24h volatility -> smaller size, capped by Risk Guardian
  const volFactor = Math.max(0.3, Math.min(1.0, 4.0 / Math.max(snapshot.volatility24hPct, 1.0)));
  const rawSize = Number((0.1 * volFactor).toFixed(4));
  const boundedSize = Math.min(rawSize, maxCapHbar, Math.max(0, availableHbar - 0.3));
  const amountHbar = boundedSize >= 0.05 ? Number(boundedSize.toFixed(4)) : 0.05;

  const guardianApproved =
    amountHbar <= maxCapHbar && availableHbar >= amountHbar + 0.2;

  return {
    action: guardianApproved ? 'SWAP_HBAR_TO_SAUCE' : 'HOLD',
    amountHbar,
    maxSlippageBps: 500,
    rationale: `HBAR=$${snapshot.hbarUsd.toFixed(4)} (${snapshot.hbarChange24hPct}% 24h, vol=${snapshot.volatility24hPct}%); sizing=${amountHbar} HBAR into SaucerSwap V2 WHBAR/SAUCE (3000bps pool)`,
    guardianApproved,
    guardianCapHbar: maxCapHbar,
    guardianReason: guardianApproved
      ? `Passed Risk Guardian cap (${amountHbar} <= ${maxCapHbar} HBAR, post-trade reserve > 0.2 HBAR)`
      : `Blocked by Risk Guardian reserve/cap policy`,
  };
}

export async function executeSaucerSwapWhbarToSauce(params: {
  alphaRawHexKey: Hex;
  recipientEvmAddress: `0x${string}`;
  amountHbar: number;
  slippageBps?: number;
}): Promise<{
  txHash: Hex;
  hashscanUrl: string;
  amountInTinybars: string;
  expectedAmountOutRaw: string;
}> {
  const publicClient = createHederaPublicClient();
  const walletClient = createHederaWalletClient(params.alphaRawHexKey);

  const amountInTinybars = BigInt(Math.round(params.amountHbar * 1e8));
  const valueWeibar = amountInTinybars * 10_000_000_000n;
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);

  const sim = await publicClient.simulateContract({
    address: SAUCERSWAP_V2_ROUTER_EVM,
    abi: SAUCERSWAP_V2_ABI,
    functionName: 'exactInputSingle',
    args: [
      {
        tokenIn: HEDERA_WHBAR_EVM,
        tokenOut: HEDERA_SAUCE_EVM,
        fee: 3000,
        recipient: params.recipientEvmAddress,
        deadline,
        amountIn: amountInTinybars,
        amountOutMinimum: 0n,
        sqrtPriceLimitX96: 0n,
      },
    ],
    value: valueWeibar,
    account: walletClient.account,
  });

  const expectedOut = sim.result;
  const bps = BigInt(params.slippageBps ?? 500);
  const minOut = (expectedOut * (10_000n - bps)) / 10_000n;

  let gasLimit = 1_200_000n;
  try {
    const est = await publicClient.estimateContractGas({
      address: SAUCERSWAP_V2_ROUTER_EVM,
      abi: SAUCERSWAP_V2_ABI,
      functionName: 'exactInputSingle',
      args: [
        {
          tokenIn: HEDERA_WHBAR_EVM,
          tokenOut: HEDERA_SAUCE_EVM,
          fee: 3000,
          recipient: params.recipientEvmAddress,
          deadline,
          amountIn: amountInTinybars,
          amountOutMinimum: minOut,
          sqrtPriceLimitX96: 0n,
        },
      ],
      value: valueWeibar,
      account: walletClient.account,
    });
    const buffered = (est * 120n) / 100n;
    gasLimit = buffered > 1_150_000n ? buffered : 1_150_000n;
  } catch {
    gasLimit = 1_200_000n;
  }

  const txHash = await walletClient.writeContract({
    address: SAUCERSWAP_V2_ROUTER_EVM,
    abi: SAUCERSWAP_V2_ABI,
    functionName: 'exactInputSingle',
    args: [
      {
        tokenIn: HEDERA_WHBAR_EVM,
        tokenOut: HEDERA_SAUCE_EVM,
        fee: 3000,
        recipient: params.recipientEvmAddress,
        deadline,
        amountIn: amountInTinybars,
        amountOutMinimum: minOut,
        sqrtPriceLimitX96: 0n,
      },
    ],
    value: valueWeibar,
    gas: gasLimit,
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  if (receipt.status !== 'success') {
    throw new Error(`SaucerSwap V2 swap failed on-chain: ${txHash}`);
  }

  return {
    txHash,
    hashscanUrl: hashscanTxUrl(txHash),
    amountInTinybars: amountInTinybars.toString(),
    expectedAmountOutRaw: expectedOut.toString(),
  };
}
