"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, LogOut, RefreshCw, Wallet } from "lucide-react";
import { Modal, Notice } from "@/components/ui";
import { useWallet } from "@/components/WalletProvider";
import { formatWalletError, listWalletOptions, type WalletOption } from "@/lib/walletKit";

export function WalletModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const {
    address,
    walletId,
    walletName,
    networkMismatch,
    network,
    expectedNetwork,
    connecting,
    walletError,
    clearWalletError,
    connectWallet,
    disconnect,
  } = useWallet();
  const [options, setOptions] = useState<WalletOption[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const detectionIdRef = useRef(0);

  const detectWallets = useCallback(async (showLoading: boolean) => {
    const detectionId = ++detectionIdRef.current;
    if (showLoading) {
      setOptions(null);
      setLoadError(null);
    }
    setRefreshing(true);
    try {
      const list = await listWalletOptions();
      if (detectionId !== detectionIdRef.current) return;
      setOptions(list);
      setLoadError(null);
    } catch (error) {
      if (detectionId !== detectionIdRef.current) return;
      setLoadError(formatWalletError(error));
      setOptions((previous) => previous ?? []);
    } finally {
      if (detectionId === detectionIdRef.current) {
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!open) {
      detectionIdRef.current += 1;
      return;
    }
    const startTimer = window.setTimeout(() => {
      void detectWallets(true);
    }, 0);

    const handleFocus = () => {
      void detectWallets(false);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void detectWallets(false);
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearTimeout(startTimer);
      detectionIdRef.current += 1;
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [open, detectWallets]);

  async function handleSelect(option: WalletOption) {
    clearWalletError();
    if (option.id === walletId && address) {
      onClose();
      return;
    }
    setPendingId(option.id);
    const connected = await connectWallet(option.id);
    setPendingId(null);
    if (connected) onClose();
  }

  function handleDisconnect() {
    disconnect();
    onClose();
  }

  return (
    <Modal open={open} onClose={() => (connecting ? undefined : onClose())} title="Connect a Stellar wallet">
      <div className="space-y-4">
        <p className="text-[13px] leading-relaxed text-ink-2">
          Choose a Stellar wallet to connect. AUREON never requests seed phrases or private keys —
          every transaction and authentication challenge is signed inside your wallet.
        </p>

        {address && (
          <div className="inset flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
            <span className="text-ink-2">
              Connected: <span className="font-medium text-ink">{walletName ?? "Wallet"}</span>
            </span>
            <button
              type="button"
              onClick={handleDisconnect}
              className="inline-flex items-center gap-1.5 text-bad transition hover:text-bad"
            >
              <LogOut className="h-3.5 w-3.5" />
              Disconnect
            </button>
          </div>
        )}

        {networkMismatch && (
          <Notice tone="warning" title="Wallet network mismatch">
            Your wallet is on <strong className="font-mono">{network}</strong> but AUREON targets{" "}
            <strong className="font-mono">{expectedNetwork}</strong>. Switch networks inside your
            wallet — AUREON will not switch networks for you.
          </Notice>
        )}

        {walletError && (
          <div className="rounded-lg bg-bad-soft p-3 text-xs text-bad">
            {walletError}
          </div>
        )}

        {loadError && (
          <div className="rounded-lg bg-warn-soft p-3 text-xs text-warn">
            {loadError}
          </div>
        )}

        {options === null ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-line bg-inset p-4 text-xs text-ink-2">
            <RefreshCw className="h-4 w-4 animate-spin text-info" />
            Detecting available Stellar wallets…
          </div>
        ) : (
          <>
            {refreshing && (
              <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <RefreshCw className="h-3 w-3 animate-spin text-indigo-300" />
                Refreshing wallet detection…
              </p>
            )}
            <ul className="space-y-2">
            {options.map((option) => {
              const isActive = option.id === walletId && Boolean(address);
              const unavailableExtension = option.kind === "extension" && !option.isAvailable;
              const isPending = pendingId === option.id && connecting;
              return (
                <li key={option.id}>
                  <div className="flex items-center gap-3 rounded-xl bg-panel p-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-info-soft text-xs font-semibold text-info">
                      {option.name.slice(0, 2)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-ink">{option.name}</span>
                        {isActive ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2 py-0.5 text-xs font-medium text-ok">
                            <CheckCircle2 className="h-3 w-3" /> Connected
                          </span>
                        ) : option.isAvailable ? (
                          <span className="rounded-full border border-line-strong px-2 py-0.5 text-xs font-medium text-ink-2">
                            {option.kind === "web" ? "Web wallet" : "Available"}
                          </span>
                        ) : (
                          <span className="rounded-full bg-warn-soft px-2 py-0.5 text-xs font-medium text-warn">
                            Not detected
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs leading-relaxed text-ink-3">
                        {option.description}
                      </p>
                    </div>
                    {unavailableExtension ? (
                      <a
                        href={option.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line-strong px-2.5 py-1.5 text-xs font-medium text-ink-2 transition hover:border-info-line hover:text-ink"
                      >
                        Install <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleSelect(option)}
                        disabled={connecting || isPending}
                        aria-label={isActive ? `${option.name} (connected)` : `Connect with ${option.name}`}
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                          isActive
                            ? "bg-ok-soft text-ok"
                            : "bg-solid text-on-solid hover:bg-solid-hover"
                        }`}
                      >
                        {isPending ? (
                          <>
                            <RefreshCw className="h-3 w-3 animate-spin" /> Connecting…
                          </>
                        ) : (
                          <>
                            <Wallet className="h-3 w-3" />
                            {isActive ? "Connected" : "Connect"}
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
            </ul>
          </>
        )}

        <p className="flex items-start gap-2 text-xs leading-relaxed text-ink-3">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" />
          Switching wallets disconnects the current wallet and clears its API session. Wallets that
          cannot sign arbitrary messages (for example Albedo and Rabet) authenticate by signing a
          zero-value challenge transaction instead.
        </p>
      </div>
    </Modal>
  );
}

