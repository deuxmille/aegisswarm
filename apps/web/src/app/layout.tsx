import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'AegisSwarm — Governed Multi-Agent Quant Mission Control',
  description:
    'Live institutional cockpit unifying ENSv2 Identity & EAC Fleet Control, Hedera x402 + HCS + SaucerSwap V2 Economy, and Bloxchain RBAC Guardrails.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#090C10] text-[#E6EDF3] selection:bg-emerald-500/30 selection:text-emerald-200">
        {children}
      </body>
    </html>
  );
}
