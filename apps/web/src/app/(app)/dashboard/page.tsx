"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bot,
  FileCheck2,
  FileSignature,
  Plus,
  RefreshCw,
  Scale,
} from "lucide-react";
import {
  api,
  ASSET_CODES,
  formatAssetFromStroops,
  getOverviewAssetTotals,
  resolveOrderAsset,
  shortAddress,
} from "@/lib/api";
import type {
  AssetCode,
  ChildOrder,
  DeadlineItem,
  HorizonTransactionSummary,
  OverviewMetrics,
  VerificationDecisionRecord,
} from "@/lib/types";
import {
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  MetricCard,
  PageHeader,
  ProgressBar,
  StatusBadge,
} from "@/components/ui";
import { FundFlowChart } from "@/components/FundFlowChart";
import { TestnetFunds } from "@/components/TestnetFunds";
import { useWallet } from "@/components/WalletProvider";
import { BarChart, LineChart, SplitBar } from "@/components/charts";

const DAY_MS = 86_400_000;
const PERIODS = [7, 14, 30];

const STATUS_COLOR: Record<string, string> = {
  Created: "var(--chart-indigo)",
  Submitted: "var(--chart-sky)",
  Accepted: "var(--chart-blue)",
  Settled: "var(--chart-mint)",
  Rejected: "var(--chart-ink-soft)",
  Disputed: "var(--chart-ink)",
  Cancelled: "var(--line-strong)",
};

type Series = "transactions" | "fees";

/** Daily totals for the last `days` days, and for the same number of days before. */
function dailySeries(items: HorizonTransactionSummary[], days: number, series: Series, now: number) {
  const today = Math.floor(now / DAY_MS);
  const current = new Array<number>(days).fill(0);
  const previous = new Array<number>(days).fill(0);
  for (const tx of items) {
    const age = today - Math.floor(new Date(tx.createdAt).getTime() / DAY_MS);
    if (!(age >= 0 && age < days * 2)) continue;
    const bucket = age < days ? current : previous;
    bucket[days - 1 - (age % days)] += series === "fees" ? Number(tx.feeCharged) : 1;
  }
  const labels = current.map((_, index) =>
    new Date((today - days + 1 + index) * DAY_MS).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }),
  );
  return { labels, current, previous };
}

