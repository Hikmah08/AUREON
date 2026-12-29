"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Layers, Plus, RefreshCw, Search } from "lucide-react";
import {
  api,
  ASSET_CODES,
  formatAssetAmount,
  isValidStellarAddress,
  isPositiveAssetAmount,
  resolveOrderAsset,
  tokenForAsset,
} from "@/lib/api";
import type { AssetCode, ParentOrder } from "@/lib/types";
import { useWallet } from "@/components/WalletProvider";
import {
  AddressChip,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  Modal,
  PageHeader,
  StatusBadge,
} from "@/components/ui";

const PAGE_SIZE = 10;

export default function OrdersPage() {
  const { address, authToken, connect, ensureAuth, openTxReview } = useWallet();
  const [parents, setParents] = useState<ParentOrder[]>([]);
  const [filter, setFilter] = useState<"ALL" | "Active" | "Closed">("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [approver, setApprover] = useState("");
  const [budget, setBudget] = useState("20");
  const [assetCode, setAssetCode] = useState<AssetCode>("USDC");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listParents();
      setParents(list);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load parent orders.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .listParents()
      .then((list) => {
        if (active) {
          setParents(list);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load parent orders.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authToken]);

  function changeFilter(next: "ALL" | "Active" | "Closed") {
    setFilter(next);
    setPage(1);
  }

  function changeSearch(next: string) {
    setSearch(next);
    setPage(1);
  }

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return parents.filter((p) => {
      if (filter !== "ALL" && p.status !== filter) return false;
      if (!term) return true;
      return (
        String(p.id).includes(term) ||
        p.owner.toLowerCase().includes(term) ||
        p.approver.toLowerCase().includes(term)
      );
    });
  }, [parents, filter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const totalsByAsset = useMemo(() => {
    const totals: Record<
      AssetCode,
      { budget: number; funded: number; settled: number; count: number }
    > = {
      USDC: { budget: 0, funded: 0, settled: 0, count: 0 },
      XLM: { budget: 0, funded: 0, settled: 0, count: 0 },
    };
    for (const parent of parents) {
      const { code } = resolveOrderAsset(parent);
      const entry = totals[code];
      entry.count += 1;
      entry.budget += Number(parent.total_budget_usdc);
      entry.funded += Number(parent.funded_amount_usdc);
      entry.settled += Number(parent.settled_amount_usdc);
    }
    return totals;
  }, [parents]);

  const activeAssets = ASSET_CODES.filter(
    (code) => totalsByAsset[code].count > 0,
  );

  function openCreate() {
    setFormError(null);
    setCreateOpen(true);
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!isValidStellarAddress(approver)) {
      setFormError("Enter a valid Stellar approver address (G…).");
      return;
    }
    if (!isPositiveAssetAmount(budget)) {
      setFormError(
        `Budget must be a positive ${assetCode} amount with up to 7 decimals.`,
      );
      return;
    }
    setSubmitting(true);
    try {
      let wallet = address;
      if (!wallet) {
        wallet = await connect();
        if (!wallet) return;
      }
      const token = await ensureAuth();
      if (!token) {
        setFormError("Wallet connection and signature authentication are required.");
        return;
      }
      const prepared = await api.prepareCreateParent({
        owner: wallet,
        approver: approver.trim(),
        totalBudgetUsdc: budget.trim(),
        assetCode,
        assetTokenAddress: tokenForAsset(assetCode),
      });
      const assetTokenAddress =
        prepared.assetTokenAddress ?? tokenForAsset(assetCode);
      setCreateOpen(false);
      openTxReview({
        prepared,
        title: "Create Parent Order",
        description: `Establish a new commercial obligation with a ${formatAssetAmount(
          budget.trim(),
          assetCode,
        )} budget and approver ${approver.slice(0, 8)}….`,
        assetCode,
        assetTokenAddress,
        amountDisplay: formatAssetAmount(budget.trim(), assetCode),
        onSuccess: () => {
          setNotice(`Parent order created on-chain with ${assetCode} escrow.`);
          void reload();
        },
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to prepare transaction.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Commercial obligations"
        title="Parent Orders"
        subtitle="Inspect funded escrow, budget allocations, refunds and child obligations. Creating, funding and closing orders require owner wallet signatures."
        actions={
          <>
            <button
              type="button"
              onClick={() => void reload()}
              className="btn btn-secondary btn-sm"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button type="button" onClick={openCreate} className="btn btn-primary btn-sm">
              <Plus className="h-3.5 w-3.5" />
              New Parent Order
            </button>
          </>
        }
      />

      {parents.length > 0 && (
        <div className="space-y-3">
          {activeAssets.map((code) => {
            const totals = totalsByAsset[code];
            return (
              <div key={code} className="grid gap-3 sm:grid-cols-3">
                <div className="inset flex items-center justify-between px-4 py-3 text-xs">
                  <span className="text-ink-3">Total budget ({code})</span>
                  <span className="text-ink tabular-nums">
                    {totals.budget.toFixed(2)} {code}
                  </span>
                </div>
                <div className="inset flex items-center justify-between px-4 py-3 text-xs">
                  <span className="text-ink-3">Funded escrow ({code})</span>
                  <span className="text-ink tabular-nums">
                    {totals.funded.toFixed(2)} {code}
                  </span>
                </div>
                <div className="inset flex items-center justify-between px-4 py-3 text-xs">
                  <span className="text-ink-3">Settled to providers ({code})</span>
                  <span className="text-ink tabular-nums">
                    {totals.settled.toFixed(2)} {code}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {(["ALL", "Active", "Closed"] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => changeFilter(status)}
              className={`btn btn-sm ${
                filter === status ? "btn-primary" : "btn-secondary"
              }`}
            >
              {status === "ALL" ? `All (${parents.length})` : status}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" />
          <input
            type="search"
            value={search}
            onChange={(e) => changeSearch(e.target.value)}
            placeholder="Search by ID or wallet…"
            aria-label="Search parent orders"
            className="input mt-0 pl-9"
          />
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={reload} />}
      {notice && (
        <div className="rounded-xl bg-ok-soft p-4 text-xs text-ok">
          {notice}
        </div>
      )}

      {loading && parents.length === 0 ? (
        <LoadingSkeleton rows={4} height={58} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={parents.length === 0 ? "No parent orders yet" : "No matching parent orders"}
          description={
            parents.length === 0
              ? "Create a parent commercial obligation to define a budget cap and delegate child orders."
              : "Adjust your search or status filter."
          }
          icon={<Layers className="h-6 w-6" />}
          action={
            parents.length === 0 ? (
              <button type="button" onClick={openCreate} className="btn btn-primary">
                <Plus className="h-3.5 w-3.5" /> New Parent Order
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="table-shell">
            <table className="data-table min-w-[1000px]">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Asset</th>
                  <th>Status</th>
                  <th>Owner</th>
                  <th>Approver</th>
                  <th className="text-right">Budget</th>
                  <th className="text-right">Funded</th>
                  <th className="text-right">Settled</th>
                  <th className="text-right">Refunded</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {paged.map((p) => {
                  const { code } = resolveOrderAsset(p);
                  return (
                    <tr key={p.id}>
                      <td className="font-semibold text-ink">#{p.id}</td>
                      <td>
                        <span className="chip">{code}</span>
                      </td>
                      <td>
                        <StatusBadge status={p.status} />
                      </td>
                      <td>
                        <AddressChip address={p.owner} />
                      </td>
                      <td>
                        <AddressChip address={p.approver} />
                      </td>
                      <td className="text-right text-ink tabular-nums">
                        {p.total_budget_usdc} {code}
                      </td>
                      <td className="text-right text-ink tabular-nums">
                        {p.funded_amount_usdc} {code}
                      </td>
                      <td className="text-right text-ink tabular-nums">
                        {p.settled_amount_usdc} {code}
                      </td>
                      <td className="text-right text-ink-2 tabular-nums">
                        {p.refunded_amount_usdc} {code}
                      </td>
                      <td className="text-right">
                        <Link
                          href={`/orders/${p.id}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-line-strong px-3 py-1.5 text-xs text-ink transition hover:border-info-line hover:text-info"
                        >
                          Inspect <ArrowRight className="h-3 w-3" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-ink-3">
              <span>
                Page {page} of {totalPages} · {filtered.length} orders
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="btn btn-secondary btn-sm"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="btn btn-secondary btn-sm"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create parent commercial obligation"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div className="inset p-3 text-xs text-ink-2">
            Owner wallet:{" "}
            <span className="font-mono text-ink">
              {address || "Not connected — you will be prompted to connect Freighter"}
            </span>
          </div>

          <div>
            <label className="label" htmlFor="approver-address">
              Approver Stellar address (G…)
            </label>
            <input
              id="approver-address"
              type="text"
              required
              value={approver}
              onChange={(e) => setApprover(e.target.value)}
              placeholder="G..."
              className="input input-mono"
              autoComplete="off"
              spellCheck={false}
            />
            <p className="field-hint">
              The approver is the founder/verifier wallet authorized to accept or reject work.
            </p>
          </div>

          <div>
            <span className="label" id="parent-asset-label">
              Escrow asset
            </span>
            <div
              role="radiogroup"
              aria-labelledby="parent-asset-label"
              className="grid grid-cols-2 gap-2"
            >
              {ASSET_CODES.map((code) => {
                const selected = assetCode === code;
                return (
                  <button
                    key={code}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setAssetCode(code)}
                    className={`rounded-lg border px-3 py-2.5 text-left text-xs transition ${
                      selected
                        ? "border-info-line bg-info-soft text-info"
                        : "border-line bg-inset text-ink-2 hover:border-line-strong hover:text-ink"
                    }`}
                  >
                    <span className="block font-semibold">{code}</span>
                    <span className="mt-0.5 block text-[11px] opacity-80">
                      {code === "XLM"
                        ? "Native Stellar XLM (SAC)"
                        : "Circle Testnet USDC"}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="field-hint">
              Funding, child orders, settlement and refunds for this Parent Order use only the
              selected asset. Assets are never combined.
            </p>
          </div>

          <div>
            <label className="label" htmlFor="parent-budget">
              Total budget ({assetCode})
            </label>
            <input
              id="parent-budget"
              type="text"
              required
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="20.00"
              className="input input-mono"
              inputMode="decimal"
            />
            <p className="field-hint">
              Child allocations can never exceed this {assetCode} budget cap on-chain.
            </p>
          </div>

          {formError && (
            <div role="alert" className="rounded-lg bg-bad-soft p-3 text-xs text-bad">
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="btn btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn btn-primary">
              {submitting ? "Simulating…" : "Prepare Transaction"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
