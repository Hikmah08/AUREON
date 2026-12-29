"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import {
  api,
  ASSET_CODES,
  formatAmountFromStroops,
  getOverviewAssetTotals,
  shortAddress,
} from "@/lib/api";
import type { AssetCode, OverviewMetrics } from "@/lib/types";

type Snapshot = { overview: OverviewMetrics | null; failed: boolean };

const read = (): Promise<Snapshot> =>
  api.getPublicStats().then(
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

  const assetTotals = overview ? getOverviewAssetTotals(overview) : null;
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
          {assetTotals &&
            visibleAssets.map((code) => {
              const entry = assetTotals[code];
              return (
                <div key={code} className="mt-8">
                  {visibleAssets.length > 1 && (
                    <p className="mb-4 flex items-center gap-2 text-xs text-ink-3">
                      <span className="chip">{code}</span>
                      {code === "XLM" ? "Native XLM SAC escrow" : "USDC escrow"}
                    </p>
                  )}
                  <dl className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
                    {[
                      ["Total funded escrow", entry.totalFundedStroops],
                      ["Paid to providers", entry.totalSettledStroops],
                      ["Refunded to owners", entry.totalRefundedStroops],
                      ["Still in escrow", entry.totalEscrowRemainingStroops],
                    ].map(([label, amount]) => (
                      <div
                        key={label}
                        className="flex flex-col-reverse border-l border-line-strong pl-5"
                      >
                        <dt className="mt-1 text-[15px] text-ink-2">{label}</dt>
                        <dd className="font-display text-[44px] leading-none tracking-[-0.04em] text-ink">
                          {formatAmountFromStroops(amount)}
                          <span className="ml-1.5 text-base tracking-normal text-ink-3">
                            {code}
                          </span>
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              );
            })}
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
