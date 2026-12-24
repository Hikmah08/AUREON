"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";

/* -------------------------------------------------------------------------- */
/* Line chart                                                                  */
/* -------------------------------------------------------------------------- */

const HEIGHT = 240;
const LEFT = 40;
const BOTTOM = 28;
const TOP = 12;

/** Smooth path that never dips below or overshoots the real values. */
function smoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return "";
  let path = `M${points[0].x},${points[0].y}`;
  for (let i = 1; i < points.length; i += 1) {
    const previous = points[i - 1];
    const current = points[i];
    const middle = (previous.x + current.x) / 2;
    path += ` C${middle},${previous.y} ${middle},${current.y} ${current.x},${current.y}`;
  }
  return path;
}

/** Rounds the axis up so its three steps are readable numbers. */
function axisMax(value: number): number {
  const step = Math.max(value, 3) / 3;
  const magnitude = 10 ** Math.floor(Math.log10(step));
  const nice = [1, 2, 3, 5, 10].find((factor) => factor * magnitude >= step) ?? 10;
  return nice * magnitude * 3;
}

export function LineChart({
  labels,
  current,
  previous,
  label,
  currentName,
  previousName,
}: {
  labels: string[];
  current: number[];
  previous: number[];
  label: string;
  currentName: string;
  previousName: string;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const [width, setWidth] = useState(720);

  // Draw at the real width so axis text stays readable on small screens.
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(entry.contentRect.width);
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  const max = axisMax(Math.max(...current, ...previous, 0));
  const x = (index: number) =>
    LEFT + 12 + (index * (width - LEFT - 36)) / Math.max(1, labels.length - 1);
  const y = (value: number) => TOP + (1 - value / max) * (HEIGHT - TOP - BOTTOM);
  const line = smoothPath(current.map((value, i) => ({ x: x(i), y: y(value) })));
  const compare = smoothPath(previous.map((value, i) => ({ x: x(i), y: y(value) })));
  const labelEvery = Math.ceil(labels.length / Math.max(2, Math.floor((width - LEFT) / 80)));
  const total = current.reduce((sum, value) => sum + value, 0);

  const onMove = (event: PointerEvent<SVGSVGElement>) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const position = ((event.clientX - box.left) / box.width) * width;
    const step = (width - LEFT - 36) / Math.max(1, labels.length - 1);
    const index = Math.round((position - LEFT - 12) / step);
    setActive(Math.max(0, Math.min(labels.length - 1, index)));
  };

  return (
    <div className="relative">
      <svg
        ref={ref}
        viewBox={`0 0 ${width} ${HEIGHT}`}
        className="block w-full"
        height={HEIGHT}
        role="img"
        aria-label={`${label}: ${total.toLocaleString()} in ${currentName.toLowerCase()}`}
        onPointerMove={onMove}
        onPointerLeave={() => setActive(null)}
      >
        <defs>
          <linearGradient id="line-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-ink)" stopOpacity="0.1" />
            <stop offset="100%" stopColor="var(--chart-ink)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3].map((step) => {
          const value = (max / 3) * step;
          return (
            <text key={step} x={0} y={y(value) + 4} fontSize="12" fill="var(--ink-3)">
              {value.toLocaleString("en-US", { notation: "compact" })}
            </text>
          );
        })}
        {labels.map((text, i) =>
          i % labelEvery === 0 ? (
            <text
              key={text}
              x={x(i)}
              y={HEIGHT - 4}
              fontSize="12"
              textAnchor="middle"
              fill="var(--ink-3)"
            >
              {text}
            </text>
          ) : null,
        )}
        <path
          d={`${line} L${x(labels.length - 1)},${y(0)} L${x(0)},${y(0)} Z`}
          fill="url(#line-fill)"
        />
        <path
          d={compare}
          fill="none"
          stroke="var(--chart-sky)"
          strokeWidth="1.5"
          strokeDasharray="3 4"
        />
        <path d={line} fill="none" stroke="var(--chart-ink)" strokeWidth="1.75" />
        {active !== null && (
          <>
            <line
              x1={x(active)}
              x2={x(active)}
              y1={TOP}
              y2={y(0)}
              stroke="var(--line-strong)"
              strokeWidth="1"
            />
            <circle
              cx={x(active)}
              cy={y(current[active])}
              r="4.5"
              fill="var(--chart-ink)"
              stroke="var(--panel)"
              strokeWidth="2"
            />
          </>
        )}
      </svg>
      {active !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 w-max rounded-xl bg-solid px-3 py-2 text-xs text-on-solid"
          style={{
            left: `${(x(active) / width) * 100}%`,
            transform: `translateX(${active > labels.length / 2 ? "calc(-100% - 12px)" : "12px"})`,
          }}
        >
          <p className="opacity-70">{labels[active]}</p>
          <p className="mt-1 tabular-nums">
            {currentName}: {current[active].toLocaleString()}
          </p>
          <p className="tabular-nums">
            {previousName}: {previous[active].toLocaleString()}
          </p>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Bar chart                                                                   */
/* -------------------------------------------------------------------------- */

export function BarChart({
  bars,
}: {
  bars: Array<{ label: string; value: number; display: string; color: string }>;
}) {
  const max = axisMax(Math.max(...bars.map((bar) => bar.value), 0));
  return (
    <div className="flex gap-4">
      <div
        className="flex h-40 flex-col justify-between text-right text-xs leading-none text-ink-3"
        aria-hidden="true"
      >
        {[3, 2, 1, 0].map((step) => (
          <span key={step}>{((max / 3) * step).toLocaleString()}</span>
        ))}
      </div>
      <ul className="flex flex-1 justify-around gap-2">
        {bars.map((bar) => (
          <li key={bar.label} className="flex min-w-0 flex-1 flex-col items-center gap-3">
            <div className="flex h-40 w-full flex-col items-center justify-end gap-1.5">
              <span className="text-xs tabular-nums text-ink-2">{bar.display}</span>
              <span
                className="w-7 shrink rounded-lg"
                style={{
                  height: `${(bar.value / max) * 100}%`,
                  minHeight: 4,
                  background: bar.color,
                }}
              />
            </div>
            <span className="truncate text-xs text-ink-3">{bar.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Split bars: dark = done, grey = still open                                  */
/* -------------------------------------------------------------------------- */

export function SplitBar({ done, open, max }: { done: number; open: number; max: number }) {
  const width = (value: number) => `${max > 0 ? (value / max) * 100 : 0}%`;
  return (
    <div className="flex h-1.5 w-full gap-1" aria-hidden="true">
      {done > 0 && (
        <span className="rounded-full bg-[var(--chart-ink)]" style={{ width: width(done) }} />
      )}
      {open > 0 && (
        <span className="rounded-full bg-[var(--chart-sky)]" style={{ width: width(open) }} />
      )}
    </div>
  );
}
