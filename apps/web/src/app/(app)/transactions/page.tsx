"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  ExternalLink,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { api, isValidTxHash, shortAddress } from "@/lib/api";
import type { HorizonTransactionSummary, SubmittedTransactionResult } from "@/lib/types";
import {
  AddressChip,
  Button,
  EmptyState,
  ErrorBanner,
  HashChip,
  LoadingSkeleton,
  Notice,
  PageHeader,
  StatusBadge,
} from "@/components/ui";

export default function TransactionsPage() {
  const [items, setItems] = useState<HorizonTransactionSummary[]>([]);
  const [source, setSource] = useState("");
  const [contractExplorerUrl, setContractExplorerUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"ALL" | "SUCCESS" | "FAILED">("ALL");
  const [search, setSearch] = useState("");

  const [lookupHash, setLookupHash] = useState("");
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<SubmittedTransactionResult | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listTransactions(50);
      setItems(Array.isArray(res.items) ? res.items : []);
      setSource(res.source || "");
      setContractExplorerUrl(res.contractExplorerUrl || "");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load transactions.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .listTransactions(50)
      .then((res) => {
        if (!active) return;
        setItems(Array.isArray(res.items) ? res.items : []);
        setSource(res.source || "");
        setContractExplorerUrl(res.contractExplorerUrl || "");
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load transactions.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items.filter((tx) => {
      if (filter === "SUCCESS" && !tx.successful) return false;
      if (filter === "FAILED" && tx.successful) return false;
      if (!term) return true;
      return (
        tx.hash.toLowerCase().includes(term) ||
        tx.sourceAccount.toLowerCase().includes(term)
      );
    });
  }, [items, filter, search]);

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    setLookupError(null);
    setLookupResult(null);
    const hash = lookupHash.trim().toLowerCase();
    if (!isValidTxHash(hash)) {
      setLookupError("Enter a 64-character hexadecimal Stellar transaction hash.");
      return;
    }
    setLookupLoading(true);
    try {
      const status = await api.getTransactionStatus(hash);
      setLookupResult(status);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : "Transaction lookup failed.");
    } finally {
      setLookupLoading(false);
    }
  }

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Audit trail"
        title="Transactions"
        subtitle={`Verified Stellar Testnet ledger activity${source ? ` · source: ${source}` : ""}. A submitted transaction is only successful once Stellar confirms it.`}
        actions={
          <>
            {contractExplorerUrl && (
              <a
                href={contractExplorerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
              >
                Contract Explorer <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <button type="button" onClick={() => void reload()} className="btn btn-secondary btn-sm">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </>
        }
      />

      {/* Status semantics + live lookup */}
      <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <section className="panel p-6">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-slate-100">
            <ShieldCheck className="h-4 w-4 text-indigo-300" />
            Track a transaction by hash
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
            Query Stellar RPC for the authoritative status of any submitted transaction. Pending
            transactions are never shown as successful.
          </p>
          <form onSubmit={handleLookup} className="mt-4 space-y-3">
            <div>
              <label className="label" htmlFor="tx-lookup">
                Transaction hash (64 hex characters)
              </label>
              <input
                id="tx-lookup"
                value={lookupHash}
                onChange={(e) => setLookupHash(e.target.value)}
                placeholder="e.g. 9f2c…"
                spellCheck={false}
                className="input input-mono"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={lookupLoading}
                icon={<Search className="h-3.5 w-3.5" />}
              >
                Query Stellar RPC
              </Button>
              <Link href="/orders" className="btn btn-ghost btn-sm">
                Prepare a new transaction
              </Link>
            </div>
          </form>

          {lookupError && (
            <div role="alert" className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
              {lookupError}
            </div>
          )}

          {lookupResult && (
            <div className="mt-4 inset p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-slate-200">
                  {shortAddress(lookupResult.hash, 12, 10)}
                </span>
                <StatusBadge status={lookupResult.status} />
              </div>
              <div className="mt-3 grid gap-2 text-[11.5px] sm:grid-cols-2">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Ledger</span>
                  <span className="font-mono text-slate-200">
                    {lookupResult.ledger ?? "—"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Created</span>
                  <span className="font-mono text-slate-300">
                    {lookupResult.createdAt
                      ? new Date(lookupResult.createdAt).toLocaleString()
                      : "—"}
                  </span>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <a
                  href={lookupResult.explorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="link inline-flex items-center gap-1 text-xs"
                >
                  View on Stellar Expert <ExternalLink className="h-3 w-3" />
                </a>
                <HashChip hash={lookupResult.hash} />
              </div>
              {lookupResult.status === "PENDING" && (
                <p className="mt-2 text-[11px] text-indigo-200">
                  Still pending — refresh or query again after the next ledger closes.
                </p>
              )}
              {lookupResult.status === "FAILED" && (
                <p className="mt-2 text-[11px] text-rose-300">
                  The transaction was rejected or the contract invocation failed on-chain.
                </p>
              )}
              {lookupResult.status === "NOT_FOUND" && (
                <p className="mt-2 text-[11px] text-amber-300">
                  Not found on this network. Confirm the hash and that the wallet was on the
                  correct network.
                </p>
              )}
            </div>
          )}
        </section>

        <section className="panel p-6">
          <h2 className="text-[15px] font-semibold tracking-tight text-slate-100">
            Status reference
          </h2>
          <div className="mt-4 space-y-2.5">
            {[
              {
                status: "PENDING",
                text: "Signed and submitted; awaiting ledger inclusion. Not success.",
              },
              {
                status: "SUCCESS",
                text: "Confirmed by Stellar RPC with a ledger number.",
              },
              {
                status: "FAILED",
                text: "Rejected by the network or the contract invocation reverted.",
              },
              {
                status: "ERROR",
                text: "Submission or RPC error occurred before confirmation.",
              },
            ].map((row) => (
              <div key={row.status} className="inset flex items-start gap-3 p-3.5 text-[11.5px]">
                <StatusBadge status={row.status} />
                <span className="text-slate-400">{row.text}</span>
              </div>
            ))}
          </div>
          <p className="mt-4 text-[11px] leading-relaxed text-slate-500">
            Transaction history lists indexed submissions and live Horizon activity for known
            contract participants. If the backend index is unreachable the page reports the
            error instead of showing cached success.
          </p>
        </section>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {(["ALL", "SUCCESS", "FAILED"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`btn btn-sm ${filter === f ? "btn-primary" : "btn-secondary"}`}
            >
              {f === "ALL" ? `All (${items.length})` : f}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search hash or account…"
            aria-label="Search transactions"
            className="input mt-0 pl-9"
          />
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={reload} />}

      {loading && items.length === 0 ? (
        <LoadingSkeleton rows={5} height={56} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={items.length === 0 ? "No transactions retrieved" : "No matching transactions"}
          description={
            items.length === 0
              ? "Submit a wallet-signed transaction or check Horizon connectivity."
              : "Adjust the filter or search query."
          }
          icon={<ArrowLeftRight className="h-6 w-6" />}
        />
      ) : (
        <div className="table-shell">
          <table className="data-table min-w-[880px]">
            <thead>
              <tr>
                <th>Tx hash</th>
                <th>Status</th>
                <th>Source account</th>
                <th className="text-right">Ledger</th>
                <th className="text-right">Fee (stroops)</th>
                <th className="text-right">Ops</th>
                <th>Timestamp</th>
                <th className="text-right">Explorer</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((tx) => (
                <tr key={tx.hash}>
                  <td>
                    <HashChip hash={tx.hash} />
                  </td>
                  <td>
                    <StatusBadge status={tx.successful ? "SUCCESS" : "FAILED"} />
                  </td>
                  <td>
                    <AddressChip address={tx.sourceAccount} />
                  </td>
                  <td className="text-right font-mono text-xs text-slate-300 tabular-nums">
                    {tx.ledger}
                  </td>
                  <td className="text-right font-mono text-xs text-slate-300 tabular-nums">
                    {tx.feeCharged}
                  </td>
                  <td className="text-right font-mono text-xs text-slate-300 tabular-nums">
                    {tx.operationCount}
                  </td>
                  <td className="text-xs text-slate-400">
                    {new Date(tx.createdAt).toLocaleString()}
                  </td>
                  <td className="text-right">
                    <a
                      href={tx.explorerUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="link inline-flex items-center gap-1 text-xs"
                    >
                      View <ExternalLink className="h-3 w-3" />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Notice tone="info">
        Contract V1 remains the deployed settlement engine. This page reflects real Stellar
        transactions only — no simulated or fabricated confirmations are shown.
      </Notice>
    </div>
  );
}
