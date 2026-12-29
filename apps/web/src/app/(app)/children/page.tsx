"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  FileUp,
  GitBranch,
  RefreshCw,
  Search,
  ShieldX,
  Undo2,
  XCircle,
} from "lucide-react";
import { api, isValidSha256, resolveOrderAsset, shortAddress } from "@/lib/api";
import type { ChildOrder, ChildStatus, ParentOrder } from "@/lib/types";
import { useWallet } from "@/components/WalletProvider";
import {
  AddressChip,
  Button,
  EmptyState,
  ErrorBanner,
  HashChip,
  LoadingSkeleton,
  Modal,
  Notice,
  PageHeader,
  StatusBadge,
} from "@/components/ui";

const STATUSES: Array<"ALL" | ChildStatus> = [
  "ALL",
  "Created",
  "Submitted",
  "Accepted",
  "Rejected",
  "Disputed",
  "Settled",
  "Cancelled",
];

const PAGE_SIZE = 10;

export default function ChildOrdersPage() {
  const { address, authToken, connect, ensureAuth, openTxReview } = useWallet();
  const [children, setChildren] = useState<ChildOrder[]>([]);
  const [parents, setParents] = useState<ParentOrder[]>([]);
  const [statusFilter, setStatusFilter] = useState<"ALL" | ChildStatus>("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selected, setSelected] = useState<ChildOrder | null>(null);
  const [submitHash, setSubmitHash] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [childList, parentList] = await Promise.all([
        api.listChildren(),
        api.listParents().catch(() => []),
      ]);
      setChildren(childList);
      setParents(parentList);
      setError(null);
      setSelected((prev) => (prev ? childList.find((c) => c.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load child orders.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([api.listChildren(), api.listParents().catch(() => [])])
      .then(([childList, parentList]) => {
        if (!active) return;
        setChildren(childList);
        setParents(parentList);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load child orders.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authToken]);

  function changeStatusFilter(next: "ALL" | ChildStatus) {
    setStatusFilter(next);
    setPage(1);
  }

  function changeSearch(next: string) {
    setSearch(next);
    setPage(1);
  }

  function openManage(child: ChildOrder) {
    setActionError(null);
    setSubmitHash(child.evidence_hash ?? "");
    setRejectReason("");
    setSelected(child);
  }

  const parentById = useMemo(() => new Map(parents.map((p) => [p.id, p])), [parents]);

  function resolveChildAsset(child: ChildOrder) {
    const parent = parentById.get(child.parent_id);
    return resolveOrderAsset({
      asset_code: child.asset_code ?? parent?.asset_code,
      asset_token_address: child.asset_token_address ?? parent?.asset_token_address,
      token_address: parent?.token_address ?? null,
    });
  }

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return children.filter((c) => {
      if (statusFilter !== "ALL" && c.status !== statusFilter) return false;
      if (!term) return true;
      return (
        String(c.id).includes(term) ||
        String(c.parent_id).includes(term) ||
        c.provider.toLowerCase().includes(term) ||
        (c.evidence_hash ?? "").toLowerCase().includes(term)
      );
    });
  }, [children, statusFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  async function handleSettle(child: ChildOrder) {
    setActionError(null);
    setNotice(null);
    setBusyAction(`settle-${child.id}`);
    try {
      let wallet = address;
      if (!wallet) {
        wallet = await connect();
        if (!wallet) return;
      }
      const prepared = await api.prepareSettleChild(child.id, wallet);
      const asset = resolveChildAsset(child);
      setSelected(null);
      openTxReview({
        prepared,
        title: `Settle Child #${child.id}`,
        description: `Permissionless settlement transfers ${child.budget_usdc} ${asset.code} to the recorded provider ${shortAddress(child.provider)}. The backend dual-verification gate must be eligible.`,
        parentId: child.parent_id,
        childId: child.id,
        recipientAddress: child.provider,
        amountStroops: child.budget,
        amountDisplay: `${child.budget_usdc} ${asset.code}`,
        assetCode: asset.code,
        assetTokenAddress: asset.token,
        onSuccess: () => {
          setNotice(`Settlement confirmed for Child #${child.id} in ${asset.code}.`);
          setSelected(null);
          void reload();
        },
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to prepare settlement.");
    } finally {
      setBusyAction(null);
    }
  }

  async function runChildAction(child: ChildOrder, action: "submit" | "accept" | "reject" | "cancel") {
    setActionError(null);
    setNotice(null);
    setBusyAction(action);
    try {
      let wallet = address;
      if (!wallet) {
        wallet = await connect();
        if (!wallet) return;
      }
      const token = await ensureAuth();
      if (!token) {
        setActionError("Wallet connection and signature authentication are required.");
        return;
      }

      let prepared;
      if (action === "submit") {
        if (!isValidSha256(submitHash)) {
          setActionError("Evidence hash must be a 64-character SHA-256 hex digest.");
          return;
        }
        prepared = await api.prepareSubmitWork(child.id, wallet, submitHash.trim().toLowerCase());
      } else if (action === "accept") {
        prepared = await api.prepareAcceptWork(child.id, wallet);
      } else if (action === "reject") {
        if (rejectReason.trim().length < 3) {
          setActionError("A rejection reason of at least 3 characters is required.");
          return;
        }
        prepared = await api.prepareRejectWork(child.id, wallet, rejectReason.trim());
      } else {
        prepared = await api.prepareCancelChild(child.id, wallet);
      }

      const asset = resolveChildAsset(child);
      const titles: Record<string, string> = {
        submit: `Submit work for Child #${child.id}`,
        accept: `Accept work for Child #${child.id}`,
        reject: `Reject work for Child #${child.id}`,
        cancel: `Cancel Child #${child.id}`,
      };
      const descriptions: Record<string, string> = {
        submit: `Anchor evidence hash ${submitHash.slice(0, 16)}… on-chain as the provider.`,
        accept: `Record approver acceptance for Child #${child.id}. Acceptance enables settlement eligibility for its ${child.budget_usdc} ${asset.code} budget but does not transfer funds by itself.`,
        reject: `Record approver rejection with reason: “${rejectReason.trim()}”. ${asset.code} funds remain locked and the provider may dispute.`,
        cancel: `Cancel the unreviewed child order and release its ${child.budget_usdc} ${asset.code} allocation back to the parent escrow.`,
      };

      setSelected(null);
      openTxReview({
        prepared,
        title: titles[action],
        description: descriptions[action],
        parentId: child.parent_id,
        childId: child.id,
        assetCode: asset.code,
        assetTokenAddress: asset.token,
        amountDisplay:
          action === "cancel" || action === "accept"
            ? `${child.budget_usdc} ${asset.code}`
            : undefined,
        onSuccess: () => {
          setNotice(`Child #${child.id} updated on-chain in ${asset.code}.`);
          setSelected(null);
          setRejectReason("");
          setSubmitHash("");
          void reload();
        },
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to prepare transaction.");
    } finally {
      setBusyAction(null);
    }
  }

  const counts = useMemo(
    () => ({
      open: children.filter((c) => !["Settled", "Cancelled"].includes(c.status)).length,
      accepted: children.filter((c) => c.status === "Accepted").length,
      disputed: children.filter((c) => c.status === "Disputed").length,
    }),
    [children],
  );

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Delegated execution"
        title="Child Orders"
        subtitle="Track agent assignments, deliverable hashes, approvals, disputes and settlement. Actions are gated by wallet role and contract state."
        actions={
          <button type="button" onClick={() => void reload()} className="btn btn-secondary btn-sm">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        }
      />

      {children.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="inset flex items-center justify-between px-4 py-3 text-xs">
            <span className="text-ink-3">Open obligations</span>
            <span className="text-ink tabular-nums">{counts.open}</span>
          </div>
          <div className="inset flex items-center justify-between px-4 py-3 text-xs">
            <span className="text-ink-3">Accepted (eligible for settlement)</span>
            <span className="text-ink tabular-nums">{counts.accepted}</span>
          </div>
          <div className="inset flex items-center justify-between px-4 py-3 text-xs">
            <span className="text-ink-3">Disputed</span>
            <span className="text-warn tabular-nums">{counts.disputed}</span>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => changeStatusFilter(s)}
              className={`btn btn-sm ${statusFilter === s ? "btn-primary" : "btn-secondary"}`}
            >
              {s}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" />
          <input
            type="search"
            value={search}
            onChange={(e) => changeSearch(e.target.value)}
            placeholder="Search child, parent, provider…"
            aria-label="Search child orders"
            className="input mt-0 pl-9"
          />
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={reload} />}
      {actionError && !selected && <ErrorBanner message={actionError} />}
      {notice && <Notice tone="success">{notice}</Notice>}

      {loading && children.length === 0 ? (
        <LoadingSkeleton rows={4} height={58} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No child orders match this filter"
          description="Select another status filter or delegate a child order from a parent order."
          icon={<GitBranch className="h-6 w-6" />}
        />
      ) : (
        <>
          <div className="table-shell">
            <table className="data-table min-w-[980px]">
              <thead>
                <tr>
                  <th>Child</th>
                  <th>Parent</th>
                  <th>Status</th>
                  <th>Provider</th>
                  <th>Evidence hash</th>
                  <th className="text-right">Budget</th>
                  <th className="text-right">Settled</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {paged.map((child) => {
                  const asset = resolveChildAsset(child);
                  return (
                    <tr key={child.id}>
                      <td className="font-semibold text-ink">#{child.id}</td>
                      <td>
                        <Link
                          href={`/orders/${child.parent_id}`}
                          className="link text-xs"
                        >
                          Parent #{child.parent_id}
                        </Link>
                      </td>
                      <td>
                        <StatusBadge status={child.status} />
                      </td>
                      <td>
                        <AddressChip address={child.provider} />
                      </td>
                      <td>
                        <HashChip hash={child.evidence_hash} />
                      </td>
                      <td className="text-right text-ink tabular-nums">
                        {child.budget_usdc} {asset.code}
                      </td>
                      <td className="text-right text-ink tabular-nums">
                        {child.settled_amount_usdc} {asset.code}
                      </td>
                      <td>
                        <div className="flex items-center justify-end gap-2">
                          {child.status === "Accepted" ? (
                            <Button
                              variant="success"
                              size="sm"
                              loading={busyAction === `settle-${child.id}`}
                              onClick={() => void handleSettle(child)}
                            >
                              Settle
                            </Button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openManage(child)}
                              className="btn btn-secondary btn-sm"
                            >
                              Manage
                            </button>
                          )}
                          <Link
                            href={`/orders/${child.parent_id}`}
                            className="text-xs text-ink-2 transition hover:text-info"
                          >
                            Details
                          </Link>
                        </div>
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
                Page {page} of {totalPages} · {filtered.length} child orders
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

      {/* Manage modal */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `Child Order #${selected.id}` : "Child order"}
        size="lg"
      >
        {selected && (() => {
          const parent = parentById.get(selected.parent_id);
          const selectedAsset = resolveChildAsset(selected);
          const isProvider = Boolean(address && address === selected.provider);
          const isApprover = Boolean(address && parent && address === parent.approver);
          const isOwner = Boolean(address && parent && address === parent.owner);
          return (
            <div className="space-y-5">
              <div className="inset grid gap-3 p-4 text-xs sm:grid-cols-2">
                <div className="flex justify-between gap-2">
                  <span className="text-ink-3">Status</span>
                  <StatusBadge status={selected.status} />
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-ink-3">Parent</span>
                  <Link href={`/orders/${selected.parent_id}`} className="link font-mono">
                    #{selected.parent_id}
                  </Link>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-ink-3">Provider</span>
                  <AddressChip address={selected.provider} />
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-ink-3">Asset</span>
                  <span className="chip">{selectedAsset.code}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-ink-3">Budget</span>
                  <span className="font-mono text-ink">
                    {selected.budget_usdc} {selectedAsset.code}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-ink-3">Settled</span>
                  <span className="font-mono text-ok">
                    {selected.settled_amount_usdc} {selectedAsset.code}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-ink-3">Submissions</span>
                  <span className="font-mono text-ink">{selected.submission_count}</span>
                </div>
                {parent && (
                  <>
                    <div className="flex justify-between gap-2">
                      <span className="text-ink-3">Parent owner</span>
                      <AddressChip address={parent.owner} />
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-ink-3">Approver</span>
                      <AddressChip address={parent.approver} />
                    </div>
                  </>
                )}
                <div className="flex items-center justify-between gap-2 sm:col-span-2">
                  <span className="text-ink-3">Evidence hash</span>
                  <HashChip hash={selected.evidence_hash} />
                </div>
              </div>

              {(selected.rejection_reason || selected.dispute_reason) && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {selected.rejection_reason && (
                    <div className="rounded-xl bg-bad-soft p-3.5">
                      <p className="text-xs font-semibold tracking-wider text-bad">
                        Rejection reason
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-bad">
                        {selected.rejection_reason}
                      </p>
                    </div>
                  )}
                  {selected.dispute_reason && (
                    <div className="rounded-xl bg-warn-soft p-3.5">
                      <p className="text-xs font-semibold tracking-wider text-warn">
                        Provider dispute
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-warn">
                        {selected.dispute_reason}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {actionError && (
                <div role="alert" className="rounded-lg bg-bad-soft p-3 text-xs text-bad">
                  {actionError}
                </div>
              )}

              {/* Role-aware actions */}
              <div className="space-y-3 border-t border-line pt-4">
                {!address && (
                  <p className="text-xs text-ink-3">
                    Connect a wallet to see the actions available to your role.
                  </p>
                )}

                {selected.status === "Created" && isProvider && (
                  <div className="space-y-2.5">
                    <label className="label" htmlFor="submit-hash">
                      Evidence SHA-256 hash (anchor via submit_work)
                    </label>
                    <input
                      id="submit-hash"
                      value={submitHash}
                      onChange={(e) => setSubmitHash(e.target.value)}
                      placeholder="64-character hex digest"
                      className="input input-mono"
                      spellCheck={false}
                    />
                    <p className="field-hint">
                      Upload the file on the Evidence page first to compute its SHA-256 digest.
                    </p>
                    <Button
                      variant="primary"
                      loading={busyAction === "submit"}
                      onClick={() => void runChildAction(selected, "submit")}
                      icon={<FileUp className="h-3.5 w-3.5" />}
                    >
                      Submit Work
                    </Button>
                  </div>
                )}

                {selected.status === "Submitted" && isApprover && (
                  <div className="space-y-3">
                    <Button
                      variant="success"
                      className="w-full"
                      loading={busyAction === "accept"}
                      onClick={() => void runChildAction(selected, "accept")}
                      icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                    >
                      Accept Work
                    </Button>
                    <div className="space-y-2">
                      <label className="label" htmlFor="reject-reason">
                        Or reject with an evidence-based reason
                      </label>
                      <textarea
                        id="reject-reason"
                        rows={2}
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Explain which criteria were not met…"
                        className="input textarea"
                      />
                      <Button
                        variant="danger"
                        loading={busyAction === "reject"}
                        onClick={() => void runChildAction(selected, "reject")}
                        icon={<ShieldX className="h-3.5 w-3.5" />}
                      >
                        Reject Work
                      </Button>
                    </div>
                  </div>
                )}

                {selected.status === "Submitted" && !isApprover && address && (
                  <Notice tone="info">
                    Only the parent approver ({parent ? shortAddress(parent.approver) : "…"}) can
                    accept or reject submitted work. The decision requires their wallet
                    signature.
                  </Notice>
                )}

                {selected.status === "Accepted" && (
                  <div className="space-y-2">
                    <Button
                      variant="success"
                      loading={busyAction === `settle-${selected.id}`}
                      onClick={() => void handleSettle(selected)}
                    >
                      Settle {selected.budget_usdc} {selectedAsset.code} to Provider
                    </Button>
                    <p className="text-xs text-ink-3">
                      Settlement is permissionless once work is accepted. The coordination layer
                      must also mark the submission eligible under dual verification.
                    </p>
                  </div>
                )}

                {selected.status === "Rejected" && (
                  <div className="space-y-2">
                    <Link href="/disputes" className="btn btn-warning">
                      Open Dispute Centre
                    </Link>
                    <p className="text-xs text-ink-3">
                      {isProvider
                        ? "As the provider, you can raise a dispute with a written justification."
                        : "The provider may raise a dispute. Rejections do not confiscate escrowed funds."}
                    </p>
                  </div>
                )}

                {selected.status === "Disputed" && (
                  <Link href="/disputes" className="btn btn-warning">
                    Review Dispute
                  </Link>
                )}

                {selected.status === "Created" && isOwner && (
                  <Button
                    variant="danger"
                    loading={busyAction === "cancel"}
                    onClick={() => void runChildAction(selected, "cancel")}
                    icon={<Undo2 className="h-3.5 w-3.5" />}
                  >
                    Cancel Child Order
                  </Button>
                )}

                {["Settled", "Cancelled"].includes(selected.status) && (
                  <div className="flex items-center gap-2 text-xs text-ink-3">
                    {selected.status === "Settled" ? (
                      <CheckCircle2 className="h-4 w-4 text-ok" />
                    ) : (
                      <XCircle className="h-4 w-4 text-ink-3" />
                    )}
                    This child order is final and requires no further action.
                  </div>
                )}

                {selected.status === "Disputed" && (
                  <p className="flex items-center gap-1.5 text-xs text-warn">
                    <Clock className="h-3.5 w-3.5" /> Disputed balances remain locked until resolved.
                  </p>
                )}
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}
