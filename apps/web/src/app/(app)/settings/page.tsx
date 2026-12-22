"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Database,
  ExternalLink,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Wallet,
  XCircle,
} from "lucide-react";
import {
  api,
  ApiError,
  CONTRACT_ID,
  EXPECTED_NETWORK,
  USDC_CONTRACT_ID,
  shortAddress,
} from "@/lib/api";
import type {
  AuthSession,
  ContractMetadata,
  ReputationProfile,
  StellarHealthResponse,
} from "@/lib/types";
import { useWallet } from "@/components/WalletProvider";
import {
  DEFAULT_WALLET_ID,
  formatWalletError,
  listWalletOptions,
  type WalletOption,
} from "@/lib/walletKit";
import {
  AddressChip,
  Button,
  KeyValue,
  Notice,
  PageHeader,
  StatusBadge,
} from "@/components/ui";

interface ApiHealthView {
  status: string;
  network?: string;
  database: { configured: boolean; connected: boolean; latencyMs?: number; error?: string };
}

export default function SettingsPage() {
  const {
    address,
    network,
    networkMismatch,
    expectedNetwork,
    authToken,
    sessionExpiresAt,
    sessionState,
    authenticating,
    connecting,
    walletId,
    walletName,
    connectWallet,
    disconnect,
    signOut,
    authenticate,
  } = useWallet();

  const [walletOptions, setWalletOptions] = useState<WalletOption[] | null>(null);
  const [walletPendingId, setWalletPendingId] = useState<string | null>(null);
  const [walletListError, setWalletListError] = useState<string | null>(null);
  const [apiHealth, setApiHealth] = useState<ApiHealthView | null>(null);
  const [apiHealthChecked, setApiHealthChecked] = useState(false);
  const [rpcHealth, setRpcHealth] = useState<StellarHealthResponse | null>(null);
  const [contract, setContract] = useState<ContractMetadata | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [usdcBalance, setUsdcBalance] = useState<string | null>(null);
  const [reputation, setReputation] = useState<ReputationProfile | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const loading = !apiHealthChecked;

  const load = useCallback(async () => {
    const healthPromise = api
      .getHealth()
      .then((h) => {
        if (h && h.database) setApiHealth(h);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 503) {
          const details = err.details as { database?: ApiHealthView["database"] } | undefined;
          setApiHealth({
            status: "degraded",
            database: details?.database ?? { configured: true, connected: false },
          });
        } else {
          setApiHealth(null);
        }
      })
      .finally(() => setApiHealthChecked(true));

    const rpcPromise = api
      .getStellarHealth()
      .then((r) => setRpcHealth(r && typeof r.connected === "boolean" ? r : null))
      .catch(() => setRpcHealth(null));

    const contractPromise = api
      .getContract()
      .then((c) => setContract(c && c.contractId ? c : null))
      .catch(() => setContract(null));

    await Promise.all([healthPromise, rpcPromise, contractPromise]);
  }, []);

  useEffect(() => {
    let active = true;
    listWalletOptions()
      .then((list) => {
        if (active) setWalletOptions(list);
      })
      .catch((error) => {
        if (!active) return;
        setWalletOptions([]);
        setWalletListError(formatWalletError(error));
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleWalletSelect(id: string) {
    setWalletPendingId(id);
    await connectWallet(id);
    setWalletPendingId(null);
  }

  const loadWalletDetails = useCallback(async () => {
    // Defer state updates to an async tick so the effect never sets state synchronously.
    await Promise.resolve();
    if (authToken) {
      const me = await api.getAuthMe().catch(() => null);
      setSession(me && me.walletAddress ? me : null);
    } else {
      setSession(null);
    }

    if (address) {
      const [bal, rep] = await Promise.allSettled([
        api.getBalance(address),
        api.getReputation(address),
      ]);
      setUsdcBalance(
        bal.status === "fulfilled" && bal.value?.balanceUsdc !== undefined
          ? `${bal.value.balanceUsdc} USDC`
          : "Unavailable",
      );
      setReputation(rep.status === "fulfilled" ? rep.value : null);
    } else {
      setUsdcBalance(null);
      setReputation(null);
    }
  }, [address, authToken]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let active = true;
    if (authToken) {
      api
        .getAuthMe()
        .then((me) => {
          if (active) setSession(me && me.walletAddress ? me : null);
        })
        .catch(() => {
          if (active) setSession(null);
        });
    } else {
      Promise.resolve().then(() => {
        if (active) setSession(null);
      });
    }

    if (address) {
      Promise.allSettled([api.getBalance(address), api.getReputation(address)]).then(
        ([bal, rep]) => {
          if (!active) return;
          setUsdcBalance(
            bal.status === "fulfilled" && bal.value?.balanceUsdc !== undefined
              ? `${bal.value.balanceUsdc} USDC`
              : "Unavailable",
          );
          setReputation(rep.status === "fulfilled" ? rep.value : null);
        },
      );
    } else {
      Promise.resolve().then(() => {
        if (!active) return;
        setUsdcBalance(null);
        setReputation(null);
      });
    }

    return () => {
      active = false;
    };
  }, [address, authToken]);

  async function handleRefresh() {
    setRefreshing(true);
    await Promise.all([load(), loadWalletDetails()]);
    setRefreshing(false);
  }

  const dbTone = apiHealth?.database.connected
    ? "SUCCESS"
    : apiHealth?.database.configured
      ? "FAILED"
      : "WARNING";

  const healthLabel = !apiHealthChecked
    ? "Checking…"
    : apiHealth
      ? apiHealth.status
      : "Unreachable";

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Configuration & diagnostics"
        title="Settings"
        subtitle="Wallet connectivity, network configuration, authentication session and infrastructure health. AUREON never stores seed phrases or private keys."
        actions={
          <Button
            variant="secondary"
            size="sm"
            loading={refreshing}
            onClick={() => void handleRefresh()}
            icon={<RefreshCw className="h-3.5 w-3.5" />}
          >
            Refresh diagnostics
          </Button>
        }
      />

      {networkMismatch && (
        <Notice tone="warning" title="Wallet network mismatch">
          {walletName ?? "Your wallet"} is on <strong className="font-mono">{network}</strong> but
          this deployment targets <strong className="font-mono">{expectedNetwork}</strong>
          {expectedNetwork === "TESTNET"
            ? " (Stellar Testnet / Test SDF Network)."
            : "."}{" "}
          Switch networks inside {walletName ?? "your wallet"}. AUREON will not switch networks for
          you.
        </Notice>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        {/* Wallet */}
        <section className="panel p-6">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-slate-100">
            <Wallet className="h-4 w-4 text-indigo-300" />
            Stellar wallet connection
          </h2>

          <div className="mt-4 space-y-2 text-xs">
            <div className="inset flex flex-wrap items-center justify-between gap-2 p-3.5">
              <span className="text-slate-500">Active wallet</span>
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
                {address ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> {walletName ?? "Stellar wallet"}
                  </>
                ) : (
                  <>
                    <XCircle className="h-3.5 w-3.5 text-amber-400" /> Not connected
                  </>
                )}
              </span>
            </div>

            <div className="inset flex flex-wrap items-center justify-between gap-2 p-3.5">
              <span className="text-slate-500">Connected address</span>
              {address ? (
                <AddressChip address={address} />
              ) : (
                <span className="text-slate-500">Disconnected</span>
              )}
            </div>

            {address && (
              <>
                <div className="inset flex flex-wrap items-center justify-between gap-2 p-3.5">
                  <span className="text-slate-500">Wallet network</span>
                  <span
                    className={`font-mono ${
                      networkMismatch ? "text-amber-300" : "text-emerald-300"
                    }`}
                  >
                    {network || "Unknown"}
                  </span>
                </div>
                <div className="inset flex flex-wrap items-center justify-between gap-2 p-3.5">
                  <span className="text-slate-500">
                    {EXPECTED_NETWORK === "MAINNET" ? "Mainnet" : "Testnet"} USDC balance
                  </span>
                  <span className="font-mono text-emerald-300">
                    {usdcBalance || "Loading…"}
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="mt-5 flex flex-wrap gap-2.5">
            {!address ? (
              <Button
                variant="primary"
                loading={connecting && walletPendingId === DEFAULT_WALLET_ID}
                disabled={connecting}
                onClick={() => void handleWalletSelect(DEFAULT_WALLET_ID)}
                icon={<Wallet className="h-3.5 w-3.5" />}
              >
                Connect Freighter Wallet
              </Button>
            ) : (
              <>
                <Button
                  variant="success"
                  loading={authenticating}
                  onClick={() => void authenticate()}
                  icon={<KeyRound className="h-3.5 w-3.5" />}
                >
                  {authToken ? "Re-authenticate Session" : "Sign Challenge to Authenticate"}
                </Button>
                <Button variant="secondary" onClick={disconnect} icon={<LogOut className="h-3.5 w-3.5" />}>
                  Disconnect
                </Button>
              </>
            )}
          </div>

          <div className="mt-5">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Supported Stellar wallets
            </div>
            {walletListError && (
              <p className="mt-2 text-[11px] text-amber-300">{walletListError}</p>
            )}
            <ul className="mt-2 space-y-1.5">
              {(walletOptions ?? []).map((option) => {
                const isActive = option.id === walletId && Boolean(address);
                const unavailableExtension = option.kind === "extension" && !option.isAvailable;
                return (
                  <li
                    key={option.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-2 text-xs"
                  >
                    <span className="flex items-center gap-2">
                      <span className="font-medium text-slate-200">{option.name}</span>
                      {isActive ? (
                        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                          Active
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
                    </span>
                    {unavailableExtension ? (
                      <a
                        href={option.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-slate-400 transition hover:text-slate-200"
                      >
                        Install <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled={connecting || isActive}
                        aria-label={
                          isActive ? `${option.name} (connected)` : `Connect with ${option.name}`
                        }
                        onClick={() => void handleWalletSelect(option.id)}
                        className="rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-indigo-500/40 hover:text-white disabled:opacity-50"
                      >
                        {walletPendingId === option.id && connecting
                          ? "Connecting…"
                          : isActive
                            ? "Connected"
                            : address
                              ? "Switch"
                              : "Connect"}
                      </button>
                    )}
                  </li>
                );
              })}
              {walletOptions === null && (
                <li className="rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-2 text-[11px] text-slate-500">
                  Detecting available wallets…
                </li>
              )}
            </ul>
          </div>

          <p className="mt-4 flex items-start gap-2 text-[11px] leading-relaxed text-slate-500">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
            AUREON never stores or requests seed phrases, secret keys, or custodial signing
            authority. Transactions are signed inside {walletName ?? "your wallet"}.
          </p>
        </section>

        {/* Session */}
        <section className="panel p-6">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-slate-100">
            <KeyRound className="h-4 w-4 text-indigo-300" />
            Authentication session
          </h2>

          <div className="mt-4 space-y-2 text-xs">
            <div className="inset flex flex-wrap items-center justify-between gap-2 p-3.5">
              <span className="text-slate-500">Session state</span>
              <StatusBadge
                status={
                  sessionState === "authenticated"
                    ? "ACTIVE"
                    : sessionState === "expired"
                      ? "WARNING"
                      : "PENDING"
                }
              />
            </div>
            <div className="inset flex flex-wrap items-center justify-between gap-2 p-3.5">
              <span className="text-slate-500">Bearer token</span>
              <span className="font-mono text-slate-200">
                {authToken ? "Present (HMAC session)" : "None"}
              </span>
            </div>
            {sessionExpiresAt && (
              <div className="inset flex flex-wrap items-center justify-between gap-2 p-3.5">
                <span className="text-slate-500">Local expiry</span>
                <span className="font-mono text-slate-300">
                  {new Date(sessionExpiresAt).toLocaleString()}
                </span>
              </div>
            )}
            {session && (
              <>
                <div className="inset flex flex-wrap items-center justify-between gap-2 p-3.5">
                  <span className="text-slate-500">Verified wallet</span>
                  <AddressChip address={session.walletAddress} />
                </div>
                <div className="inset flex flex-wrap items-center justify-between gap-2 p-3.5">
                  <span className="text-slate-500">Session network</span>
                  <span className="font-mono text-slate-300">{session.network}</span>
                </div>
                <div className="inset flex flex-wrap items-center justify-between gap-2 p-3.5">
                  <span className="text-slate-500">Expires at</span>
                  <span className="font-mono text-slate-300">
                    {new Date(session.expiresAt).toLocaleString()}
                  </span>
                </div>
              </>
            )}
          </div>

          {sessionState === "expired" && (
            <Notice tone="warning">
              Your session expired. Protected actions will prompt you to sign a fresh challenge.
            </Notice>
          )}

          <div className="mt-5 flex flex-wrap gap-2.5">
            {authToken && (
              <Button variant="secondary" onClick={signOut} icon={<LogOut className="h-3.5 w-3.5" />}>
                Sign out of session
              </Button>
            )}
            {!address && (
              <p className="text-[11.5px] text-slate-500">
                Connect a wallet to establish an authenticated API session.
              </p>
            )}
          </div>

          <p className="mt-4 text-[11px] leading-relaxed text-slate-500">
            Wallet authentication proves ownership of a Stellar address by signing a one-time
            challenge message. The resulting bearer token authorizes protected workflow routes
            until it expires.
          </p>
        </section>
      </div>

      {/* Infrastructure */}
      <section className="panel p-6">
        <h2 className="mb-4 flex items-center gap-2 text-[15px] font-semibold tracking-tight text-slate-100">
          <Activity className="h-4 w-4 text-indigo-300" />
          Network &amp; infrastructure health
        </h2>
        <div className="grid gap-2 text-xs md:grid-cols-2">
          <div className="inset flex flex-wrap items-center justify-between gap-2 p-3.5">
            <span className="text-slate-500">AUREON API</span>
            <StatusBadge
              status={
                loading ? "PENDING" : apiHealth ? (apiHealth.status === "ok" ? "SUCCESS" : "WARNING") : "FAILED"
              }
            />
          </div>
          <div className="inset flex flex-wrap items-center justify-between gap-2 p-3.5">
            <span className="text-slate-500">Stellar {EXPECTED_NETWORK} RPC</span>
            {rpcHealth ? (
              <span className="font-mono text-emerald-300">
                Ledger #{rpcHealth.rpc?.latestLedger?.toLocaleString?.() ?? "—"} ·{" "}
                {rpcHealth.latencyMs}ms
              </span>
            ) : (
              <span className="text-slate-500">{loading ? "Checking…" : "Unavailable"}</span>
            )}
          </div>
          <div className="inset flex flex-wrap items-center justify-between gap-2 p-3.5">
            <span className="flex items-center gap-1.5 text-slate-500">
              <Database className="h-3.5 w-3.5" /> PostgreSQL indexer
            </span>
            <span className="flex items-center gap-2">
              <StatusBadge status={apiHealthChecked ? dbTone : "PENDING"} />
              {apiHealth?.database.latencyMs !== undefined && (
                <span className="font-mono text-[11px] text-slate-400">
                  {apiHealth.database.latencyMs}ms
                </span>
              )}
            </span>
          </div>
          <div className="inset flex flex-wrap items-center justify-between gap-2 p-3.5">
            <span className="text-slate-500">Health endpoint</span>
            <span className="font-mono text-[11px] text-slate-300">{healthLabel}</span>
          </div>
          {apiHealth?.database.configured && !apiHealth.database.connected && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3.5 text-[11.5px] text-amber-100 md:col-span-2">
              PostgreSQL is configured but unreachable. Workflow persistence fails closed — the
              API will return 503 rather than silently falling back to memory.
              {apiHealth.database.error ? ` (${apiHealth.database.error})` : ""}
            </div>
          )}

          <div className="inset flex flex-wrap items-center justify-between gap-2 p-3.5 md:col-span-2">
            <span className="text-slate-500">Soroban Contract ID</span>
            <AddressChip address={contract?.contractId || CONTRACT_ID} type="contract" />
          </div>
          <div className="inset flex flex-wrap items-center justify-between gap-2 p-3.5 md:col-span-2">
            <span className="text-slate-500">USDC asset contract</span>
            <AddressChip address={contract?.usdcContractId || USDC_CONTRACT_ID} type="contract" />
          </div>
        </div>
      </section>

      {/* Reputation & contract */}
      <div className="grid gap-6 xl:grid-cols-2">
        <section className="panel p-6">
          <h2 className="text-[15px] font-semibold tracking-tight text-slate-100">
            Wallet reputation facts
          </h2>
          {!address ? (
            <p className="mt-2 text-xs text-slate-500">
              Connect a wallet to inspect its factual, evidence-based performance history.
            </p>
          ) : !reputation ? (
            <p className="mt-2 text-xs text-slate-500">
              No reputation profile available for this wallet yet.
            </p>
          ) : (
            <div className="mt-4 space-y-4 text-xs">
              <div className="inset p-3.5">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                  On-chain summary
                </p>
                <div className="mt-2 space-y-1">
                  {Object.entries(reputation.verifiedOnchainSummary ?? {}).map(([k, v]) => (
                    <KeyValue key={k} label={k.replace(/_/g, " ")} mono>
                      {String(v)}
                    </KeyValue>
                  ))}
                </div>
              </div>
              <div className="inset p-3.5">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                  Workflow facts
                </p>
                <div className="mt-2 space-y-1">
                  {Object.entries(reputation.verifiedWorkflowFacts ?? {}).map(([k, v]) => (
                    <KeyValue key={k} label={k.replace(/_/g, " ")} mono>
                      {String(v)}
                    </KeyValue>
                  ))}
                </div>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-500">{reputation.notice}</p>
            </div>
          )}
        </section>

        <section className="panel p-6">
          <h2 className="text-[15px] font-semibold tracking-tight text-slate-100">
            Deployed contract metadata
          </h2>
          {contract ? (
            <div className="mt-4 space-y-1 text-xs">
              <KeyValue label="Name">{contract.name}</KeyValue>
              <KeyValue label="Network" mono>
                {contract.network}
              </KeyValue>
              <KeyValue label="Passphrase">
                <span className="font-mono text-[11px]">{contract.networkPassphrase}</span>
              </KeyValue>
              <KeyValue label="RPC">
                <span className="font-mono text-[10.5px] break-all">{contract.rpcUrl}</span>
              </KeyValue>
              <KeyValue label="Methods exposed" mono>
                {Array.isArray(contract.methods) ? contract.methods.length : 0}
              </KeyValue>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {(contract.methods ?? []).map((m) => (
                  <span key={m} className="chip">
                    {m}
                  </span>
                ))}
              </div>
              <a
                href={contract.explorerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="link mt-3 inline-flex items-center gap-1 text-xs"
              >
                View contract on Stellar Expert <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-500">
              Contract metadata endpoint is unavailable. Configured contract{" "}
              <span className="font-mono text-slate-300">{shortAddress(CONTRACT_ID)}</span>.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
