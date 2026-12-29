"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeftRight, CheckCircle2, CircleAlert, Clock, X } from "lucide-react";
import { api, EXPLORER_BASE, shortAddress } from "@/lib/api";
import type { DeadlineItem, HorizonTransactionSummary, OverviewMetrics } from "@/lib/types";
import { useWallet } from "./WalletProvider";
import { SkeletonLine } from "./ui";

const TINTS = [
  "var(--chart-indigo)",
  "var(--chart-mint)",
  "var(--chart-blue)",
  "var(--chart-green)",
];

function timeAgo(value: string): string {
  const seconds = Math.max(0, (Date.now() - new Date(value).getTime()) / 1000);
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h ago`;
  if (seconds < 7 * 86_400) return `${Math.floor(seconds / 86_400)} d ago`;
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function participants(overview: OverviewMetrics) {
  const roles = new Map<string, string>();
  for (const parent of overview.recentParents) {
    roles.set(parent.owner, "Owner");
    if (!roles.has(parent.approver)) roles.set(parent.approver, "Approver");
  }
  for (const child of overview.recentChildren) {
    if (!roles.has(child.provider)) roles.set(child.provider, "Provider");
  }
  return [...roles].slice(0, 6);
}

export function ActivityRail({ docked, onClose }: { docked: boolean; onClose: () => void }) {
  const { authToken } = useWallet();
  const [overview, setOverview] = useState<OverviewMetrics | null>(null);
  const [transactions, setTransactions] = useState<HorizonTransactionSummary[]>([]);
  const [deadlines, setDeadlines] = useState<DeadlineItem[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    let active = true;
    Promise.allSettled([api.getOverview(), api.listTransactions(100), api.getDeadlines()]).then(
      ([ov, tx, dl]) => {
        if (!active) return;
        if (ov.status === "fulfilled") setOverview(ov.value);
        if (tx.status === "fulfilled") setTransactions(tx.value.items);
        if (dl.status === "fulfilled") setDeadlines(dl.value.events);
        setState(ov.status === "rejected" && tx.status === "rejected" ? "failed" : "ready");
      },
    );
    return () => {
      active = false;
    };
  }, [authToken]);

  const attention = [
    ...(overview?.disputesRequiringAttention ?? []).map((child) => ({
      key: `child-${child.id}`,
      href: "/disputes",
      icon: CircleAlert,
      title: `Child #${child.id} is ${child.status.toLowerCase()}`,
      detail: child.dispute_reason || child.rejection_reason || "Needs a decision",
    })),
    ...deadlines
      .filter((deadline) => deadline.isOverdue)
      .map((deadline) => ({
        key: deadline.id,
        href: "/founder",
        icon: Clock,
        title: `Child #${deadline.childOnchainId} is overdue`,
        detail: `Due ${timeAgo(deadline.dueAt).toLowerCase()}`,
      })),
  ].slice(0, 4);

  return (
    <>
      {!docked && (
        <div
          className="fixed inset-0 z-40 bg-black/40 min-[1360px]:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <aside
        aria-label="Activity"
        className={`app-rail fixed inset-y-0 right-0 z-40 w-[280px] overflow-y-auto border-l border-line bg-canvas px-5 py-5 min-[1360px]:z-10 min-[1360px]:block ${
          docked ? "hidden" : "block"
        }`}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close activity"
          className="icon-btn absolute right-3 top-4 min-[1360px]:hidden"
        >
          <X className="h-4 w-4" />
        </button>

        {state === "loading" ? (
          <div className="space-y-6 pt-2" aria-busy="true">
            {["70%", "85%", "60%", "80%", "65%", "75%"].map((width) => (
              <SkeletonLine key={width} width={width} />
            ))}
          </div>
        ) : state === "failed" ? (
          <p className="pr-8 text-[13px] text-ink-3">
            Live activity is unavailable right now. Refresh the page to try again.
          </p>
        ) : (
          <div className="space-y-8 text-[13px]">
            <section>
              <h2 className="mb-3 font-medium text-ink">Needs attention</h2>
              {!overview && attention.length === 0 ? (
                <p className="text-ink-3">Order status is unavailable right now.</p>
              ) : attention.length === 0 ? (
                <p className="flex items-center gap-2.5 text-ink-3">
                  <CheckCircle2 className="h-4 w-4 text-ok" />
                  Nothing is waiting on you.
                </p>
              ) : (
                <ul className="-mx-2">
                  {attention.map((item) => (
                    <li key={item.key}>
                      <Link
                        href={item.href}
                        className="flex gap-2.5 rounded-xl p-2 transition hover:bg-panel"
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-tile-a text-[#17171a]">
                          <item.icon className="h-3.5 w-3.5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-ink">{item.title}</span>
                          <span className="block truncate text-xs text-ink-3">{item.detail}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h2 className="mb-3 font-medium text-ink">Activity</h2>
              {transactions.length === 0 ? (
                <p className="text-ink-3">No transactions yet.</p>
              ) : (
                <ul className="-mx-2">
                  {transactions.slice(0, 6).map((tx) => (
                    <li key={tx.hash}>
                      <a
                        href={tx.explorerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex gap-2.5 rounded-xl p-2 transition hover:bg-panel"
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-tile-b text-[#17171a]">
                          <ArrowLeftRight className="h-3.5 w-3.5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-ink">
                            {tx.successful ? "Confirmed" : "Failed"} by{" "}
                            {shortAddress(tx.sourceAccount, 4, 4)}
                          </span>
                          <span className="block text-xs text-ink-3">{timeAgo(tx.createdAt)}</span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {overview && participants(overview).length > 0 && (
              <section>
                <h2 className="mb-3 font-medium text-ink">Participants</h2>
                <ul className="-mx-2">
                  {participants(overview).map(([address, role], index) => (
                    <li key={address}>
                      <a
                        href={`${EXPLORER_BASE}/account/${address}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={address}
                        className="flex items-center gap-2.5 rounded-xl p-2 transition hover:bg-panel"
                      >
                        <span
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-[#17171a]"
                          style={{ background: TINTS[index % TINTS.length] }}
                          aria-hidden="true"
                        >
                          {address.slice(1, 3)}
                        </span>
                        <span className="text-ink">{shortAddress(address, 4, 4)}</span>
                        <span className="ml-auto text-xs text-ink-3">{role}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </aside>
    </>
  );
}
