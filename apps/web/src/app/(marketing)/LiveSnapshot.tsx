"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { api, formatUsdcFromStroops, shortAddress } from "@/lib/api";
import type { OverviewMetrics } from "@/lib/types";

type Snapshot = { overview: OverviewMetrics | null; failed: boolean };

const read = (): Promise<Snapshot> =>
  api.getOverview().then(
    (overview) => ({ overview, failed: false }),
    () => ({ overview: null, failed: true }),
  );

export function LiveSnapshot() {
  const [{ overview, failed }, setSnapshot] = useState<Snapshot>({ overview: null, failed: false });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void read().then((snapshot) => {
      if (!active) return;
      setSnapshot(snapshot);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const reload = useCallback(async () => {
    setLoading(true);
    setSnapshot(await read());
    setLoading(false);
  }, []);

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-[21px] tracking-[-0.025em] text-ink">
            Live protocol snapshot
          </h2>
          <p className="mt-1 text-sm text-ink-3">Stellar Soroban · Contract V1 live on Testnet</p>
        </div>
        <button
          type="button"
          onClick={() => void reload()}
          disabled={loading}
          aria-label="Refresh snapshot"
          className="icon-btn disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} strokeWidth={1.5} />
        </button>
      </div>

      {failed ? (
        <div className="mt-8 border-l border-line-strong pl-5 text-[15px]">
          <p className="text-ink">Live snapshot unavailable</p>
          <p className="mt-1 max-w-md text-ink-2">
            The AUREON API could not be reached, so no figures are shown.
          </p>
          <button
            type="button"
            onClick={() => void reload()}
            disabled={loading}
            className="landing-btn landing-btn-quiet mt-5"
          >
            Retry connection
          </button>
        </div>
      ) : !overview ? (
        <div className="mt-8 grid gap-8 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
          {[0, 1, 2, 3].map((key) => (
            <div key={key} className="shimmer h-[84px]" />
          ))}
        </div>
      ) : (
        <>
          <dl className="mt-8 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Total funded escrow", overview.totalFundedStroops],
              ["Paid to providers", overview.totalSettledStroops],
              ["Refunded to owners", overview.totalRefundedStroops],
              ["Still in escrow", overview.totalEscrowRemainingStroops],
            ].map(([label, amount]) => (
              <div key={label} className="flex flex-col-reverse border-l border-line-strong pl-5">
                <dt className="mt-1 text-[15px] text-ink-2">{label}</dt>
                <dd className="font-display text-[44px] leading-none tracking-[-0.04em] text-ink">
                  {formatUsdcFromStroops(amount)}
                  <span className="ml-1.5 text-base tracking-normal text-ink-3">USDC</span>
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-3">
            <span>
              {overview.parentCount} parent orders, {overview.childCount} child orders
            </span>
            <span>Ledger #{overview.latestLedger.toLocaleString("en-US")}</span>
            <span title={overview.contractId}>
              Contract {shortAddress(overview.contractId, 6, 6)}
            </span>
            <Link href="/orders" className="text-ink underline underline-offset-4">
              See the orders
            </Link>
          </p>
        </>
      )}
    </div>
  );
}
