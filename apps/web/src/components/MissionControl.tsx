'use client';

import React, { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Coins,
  Cpu,
  ExternalLink,
  GitBranch,
  Lock,
  Network,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  XCircle,
  Zap,
} from 'lucide-react';
import type { AegisOverview } from '@/lib/live-state';

function shortHex(v: string | undefined | null, start = 6, end = 4): string {
  if (!v) return '—';
  if (v.length <= start + end + 2) return v;
  return `${v.slice(0, start + 2)}...${v.slice(-end)}`;
}

function StatusPill({
  ok,
  label,
}: {
  ok: boolean;
  label: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
        ok
          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
          : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${ok ? 'bg-emerald-400' : 'bg-amber-400'}`} />
      {label}
    </span>
  );
}

export function MissionControl({ initialData }: { initialData: AegisOverview }) {
  const [data, setData] = useState<AegisOverview>(initialData);
  const [refreshing, setRefreshing] = useState(false);

  const [x402Loading, setX402Loading] = useState(false);
  const [x402Result, setX402Result] = useState<string | null>(null);

  const [attackLoading, setAttackLoading] = useState(false);
  const [attackResult, setAttackResult] = useState<string | null>(null);

  const [eacLoading, setEacLoading] = useState(false);
  const [eacResult, setEacResult] = useState<string | null>(null);

  const [protoLoading, setProtoLoading] = useState(false);
  const [protoOutput, setProtoOutput] = useState<string>(
    'Click any MCP, A2A, or x402 endpoint probe above to inspect live protocol responses.',
  );

  async function refreshOverview() {
    setRefreshing(true);
    try {
      const res = await fetch('/api/overview', { cache: 'no-store' });
      if (res.ok) {
        const next = (await res.json()) as AegisOverview;
        setData(next);
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function triggerLiveX402() {
    setX402Loading(true);
    try {
      const res = await fetch('/api/actions/demo-x402', { method: 'POST' });
      const json = await res.json();
      setX402Result(JSON.stringify(json, null, 2));
      if (json.ok) {
        await refreshOverview();
      }
    } catch (e: any) {
      setX402Result(JSON.stringify({ error: e?.message || 'Request failed' }, null, 2));
    } finally {
      setX402Loading(false);
    }
  }

  async function triggerAttackSim() {
    setAttackLoading(true);
    try {
      const res = await fetch('/api/actions/simulate-attack', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ target: '0x000000000000000000000000000000000000dEaD' }),
      });
      const json = await res.json();
      setAttackResult(JSON.stringify(json, null, 2));
    } catch (e: any) {
      setAttackResult(JSON.stringify({ error: e?.message || 'Simulation failed' }, null, 2));
    } finally {
      setAttackLoading(false);
    }
  }

  async function verifyEacLive() {
    setEacLoading(true);
    try {
      const res = await fetch('/api/actions/ens-eac', { method: 'POST' });
      const json = await res.json();
      setEacResult(JSON.stringify(json, null, 2));
      await refreshOverview();
    } catch (e: any) {
      setEacResult(JSON.stringify({ error: e?.message || 'EAC check failed' }, null, 2));
    } finally {
      setEacLoading(false);
    }
  }

  async function probeProtocol(kind: 'mcp-tools' | 'mcp-ens' | 'a2a' | 'x402-402') {
    setProtoLoading(true);
    try {
      if (kind === 'mcp-tools') {
        const res = await fetch('/api/mcp', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
        });
        setProtoOutput(JSON.stringify(await res.json(), null, 2));
      } else if (kind === 'mcp-ens') {
        const res = await fetch('/api/mcp', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/call',
            params: { name: 'resolve_agent_ens', arguments: { name: 'oracle.aegisswarm-hq.eth' } },
          }),
        });
        setProtoOutput(JSON.stringify(await res.json(), null, 2));
      } else if (kind === 'a2a') {
        const res = await fetch('/.well-known/agent-card.json');
        setProtoOutput(JSON.stringify(await res.json(), null, 2));
      } else {
        const res = await fetch('/api/x402/alpha-signal');
        const payReq = res.headers.get('PAYMENT-REQUIRED');
        const body = await res.text();
        setProtoOutput(
          JSON.stringify(
            {
              httpStatus: res.status,
              paymentRequiredHeaderPresent: Boolean(payReq),
              paymentRequiredHeaderPreview: payReq ? `${payReq.slice(0, 120)}...` : null,
              body: body ? JSON.parse(body) : null,
            },
            null,
            2,
          ),
        );
      }
    } finally {
      setProtoLoading(false);
    }
  }

  const bloxProofs = data.bloxchain.proofs as Record<string, any>;
  const hederaVerify = data.hedera.verification as Record<string, any>;
  const ensReg = data.ens.registration as Record<string, any>;
  const ensEac = data.ens.eacLifecycle as Record<string, any>;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
      {/* Top Bar */}
      <header className="mb-6 flex flex-col gap-4 rounded-xl border border-[#1F2937] bg-[#11161F] p-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold tracking-tight text-white">
              AegisSwarm Mission Control
            </h1>
            <StatusPill
              ok={data.ens.status === 'live' && data.ens.subregistryBound}
              label={`Sepolia ENSv2 (${data.ens.rootName})`}
            />
            <StatusPill
              ok={data.hedera.status === 'live'}
              label="Hedera Testnet + Blocky402"
            />
            <StatusPill
              ok={data.bloxchain.status === 'live' && data.bloxchain.whitelistedDepositTargets.length > 0}
              label="Bloxchain BasicAccount"
            />
          </div>
          <p className="mt-1.5 text-sm text-[#8B949E]">
            Live on-chain state synced {new Date(data.fetchedAt).toLocaleTimeString()} · ENSIP-25/26/28/31 + EAC Governance + HCS Immutable Ledger + RBAC Whitelist
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="rounded-lg border border-[#1F2937] bg-[#090C10] px-3.5 py-2">
            <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
              Hedera Ledger Net
            </div>
            <div className="font-mono-tabular text-base font-semibold text-emerald-400">
              {data.hedera.pnl.netProfitHbar >= 0 ? '+' : ''}
              {data.hedera.pnl.netProfitHbar.toFixed(5)} HBAR
            </div>
          </div>
          <div className="rounded-lg border border-[#1F2937] bg-[#090C10] px-3.5 py-2">
            <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
              HCS Messages
            </div>
            <div className="font-mono-tabular text-base font-semibold text-sky-400">
              {data.hedera.ledgerMessages.length + data.hedera.decisionMessages.length} Live
            </div>
          </div>
          <div className="rounded-lg border border-[#1F2937] bg-[#090C10] px-3.5 py-2">
            <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
              ERC-8004 + ENSv2
            </div>
            <div className="font-mono-tabular text-base font-semibold text-violet-300">
              {data.ens.nodes.length} Names
            </div>
          </div>
          <button
            onClick={refreshOverview}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-lg border border-[#30363D] bg-[#161B22] px-3.5 py-2 text-sm font-medium text-white transition hover:border-emerald-500/50 hover:bg-[#1C2330] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </header>

      {/* Main 3-Column Live Grid */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* PILLAR 1: ENSv2 IDENTITY & EAC */}
        <section className="flex flex-col gap-4 rounded-xl border border-[#1F2937] bg-[#11161F] p-5">
          <div className="flex items-center justify-between border-b border-[#1F2937] pb-3">
            <div className="flex items-center gap-2">
              <GitBranch className="h-5 w-5 text-violet-400" />
              <h2 className="font-semibold text-white">ENSv2 Fleet & EAC Governance</h2>
            </div>
            <a
              href={`https://sepolia.etherscan.io/address/${data.ens.subregistryAddress}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs text-violet-300 hover:underline"
            >
              UserRegistry <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-lg border border-[#1F2937] bg-[#090C10] p-2.5">
              <div className="text-[#8B949E]">OwnedResolver</div>
              <a
                href={`https://sepolia.etherscan.io/address/${data.ens.resolverAddress}`}
                target="_blank"
                rel="noreferrer"
                className="font-mono-tabular mt-0.5 inline-flex items-center gap-1 text-sky-300 hover:underline"
              >
                {shortHex(data.ens.resolverAddress)} <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div className="rounded-lg border border-[#1F2937] bg-[#090C10] p-2.5">
              <div className="text-[#8B949E]">EAC Rotation State</div>
              <div className="font-mono-tabular mt-0.5 text-emerald-300">
                alpha={String(data.ens.alphaEacPrunedHasRoles)} · gen2={String(data.ens.alphaGen2EacActiveHasRoles)}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            {data.ens.nodes.map((node) => (
              <div
                key={node.fqdn}
                className="rounded-lg border border-[#1F2937] bg-[#090C10] p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tabular text-sm font-semibold text-white">
                    {node.fqdn}
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                      node.eacStatus === 'PRUNED'
                        ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                        : node.eacStatus === 'ACTIVE_EAC'
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                    }`}
                  >
                    {node.eacStatus}
                  </span>
                </div>
                <div className="mt-1 text-xs text-[#8B949E]">{node.role}</div>
                <div className="font-mono-tabular mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#9CA3AF]">
                  <span>addr: {shortHex(node.resolvedAddress)}</span>
                  <span>ENSIP-28: {node.ensip28VerifiedCount} EIP-712 OK</span>
                  <span>ENSIP-31: {node.ensip31PaymentRails.length} rails</span>
                  {node.erc8004SepoliaId && (
                    <span className="text-violet-300">Sep-8004 #{node.erc8004SepoliaId}</span>
                  )}
                  {node.erc8004HederaId && (
                    <span className="text-emerald-300">Hed-8004 #{node.erc8004HederaId}</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2 text-[11px] text-[#8B949E]">
            {ensReg.revealTxHash && (
              <a
                href={`https://sepolia.etherscan.io/tx/${ensReg.revealTxHash}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded border border-[#1F2937] bg-[#090C10] px-2 py-1 text-sky-300 hover:underline"
              >
                Register Reveal Tx <ExternalLink className="h-3 w-3" />
              </a>
            )}
            {ensEac.pruneAlphaTxHash && (
              <a
                href={`https://sepolia.etherscan.io/tx/${ensEac.pruneAlphaTxHash}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-rose-300 hover:underline"
              >
                EAC Prune Alpha Tx <ExternalLink className="h-3 w-3" />
              </a>
            )}
            {ensEac.regrowGen2TxHash && (
              <a
                href={`https://sepolia.etherscan.io/tx/${ensEac.regrowGen2TxHash}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-emerald-300 hover:underline"
              >
                EAC Regrow Gen2 Tx <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          <div className="mt-auto pt-2">
            <button
              onClick={verifyEacLive}
              disabled={eacLoading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-violet-500/40 bg-violet-500/10 px-3 py-2 text-xs font-medium text-violet-200 transition hover:bg-violet-500/20 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {eacLoading ? 'Querying Sepolia UserRegistry...' : 'Verify Live UserRegistry EAC Roles'}
            </button>
            {eacResult && (
              <pre className="mt-2 max-h-36 overflow-auto rounded-lg border border-[#1F2937] bg-[#090C10] p-2.5 text-[11px] text-emerald-200">
                {eacResult}
              </pre>
            )}
          </div>
        </section>

        {/* PILLAR 2: HEDERA AGENTIC ECONOMY & DEFI */}
        <section className="flex flex-col gap-4 rounded-xl border border-[#1F2937] bg-[#11161F] p-5">
          <div className="flex items-center justify-between border-b border-[#1F2937] pb-3">
            <div className="flex items-center gap-2">
              <Coins className="h-5 w-5 text-emerald-400" />
              <h2 className="font-semibold text-white">Hedera x402 Economy & DeFi</h2>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <a
                href={`https://hashscan.io/testnet/topic/${data.hedera.ledgerTopicId}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-emerald-300 hover:underline"
              >
                HCS Ledger <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href={`https://hashscan.io/testnet/topic/${data.hedera.decisionTopicId}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-sky-300 hover:underline"
              >
                HCS Audit <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          {/* Live Mirror Accounts */}
          <div className="grid grid-cols-2 gap-2">
            {data.hedera.accounts.map((acc) => (
              <a
                key={acc.accountId}
                href={acc.hashscanUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-[#1F2937] bg-[#090C10] p-2.5 transition hover:border-emerald-500/40"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium capitalize text-white">{acc.label}</span>
                  <span className="font-mono-tabular text-[#8B949E]">{acc.accountId}</span>
                </div>
                <div className="font-mono-tabular mt-1 text-sm font-semibold text-emerald-300">
                  {acc.hbarBalance.toFixed(4)} HBAR
                </div>
                {Number(acc.sauceRawBalance) > 0 && (
                  <div className="font-mono-tabular text-[11px] text-amber-300">
                    SAUCE raw: {acc.sauceRawBalance}
                  </div>
                )}
              </a>
            ))}
          </div>

          {/* SaucerSwap Proof */}
          {hederaVerify.saucerSwapTxHash && (
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-emerald-300">
                  SaucerSwap V2 Swap Proof (HBAR → SAUCE)
                </span>
                <a
                  href={`https://hashscan.io/testnet/transaction/${hederaVerify.saucerSwapTxHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-sky-300 hover:underline"
                >
                  HashScan <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <div className="font-mono-tabular mt-1 text-[#9CA3AF]">
                tx: {shortHex(String(hederaVerify.saucerSwapTxHash), 10, 6)} · HCS Decision Seq #
                {String(hederaVerify.decisionHcsSeq || '1')}
              </div>
            </div>
          )}

          {/* HCS Feed */}
          <div>
            <div className="mb-2 flex items-center justify-between text-xs text-[#8B949E]">
              <span>Live HCS Ledger & Decision Stream</span>
              <span className="font-mono-tabular">
                Ext Revenue: {data.hedera.pnl.externalRevenueCount} · Costs: {data.hedera.pnl.totalCostHbar} HBAR
              </span>
            </div>
            <div className="flex max-h-56 flex-col gap-1.5 overflow-auto pr-1">
              {data.hedera.ledgerMessages.slice(0, 8).map((m) => (
                <div
                  key={`l-${m.sequenceNumber}`}
                  className="flex items-center justify-between rounded border border-[#1F2937] bg-[#090C10] px-2.5 py-1.5 text-xs"
                >
                  <div className="truncate pr-2">
                    <span className="font-mono-tabular mr-2 text-[#8B949E]">#{m.sequenceNumber}</span>
                    <span
                      className={`mr-2 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                        m.payload.kind === 'revenue'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : m.payload.kind === 'cost'
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-sky-500/15 text-sky-300'
                      }`}
                    >
                      {String(m.payload.kind || 'event')}
                    </span>
                    <span className="text-[#E6EDF3]">
                      {String(m.payload.purpose || m.payload.agent || 'HCS event')}
                    </span>
                  </div>
                  <span className="font-mono-tabular shrink-0 text-emerald-300">
                    {typeof m.payload.amountHbar === 'number'
                      ? `${m.payload.amountHbar} HBAR`
                      : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-auto pt-2">
            <button
              onClick={triggerLiveX402}
              disabled={x402Loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50"
            >
              <Zap className="h-4 w-4" />
              {x402Loading
                ? 'Settling Live Blocky402 Payment...'
                : 'Trigger Live x402 Cycle (alpha → oracle + HCS Log)'}
            </button>
            {x402Result && (
              <pre className="mt-2 max-h-36 overflow-auto rounded-lg border border-[#1F2937] bg-[#090C10] p-2.5 text-[11px] text-emerald-200">
                {x402Result}
              </pre>
            )}
          </div>
        </section>

        {/* PILLAR 3: BLOXCHAIN ON-CHAIN GUARDRAILS */}
        <section className="flex flex-col gap-4 rounded-xl border border-[#1F2937] bg-[#11161F] p-5">
          <div className="flex items-center justify-between border-b border-[#1F2937] pb-3">
            <div className="flex items-center gap-2">
              <Lock className="h-5 w-5 text-sky-400" />
              <h2 className="font-semibold text-white">Bloxchain RBAC Guardrails</h2>
            </div>
            <a
              href={data.bloxchain.governedAccountUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs text-sky-300 hover:underline"
            >
              BasicAccount <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="rounded-lg border border-[#1F2937] bg-[#090C10] p-2.5">
              <div className="text-[#8B949E]">Vault ETH</div>
              <div className="font-mono-tabular mt-0.5 text-sm font-semibold text-white">
                {Number(data.bloxchain.ethBalance).toFixed(5)}
              </div>
            </div>
            <div className="rounded-lg border border-[#1F2937] bg-[#090C10] p-2.5">
              <div className="text-[#8B949E]">Vault WETH</div>
              <div className="font-mono-tabular mt-0.5 text-sm font-semibold text-emerald-300">
                {Number(data.bloxchain.wethBalance).toFixed(5)}
              </div>
            </div>
            <div className="rounded-lg border border-[#1F2937] bg-[#090C10] p-2.5">
              <div className="text-[#8B949E]">Timelock / Roles</div>
              <div className="font-mono-tabular mt-0.5 text-sm font-semibold text-sky-300">
                {Math.round(data.bloxchain.timeLockPeriodSec / 3600)}h / {data.bloxchain.supportedRolesCount}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-[#1F2937] bg-[#090C10] p-3 text-xs">
            <div className="text-[#8B949E]">
              Whitelisted Target for <code className="text-sky-300">deposit() (0xd0e30db0)</code>
            </div>
            <div className="font-mono-tabular mt-1 text-emerald-300">
              {data.bloxchain.whitelistedDepositTargets[0] || 'None'}
            </div>
          </div>

          {/* 3 Mandatory Proof Cards */}
          <div className="flex flex-col gap-2 text-xs">
            {bloxProofs.allowedAction && (
              <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2">
                <div className="flex items-center gap-2 text-emerald-200">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  <span>Allowed Action (WETH.deposit)</span>
                </div>
                <a
                  href={`https://sepolia.etherscan.io/tx/${bloxProofs.allowedAction.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono-tabular inline-flex items-center gap-1 text-emerald-300 hover:underline"
                >
                  {shortHex(bloxProofs.allowedAction.txHash)} <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}
            {bloxProofs.rejectedAction && (
              <div className="flex items-center justify-between rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2">
                <div className="flex items-center gap-2 text-rose-200">
                  <XCircle className="h-4 w-4 text-rose-400" />
                  <span>Blocked Attack (TargetNotWhitelisted)</span>
                </div>
                <a
                  href={`https://sepolia.etherscan.io/tx/${bloxProofs.rejectedAction.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono-tabular inline-flex items-center gap-1 text-rose-300 hover:underline"
                >
                  {shortHex(bloxProofs.rejectedAction.txHash)} <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}
            {bloxProofs.reviewBeforeSettle && (
              <div className="flex items-center justify-between rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2">
                <div className="flex items-center gap-2 text-sky-200">
                  <Activity className="h-4 w-4 text-sky-400" />
                  <span>Review-Before-Settle (Approve & Cancel)</span>
                </div>
                <div className="flex items-center gap-2 font-mono-tabular">
                  <a
                    href={`https://sepolia.etherscan.io/tx/${bloxProofs.reviewBeforeSettle.approvedSettleTxHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sky-300 hover:underline"
                  >
                    Approve #{bloxProofs.reviewBeforeSettle.approvedTxId}
                  </a>
                  <a
                    href={`https://sepolia.etherscan.io/tx/${bloxProofs.reviewBeforeSettle.cancelledTxHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-amber-300 hover:underline"
                  >
                    Cancel #{bloxProofs.reviewBeforeSettle.cancelledTxId}
                  </a>
                </div>
              </div>
            )}
          </div>

          <div className="mt-auto pt-2">
            <button
              onClick={triggerAttackSim}
              disabled={attackLoading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50"
            >
              <ShieldAlert className="h-4 w-4" />
              {attackLoading
                ? 'Simulating Unwhitelisted eth_call...'
                : 'Simulate Rogue Agent Attack (0x...dEaD)'}
            </button>
            {attackResult && (
              <pre className="mt-2 max-h-36 overflow-auto rounded-lg border border-[#1F2937] bg-[#090C10] p-2.5 text-[11px] text-rose-200">
                {attackResult}
              </pre>
            )}
          </div>
        </section>
      </div>

      {/* Live MCP / A2A / x402 Protocol Explorer */}
      <section className="mt-6 rounded-xl border border-[#1F2937] bg-[#11161F] p-5">
        <div className="flex flex-col gap-3 border-b border-[#1F2937] pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Terminal className="h-5 w-5 text-amber-400" />
            <h2 className="font-semibold text-white">
              Live Agent Protocol Endpoints (MCP · A2A · x402)
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => probeProtocol('mcp-tools')}
              disabled={protoLoading}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#30363D] bg-[#090C10] px-2.5 py-1.5 text-xs text-white hover:border-sky-500/50"
            >
              <Cpu className="h-3.5 w-3.5 text-sky-400" /> POST /api/mcp (tools/list)
            </button>
            <button
              onClick={() => probeProtocol('mcp-ens')}
              disabled={protoLoading}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#30363D] bg-[#090C10] px-2.5 py-1.5 text-xs text-white hover:border-violet-500/50"
            >
              <GitBranch className="h-3.5 w-3.5 text-violet-400" /> POST /api/mcp (resolve_agent_ens)
            </button>
            <button
              onClick={() => probeProtocol('a2a')}
              disabled={protoLoading}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#30363D] bg-[#090C10] px-2.5 py-1.5 text-xs text-white hover:border-emerald-500/50"
            >
              <Network className="h-3.5 w-3.5 text-emerald-400" /> GET /.well-known/agent-card.json
            </button>
            <button
              onClick={() => probeProtocol('x402-402')}
              disabled={protoLoading}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#30363D] bg-[#090C10] px-2.5 py-1.5 text-xs text-white hover:border-amber-500/50"
            >
              <Zap className="h-3.5 w-3.5 text-amber-400" /> GET /api/x402/alpha-signal (HTTP 402)
            </button>
          </div>
        </div>
        <pre className="mt-3 max-h-64 overflow-auto rounded-lg border border-[#1F2937] bg-[#090C10] p-3.5 font-mono-tabular text-xs text-[#C9D1D9]">
          {protoOutput}
        </pre>
      </section>
    </div>
  );
}
