"use client";

export function FundFlowChart({
  funded,
  settled,
  refunded,
  remaining,
}: {
  funded: bigint;
  settled: bigint;
  refunded: bigint;
  remaining: bigint;
}) {
  const total = funded > BigInt(0) ? funded : BigInt(1);
  const pct = (v: bigint) => Number((v * BigInt(10000)) / total) / 100;

  const settledPct = funded > BigInt(0) ? pct(settled) : 0;
  const refundedPct = funded > BigInt(0) ? pct(refunded) : 0;
  const remainingPct = funded > BigInt(0) ? pct(remaining) : 0;
  const accountedPct = Math.min(100, settledPct + refundedPct);

  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  const settledLen = (settledPct / 100) * circumference;
  const refundedLen = (refundedPct / 100) * circumference;
  const remainingLen = (remainingPct / 100) * circumference;

  const formatUsdc = (v: bigint) =>
    (Number(v) / 10_000_000).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  return (
    <div className="flex flex-col items-center gap-8 sm:flex-row">
      <div className="relative h-40 w-40 shrink-0">
        <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90" aria-hidden="true">
          <defs>
            <linearGradient id="settledGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#34d399" />
              <stop offset="100%" stopColor="#10b981" />
            </linearGradient>
            <linearGradient id="refundedGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#818cf8" />
              <stop offset="100%" stopColor="#6366f1" />
            </linearGradient>
            <linearGradient id="remainingGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fbbf24" />
              <stop offset="100%" stopColor="#f59e0b" />
            </linearGradient>
          </defs>
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            stroke="rgba(148,163,184,0.12)"
            strokeWidth="10"
          />
          {settledLen > 0 && (
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke="url(#settledGrad)"
              strokeWidth="10"
              strokeDasharray={`${settledLen} ${circumference}`}
              strokeDashoffset={0}
              strokeLinecap="round"
            />
          )}
          {refundedLen > 0 && (
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke="url(#refundedGrad)"
              strokeWidth="10"
              strokeDasharray={`${refundedLen} ${circumference}`}
              strokeDashoffset={-settledLen}
              strokeLinecap="round"
            />
          )}
          {remainingLen > 0 && (
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke="url(#remainingGrad)"
              strokeWidth="10"
              strokeDasharray={`${remainingLen} ${circumference}`}
              strokeDashoffset={-(settledLen + refundedLen)}
              strokeLinecap="round"
            />
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-mono text-[22px] font-semibold text-slate-50 tabular-nums">
            {funded > BigInt(0) ? `${accountedPct.toFixed(0)}%` : "0%"}
          </span>
          <span className="text-[9.5px] font-medium uppercase tracking-[0.14em] text-slate-500">
            Accounted
          </span>
        </div>
      </div>

      <div className="w-full space-y-4">
        {[
          {
            label: "Settled to providers",
            value: `${formatUsdc(settled)} USDC`,
            pct: `${settledPct.toFixed(1)}%`,
            color: "bg-emerald-400",
          },
          {
            label: "Refunded to owner",
            value: `${formatUsdc(refunded)} USDC`,
            pct: `${refundedPct.toFixed(1)}%`,
            color: "bg-indigo-400",
          },
          {
            label: "Escrow remaining",
            value: `${formatUsdc(remaining)} USDC`,
            pct: `${remainingPct.toFixed(1)}%`,
            color: "bg-amber-400",
          },
        ].map((item) => (
          <div key={item.label} className="space-y-1.5">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="flex items-center gap-2 text-slate-400">
                <span className={`h-2 w-2 rounded-full ${item.color}`} />
                {item.label}
              </span>
              <span className="font-mono text-slate-200 tabular-nums">{item.value}</span>
            </div>
            <div className="h-1 overflow-hidden rounded-full bg-slate-800/80">
              <div
                className={`h-full rounded-full ${item.color}`}
                style={{ width: item.pct }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
