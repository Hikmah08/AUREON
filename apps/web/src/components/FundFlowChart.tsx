"use client";

import type { AssetCode } from "@/lib/types";

const RADIUS = 48;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const formatAmount = (value: bigint) =>
  (Number(value) / 10_000_000).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

/** Donut showing where funded escrow went: paid out, refunded or still held. */
export function FundFlowChart({
  funded,
  settled,
  refunded,
  remaining,
  assetCode = "USDC",
}: {
  funded: bigint;
  settled: bigint;
  refunded: bigint;
  remaining: bigint;
  assetCode?: AssetCode;
}) {
  const share = (value: bigint) =>
    funded > BigInt(0) ? Number((value * BigInt(10000)) / funded) / 100 : 0;

  const items = [
    { label: "Paid to providers", value: settled, color: "var(--chart-ink)" },
    { label: "Refunded", value: refunded, color: "var(--chart-blue)" },
    { label: "Still in escrow", value: remaining, color: "var(--chart-mint)" },
  ].map((item) => ({ ...item, percent: share(item.value) }));

  const segments = items
    .map((item, index) => ({
      ...item,
      start: items.slice(0, index).reduce((sum, previous) => sum + previous.percent, 0),
    }))
    .filter((item) => item.percent > 0);
  const gap = segments.length > 1 ? 2.5 : 0;

  return (
    <div className="@container w-full">
      <div className="flex flex-col items-center gap-6 @xs:flex-row @md:gap-10">
        <svg viewBox="0 0 140 140" className="h-36 w-36 shrink-0 -rotate-90" aria-hidden="true">
          {segments.length === 0 && (
            <circle cx="70" cy="70" r={RADIUS} fill="none" stroke="var(--track)" strokeWidth="32" />
          )}
          {segments.map((item) => (
            <circle
              key={item.label}
              cx="70"
              cy="70"
              r={RADIUS}
              fill="none"
              stroke={item.color}
              strokeWidth="32"
              strokeDasharray={`${Math.max(1, (item.percent / 100) * CIRCUMFERENCE - gap)} ${CIRCUMFERENCE}`}
              strokeDashoffset={-(item.start / 100) * CIRCUMFERENCE}
            />
          ))}
        </svg>

        <dl className="w-full space-y-3 text-[13px]">
          {items.map((item) => (
            <div key={item.label} className="flex items-baseline justify-between gap-4">
              <dt className="flex items-baseline gap-2 text-ink">
                <span
                  className="h-1.5 w-1.5 shrink-0 -translate-y-0.5 rounded-full"
                  style={{ background: item.color }}
                />
                {item.label}
              </dt>
              <dd className="flex gap-3 whitespace-nowrap tabular-nums">
                <span className="hidden text-ink-3 @md:inline">
                  {formatAmount(item.value)} {assetCode}
                </span>
                <span className="w-12 text-right text-ink">{item.percent.toFixed(1)}%</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
