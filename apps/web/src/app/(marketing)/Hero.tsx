"use client";

import { useState } from "react";
import Link from "next/link";
import { HalftoneSphere } from "@/components/Halftone";

/* The sphere fills as an order moves from agreement to payment. */
const STAGES = [
  { label: "Agree", href: "#step-2", phase: 138 },
  { label: "Fund", href: "#step-3", phase: 116 },
  { label: "Verify", href: "#step-4", phase: 78 },
  { label: "Settle", href: "#step-5", phase: 24 },
];
const RESTING_STAGE = 1;

const POINTS = [
  {
    title: "Escrow You Can Check",
    body: "Funded, paid and refunded amounts are read straight from the contract.",
    phase: 62,
    seed: 3,
  },
  {
    title: "Two Independent Reviews",
    body: "The founder and the AI engine judge the same criteria separately.",
    phase: 40,
    seed: 11,
  },
  {
    title: "Disputes Hold the Funds",
    body: "Contested work stays locked in escrow until it is resolved.",
    phase: 14,
    seed: 24,
  },
];

export function Hero() {
  const [stage, setStage] = useState(RESTING_STAGE);

  return (
    <section
      id="home"
      className="relative flex flex-col overflow-hidden lg:min-h-[min(calc(100svh-60px),980px)]"
    >
      <HalftoneSphere
        animated
        clearLeft
        phase={STAGES[stage].phase}
        spacing={6}
        className="pointer-events-none absolute left-[69%] top-[3%] hidden w-[min(42%,61svh)] -translate-x-1/2 lg:block"
      />

      <div className="landing-gutter relative grid flex-1 items-start gap-y-10 pt-16 lg:grid-cols-[19%_1fr] lg:pt-[clamp(56px,13svh,150px)]">
        <ul
          className="hidden space-y-1 pt-9 text-sm lg:block"
          onMouseLeave={() => setStage(RESTING_STAGE)}
        >
          {STAGES.map((item, index) => (
            <li key={item.label}>
              <a
                href={item.href}
                onMouseEnter={() => setStage(index)}
                onFocus={() => setStage(index)}
                onBlur={() => setStage(RESTING_STAGE)}
                className={`relative inline-block py-0.5 transition-colors ${
                  stage === index ? "text-ink" : "text-ink-3"
                }`}
              >
                {stage === index && (
                  <span className="absolute -left-3.5 top-1/2 h-px w-2 bg-ink" aria-hidden="true" />
                )}
                {item.label}
              </a>
            </li>
          ))}
        </ul>

        <div>
          <h1 className="font-display text-[42px] leading-[1.02] tracking-[-0.045em] text-ink sm:text-[56px] lg:text-[clamp(44px,3.95vw,66px)]">
            Programmable assurance <br className="hidden sm:block" />
            for delegated work
          </h1>
          <p className="mt-6 max-w-[470px] text-base leading-normal text-ink-2">
            Agree the terms, lock the budget in escrow, and pay when the work is approved. Built for
            teams, contractors and AI agents on Stellar.
          </p>
          <Link href="/dashboard" className="landing-btn mt-9">
            Open Command Centre
          </Link>
        </div>
      </div>

      <div className="flex justify-end overflow-hidden lg:hidden">
        <HalftoneSphere
          animated
          phase={STAGES[RESTING_STAGE].phase}
          spacing={6}
          className="-mr-2 mt-4 w-[400px] max-w-none shrink-0"
        />
      </div>

      <ul className="relative grid gap-10 px-[10%] pb-14 pt-10 sm:grid-cols-3 lg:gap-[8%] lg:pb-12 lg:pl-[11%] lg:pr-[8%]">
        {POINTS.map((point) => (
          <li key={point.title}>
            <HalftoneSphere
              phase={point.phase}
              seed={point.seed}
              spacing={2.4}
              className="ml-5 w-[52px]"
            />
            <div className="mt-3 border-l border-line-strong pl-5">
              <h2 className="font-display text-[21px] leading-tight tracking-[-0.025em] text-ink">
                {point.title}
              </h2>
              <p className="mt-1.5 max-w-[250px] text-[15px] leading-normal text-ink-2">
                {point.body}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
