"use client";

import { Suspense, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Bot,
  Briefcase,
  CheckCircle2,
  Cpu,
  ExternalLink,
  FileCheck2,
  FileSignature,
  GitBranch,
  KeyRound,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Scale,
  Settings,
  ShieldCheck,
  UserCheck,
  Wallet,
  X,
} from "lucide-react";
import { useWallet } from "./WalletProvider";
import { WalletModal } from "./WalletModal";
import { Modal, StatusBadge } from "./ui";
import { shortAddress, CONTRACT_ID } from "@/lib/api";

const NAV_GROUPS: Array<{
  label: string;
  items: Array<{ href: string; label: string; icon: typeof LayoutDashboard }>;
}> = [
  {
    label: "Overview",
    items: [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    label: "Execution",
    items: [
      { href: "/orders", label: "Parent Orders", icon: Layers },
      { href: "/children", label: "Child Orders", icon: GitBranch },
      { href: "/agreements", label: "Agreements", icon: FileSignature },
      { href: "/evidence", label: "Evidence", icon: FileCheck2 },
    ],
  },
  {
    label: "Assurance",
    items: [
      { href: "/verification", label: "Verification", icon: ShieldCheck },
      { href: "/founder", label: "Founder Desk", icon: Briefcase },
      { href: "/provider", label: "Provider Desk", icon: UserCheck },
      { href: "/disputes", label: "Dispute Centre", icon: Scale },
    ],
  },
  {
    label: "Network",
    items: [
      { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
      { href: "/agents", label: "Agent Network", icon: Bot },
      { href: "/interoperability", label: "MCP / A2A", icon: Cpu },
    ],
  },
  {
    label: "System",
    items: [{ href: "/settings", label: "Settings", icon: Settings }],
  },
];

function SidebarNav({ onNavigate }: { onNavigate: () => void }) {
  const pathname = usePathname();
  return (
    <nav
      className="flex-1 space-y-5 overflow-y-auto px-3 py-5"
      aria-label="Main navigation"
    >
      {NAV_GROUPS.map((group) => (
        <div key={group.label}>
          <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-600">
            {group.label}
          </p>
          <div className="space-y-0.5">
            {group.items.map((item) => {
              const isActive =
                pathname === item.href || pathname.startsWith(`${item.href}/`);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={isActive ? "page" : undefined}
                  className={`group relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors ${
                    isActive
                      ? "bg-indigo-500/[0.12] text-indigo-100"
                      : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-100"
                  }`}
                >
                  {isActive && (
                    <span className="absolute left-0 top-1/2 h-4 w-[2px] -translate-y-1/2 rounded-full bg-indigo-400" />
                  )}
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? "text-indigo-300" : "text-slate-500 group-hover:text-slate-300"
                    }`}
                  />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const {
    address,
    walletName,
    network,
    networkMismatch,
    expectedNetwork,
    connecting,
    disconnect,
    authenticate,
    authenticating,
    sessionState,
    walletError,
    clearWalletError,
    txReview,
    txSubmitting,
    closeTxReview,
    confirmAndSignTx,
    lastTxResult,
    isTrackingTx,
    clearLastTxResult,
  } = useWallet();

  const navContent = (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-800/70 px-5 py-5">
        <Link
          href="/"
          className="flex items-center gap-2.5"
          onClick={() => setMobileOpen(false)}
          aria-label="AUREON home"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-400/30 bg-indigo-500/15 text-indigo-200 shadow-[0_0_24px_-6px_rgba(99,102,241,0.8)]">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <div className="text-[15px] font-semibold tracking-[0.2em] text-slate-100">
              AUREON
            </div>
            <p className="text-[9.5px] font-medium uppercase tracking-[0.18em] text-slate-500">
              Transaction Assurance
            </p>
          </div>
        </Link>
      </div>

      <Suspense
        fallback={
          <nav className="flex-1 px-3 py-5" aria-label="Main navigation">
            <div className="shimmer h-4 w-24 rounded" />
          </nav>
        }
      >
        <SidebarNav onNavigate={() => setMobileOpen(false)} />
      </Suspense>

      <div className="border-t border-slate-800/70 px-5 py-4">
        <div className="flex items-center justify-between text-[10.5px]">
          <span className="font-medium uppercase tracking-[0.14em] text-slate-500">
            Network
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Stellar {expectedNetwork.charAt(0) + expectedNetwork.slice(1).toLowerCase()}
          </span>
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-[10px] text-slate-600">
          <Activity className="h-3 w-3" />
          Soroban contract {shortAddress(CONTRACT_ID, 5, 4)}
        </p>
      </div>
    </div>
  );

  const txTone =
    lastTxResult?.status === "SUCCESS"
      ? "border-emerald-500/30 bg-emerald-500/[0.08] text-emerald-100"
      : lastTxResult?.status === "PENDING"
        ? "border-indigo-500/30 bg-indigo-500/[0.08] text-indigo-100"
        : "border-rose-500/30 bg-rose-500/[0.08] text-rose-100";

  return (
    <div className="min-h-screen">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-indigo-600 focus:px-4 focus:py-2 focus:text-sm focus:text-white"
      >
        Skip to main content
      </a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-800/70 bg-[#060911]/95 backdrop-blur-xl lg:block">
        {navContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-50 w-64 border-r border-slate-800 bg-[#060911]">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation"
              className="absolute right-3 top-5 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
            {navContent}
          </aside>
        </div>
      )}

      {/* Main column */}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-800/70 bg-[#04060b]/85 px-4 backdrop-blur-xl md:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="rounded-lg border border-slate-800 p-2 text-slate-300 hover:bg-slate-900 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <Link
              href="/dashboard"
              className="hidden text-xs font-medium text-slate-500 transition hover:text-slate-200 sm:block"
            >
              Workspace
            </Link>
            <span className="hidden h-4 w-px bg-slate-800 sm:block" />
            <span className="hidden items-center gap-1.5 font-mono text-[11px] text-slate-400 sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {expectedNetwork}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {networkMismatch && (
              <span
                className="hidden items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-200 md:inline-flex"
                title={`Wallet is on ${network}; protocol expects ${expectedNetwork}`}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                Wallet: {network}
              </span>
            )}

            {address ? (
              <>
                {sessionState === "authenticated" ? (
                  <span
                    className="hidden items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-200 sm:inline-flex"
                    title="Wallet session authenticated"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Session active
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void authenticate()}
                    disabled={authenticating}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {authenticating
                      ? "Signing…"
                      : sessionState === "expired"
                        ? "Session expired — Sign in"
                        : "Sign in"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setWalletModalOpen(true)}
                  aria-label="Switch wallet"
                  title={`${walletName ?? "Wallet"} · ${address} — click to switch wallet`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-2.5 py-1.5 text-[11px] text-indigo-100 transition hover:border-indigo-400/50 hover:bg-indigo-500/20"
                >
                  <Wallet className="h-3.5 w-3.5" />
                  <span className="hidden max-w-[9rem] truncate font-medium sm:inline">
                    {walletName ?? "Wallet"}
                  </span>
                  <span className="font-mono">{shortAddress(address)}</span>
                </button>
                <button
                  type="button"
                  onClick={disconnect}
                  aria-label="Disconnect wallet"
                  title="Disconnect wallet"
                  className="rounded-lg border border-slate-800 p-2 text-slate-400 transition hover:bg-slate-900 hover:text-slate-200"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setWalletModalOpen(true)}
                disabled={connecting}
                className="btn btn-primary btn-sm"
              >
                <Wallet className="h-3.5 w-3.5" />
                {connecting ? "Connecting…" : "Connect Wallet"}
              </button>
            )}
          </div>
        </header>

        {walletError && !txReview && (
          <div className="mx-4 mt-4 flex items-start justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/[0.08] px-4 py-3 text-xs text-rose-200 md:mx-8">
            <span className="leading-relaxed">{walletError}</span>
            <button
              type="button"
              onClick={clearWalletError}
              aria-label="Dismiss wallet error"
              className="text-rose-300/70 transition hover:text-rose-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {networkMismatch && (
          <div className="mx-4 mt-4 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-4 py-3 text-xs text-amber-100 md:mx-8">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>
              Your wallet is on <strong className="font-mono">{network}</strong> but AUREON is
              configured for <strong className="font-mono">{expectedNetwork}</strong>. Switch
              networks in {walletName ?? "your wallet"} before signing. AUREON never switches
              networks automatically.
            </span>
          </div>
        )}

        {lastTxResult && (
          <div
            className={`mx-4 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs md:mx-8 ${txTone}`}
          >
            <div className="flex flex-wrap items-center gap-2.5">
              {lastTxResult.status === "SUCCESS" ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              ) : lastTxResult.status === "PENDING" ? (
                <Activity className="h-4 w-4 animate-pulse text-indigo-300" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-rose-400" />
              )}
              <span className="font-medium">Transaction {lastTxResult.status}</span>
              <span className="font-mono">{shortAddress(lastTxResult.hash, 10, 8)}</span>
              <StatusBadge status={lastTxResult.status} />
              {lastTxResult.status === "PENDING" && (
                <span className="text-[11px] opacity-80">
                  {isTrackingTx ? "Tracking ledger confirmation…" : "Awaiting confirmation"}
                </span>
              )}
            </div>
            <div className="flex items-center gap-3">
              <a
                href={lastTxResult.explorerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-indigo-300 hover:underline"
              >
                Explorer <ExternalLink className="h-3 w-3" />
              </a>
              <button
                type="button"
                onClick={clearLastTxResult}
                className="text-current opacity-60 transition hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        <main id="main-content" className="mx-auto max-w-[1440px] px-4 py-8 md:px-8">
          {children}
        </main>
      </div>

      {/* Transaction review & signing modal */}
      <Modal
        open={Boolean(txReview)}
        onClose={closeTxReview}
        title={txReview?.title ?? "Sign Transaction"}
      >
        {txReview && (
          <div className="space-y-4">
            <p className="text-[13px] leading-relaxed text-slate-300">
              {txReview.description}
            </p>

            <div className="inset space-y-2 p-4 text-xs">
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Operation</span>
                <span className="font-mono text-indigo-300">
                  {txReview.prepared.operation}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Required role</span>
                <span className="font-medium uppercase text-slate-200">
                  {txReview.prepared.requiredRole}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Signer</span>
                <span className="font-mono text-slate-200">
                  {shortAddress(txReview.prepared.sourceAccount, 8, 6)}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Network</span>
                <span className="font-mono text-slate-200">
                  {txReview.prepared.network}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Contract</span>
                <span className="font-mono text-slate-300">
                  {shortAddress(txReview.prepared.contractId, 8, 6)}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Est. fee (stroops)</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {txReview.prepared.estimatedFeeStroops}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Simulated ledger</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {txReview.prepared.latestLedger}
                </span>
              </div>
            </div>

            {networkMismatch && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>
                  {walletName ?? "Wallet"} is on <strong className="font-mono">{network}</strong>,
                  but this transaction targets{" "}
                  <strong className="font-mono">{expectedNetwork}</strong>. Switch networks in your
                  wallet to continue.
                </span>
              </div>
            )}

            {walletError && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                {walletError}
              </div>
            )}

            <p className="text-[11px] leading-relaxed text-slate-500">
              Your wallet signs this transaction directly. AUREON never requests seed phrases or
              private keys and cannot move funds without your signature. A submitted transaction
              is only reported as successful after Stellar confirms it.
            </p>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={closeTxReview}
                disabled={txSubmitting}
                className="btn btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmAndSignTx()}
                disabled={txSubmitting || networkMismatch}
                className="btn btn-primary"
              >
                {txSubmitting
                  ? "Signing & Submitting…"
                  : `Sign with ${walletName ?? "Wallet"}`}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <WalletModal open={walletModalOpen} onClose={() => setWalletModalOpen(false)} />
    </div>
  );
}
