"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Bot,
  Brain,
  Cpu,
  DollarSign,
  FileCheck2,
  FileSignature,
  GitBranch,
  Layers,
  Lock,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import { api, CONTRACT_ID, formatUsdcFromStroops, shortAddress } from "@/lib/api";
import type { OverviewMetrics } from "@/lib/types";

const WORKFLOW = [
  {
    step: "01",
    title: "Define the obligation",
    body: "Create a parent order with a capped USDC budget, then allocate child orders that assign concrete work to specific providers.",
    icon: Layers,
    detail: "Parent and child orders · budget invariants",
  },
  {
    step: "02",
    title: "Agree mutually",
    body: "Deliverables, acceptance criteria, deadlines and revision policy are versioned into a structured agreement with a canonical hash. Owner and provider must both confirm.",
    icon: FileSignature,
    detail: "Versioned terms · mutual confirmation",
  },
  {
    step: "03",
    title: "Fund escrow",
    body: "USDC is deposited into the Soroban contract. Activation requires verified funding and a mutually confirmed agreement.",
    icon: Lock,
    detail: "USDC escrow · activation gate",
  },
  {
    step: "04",
    title: "Verify independently",
    body: "A founder submits an append-only verdict from the original criteria while the AI engine evaluates the same criteria without seeing the founder's verdict.",
    icon: ShieldCheck,
    detail: "Dual independent verification",
  },
  {
    step: "05",
    title: "Settle or escalate",
    body: "Matching approvals make settlement eligible. Conflicting verdicts escalate to dispute resolution. Matching rejections preserve funds for revision or arbitration.",
    icon: Scale,
    detail: "Conditional settlement · disputes",
  },
];

const MATRIX = [
  {
    founder: "APPROVED",
    ai: "APPROVED",
    outcome: "Eligible for settlement",
    tone: "text-emerald-300 border-emerald-500/25 bg-emerald-500/[0.06]",
  },
  {
    founder: "REJECTED",
    ai: "REJECTED",
    outcome: "Revision or dispute — funds stay protected",
    tone: "text-amber-300 border-amber-500/25 bg-amber-500/[0.06]",
  },
  {
    founder: "APPROVED",
    ai: "REJECTED",
    outcome: "Conflict escalates to dispute resolution",
    tone: "text-rose-300 border-rose-500/25 bg-rose-500/[0.06]",
  },
  {
    founder: "REJECTED",
    ai: "APPROVED",
    outcome: "Conflict escalates to dispute resolution",
    tone: "text-rose-300 border-rose-500/25 bg-rose-500/[0.06]",
  },
  {
    founder: "PENDING",
    ai: "INCONCLUSIVE",
    outcome: "Human review required — never treated as approval",
    tone: "text-amber-300 border-amber-500/25 bg-amber-500/[0.06]",
  },
];

const FEATURES = [
  {
    title: "On-chain escrow accounting",
    body: "Funded, allocated, settled, refunded and remaining balances are read directly from Soroban state — not from a private ledger.",
    icon: DollarSign,
  },
  {
    title: "Cryptographic evidence trail",
    body: "Every deliverable receives a SHA-256 digest and version; the hash is anchored on-chain to prove byte identity at review time.",
    icon: FileCheck2,
  },
  {
    title: "Independent AI verification",
    body: "Criteria-level findings, confidence and model metadata are recorded. Missing providers return an honest INCONCLUSIVE result.",
    icon: Brain,
  },
  {
    title: "Append-only verdict history",
    body: "Founder reviews, AI reports, revisions and deadline events are preserved so every decision can be audited after the fact.",
    icon: BadgeCheck,
  },
  {
    title: "Dispute resolution",
    body: "Matching rejections do not confiscate funds. Escalated conflicts are recorded with reasons, evidence references and resolver attribution.",
    icon: Scale,
  },
  {
    title: "Agent-native interoperability",
    body: "MCP tools and an A2A agent card let external agents inspect obligations and prepare unsigned transactions safely.",
    icon: Cpu,
  },
];

