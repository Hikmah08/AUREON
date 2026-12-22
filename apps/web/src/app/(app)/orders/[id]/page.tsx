"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  CircleDollarSign,
  FileSignature,
  GitBranch,
  Plus,
  RefreshCw,
  ShieldCheck,
  Undo2,
  XCircle,
} from "lucide-react";
import { api, isValidStellarAddress, isPositiveUsdc, shortAddress } from "@/lib/api";
import type { AgreementRecord, ChildOrder, ParentOrder } from "@/lib/types";
import { useWallet } from "@/components/WalletProvider";
import {
  AddressChip,
  Button,
  EmptyState,
  ErrorBanner,
  HashChip,
  LoadingSkeleton,
  MetricCard,
  Modal,
  Notice,
  PageHeader,
  StatusBadge,
} from "@/components/ui";
import { FundFlowChart } from "@/components/FundFlowChart";

interface Milestone {
  type: string;
  label: string;
  status: string;
  amountUsdc?: string;
}

function ParentOrderDetailContent() {
  const params = useParams<{ id: string }>();
  const parentId = Number(params.id);
  const invalidParentId = !Number.isSafeInteger(parentId) || parentId <= 0;
  const { address, connect, ensureAuth, openTxReview } = useWallet();

  const [parent, setParent] = useState<ParentOrder | null>(null);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [agreements, setAgreements] = useState<AgreementRecord[]>([]);
  const [loading, setLoading] = useState(!invalidParentId);
  const [error, setError] = useState<string | null>(
    invalidParentId ? "Invalid parent order ID." : null,
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [childModalOpen, setChildModalOpen] = useState(false);
  const [providerAddr, setProviderAddr] = useState("");
  const [childBudget, setChildBudget] = useState("5");
  const [childFormError, setChildFormError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (invalidParentId) {
      setError("Invalid parent order ID.");
      setLoading(false);
      return;
    }
    try {
      const [orderData, activityData, agreementData] = await Promise.all([
        api.getParent(parentId),
        api.getParentActivity(parentId).catch(() => ({ parentId, milestones: [], auditEntries: [] })),
        api.listAgreements({ parentOnchainId: parentId }).catch(() => []),
      ]);
      setParent(orderData);
      setMilestones(activityData.milestones);
      setAgreements(agreementData);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load parent order.");
    } finally {
      setLoading(false);
    }
  }, [parentId, invalidParentId]);

  useEffect(() => {
    let active = true;
    if (invalidParentId) return;
    Promise.all([
      api.getParent(parentId),
      api.getParentActivity(parentId).catch(() => ({ parentId, milestones: [], auditEntries: [] })),
      api.listAgreements({ parentOnchainId: parentId }).catch(() => []),
    ])
      .then(([orderData, activityData, agreementData]) => {
        if (!active) return;
        setParent(orderData);
        setMilestones(activityData.milestones);
        setAgreements(agreementData);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load parent order.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [parentId, invalidParentId]);

  const isOwner = Boolean(parent && address && address === parent.owner);
  const children: ChildOrder[] = parent?.children ?? [];
  const childAllocated = children
    .filter((c) => c.status !== "Cancelled")
    .reduce((sum, c) => sum + Number(c.budget_usdc), 0);

  async function triggerParentAction(action: "fund" | "refund" | "close") {
    setActionError(null);
    setNotice(null);
    if (!parent) return;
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
      const prepared =
        action === "fund"
          ? await api.prepareFundParent(parent.id, wallet)
          : action === "refund"
            ? await api.prepareRefundParent(parent.id, wallet)
            : await api.prepareCloseParent(parent.id, wallet);

      openTxReview({
        prepared,
        title: `${action.charAt(0).toUpperCase() + action.slice(1)} Parent #${parent.id}`,
        description:
          action === "fund"
            ? `Deposit ${parent.total_budget_usdc} USDC into escrow for Parent #${parent.id}.`
            : action === "refund"
              ? `Return the remaining unallocated escrow of Parent #${parent.id} to the owner.`
              : `Close Parent #${parent.id} after every obligation is resolved.`,
        parentId: parent.id,
        ...(action === "fund"
          ? { amountStroops: parent.total_budget, recipientAddress: parent.owner }
          : {}),
        onSuccess: () => {
          setNotice(
            action === "fund"
              ? "Escrow funding confirmed on-chain."
              : action === "refund"
                ? "Refund confirmed on-chain."
                : "Parent order closed on-chain.",
          );
          void reload();
        },
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Action preparation failed.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreateChild(e: React.FormEvent) {
    e.preventDefault();
    setChildFormError(null);
    if (!parent) return;
    if (!isValidStellarAddress(providerAddr)) {
      setChildFormError("Enter a valid provider Stellar address (G…).");
      return;
    }
    if (!isPositiveUsdc(childBudget)) {
      setChildFormError("Budget must be a positive USDC amount.");
      return;
    }
    if (Number(childBudget) > Number(parent.remaining_escrow_usdc) && Number(parent.remaining_escrow_usdc) > 0) {
      setChildFormError(
        `Budget exceeds remaining unallocated escrow (${parent.remaining_escrow_usdc} USDC).`,
      );
      return;
    }
    try {
      let wallet = address;
      if (!wallet) {
        wallet = await connect();
        if (!wallet) return;
      }
      const token = await ensureAuth();
      if (!token) {
        setChildFormError("Wallet signature authentication is required.");
        return;
      }
      const prepared = await api.prepareCreateChild({
        parentId: parent.id,
        sourceAccount: wallet,
        provider: providerAddr.trim(),
        budgetUsdc: childBudget.trim(),
      });
      setChildModalOpen(false);
      openTxReview({
        prepared,
        title: `Delegate child under Parent #${parent.id}`,
        description: `Allocate ${childBudget} USDC to provider ${shortAddress(providerAddr)}.`,
        parentId: parent.id,
        recipientAddress: providerAddr.trim(),
        onSuccess: () => {
          setNotice("Child order created on-chain.");
          void reload();
        },
      });
    } catch (err) {
      setChildFormError(err instanceof Error ? err.message : "Failed to prepare child order.");
    }
  }

  return (
    <div className="page-shell">
      <div>
        <Link
          href="/orders"
          className="inline-flex items-center gap-1.5 text-xs text-slate-400 transition hover:text-indigo-300"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Parent Orders
        </Link>
        <div className="mt-3">
          <PageHeader
            eyebrow="Parent obligation"
            title={`Parent Order #${parentId}`}
            subtitle={
              parent
                ? `Owned by ${shortAddress(parent.owner, 8, 6)} · approver ${shortAddress(parent.approver, 8, 6)}`
                : undefined
            }
            actions={
              <>
                {parent && <StatusBadge status={parent.status} />}
                <button
                  type="button"
                  onClick={() => void reload()}
                  className="btn btn-secondary btn-sm"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                  Refresh
                </button>
              </>
            }
          />
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={reload} />}
      {actionError && <ErrorBanner message={actionError} />}
      {notice && <Notice tone="success">{notice}</Notice>}

      {loading && !parent ? (
        <LoadingSkeleton rows={4} height={90} />
      ) : parent ? (
        <>
          {address && !isOwner && (
            <Notice tone="warning" title="Read-only view for this wallet">
              Connected wallet {shortAddress(address)} is not the parent owner. Funding, child
              delegation, refunds and closure require the owner wallet signature.
            </Notice>
          )}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Total budget"
              value={`${parent.total_budget_usdc} USDC`}
              sublabel={`${children.length} child order${children.length === 1 ? "" : "s"}`}
            />
            <MetricCard
              label="Funded escrow"
              value={`${parent.funded_amount_usdc} USDC`}
              accent="accent"
              sublabel={parent.funded_amount_usdc === parent.total_budget_usdc ? "Fully funded" : "Funding incomplete"}
            />
            <MetricCard
              label="Settled"
              value={`${parent.settled_amount_usdc} USDC`}
              accent="positive"
              sublabel={`${parent.open_child_count} open obligation${parent.open_child_count === 1 ? "" : "s"}`}
            />
            <MetricCard
              label="Refunded / Remaining"
              value={`${parent.refunded_amount_usdc} / ${parent.remaining_escrow_usdc}`}
              sublabel="USDC refunded / escrow left"
              accent={Number(parent.remaining_escrow_usdc) > 0 ? "caution" : "default"}
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-3">
            <section className="panel p-6 xl:col-span-2">
              <div className="mb-6 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold tracking-tight text-slate-100">
                    Escrow accounting
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Conservation: funded = settled + remaining · allocated children:{" "}
                    {childAllocated.toFixed(2)} USDC
                  </p>
                </div>
              </div>
              <FundFlowChart
                funded={BigInt(parent.funded_amount)}
                settled={BigInt(parent.settled_amount)}
                refunded={BigInt(parent.refunded_amount)}
                remaining={BigInt(parent.remaining_escrow)}
              />
            </section>

            <section className="panel flex flex-col p-6">
              <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight text-slate-100">
                <CircleDollarSign className="h-4 w-4 text-indigo-300" />
                Owner controls
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                Each action prepares an unsigned Soroban transaction that is simulated, reviewed
                and signed directly in your wallet.
              </p>

              <div className="mt-5 space-y-2.5">
                {parent.status === "Active" &&
                  BigInt(parent.funded_amount) < BigInt(parent.total_budget) && (
                    <Button
                      variant="primary"
                      className="w-full"
                      loading={busyAction === "fund"}
                      onClick={() => void triggerParentAction("fund")}
                      icon={<CircleDollarSign className="h-3.5 w-3.5" />}
                    >
                      Fund Escrow ({parent.total_budget_usdc} USDC)
                    </Button>
                  )}
                {parent.status === "Active" &&
                  BigInt(parent.funded_amount) >= BigInt(parent.total_budget) && (
                    <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] p-3 text-[11.5px] text-emerald-200">
                      Escrow is fully funded. Allocate child orders and activate agreements.
                    </div>
                  )}
                {parent.status === "Active" && (
                  <Button
                    variant="secondary"
                    className="w-full"
                    onClick={() => {
                      setChildFormError(null);
                      setChildModalOpen(true);
                    }}
                    icon={<Plus className="h-3.5 w-3.5" />}
                    disabled={BigInt(parent.remaining_escrow) === BigInt(0)}
                  >
                    Delegate Child Order
                  </Button>
                )}
                {parent.status === "Active" && (
                  <Button
                    variant="secondary"
                    className="w-full"
                    loading={busyAction === "refund"}
                    onClick={() => void triggerParentAction("refund")}
                    icon={<Undo2 className="h-3.5 w-3.5" />}
                    disabled={BigInt(parent.remaining_escrow) === BigInt(0)}
                  >
                    Refund Remaining Escrow
                  </Button>
                )}
                {parent.status === "Active" && (
                  <Button
                    variant="secondary"
                    className="w-full"
                    loading={busyAction === "close"}
                    onClick={() => void triggerParentAction("close")}
                    icon={<XCircle className="h-3.5 w-3.5" />}
                    disabled={parent.open_child_count > 0}
                    title={
                      parent.open_child_count > 0
                        ? "All child obligations must be resolved before closing."
                        : "Close parent order"
                    }
                  >
                    Close Parent Order
                  </Button>
                )}
                {parent.status === "Closed" && (
                  <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-[11.5px] text-slate-400">
                    This parent order is closed. Remaining escrow has been refunded or settled.
                  </div>
                )}
              </div>

              <div className="mt-6 space-y-1 border-t border-slate-800 pt-4">
                <div className="flex items-center justify-between gap-2 py-1 text-xs">
                  <span className="text-slate-500">Owner</span>
                  <AddressChip address={parent.owner} />
                </div>
                <div className="flex items-center justify-between gap-2 py-1 text-xs">
                  <span className="text-slate-500">Approver</span>
                  <AddressChip address={parent.approver} />
                </div>
                <div className="flex items-center justify-between gap-2 py-1 text-xs">
                  <span className="text-slate-500">Escrow asset</span>
                  <AddressChip address={parent.token_address} type="contract" />
                </div>
              </div>
            </section>
          </div>

          {/* Child orders */}
          <section className="panel p-6">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight text-slate-100">
                <GitBranch className="h-4 w-4 text-indigo-300" />
                Delegated Child Orders ({children.length})
              </h2>
              <Link href="/children" className="link text-xs">
                Manage child orders
              </Link>
            </div>

            {children.length === 0 ? (
              <EmptyState
                title="No child orders delegated"
                description="Allocate part of the funded escrow to a provider by creating a child order."
              />
            ) : (
              <div className="space-y-2.5">
                {children.map((child) => (
                  <div
                    key={child.id}
                    className="inset flex flex-wrap items-center justify-between gap-4 p-4"
                  >
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-mono text-sm font-semibold text-slate-100">
                        Child #{child.id}
                      </span>
                      <StatusBadge status={child.status} />
                      <AddressChip address={child.provider} label="Provider" />
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs">
                      <div>
                        <span className="text-slate-500">Evidence hash: </span>
                        <HashChip hash={child.evidence_hash} />
                      </div>
                      <span className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                        {child.budget_usdc} USDC
                      </span>
                    </div>
                    {(child.rejection_reason || child.dispute_reason) && (
                      <p className="w-full rounded-lg border border-amber-500/20 bg-amber-500/[0.05] p-2.5 text-[11.5px] text-amber-100">
                        {child.dispute_reason
                          ? `Dispute: ${child.dispute_reason}`
                          : `Rejection: ${child.rejection_reason}`}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="grid gap-6 xl:grid-cols-2">
            {/* Linked agreements */}
            <section className="panel p-6">
              <div className="mb-5 flex items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight text-slate-100">
                  <FileSignature className="h-4 w-4 text-indigo-300" />
                  Linked Agreements ({agreements.length})
                </h2>
                <Link href="/agreements" className="link text-xs">
                  Agreement engine
                </Link>
              </div>
              {agreements.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No structured agreements are linked to this parent yet.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {agreements.map((ag) => {
                    const latest =
                      ag.versions.find((v) => v.version === ag.currentVersion) ??
                      ag.versions[ag.versions.length - 1];
                    return (
                      <Link
                        key={ag.id}
                        href="/agreements"
                        className="inset block p-4 transition hover:border-indigo-400/30"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-medium text-slate-100">
                            {latest?.title ?? "Untitled agreement"}
                          </span>
                          <StatusBadge status={ag.status} />
                        </div>
                        <p className="mt-1.5 text-[11.5px] text-slate-500">
                          v{ag.currentVersion} · Child #{ag.childOnchainId ?? "unassigned"} ·{" "}
                          {latest ? `${(Number(latest.budgetStroops) / 10_000_000).toFixed(2)} USDC` : ""}
                        </p>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Activity */}
            <section className="panel p-6">
              <h2 className="mb-5 flex items-center gap-2 text-base font-semibold tracking-tight text-slate-100">
                <ShieldCheck className="h-4 w-4 text-indigo-300" />
                On-Chain Milestones
              </h2>
              {milestones.length === 0 ? (
                <p className="text-xs text-slate-500">No milestone activity recorded yet.</p>
              ) : (
                <ol className="relative space-y-4 border-l border-slate-800 pl-5">
                  {milestones.map((m, idx) => (
                    <li key={`${m.type}-${idx}`} className="relative">
                      <span className="absolute -left-[25px] top-1.5 h-2 w-2 rounded-full border border-[#04060b] bg-indigo-400" />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-slate-200">{m.label}</span>
                        <StatusBadge status={m.status} dot={false} />
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        </>
      ) : null}

      <Modal
        open={childModalOpen}
        onClose={() => setChildModalOpen(false)}
        title={`Delegate child order under Parent #${parentId}`}
      >
        <form onSubmit={handleCreateChild} className="space-y-4">
          <div className="inset p-3 text-xs text-slate-400">
            Remaining unallocated escrow:{" "}
            <span className="font-mono text-slate-200">
              {parent?.remaining_escrow_usdc ?? "0.00"} USDC
            </span>
          </div>
          <div>
            <label className="label" htmlFor="child-provider">
              Provider Stellar address (G…)
            </label>
            <input
              id="child-provider"
              type="text"
              required
              value={providerAddr}
              onChange={(e) => setProviderAddr(e.target.value)}
              placeholder="G..."
              className="input input-mono"
              spellCheck={false}
            />
          </div>
          <div>
            <label className="label" htmlFor="child-budget">
              Child budget (USDC)
            </label>
            <input
              id="child-budget"
              type="text"
              required
              value={childBudget}
              onChange={(e) => setChildBudget(e.target.value)}
              placeholder="5.00"
              className="input input-mono"
              inputMode="decimal"
            />
          </div>
          {childFormError && (
            <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
              {childFormError}
            </div>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setChildModalOpen(false)}
              className="btn btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Prepare Child Order
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default function ParentOrderDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="page-shell">
          <LoadingSkeleton rows={4} height={90} />
        </div>
      }
    >
      <ParentOrderDetailContent />
    </Suspense>
  );
}
