"use client";

import { useEffect, useState } from "react";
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
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    listWalletOptions()
      .then((list) => {
        if (!active) return;
        setOptions(list);
        setLoadError(null);
      })
      .catch((error) => {
        if (!active) return;
        setLoadError(formatWalletError(error));
        setOptions([]);
      });
    return () => {
      active = false;
    };
  }, [open]);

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
        <p className="text-[13px] leading-relaxed text-slate-400">
          Choose a Stellar wallet to connect. AUREON never requests seed phrases or private keys —
          every transaction and authentication challenge is signed inside your wallet.
        </p>

        {address && (
          <div className="inset flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
            <span className="text-slate-400">
              Connected: <span className="font-medium text-slate-100">{walletName ?? "Wallet"}</span>
            </span>
            <button
              type="button"
              onClick={handleDisconnect}
              className="inline-flex items-center gap-1.5 text-rose-300 transition hover:text-rose-200"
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
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
            {walletError}
          </div>
        )}

        {loadError && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
            {loadError}
          </div>
        )}

        {options === null ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/40 p-4 text-xs text-slate-400">
            <RefreshCw className="h-4 w-4 animate-spin text-indigo-300" />
            Detecting available Stellar wallets…
          </div>
        ) : (
          <ul className="space-y-2">
            {options.map((option) => {
              const isActive = option.id === walletId && Boolean(address);
              const unavailableExtension = option.kind === "extension" && !option.isAvailable;
              const isPending = pendingId === option.id && connecting;
              return (
                <li key={option.id}>
                  <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/40 p-3 transition hover:border-indigo-500/40">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-500/25 bg-indigo-500/10 font-mono text-xs font-semibold uppercase text-indigo-200">
                      {option.name.slice(0, 2)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-slate-100">{option.name}</span>
                        {isActive ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" /> Connected
                          </span>
                        ) : option.isAvailable ? (
                          <span className="rounded-full border border-slate-700 px-2 py-0.5 text-[10px] font-medium text-slate-400">
                            {option.kind === "web" ? "Web wallet" : "Detected"}
                          </span>
                        ) : (
                          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                            Not detected
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                        {option.description}
                      </p>
                    </div>
                    {unavailableExtension ? (
                      <a
                        href={option.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-indigo-500/40 hover:text-white"
                      >
                        Install <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleSelect(option)}
                        disabled={connecting || isPending}
                        aria-label={isActive ? `${option.name} (connected)` : `Connect with ${option.name}`}
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-medium transition disabled:opacity-50 ${
                          isActive
                            ? "border border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                            : "border border-indigo-400/40 bg-indigo-500/90 text-white hover:bg-indigo-400"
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
        )}

        <p className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-500">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          Switching wallets disconnects the current wallet and clears its API session. Wallets that
          cannot sign arbitrary messages (for example Albedo and Rabet) authenticate by signing a
          zero-value challenge transaction instead.
        </p>
      </div>
    </Modal>
  );
}
