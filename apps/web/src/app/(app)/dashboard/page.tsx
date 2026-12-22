"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  Clock,
  DollarSign,
  FileCheck2,
  FileSignature,
  GitBranch,
  Layers,
  Plus,
  RefreshCw,
  Scale,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { api, formatUsdcFromStroops, shortAddress } from "@/lib/api";
import type {
  DeadlineItem,
  HorizonTransactionSummary,
  OverviewMetrics,
  VerificationDecisionRecord,
} from "@/lib/types";
import {
  AddressChip,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  MetricCard,
  PageHeader,
  ProgressBar,
  StatusBadge,
} from "@/components/ui";
import { FundFlowChart } from "@/components/FundFlowChart";

export default function DashboardPage() {
  const [data, setData] = useState<OverviewMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [decisions, setDecisions] = useState<VerificationDecisionRecord[]>([]);
  const [deadlines, setDeadlines] = useState<DeadlineItem[]>([]);
  const [transactions, setTransactions] = useState<HorizonTransactionSummary[]>([]);
  const [txSource, setTxSource] = useState<string>("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const overview = await api.getOverview();
      setData(overview);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSecondary = useCallback(async () => {
    const [ver, dl, tx] = await Promise.allSettled([
      api.getVerificationStatus(),
      api.getDeadlines(),
      api.listTransactions(8),
    ]);
    if (ver.status === "fulfilled") setDecisions(ver.value.decisions);
    if (dl.status === "fulfilled") setDeadlines(dl.value.events);
    if (tx.status === "fulfilled") {
      setTransactions(tx.value.items);
      setTxSource(tx.value.source);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .getOverview()
      .then((overview) => {
        if (!active) return;
        setData(overview);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load overview.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    Promise.allSettled([
      api.getVerificationStatus(),
      api.getDeadlines(),
      api.listTransactions(8),
    ]).then(([ver, dl, tx]) => {
      if (!active) return;
      if (ver.status === "fulfilled") setDecisions(ver.value.decisions);
      if (dl.status === "fulfilled") setDeadlines(dl.value.events);
      if (tx.status === "fulfilled") {
        setTransactions(tx.value.items);
        setTxSource(tx.value.source);
      }
    });

    return () => {
      active = false;
    };
  }, []);

  const handleRefresh = () => {
    void load();
    void loadSecondary();
  };

  const pendingFounder = decisions.filter((d) => d.founderStatus === "PENDING");
  const overdueDeadlines = deadlines.filter((d) => d.isOverdue);
  const disputedDecisions = decisions.filter((d) => d.disputeStatus === "OPEN");

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Live Soroban state"
        title="Command Centre"
        subtitle="Authoritative escrow accounting, delegated agent obligations, evidence verification and settlement status — read live from the deployed Soroban contract."
        actions={
          <>
            {data && (
              <span className="chip">
                Ledger #{data.latestLedger.toLocaleString()}
              </span>
            )}
            <button
              type="button"
              onClick={handleRefresh}
              disabled={loading}
              className="btn btn-secondary btn-sm"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </>
        }
      />

      {error && <ErrorBanner message={error} onRetry={handleRefresh} />}

      {loading && !data ? (
        <LoadingSkeleton rows={4} height={92} />
      ) : data ? (
        <>
          {/* KPI row */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Total Funded Escrow"
              value={`${formatUsdcFromStroops(data.totalFundedStroops)} USDC`}
              sublabel={`Across ${data.parentCount} parent order${data.parentCount === 1 ? "" : "s"}`}
              accent="accent"
              icon={<DollarSign className="h-4 w-4" />}
            />
            <MetricCard
              label="Settled to Providers"
              value={`${formatUsdcFromStroops(data.totalSettledStroops)} USDC`}
              sublabel={`${data.settledChildCount} settled child order${data.settledChildCount === 1 ? "" : "s"}`}
              accent="positive"
              icon={<ShieldCheck className="h-4 w-4" />}
            />
            <MetricCard
              label="Refunded Reserves"
              value={`${formatUsdcFromStroops(data.totalRefundedStroops)} USDC`}
              sublabel={`${formatUsdcFromStroops(data.totalEscrowRemainingStroops)} USDC active escrow`}
              icon={<Layers className="h-4 w-4" />}
            />
            <MetricCard
              label="Attention Required"
              value={data.disputedChildCount + data.rejectedChildCount}
              sublabel={`${data.activeParentCount} active parents · ${data.activeChildCount} open children`}
              accent={data.disputedChildCount > 0 ? "caution" : "default"}
              icon={<Scale className="h-4 w-4" />}
            />
          </div>

          {/* Fund flow + contract snapshot */}
          <div className="grid gap-6 xl:grid-cols-3">
            <section className="panel p-6 xl:col-span-2">
              <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold tracking-tight text-slate-100">
                    Escrow &amp; Settlement Distribution
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Allocated budget: {data.totalAllocatedUsdc} USDC of {data.totalBudgetUsdc}{" "}
                    USDC total
                  </p>
                </div>
                <Link href="/orders" className="link inline-flex items-center gap-1 text-xs">
                  All orders <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <FundFlowChart
                funded={BigInt(data.totalFundedStroops)}
                settled={BigInt(data.totalSettledStroops)}
                refunded={BigInt(data.totalRefundedStroops)}
                remaining={BigInt(data.totalEscrowRemainingStroops)}
              />
            </section>

            <section className="panel flex flex-col justify-between p-6">
              <div>
                <p className="eyebrow">Authoritative contract</p>
                <h2 className="mt-2 text-base font-semibold tracking-tight text-slate-100">
                  AUREON Engine
                </h2>
                <p className="mt-2 text-xs leading-relaxed text-slate-400">
                  All financial state on this dashboard is queried directly from the deployed
                  Soroban smart contract on Stellar Testnet.
                </p>
                <div className="mt-5 space-y-1">
                  <div className="flex items-center justify-between gap-2 py-1.5 text-xs">
                    <span className="text-slate-500">Contract</span>
                    <AddressChip address={data.contractId} type="contract" />
                  </div>
                  <div className="flex items-center justify-between gap-2 py-1.5 text-xs">
                    <span className="text-slate-500">Network</span>
                    <span className="font-mono uppercase text-emerald-300">
                      {data.network}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-1.5 text-xs">
                    <span className="text-slate-500">Total children</span>
                    <span className="font-mono text-slate-200 tabular-nums">
                      {data.childCount}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-1.5 text-xs">
                    <span className="text-slate-500">Parents active / closed</span>
                    <span className="font-mono text-slate-200 tabular-nums">
                      {data.activeParentCount} / {data.closedParentCount}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-1.5 text-xs">
                    <span className="text-slate-500">Last synced</span>
                    <span className="font-mono text-slate-300">
                      {new Date(data.syncedAt).toLocaleTimeString()}
                    </span>
                  </div>
                </div>
              </div>
              <p className="mt-6 border-t border-slate-800 pt-4 text-[11px] leading-relaxed text-slate-500">
                On-chain hashes record references and approvals; they do not independently
                guarantee off-chain deliverable quality.
              </p>
            </section>
          </div>

          {/* Quick actions */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              {
                href: "/orders",
                title: "Create parent order",
                body: "Define a budget cap and approver.",
                icon: Plus,
              },
              {
                href: "/agreements",
                title: "Propose agreement",
                body: "Version deliverables, criteria and deadlines.",
                icon: FileSignature,
              },
              {
                href: "/evidence",
                title: "Submit evidence",
                body: "Upload, hash and anchor deliverables.",
                icon: FileCheck2,
              },
              {
                href: "/verification",
                title: "Run verification",
                body: "Compare founder and AI verdicts.",
                icon: Bot,
              },
            ].map((action) => {
              const Icon = action.icon;
              return (
                <Link
                  key={action.href}
                  href={action.href}
                  className="panel panel-hover group flex items-start gap-3 p-4"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-indigo-400/20 bg-indigo-500/[0.08] text-indigo-200">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1 text-[13px] font-medium text-slate-100">
                      {action.title}
                      <ArrowUpRight className="h-3 w-3 text-slate-600 transition group-hover:text-indigo-300" />
                    </span>
                    <span className="mt-0.5 block text-[11.5px] text-slate-500">
                      {action.body}
                    </span>
                  </span>
                </Link>
              );
            })}
          </div>

          {/* Review queue & deadlines */}
          <div className="grid gap-6 xl:grid-cols-3">
            <section className="panel p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-[15px] font-semibold text-slate-100">
                  <ShieldCheck className="h-4 w-4 text-indigo-300" />
                  Pending reviews
                </h2>
                <Link href="/verification" className="link text-xs">
                  Open
                </Link>
              </div>
              {pendingFounder.length === 0 && disputedDecisions.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No verification decisions are currently waiting on a founder verdict.
                </p>
              ) : (
                <div className="space-y-2">
                  {[...pendingFounder, ...disputedDecisions].slice(0, 4).map((d) => (
                    <Link
                      key={d.id}
                      href="/verification"
                      className="inset block p-3 transition hover:border-indigo-400/30"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-100">
                          Child #{d.childOnchainId} · v{d.submissionVersion}
                        </span>
                        <StatusBadge status={d.overallStatus} />
                      </div>
                      <p className="mt-1.5 text-[11px] text-slate-500">
                        Founder {d.founderStatus} · AI {d.aiStatus}
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className="panel p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-[15px] font-semibold text-slate-100">
                  <Clock className="h-4 w-4 text-amber-300" />
                  Deadlines &amp; timeouts
                </h2>
                <Link href="/founder" className="link text-xs">
                  Desk
                </Link>
              </div>
              {deadlines.length === 0 ? (
                <p className="text-xs text-slate-500">No deadline events scheduled.</p>
              ) : (
                <div className="space-y-2">
                  {deadlines.slice(0, 4).map((d) => (
                    <div key={d.id} className="inset flex items-center justify-between gap-2 p-3">
                      <div>
                        <p className="font-mono text-[11.5px] text-slate-200">
                          Child #{d.childOnchainId} · {d.deadlineType}
                        </p>
                        <p className="mt-0.5 text-[10.5px] text-slate-500">
                          {new Date(d.dueAt).toUTCString()}
                        </p>
                      </div>
                      <StatusBadge status={d.isOverdue ? "MISSED" : d.status} />
                    </div>
                  ))}
                  {overdueDeadlines.length > 0 && (
                    <p className="pt-1 text-[11px] text-amber-300">
                      {overdueDeadlines.length} overdue — timeouts escalate disputes and never
                      auto-approve work.
                    </p>
                  )}
                </div>
              )}
            </section>

            <section className="panel p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-[15px] font-semibold text-slate-100">
                  <ArrowRight className="h-4 w-4 text-indigo-300" />
                  Recent transactions
                </h2>
                <Link href="/transactions" className="link text-xs">
                  All
                </Link>
              </div>
              {transactions.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No indexed transactions returned{txSource ? ` (source: ${txSource})` : ""}.
                </p>
              ) : (
                <div className="space-y-2">
                  {transactions.slice(0, 4).map((tx) => (
                    <div key={tx.hash} className="inset flex items-center justify-between gap-2 p-3">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[11.5px] text-slate-200">
                          {shortAddress(tx.hash, 8, 6)}
                        </p>
                        <p className="mt-0.5 text-[10.5px] text-slate-500">
                          Ledger #{tx.ledger}
                        </p>
                      </div>
                      <StatusBadge status={tx.successful ? "SUCCESS" : "FAILED"} />
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Recent parent & child orders */}
          <div className="grid gap-6 xl:grid-cols-2">
            <section className="panel p-6">
              <div className="mb-5 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-[15px] font-semibold text-slate-100">
                  <Layers className="h-4 w-4 text-indigo-300" />
                  Parent Orders
                </h2>
                <Link href="/orders" className="link text-xs">
                  Manage
                </Link>
              </div>

              {data.recentParents.length === 0 ? (
                <EmptyState
                  title="No parent orders yet"
                  description="Create your first commercial obligation on Stellar Soroban."
                />
              ) : (
                <div className="space-y-3">
                  {data.recentParents.slice(0, 5).map((parent) => (
                    <Link
                      key={parent.id}
                      href={`/orders/${parent.id}`}
                      className="inset block p-4 transition hover:border-indigo-400/30 hover:bg-indigo-500/[0.03]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono text-sm font-semibold text-slate-100">
                              Parent #{parent.id}
                            </span>
                            <StatusBadge status={parent.status} />
                          </div>
                          <p className="mt-1.5 text-[11.5px] text-slate-500">
                            Settled {parent.settled_amount_usdc} · Refunded{" "}
                            {parent.refunded_amount_usdc} · Escrow{" "}
                            {parent.remaining_escrow_usdc} USDC
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                            {parent.total_budget_usdc} USDC
                          </p>
                          <p className="mt-1 text-[11px] text-slate-500">
                            {parent.open_child_count} open
                          </p>
                        </div>
                      </div>
                      <div className="mt-3">
                        <ProgressBar
                          value={
                            Number(parent.funded_amount) > 0
                              ? (Number(parent.settled_amount) /
                                  Number(parent.funded_amount)) *
                                100
                              : 0
                          }
                          tone="positive"
                        />
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className="panel p-6">
              <div className="mb-5 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-[15px] font-semibold text-slate-100">
                  <GitBranch className="h-4 w-4 text-indigo-300" />
                  Recent Delegated Child Orders
                </h2>
                <Link href="/children" className="link text-xs">
                  View all
                </Link>
              </div>

              {data.recentChildren.length === 0 ? (
                <EmptyState
                  title="No child orders yet"
                  description="Delegate work orders under an active parent obligation."
                />
              ) : (
                <div className="space-y-3">
                  {data.recentChildren.slice(0, 5).map((child) => (
                    <Link
                      key={child.id}
                      href={`/orders/${child.parent_id}`}
                      className="inset block p-4 transition hover:border-indigo-400/30 hover:bg-indigo-500/[0.03]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono text-sm font-semibold text-slate-100">
                              Child #{child.id}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              Parent #{child.parent_id}
                            </span>
                            <StatusBadge status={child.status} />
                          </div>
                          <p className="mt-1.5 font-mono text-[11px] text-slate-500">
                            {child.dispute_resolution_label
                              ? `Dispute resolved: ${child.dispute_resolution_label}`
                              : `Submissions: ${child.submission_count}`}
                          </p>
                        </div>
                        <span className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                          {child.budget_usdc} USDC
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Attention */}
          {data.disputesRequiringAttention.length > 0 && (
            <section className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.05] p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-[15px] font-semibold text-amber-100">
                  <Scale className="h-4 w-4" />
                  Orders Requiring Dispute or Review Attention
                </h2>
                <Link href="/disputes" className="link text-xs text-amber-200">
                  Open Dispute Centre
                </Link>
              </div>
              <div className="space-y-2">
                {data.disputesRequiringAttention.map((child) => (
                  <div
                    key={child.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/20 bg-[#060911]/70 px-4 py-3 text-sm"
                  >
                    <div>
                      <span className="font-mono font-medium text-slate-100">
                        Child #{child.id}
                      </span>{" "}
                      <span className="text-xs text-slate-400">
                        (Parent #{child.parent_id}) —{" "}
                        {child.dispute_reason || child.rejection_reason || "Action needed"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={child.status} />
                      <Link
                        href="/disputes"
                        className="link inline-flex items-center gap-1 text-xs"
                      >
                        Review <ArrowRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/70 bg-[#060911]/60 px-5 py-4 text-[11.5px] text-slate-500">
            <span className="inline-flex items-center gap-2">
              <Wallet className="h-3.5 w-3.5" />
              Connect a Freighter wallet to prepare and sign on-chain operations.
            </span>
            <span>
              Contract V1 enforces escrow and role authorization on-chain. Agreement and dual
              verification gates are coordination-layer safeguards.
            </span>
          </div>
        </>
      ) : null}
    </div>
  );
}