export default function LandingPage() {
  const [overview, setOverview] = useState<OverviewMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const data = await api.getOverview();
      if (signal?.aborted) return;
      setOverview(data);
      setError(null);
    } catch (err) {
      if (signal?.aborted) return;
      setOverview(null);
      setError(err instanceof Error ? err.message : "Live snapshot unavailable.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const data = await api.getOverview();
        if (controller.signal.aborted) return;
        setOverview(data);
        setError(null);
      } catch (err) {
        if (controller.signal.aborted) return;
        setOverview(null);
        setError(err instanceof Error ? err.message : "Live snapshot unavailable.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, []);

  return (
    <div>
      {/* ---------------------------------------------------------------- */}
      {/* Hero                                                              */}
      {/* ---------------------------------------------------------------- */}
      <section className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[620px] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(99,102,241,0.18),transparent_70%)]"
        />
        <div className="relative mx-auto grid max-w-6xl gap-14 px-5 pb-20 pt-16 lg:grid-cols-[1.08fr_0.92fr] lg:items-center lg:pt-24">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-indigo-400/25 bg-indigo-500/[0.08] px-3 py-1.5 text-[11px] font-medium text-indigo-200">
              <Sparkles className="h-3 w-3" />
              Stellar Soroban · Contract V1 live on Testnet
            </div>

            <h1 className="mt-6 text-[42px] font-semibold leading-[1.05] tracking-[-0.035em] text-slate-50 sm:text-[54px] lg:text-[60px]">
              Programmable
              <br />
              <span className="gradient-text">assurance</span> for
              <br />
              delegated work.
            </h1>

            <p className="mt-6 max-w-xl text-[15px] leading-relaxed text-slate-400">
              AUREON turns commercial promises into verifiable digital obligations. Escrow
              funding, mutually confirmed terms, independent founder and AI verification,
              dispute resolution and conditional settlement — for humans, organisations and AI
              agents.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/dashboard" className="btn btn-primary">
                Open Command Centre
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link href="/orders" className="btn btn-secondary">
                Explore live escrow
              </Link>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-[11.5px] text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <Wallet className="h-3.5 w-3.5 text-slate-400" />
                Non-custodial · Freighter wallet signing
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-slate-400" />
                Ed25519 challenge authentication
              </span>
              <span className="inline-flex items-center gap-1.5">
                <DollarSign className="h-3.5 w-3.5 text-slate-400" />
                USDC escrow on Stellar
              </span>
            </div>
          </div>

          {/* Live protocol snapshot */}
          <div className="hairline-glow rounded-2xl">
            <div className="panel p-6">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-indigo-300">
                    Live protocol snapshot
                  </p>
                  <p className="mt-1 text-[11.5px] text-slate-500">
                    Read directly from Soroban contract state
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void load()}
                  disabled={loading}
                  aria-label="Refresh snapshot"
                  className="rounded-lg border border-slate-800 p-2 text-slate-400 transition hover:bg-slate-900 hover:text-slate-100 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                </button>
              </div>

              {loading && !overview ? (
                <div className="mt-6 space-y-3" aria-busy="true">
                  <div className="shimmer h-16 rounded-xl" />
                  <div className="grid grid-cols-2 gap-3">
                    <div className="shimmer h-20 rounded-xl" />
                    <div className="shimmer h-20 rounded-xl" />
                  </div>
                  <div className="shimmer h-12 rounded-xl" />
                </div>
              ) : error ? (
                <div className="mt-6 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-4 text-xs text-amber-100">
                  <p className="font-medium">Live snapshot unavailable</p>
                  <p className="mt-1 text-amber-200/80">
                    The AUREON API could not be reached. No figures are shown rather than
                    displaying stale or fabricated data.
                  </p>
                  <button
                    type="button"
                    onClick={() => void load()}
                    className="btn btn-secondary btn-sm mt-3"
                  >
                    Retry connection
                  </button>
                </div>
              ) : overview ? (
                <>
                  <div className="mt-6 rounded-xl border border-indigo-500/20 bg-indigo-500/[0.06] p-4">
                    <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                      Total funded escrow
                    </p>
                    <p className="mt-2 font-mono text-3xl font-semibold tracking-tight text-slate-50 tabular-nums">
                      {formatUsdcFromStroops(overview.totalFundedStroops)}{" "}
                      <span className="text-base font-medium text-slate-400">USDC</span>
                    </p>
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      {overview.parentCount} parent order{overview.parentCount === 1 ? "" : "s"}{" "}
                      · {overview.childCount} child assignment
                      {overview.childCount === 1 ? "" : "s"} · ledger #
                      {overview.latestLedger.toLocaleString()}
                    </p>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <div className="inset p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                        Settled to providers
                      </p>
                      <p className="mt-1.5 font-mono text-lg font-semibold text-emerald-300 tabular-nums">
                        {formatUsdcFromStroops(overview.totalSettledStroops)}
                      </p>
                    </div>
                    <div className="inset p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                        Refunded to owners
                      </p>
                      <p className="mt-1.5 font-mono text-lg font-semibold text-indigo-300 tabular-nums">
                        {formatUsdcFromStroops(overview.totalRefundedStroops)}
                      </p>
                    </div>
                    <div className="inset p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                        Escrow remaining
                      </p>
                      <p className="mt-1.5 font-mono text-lg font-semibold text-amber-300 tabular-nums">
                        {formatUsdcFromStroops(overview.totalEscrowRemainingStroops)}
                      </p>
                    </div>
                    <div className="inset p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                        Settled / disputed
                      </p>
                      <p className="mt-1.5 font-mono text-lg font-semibold text-slate-200 tabular-nums">
                        {overview.settledChildCount} / {overview.disputedChildCount}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-800/70 pt-4 text-[11px]">
                    <span className="font-mono text-slate-500">
                      {shortAddress(overview.contractId, 10, 8)}
                    </span>
                    <Link href="/dashboard" className="link inline-flex items-center gap-1">
                      Open dashboard <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {/* Trust strip */}
      <section className="border-y border-white/[0.06] bg-[#04060b]/50">
        <div className="mx-auto grid max-w-6xl gap-y-4 px-5 py-6 text-[11.5px] text-slate-500 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-center gap-2">
            <span className="font-mono text-emerald-400">●</span> Stellar Testnet · Soroban
            contract {shortAddress(CONTRACT_ID, 6, 4)}
          </div>
          <div className="flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 text-slate-500" /> USDC escrow with on-chain accounting
          </div>
          <div className="flex items-center gap-2">
            <FileSignature className="h-3.5 w-3.5 text-slate-500" /> Versioned agreements with
            canonical hashes
          </div>
          <div className="flex items-center gap-2">
            <Bot className="h-3.5 w-3.5 text-slate-500" /> MCP JSON-RPC + A2A agent card
          </div>
        </div>
      </section>

      {/* Workflow */}
      <section id="workflow" className="mx-auto max-w-6xl px-5 py-24">
        <div className="max-w-2xl">
          <p className="eyebrow">The protocol</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-50 sm:text-4xl">
            From promise to payment, with evidence at every step.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-slate-400">
            AUREON separates what was agreed, what was delivered, what was independently
            verified, and what was settled. Each stage leaves an auditable record.
          </p>
        </div>

        <div className="mt-14 grid gap-4 lg:grid-cols-5">
          {WORKFLOW.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.step} className="panel panel-hover flex flex-col p-5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-semibold text-indigo-300">
                    {item.step}
                  </span>
                  <Icon className="h-4 w-4 text-slate-500" />
                </div>
                <h3 className="mt-4 text-[15px] font-semibold tracking-tight text-slate-100">
                  {item.title}
                </h3>
                <p className="mt-2 flex-1 text-[12.5px] leading-relaxed text-slate-400">
                  {item.body}
                </p>
                <p className="mt-4 border-t border-slate-800/70 pt-3 font-mono text-[10.5px] text-slate-500">
                  {item.detail}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Assurance matrix */}
      <section id="assurance" className="border-y border-white/[0.06] bg-[#05080f]/60">
        <div className="mx-auto max-w-6xl px-5 py-24">
          <div className="grid gap-12 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
            <div>
              <p className="eyebrow">Dual verification</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-50 sm:text-4xl">
                Two independent verdicts. One deterministic decision.
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-slate-400">
                The founder evaluates the submitted evidence against the original acceptance
                criteria. The AI engine evaluates the same criteria without access to the
                founder&rsquo;s verdict. The decision engine compares both results — neither
                side can settle funds alone.
              </p>
              <div className="mt-8 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-indigo-400/25 bg-indigo-500/10 text-indigo-200">
                    <FileCheck2 className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-[13px] font-medium text-slate-200">
                      Evidence is hashed, not trusted blindly
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">
                      SHA-256 digests prove which bytes were submitted. They do not prove
                      real-world truth or quality — verification is a separate, explicit step.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-indigo-400/25 bg-indigo-500/10 text-indigo-200">
                    <Scale className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-[13px] font-medium text-slate-200">
                      Protections for providers
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">
                      Matching rejections do not automatically confiscate provider funds.
                      Revisions are versioned, and disputed balances remain locked until
                      resolved.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="panel overflow-hidden">
              <div className="grid grid-cols-[1fr_1fr_1.4fr] border-b border-slate-800/80 bg-white/[0.02] px-5 py-3 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                <span>Founder</span>
                <span>AI engine</span>
                <span>Protocol decision</span>
              </div>
              <div className="divide-y divide-slate-800/60">
                {MATRIX.map((row) => (
                  <div
                    key={`${row.founder}-${row.ai}`}
                    className="grid grid-cols-[1fr_1fr_1.4fr] items-center gap-2 px-5 py-4 text-[11.5px]"
                  >
                    <span className="font-mono font-semibold text-slate-200">{row.founder}</span>
                    <span className="font-mono font-semibold text-slate-200">{row.ai}</span>
                    <span
                      className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-[11px] font-medium ${row.tone}`}
                    >
                      {row.outcome}
                    </span>
                  </div>
                ))}
              </div>
              <div className="border-t border-slate-800/80 px-5 py-3 text-[11px] text-slate-500">
                INCONCLUSIVE is never converted into APPROVED. When no AI provider is
                configured, the engine records an honest inconclusive report instead of
                fabricating approval.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="mx-auto max-w-6xl px-5 py-24">
        <div className="max-w-2xl">
          <p className="eyebrow">Infrastructure</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-50 sm:text-4xl">
            Built for obligations that matter.
          </h2>
        </div>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <div key={feature.title} className="panel panel-hover p-6">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-indigo-400/20 bg-indigo-500/[0.08] text-indigo-200">
                  <Icon className="h-4 w-4" />
                </div>
                <h3 className="mt-4 text-[15px] font-semibold tracking-tight text-slate-100">
                  {feature.title}
                </h3>
                <p className="mt-2 text-[12.5px] leading-relaxed text-slate-400">
                  {feature.body}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Security model */}
      <section id="security" className="border-y border-white/[0.06] bg-[#05080f]/60">
        <div className="mx-auto max-w-6xl px-5 py-24">
          <div className="max-w-2xl">
            <p className="eyebrow">Honest enforcement boundary</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-50 sm:text-4xl">
              What is enforced on-chain — and what is not yet.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-slate-400">
              Financial custody and core order state live in the Soroban contract. Agreement
              and dual-verification gating currently live in the backend coordination layer,
              not in Contract V1.
            </p>
          </div>

          <div className="mt-12 grid gap-4 lg:grid-cols-2">
            <div className="panel p-6">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-300" />
                <h3 className="text-[15px] font-semibold text-slate-100">
                  Enforced by Contract V1 on-chain
                </h3>
              </div>
              <ul className="mt-5 space-y-3 text-[12.5px] leading-relaxed text-slate-400">
                {[
                  "Role authorization for owner, approver and provider operations via Soroban require_auth.",
                  "Budget caps: child allocations cannot exceed the remaining parent budget.",
                  "Escrow custody and accounting conservation across funded, settled and refunded balances.",
                  "No duplicate settlement; only accepted work can be settled; disputed children cannot be settled or cancelled.",
                  "Append-only evidence hashes record what was submitted for each work version.",
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2.5">
                    <BadgeCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="panel p-6">
              <div className="flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-amber-300" />
                <h3 className="text-[15px] font-semibold text-slate-100">
                  Enforced by the coordination layer
                </h3>
              </div>
              <ul className="mt-5 space-y-3 text-[12.5px] leading-relaxed text-slate-400">
                {[
                  "Mutual agreement confirmation and canonical version hashes before activation.",
                  "Dual-verification eligibility checks before settlement is prepared.",
                  "Independent dispute resolver allowlist and workflow-level decision records.",
                  "Server-authoritative deadlines, review reminders and timeout escalation.",
                  "Evidence access control, file validation and authenticated wallet sessions.",
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2.5">
                    <BadgeCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3.5 text-[11.5px] leading-relaxed text-amber-100">
                Until Contract V2 is implemented and deployed, holders of authorised signing
                keys can still call Contract V1 directly, bypassing backend agreement and
                verification gates. AUREON labels these as coordination safeguards rather than
                cryptographic guarantees.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Agents */}
      <section id="agents" className="mx-auto max-w-6xl px-5 py-24">
        <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
          <div>
            <p className="eyebrow">Agent interoperability</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-50 sm:text-4xl">
              Humans and autonomous agents share one coordination surface.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-slate-400">
              External agents discover obligations through the A2A agent card and interact
              through MCP JSON-RPC tools. Read-only tools query Soroban directly; write tools
              only ever return unsigned XDR for a human or agent wallet to sign.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/interoperability" className="btn btn-secondary">
                Inspect MCP / A2A
              </Link>
              <Link href="/agents" className="btn btn-ghost">
                Agent network <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          <div className="panel p-6">
            <div className="space-y-3 font-mono text-[11.5px]">
              <div className="inset px-4 py-3 text-slate-300">
                <span className="text-indigo-300">POST</span> /api/mcp{" "}
                <span className="text-slate-600">
                  {"{ method: 'tools/call', name: 'check_budget' }"}
                </span>
              </div>
              <div className="inset px-4 py-3 text-slate-300">
                <span className="text-emerald-300">GET</span> /.well-known/agent.json{" "}
                <span className="text-slate-600">→ A2A agent card</span>
              </div>
              <div className="inset px-4 py-3 text-slate-300">
                <span className="text-amber-300">SIGN</span> signed XDR →{" "}
                <span className="text-slate-600">POST /api/transactions/submit</span>
              </div>
            </div>
            <p className="mt-4 text-[11px] leading-relaxed text-slate-500">
              Agents never receive private keys. AUREON cannot autonomously move funds on a
              user&rsquo;s behalf.
            </p>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="mx-auto max-w-6xl px-5 pb-24">
        <div className="hairline-glow rounded-2xl">
          <div className="panel flex flex-col items-start justify-between gap-6 p-10 md:flex-row md:items-center">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">
                Enter the Command Centre.
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-400">
                Inspect live escrow accounting, propose versioned agreements, review evidence and
                follow every transaction to ledger confirmation.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3">
              <Link href="/dashboard" className="btn btn-primary">
                Open Command Centre
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link href="/verification" className="btn btn-secondary">
                Verification dashboard
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