function budgetByProvider(children: ChildOrder[]) {
  const totals = new Map<
    string,
    { provider: string; assetCode: AssetCode; done: number; open: number }
  >();
  for (const child of children) {
    if (child.status === "Cancelled") continue;
    const { code: assetCode } = resolveOrderAsset(child);
    const key = `${child.provider}:${assetCode}`;
    const entry =
      totals.get(key) ?? { provider: child.provider, assetCode, done: 0, open: 0 };
    if (child.status === "Settled") entry.done += Number(child.budget_usdc);
    else entry.open += Number(child.budget_usdc);
    totals.set(key, entry);
  }
  return [...totals.values()]
    .map((entry) => ({
      ...entry,
      total: entry.done + entry.open,
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 6);
}

const percentOf = (part: string, whole: string) =>
  Number(whole) > 0 ? `${Math.round((Number(part) / Number(whole)) * 100)}% of funded` : undefined;

export default function DashboardPage() {
  const { authToken } = useWallet();
  const [series, setSeries] = useState<Series>("transactions");
  const [days, setDays] = useState(14);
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
      const overview = await api.getOverview({ fresh: true });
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
      api.listTransactions(100, { fresh: true }),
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
      api.listTransactions(100),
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
  }, [authToken]);

  const handleRefresh = () => {
    void load();
    void loadSecondary();
  };

  const pendingFounder = decisions.filter((d) => d.founderStatus === "PENDING");
  const overdueDeadlines = deadlines.filter((d) => d.isOverdue);
  const disputedDecisions = decisions.filter((d) => d.disputeStatus === "OPEN");

  const activity = data
    ? dailySeries(transactions, days, series, new Date(data.syncedAt).getTime())
    : null;
  const providers = data ? budgetByProvider(data.recentChildren) : [];
  const largestProvider = Math.max(0, ...providers.map((entry) => entry.total));
  const bars = data ? [...data.recentChildren].sort((a, b) => a.id - b.id).slice(-6) : [];
  const barStatuses = [...new Set(bars.map((child) => child.status))];
  const assetTotals = data ? getOverviewAssetTotals(data) : null;
  const visibleAssets: AssetCode[] = assetTotals
    ? ASSET_CODES.filter((code) => {
        const entry = assetTotals[code];
        return (
          entry.totalBudgetStroops !== "0" ||
          entry.totalFundedStroops !== "0" ||
          entry.totalSettledStroops !== "0" ||
          entry.totalRefundedStroops !== "0" ||
          entry.totalEscrowRemainingStroops !== "0"
        );
      })
    : [];
  if (visibleAssets.length === 0) visibleAssets.push("USDC");

  return (
    <div className="page-shell">
      <PageHeader
        title="Command Centre"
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

      <TestnetFunds />

      {loading && !data ? (
        <LoadingSkeleton rows={4} height={92} />
      ) : data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
            {assetTotals &&
              visibleAssets.flatMap((code) => {
                const entry = assetTotals[code];
                return [
                  <MetricCard
                    key={`funded-${code}`}
                    label={`Total Funded Escrow (${code})`}
                    value={formatAssetFromStroops(entry.totalFundedStroops, code)}
                    sublabel={`${data.parentCount} parent order${data.parentCount === 1 ? "" : "s"}`}
                  />,
                  <MetricCard
                    key={`settled-${code}`}
                    label={`Paid to Providers (${code})`}
                    value={formatAssetFromStroops(entry.totalSettledStroops, code)}
                    sublabel={percentOf(entry.totalSettledStroops, entry.totalFundedStroops)}
                  />,
                  <MetricCard
                    key={`refunded-${code}`}
                    label={`Refunded to Owners (${code})`}
                    value={formatAssetFromStroops(entry.totalRefundedStroops, code)}
                    sublabel={percentOf(entry.totalRefundedStroops, entry.totalFundedStroops)}
                  />,
                ];
              })}
            <MetricCard
              label="Open Child Orders"
              value={data.activeChildCount}
              sublabel={`${data.disputedChildCount + data.rejectedChildCount} need attention`}
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_272px]">
            <section className="panel min-w-0 p-6" aria-label="Network activity">
              <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
                {(
                  [
                    ["transactions", "Transactions"],
                    ["fees", "Network Fees"],
                  ] as const
                ).map(([key, name]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={series === key}
                    onClick={() => setSeries(key)}
                    className={`cursor-pointer transition ${
                      series === key ? "font-semibold text-ink" : "text-ink-3 hover:text-ink"
                    }`}
                  >
                    {name}
                  </button>
                ))}
                <span className="flex items-center gap-4 border-line-strong text-xs sm:border-l sm:pl-5 text-ink">
                  <span className="flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--chart-ink)]" />
                    Last {days} days
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--chart-sky)]" />
                    Previous {days}
                  </span>
                </span>
                <select
                  aria-label="Chart period"
                  value={days}
                  onChange={(event) => setDays(Number(event.target.value))}
                  className="ml-auto cursor-pointer rounded-lg bg-transparent py-1 text-xs text-ink"
                >
                  {PERIODS.map((period) => (
                    <option key={period} value={period} className="bg-canvas">
                      {period} days
                    </option>
                  ))}
                </select>
              </div>
              {activity && (
                <LineChart
                  {...activity}
                  label={
                    series === "fees"
                      ? "Network fees in XLM stroops per day"
                      : "Transactions per day"
                  }
                  currentName={`Last ${days} days`}
                  previousName={`Previous ${days} days`}
                />
              )}
              {txSource && (
                <p className="mt-3 text-xs text-ink-3">
                  {series === "fees" ? "XLM fees in stroops per day" : "Transactions per day"} for
                  AUREON participants, from the latest {transactions.length} on record.
                </p>
              )}
            </section>

            <section className="panel p-6">
              <h2 className="text-sm font-semibold text-ink">Budget by Provider</h2>
              {providers.length === 0 ? (
                <p className="mt-4 text-[13px] text-ink-3">No providers assigned yet.</p>
              ) : (
                <>
                  <ul className="mt-5 space-y-5">
                    {providers.map((entry) => (
                      <li key={`${entry.provider}-${entry.assetCode}`} title={entry.provider}>
                        <p className="mb-2 flex justify-between text-[13px] text-ink">
                          <span className="flex items-center gap-2">
                            {shortAddress(entry.provider, 4, 4)}
                            <span className="chip">{entry.assetCode}</span>
                          </span>
                          <span className="tabular-nums">
                            {entry.total.toFixed(2)} {entry.assetCode}
                          </span>
                        </p>
                        <SplitBar done={entry.done} open={entry.open} max={largestProvider} />
                      </li>
                    ))}
                  </ul>
                  <p className="mt-6 flex gap-4 text-xs text-ink-3">
                    <span className="flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--chart-ink)]" />
                      Paid
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--chart-sky)]" />
                      Assigned (same asset)
                    </span>
                  </p>
                </>
              )}
            </section>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="panel p-6">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-ink">Budget by Child Order</h2>
                <p className="flex flex-wrap gap-4 text-xs text-ink-3">
                  {barStatuses.map((status) => (
                    <span key={status} className="flex items-center gap-1.5">
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ background: STATUS_COLOR[status] ?? "var(--chart-sky)" }}
                      />
                      {status}
                    </span>
                  ))}
                </p>
              </div>
              {bars.length === 0 ? (
                <p className="text-[13px] text-ink-3">No child orders yet.</p>
              ) : (
                <BarChart
                  bars={bars.map((child) => {
                    const { code } = resolveOrderAsset(child);
                    return {
                      label: `#${child.id}`,
                      value: Number(child.budget_usdc),
                      display: `${child.budget_usdc} ${code}`,
                      color: STATUS_COLOR[child.status] ?? "var(--chart-sky)",
                    };
                  })}
                />
              )}
            </section>

            <section className="panel flex flex-col p-6">
              <div className="mb-6 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ink">Where Escrow Went</h2>
                <Link href="/orders" className="link text-xs">
                  All orders
                </Link>
              </div>
              <div className="flex flex-1 flex-col items-center justify-center gap-6">
                {assetTotals &&
                  visibleAssets.map((code) => {
                    const entry = assetTotals[code];
                    return (
                      <div key={code} className="w-full">
                        {visibleAssets.length > 1 && (
                          <p className="mb-2 flex items-center gap-2 text-xs text-ink-3">
                            <span className="chip">{code}</span>
                            Escrow distribution
                          </p>
                        )}
                        <FundFlowChart
                          funded={BigInt(entry.totalFundedStroops)}
                          settled={BigInt(entry.totalSettledStroops)}
                          refunded={BigInt(entry.totalRefundedStroops)}
                          remaining={BigInt(entry.totalEscrowRemainingStroops)}
                          assetCode={code}
                        />
                      </div>
                    );
                  })}
              </div>
            </section>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
            {[
              { href: "/orders", title: "Create parent order", icon: Plus },
              { href: "/agreements", title: "Propose agreement", icon: FileSignature },
              { href: "/evidence", title: "Submit evidence", icon: FileCheck2 },
              { href: "/verification", title: "Run verification", icon: Bot },
            ].map((action) => (
              <Link
                key={action.href}
                href={action.href}
                className="panel panel-hover flex items-center gap-3 px-5 py-4 text-[13px] text-ink"
              >
                <action.icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                {action.title}
              </Link>
            ))}
          </div>

          {/* Review queue & deadlines */}
          <div className="grid gap-6 md:grid-cols-[repeat(auto-fit,minmax(280px,1fr))]">
            <section className="panel p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ink">
                  Pending reviews
                </h2>
                <Link href="/verification" className="link text-xs">
                  Open
                </Link>
              </div>
              {pendingFounder.length === 0 && disputedDecisions.length === 0 ? (
                <p className="text-xs text-ink-3">
                  No verification decisions are currently waiting on a founder verdict.
                </p>
              ) : (
                <div className="space-y-2">
                  {[...pendingFounder, ...disputedDecisions].slice(0, 4).map((d) => (
                    <Link
                      key={d.id}
                      href="/verification"
                      className="inset block p-3 transition hover:bg-track"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-ink">
                          Child #{d.childOnchainId} · v{d.submissionVersion}
                        </span>
                        <StatusBadge status={d.overallStatus} />
                      </div>
                      <p className="mt-1.5 text-xs text-ink-3">
                        Founder {d.founderStatus} · AI {d.aiStatus}
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className="panel p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ink">
                  Deadlines &amp; timeouts
                </h2>
                <Link href="/founder" className="link text-xs">
                  Desk
                </Link>
              </div>
              {deadlines.length === 0 ? (
                <p className="text-xs text-ink-3">No deadline events scheduled.</p>
              ) : (
                <div className="space-y-2">
                  {deadlines.slice(0, 4).map((d) => (
                    <div key={d.id} className="inset flex items-center justify-between gap-2 p-3">
                      <div>
                        <p className="text-xs text-ink">
                          Child #{d.childOnchainId} · {d.deadlineType}
                        </p>
                        <p className="mt-0.5 text-xs text-ink-3">
                          {new Date(d.dueAt).toUTCString()}
                        </p>
                      </div>
                      <StatusBadge status={d.isOverdue ? "MISSED" : d.status} />
                    </div>
                  ))}
                  {overdueDeadlines.length > 0 && (
                    <p className="pt-1 text-xs text-warn">
                      {overdueDeadlines.length} overdue — timeouts escalate disputes and never
                      auto-approve work.
                    </p>
                  )}
                </div>
              )}
            </section>

            <section className="panel rail-duplicate p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ink">
                  Recent transactions
                </h2>
                <Link href="/transactions" className="link text-xs">
                  All
                </Link>
              </div>
              {transactions.length === 0 ? (
                <p className="text-xs text-ink-3">
                  No indexed transactions returned{txSource ? ` (source: ${txSource})` : ""}.
                </p>
              ) : (
                <div className="space-y-2">
                  {transactions.slice(0, 4).map((tx) => (
                    <div key={tx.hash} className="inset flex items-center justify-between gap-2 p-3">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-xs text-ink">
                          {shortAddress(tx.hash, 8, 6)}
                        </p>
                        <p className="mt-0.5 text-xs text-ink-3">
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
                <h2 className="text-sm font-semibold text-ink">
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
                  {data.recentParents.slice(0, 5).map((parent) => {
                    const { code } = resolveOrderAsset(parent);
                    return (
                    <Link
                      key={parent.id}
                      href={`/orders/${parent.id}`}
                      className="inset block p-4 transition hover:bg-track"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2.5">
                            <span className="text-sm font-semibold text-ink">
                              Parent #{parent.id}
                            </span>
                            <span className="chip">{code}</span>
                            <StatusBadge status={parent.status} />
                          </div>
                          <p className="mt-1.5 text-xs text-ink-3">
                            Settled {parent.settled_amount_usdc} {code} · Refunded{" "}
                            {parent.refunded_amount_usdc} {code} · Escrow{" "}
                            {parent.remaining_escrow_usdc} {code}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-sm font-semibold text-ink tabular-nums">
                            {parent.total_budget_usdc} {code}
                          </p>
                          <p className="mt-1 text-xs text-ink-3">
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
                    );
                  })}
                </div>
              )}
            </section>

            <section className="panel p-6">
              <div className="mb-5 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ink">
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
                  {data.recentChildren.slice(0, 5).map((child) => {
                    const { code } = resolveOrderAsset(child);
                    return (
                    <Link
                      key={child.id}
                      href={`/orders/${child.parent_id}`}
                      className="inset block p-4 transition hover:bg-track"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <div className="flex items-center gap-2.5">
                            <span className="text-sm font-semibold text-ink">
                              Child #{child.id}
                            </span>
                            <span className="text-xs text-ink-3">
                              Parent #{child.parent_id}
                            </span>
                            <span className="chip">{code}</span>
                            <StatusBadge status={child.status} />
                          </div>
                          <p className="mt-1.5 text-xs text-ink-3">
                            {child.dispute_resolution_label
                              ? `Dispute resolved: ${child.dispute_resolution_label}`
                              : `Submissions: ${child.submission_count}`}
                          </p>
                        </div>
                        <span className="text-sm font-semibold text-ink tabular-nums">
                          {child.budget_usdc} {code}
                        </span>
                      </div>
                    </Link>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Attention */}
          {data.disputesRequiringAttention.length > 0 && (
            <section className="rounded-[20px] bg-warn-soft p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Scale className="h-4 w-4" />
                  Orders Requiring Dispute or Review Attention
                </h2>
                <Link href="/disputes" className="link text-xs text-warn">
                  Open Dispute Centre
                </Link>
              </div>
              <div className="space-y-2">
                {data.disputesRequiringAttention.map((child) => (
                  <div
                    key={child.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-inset px-4 py-3 text-sm"
                  >
                    <div>
                      <span className="font-medium text-ink">
                        Child #{child.id}
                      </span>{" "}
                      <span className="text-xs text-ink-2">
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

          <p className="text-xs text-ink-3">
            Read live from the AUREON contract at {new Date(data.syncedAt).toLocaleTimeString()}. The
            contract enforces escrow and roles; agreement and verification checks run in the AUREON
            service.
          </p>
        </>
      ) : null}
    </div>
  );
}
