"use client";

import { Suspense, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  LogOut,
  Menu,
  PanelLeft,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { useWallet } from "./WalletProvider";
import { WalletModal } from "./WalletModal";
import { Modal, StatusBadge } from "./ui";
import { Breadcrumbs, RailSlot, SidebarNav, TopBarTools } from "./ShellNav";
import {
  formatAssetFromStroops,
  shortAddress,
  CONTRACT_ID,
} from "@/lib/api";
import { usePreference } from "@/lib/preferences";

export function AppShell({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [rail, setRail] = useState<boolean | null>(null);
  const [sidebar, setSidebar] = usePreference("aureon.sidebar", "open");
  const sidebarOpen = sidebar !== "closed";
  const {
    address,
    accountEpoch,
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
      <Link
        href="/"
        className="flex h-[68px] shrink-0 items-center gap-2.5 px-5"
        onClick={() => setMobileOpen(false)}
        aria-label="AUREON home"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-solid text-on-solid">
          <ShieldCheck className="h-3.5 w-3.5" />
        </span>
        <span className="text-sm font-semibold text-ink">AUREON</span>
      </Link>

      <Suspense
        fallback={
          <nav className="flex-1 px-3 py-5" aria-label="Main navigation">
            <div className="shimmer h-4 w-24 rounded" />
          </nav>
        }
      >
        <SidebarNav onNavigate={() => setMobileOpen(false)} />
      </Suspense>

      <div className="px-5 py-4 text-xs text-ink-3">
        <p className="flex items-center gap-2 text-ink-2">
          <span className="h-1.5 w-1.5 rounded-full bg-ok-solid" />
          Stellar {expectedNetwork.charAt(0) + expectedNetwork.slice(1).toLowerCase()}
        </p>
        <p className="mt-1">Contract {shortAddress(CONTRACT_ID, 5, 4)}</p>
      </div>
    </div>
  );

  const txTone =
    lastTxResult?.status === "SUCCESS"
      ? "border-ok-line bg-ok-soft text-ok"
      : lastTxResult?.status === "PENDING"
        ? "border-info-line bg-info-soft text-info"
        : "border-bad-line bg-bad-soft text-bad";

  return (
    <div className="app-root min-h-screen">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-solid focus:px-4 focus:py-2 focus:text-sm focus:text-on-solid"
      >
        Skip to main content
      </a>

      {/* Desktop sidebar */}
      {sidebarOpen && (
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-[212px] border-r border-line bg-canvas lg:block">
          {navContent}
        </aside>
      )}

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-50 w-64 bg-canvas">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation"
              className="icon-btn absolute right-3 top-[18px]"
            >
              <X className="h-5 w-5" />
            </button>
            {navContent}
          </aside>
        </div>
      )}

      {/* Main column */}
      <div className={`app-main ${sidebarOpen ? "lg:pl-[212px]" : ""}`}>
        <header className="sticky top-0 z-20 flex h-[68px] items-center justify-between gap-3 border-b border-line bg-canvas px-4 md:px-7">
          <div className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="icon-btn lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setSidebar(sidebarOpen ? "closed" : "open")}
              aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
              className="icon-btn hidden lg:inline-flex"
            >
              <PanelLeft className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <Suspense fallback={null}>
              <Breadcrumbs />
            </Suspense>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Suspense fallback={null}>
              <TopBarTools rail={rail} onRailChange={setRail} />
            </Suspense>
            {networkMismatch && (
              <span
                className="hidden items-center gap-1.5 rounded-[10px] bg-warn-soft px-2.5 py-2 text-xs font-medium text-warn md:inline-flex"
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
                    className="hidden items-center gap-1.5 rounded-[10px] bg-ok-soft px-2.5 py-2 text-xs font-medium text-ok sm:inline-flex"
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
                    className="inline-flex items-center gap-1.5 rounded-[10px] bg-warn-soft px-2.5 py-2 text-xs font-medium text-warn transition hover:bg-warn-soft disabled:opacity-50"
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
                  className="inline-flex items-center gap-1.5 rounded-[10px] bg-info-soft px-2.5 py-2 text-xs text-info transition hover:border-info-line hover:bg-info-soft"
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
                  className="icon-btn"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setWalletModalOpen(true)}
                disabled={connecting}
                className="btn btn-primary btn-sm ml-1.5"
              >
                <Wallet className="h-3.5 w-3.5" />
                {connecting ? "Connecting…" : "Connect Wallet"}
              </button>
            )}
          </div>
        </header>

        {walletError && !txReview && (
          <div className="mx-4 mt-4 flex items-start justify-between gap-3 rounded-xl bg-bad-soft px-4 py-3 text-xs text-bad md:mx-7">
            <span className="leading-relaxed">{walletError}</span>
            <button
              type="button"
              onClick={clearWalletError}
              aria-label="Dismiss wallet error"
              className="text-bad transition hover:text-bad"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {networkMismatch && (
          <div className="mx-4 mt-4 flex items-start gap-2.5 rounded-xl bg-warn-soft px-4 py-3 text-xs text-warn md:mx-7">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" />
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
            className={`mx-4 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs md:mx-7 ${txTone}`}
          >
            <div className="flex flex-wrap items-center gap-2.5">
              {lastTxResult.status === "SUCCESS" ? (
                <CheckCircle2 className="h-4 w-4 text-ok" />
              ) : lastTxResult.status === "PENDING" ? (
                <Activity className="h-4 w-4 animate-pulse text-info" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-bad" />
              )}
              <span className="font-medium">Transaction {lastTxResult.status}</span>
              {lastTxResult.assetCode && (
                <span className="font-medium">
                  {lastTxResult.amountDisplay ??
                    (lastTxResult.amountStroops
                      ? formatAssetFromStroops(
                          lastTxResult.amountStroops,
                          lastTxResult.assetCode,
                        )
                      : lastTxResult.assetCode)}
                </span>
              )}
              <span className="font-mono">{shortAddress(lastTxResult.hash, 10, 8)}</span>
              <StatusBadge status={lastTxResult.status} />
              {lastTxResult.status === "PENDING" && (
                <span className="text-xs opacity-80">
                  {isTrackingTx ? "Tracking ledger confirmation…" : "Awaiting confirmation"}
                </span>
              )}
            </div>
            <div className="flex items-center gap-3">
              <a
                href={lastTxResult.explorerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-info hover:underline"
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

        <main
          key={accountEpoch}
          id="main-content"
          className="mx-auto max-w-[1440px] px-4 py-6 md:px-7"
        >
          {children}
        </main>
      </div>

      {/* Transaction review & signing modal */}
      <Modal
        open={Boolean(txReview)}
        onClose={closeTxReview}
        title={txReview?.title ?? "Sign Transaction"}
      >
        {txReview && (() => {
          const reviewAssetCode =
            txReview.assetCode ?? txReview.prepared.assetCode;
          const reviewToken =
            txReview.assetTokenAddress ?? txReview.prepared.assetTokenAddress;
          const reviewAmount = txReview.amountDisplay
            ? txReview.amountDisplay
            : txReview.amountStroops && reviewAssetCode
              ? formatAssetFromStroops(txReview.amountStroops, reviewAssetCode)
              : null;
          return (
            <div className="space-y-4">
              <p className="text-[13px] leading-relaxed text-ink-2">
                {txReview.description}
              </p>

              <div className="inset space-y-2 p-4 text-xs">
                <div className="flex justify-between gap-4">
                  <span className="text-ink-3">Operation</span>
                  <span className="font-mono text-info">
                    {txReview.prepared.operation}
                  </span>
                </div>
                {reviewAssetCode && (
                  <div className="flex justify-between gap-4">
                    <span className="text-ink-3">Asset</span>
                    <span className="font-semibold text-ink">
                      {reviewAssetCode}
                    </span>
                  </div>
                )}
                {reviewAmount && (
                  <div className="flex justify-between gap-4">
                    <span className="text-ink-3">Amount</span>
                    <span className="font-mono text-ink tabular-nums">
                      {reviewAmount}
                    </span>
                  </div>
                )}
                {reviewToken && (
                  <div className="flex justify-between gap-4">
                    <span className="text-ink-3">Asset contract</span>
                    <span className="font-mono text-ink-2">
                      {shortAddress(reviewToken, 8, 6)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <span className="text-ink-3">Required role</span>
                  <span className="font-medium text-ink">
                    {txReview.prepared.requiredRole}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-ink-3">Signer</span>
                  <span className="font-mono text-ink">
                    {shortAddress(txReview.prepared.sourceAccount, 8, 6)}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-ink-3">Network</span>
                  <span className="font-mono text-ink">
                    {txReview.prepared.network}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-ink-3">Contract</span>
                  <span className="font-mono text-ink-2">
                    {shortAddress(txReview.prepared.contractId, 8, 6)}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-ink-3">Est. network fee (XLM stroops)</span>
                  <span className="text-ink tabular-nums">
                    {txReview.prepared.estimatedFeeStroops}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-ink-3">Simulated ledger</span>
                  <span className="text-ink tabular-nums">
                    {txReview.prepared.latestLedger}
                  </span>
                </div>
              </div>

            {networkMismatch && (
              <div className="flex items-start gap-2 rounded-lg bg-warn-soft p-3 text-xs text-warn">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" />
                <span>
                  {walletName ?? "Wallet"} is on <strong className="font-mono">{network}</strong>,
                  but this transaction targets{" "}
                  <strong className="font-mono">{expectedNetwork}</strong>. Switch networks in your
                  wallet to continue.
                </span>
              </div>
            )}

            {walletError && (
              <div className="rounded-lg bg-bad-soft p-3 text-xs text-bad">
                {walletError}
              </div>
            )}

            <p className="text-xs leading-relaxed text-ink-3">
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
          );
        })()}
      </Modal>

      <Suspense fallback={null}>
        <RailSlot rail={rail} onClose={() => setRail(false)} />
      </Suspense>

      <WalletModal open={walletModalOpen} onClose={() => setWalletModalOpen(false)} />
    </div>
  );
}
