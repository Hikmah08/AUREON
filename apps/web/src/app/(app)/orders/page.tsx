"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Layers, Plus, RefreshCw, Search } from "lucide-react";
import { api, isValidStellarAddress, isPositiveUsdc } from "@/lib/api";
import type { ParentOrder } from "@/lib/types";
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
  const { address, connect, ensureAuth, openTxReview } = useWallet();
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
        if (active) setParents(list);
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
  }, []);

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

  const totals = useMemo(
    () => ({
      budget: parents.reduce((sum, p) => sum + Number(p.total_budget_usdc), 0),
      funded: parents.reduce((sum, p) => sum + Number(p.funded_amount_usdc), 0),
      settled: parents.reduce((sum, p) => sum + Number(p.settled_amount_usdc), 0),
    }),
    [parents],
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
    if (!isPositiveUsdc(budget)) {
      setFormError("Budget must be a positive USDC amount with up to 7 decimals.");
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
      });
      setCreateOpen(false);
      openTxReview({
        prepared,
        title: "Create Parent Order",
        description: `Establish a new commercial obligation with a ${budget} USDC budget and approver ${approver.slice(0, 8)}….`,
        onSuccess: () => {
          setNotice("Parent order created on-chain.");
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
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="inset flex items-center justify-between px-4 py-3 text-xs">
            <span className="text-slate-500">Total budget</span>
            <span className="font-mono text-slate-100 tabular-nums">
              {totals.budget.toFixed(2)} USDC
            </span>
          </div>
          <div className="inset flex items-center justify-between px-4 py-3 text-xs">
            <span className="text-slate-500">Funded escrow</span>
            <span className="font-mono text-indigo-300 tabular-nums">
              {totals.funded.toFixed(2)} USDC
            </span>
          </div>
          <div className="inset flex items-center justify-between px-4 py-3 text-xs">
            <span className="text-slate-500">Settled to providers</span>
            <span className="font-mono text-emerald-300 tabular-nums">
              {totals.settled.toFixed(2)} USDC
            </span>
          </div>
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
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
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
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.08] p-4 text-xs text-emerald-200">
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
            <table className="data-table min-w-[920px]">
              <thead>
                <tr>
                  <th>Order</th>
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
                {paged.map((p) => (
                  <tr key={p.id}>
                    <td className="font-mono font-semibold text-slate-100">#{p.id}</td>
                    <td>
                      <StatusBadge status={p.status} />
                    </td>
                    <td>
                      <AddressChip address={p.owner} />
                    </td>
                    <td>
                      <AddressChip address={p.approver} />
                    </td>
                    <td className="text-right font-mono text-slate-200 tabular-nums">
                      {p.total_budget_usdc}
                    </td>
                    <td className="text-right font-mono text-indigo-300 tabular-nums">
                      {p.funded_amount_usdc}
                    </td>
                    <td className="text-right font-mono text-emerald-300 tabular-nums">
                      {p.settled_amount_usdc}
                    </td>
                    <td className="text-right font-mono text-slate-300 tabular-nums">
                      {p.refunded_amount_usdc}
                    </td>
                    <td className="text-right">
                      <Link
                        href={`/orders/${p.id}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 transition hover:border-indigo-400/50 hover:text-indigo-200"
                      >
                        Inspect <ArrowRight className="h-3 w-3" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-slate-500">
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
          <div className="inset p-3 text-xs text-slate-400">
            Owner wallet:{" "}
            <span className="font-mono text-slate-200">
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
            <label className="label" htmlFor="parent-budget">
              Total budget (USDC)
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
              Child allocations can never exceed this budget cap on-chain.
            </p>
          </div>

          {formError && (
            <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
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
