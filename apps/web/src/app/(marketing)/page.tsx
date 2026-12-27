import type { ReactNode } from "react";
import Link from "next/link";
import { Hero } from "./Hero";
import { LiveSnapshot } from "./LiveSnapshot";

const WORKFLOW = [
  {
    step: "1",
    title: "Define the obligation",
    body: "Create a parent order with a capped USDC or XLM budget, then allocate child orders that assign concrete work to specific providers.",
    detail: "Parent and child orders · budget invariants",
  },
  {
    step: "2",
    title: "Agree mutually",
    body: "Deliverables, acceptance criteria, deadlines and revision policy are versioned into a structured agreement with a canonical hash. Owner and provider must both confirm.",
    detail: "Versioned terms · mutual confirmation",
  },
  {
    step: "3",
    title: "Fund escrow",
    body: "USDC or native XLM is deposited into the Soroban contract. Activation requires verified funding and a mutually confirmed agreement.",
    detail: "USDC / XLM escrow · activation gate",
  },
  {
    step: "4",
    title: "Verify independently",
    body: "A founder submits an append-only verdict from the original criteria while the AI engine evaluates the same criteria without seeing the founder's verdict.",
    detail: "Dual independent verification",
  },
  {
    step: "5",
    title: "Settle or escalate",
    body: "Matching approvals make settlement eligible. Conflicting verdicts escalate to dispute resolution. Matching rejections preserve funds for revision or arbitration.",
    detail: "Conditional settlement · disputes",
  },
];

const MATRIX = [
  {
    founder: "APPROVED",
    ai: "APPROVED",
    outcome: "Eligible for settlement",
    tone: "bg-ok-solid",
  },
  {
    founder: "REJECTED",
    ai: "REJECTED",
    outcome: "Revision or dispute — funds stay protected",
    tone: "bg-warn-solid",
  },
  {
    founder: "APPROVED",
    ai: "REJECTED",
    outcome: "Conflict escalates to dispute resolution",
    tone: "bg-bad-solid",
  },
  {
    founder: "REJECTED",
    ai: "APPROVED",
    outcome: "Conflict escalates to dispute resolution",
    tone: "bg-bad-solid",
  },
  {
    founder: "PENDING",
    ai: "INCONCLUSIVE",
    outcome: "Human review required — never treated as approval",
    tone: "bg-warn-solid",
  },
];

const FEATURES = [
  {
    title: "On-chain escrow accounting",
    body: "Funded, allocated, settled, refunded and remaining balances are read directly from Soroban state — not from a private ledger.",
  },
  {
    title: "Cryptographic evidence trail",
    body: "Every deliverable receives a SHA-256 digest and version; the hash is anchored on-chain to prove byte identity at review time.",
  },
  {
    title: "Independent AI verification",
    body: "Criteria-level findings, confidence and model metadata are recorded. Missing providers return an honest INCONCLUSIVE result.",
  },
  {
    title: "Append-only verdict history",
    body: "Founder reviews, AI reports, revisions and deadline events are preserved so every decision can be audited after the fact.",
  },
  {
    title: "Dispute resolution",
    body: "Matching rejections do not confiscate funds. Escalated conflicts are recorded with reasons, evidence references and resolver attribution.",
  },
  {
    title: "Agent-native interoperability",
    body: "MCP tools and an A2A agent card let external agents inspect obligations and prepare unsigned transactions safely.",
  },
];

const ON_CHAIN = [
  "Role authorization for owner, approver and provider operations via Soroban require_auth.",
  "Budget caps: child allocations cannot exceed the remaining parent budget.",
  "Escrow custody and accounting conservation across funded, settled and refunded balances.",
  "No duplicate settlement; only accepted work can be settled; disputed children cannot be settled or cancelled.",
  "Append-only evidence hashes record what was submitted for each work version.",
];

const OFF_CHAIN = [
  "Mutual agreement confirmation and canonical version hashes before activation.",
  "Dual-verification eligibility checks before settlement is prepared.",
  "Independent dispute resolver allowlist and workflow-level decision records.",
  "Server-authoritative deadlines, review reminders and timeout escalation.",
  "Evidence access control, file validation and authenticated wallet sessions.",
];

function Section({
  id,
  label,
  title,
  intro,
  children,
}: {
  id?: string;
  label: string;
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="landing-section">
      <div className="landing-gutter grid gap-y-6 py-16 lg:grid-cols-[19%_1fr] lg:py-24">
        <p className="relative text-sm text-ink lg:pt-3">
          <span
            className="absolute -left-3.5 top-2.5 hidden h-px w-2 bg-ink lg:top-[22px] lg:block"
            aria-hidden="true"
          />
          {label}
        </p>
        <div className="min-w-0">
          <h2 className="max-w-3xl font-display text-[34px] leading-[1.06] tracking-[-0.04em] text-ink sm:text-[46px]">
            {title}
          </h2>
          {intro && (
            <p className="mt-5 max-w-[560px] text-base leading-normal text-ink-2">{intro}</p>
          )}
          <div className="mt-12">{children}</div>
        </div>
      </div>
    </section>
  );
}

function Point({ id, title, children }: { id?: string; title: ReactNode; children: ReactNode }) {
  return (
    <div id={id} className="scroll-mt-28 border-l border-line-strong pl-5">
      <h3 className="font-display text-[21px] leading-tight tracking-[-0.025em] text-ink">
        {title}
      </h3>
      <div className="mt-1.5 text-[15px] leading-normal text-ink-2">{children}</div>
    </div>
  );
}

export default function LandingPage() {
  return (
    <>
      <Hero />

      <section className="landing-section" aria-label="Live figures">
        <div className="landing-gutter py-14">
          <LiveSnapshot />
        </div>
      </section>

      <Section
        id="workflow"
        label="Protocol"
        title="From promise to payment, with evidence at every step"
        intro="AUREON keeps what was agreed, what was delivered, what was verified and what was paid as separate records, so each one can be checked later."
      >
        <div className="grid gap-x-10 gap-y-12 sm:grid-cols-2 xl:grid-cols-3">
          {WORKFLOW.map((item) => (
            <Point
              key={item.step}
              id={`step-${item.step}`}
              title={
                <>
                  <span className="mr-2 align-super text-[11px] tracking-normal text-ink-3">
                    {item.step}
                  </span>
                  {item.title}
                </>
              }
            >
              <p>{item.body}</p>
              <p className="mt-3 text-sm text-ink-3">{item.detail}</p>
            </Point>
          ))}
        </div>
      </Section>

      <Section
        id="assurance"
        label="Dual verification"
        title="Two independent verdicts. One deterministic decision."
        intro="The founder reviews the evidence against the original criteria. The AI engine reviews the same criteria without seeing the founder’s verdict. AUREON compares the two, so neither side decides alone."
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px] sm:text-[15px]">
            <thead className="text-sm text-ink-3">
              <tr className="border-b border-line-strong">
                <th className="py-3 pr-4 font-normal">Founder</th>
                <th className="py-3 pr-4 font-normal">AI engine</th>
                <th className="w-1/2 py-3 font-normal">Protocol decision</th>
              </tr>
            </thead>
            <tbody>
              {MATRIX.map((row) => (
                <tr key={`${row.founder}-${row.ai}`} className="border-b border-line text-ink">
                  <td className="py-4 pr-4 capitalize">{row.founder.toLowerCase()}</td>
                  <td className="py-4 pr-4 capitalize">{row.ai.toLowerCase()}</td>
                  <td className="py-4">
                    <span className="flex items-baseline gap-3">
                      <span className={`h-2 w-2 shrink-0 ${row.tone}`} aria-hidden="true" />
                      {row.outcome}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-5 max-w-[620px] text-sm text-ink-3">
          An inconclusive report never counts as approval. If no AI provider is configured, the
          engine says so instead of inventing a result.
        </p>
      </Section>

      <Section label="Infrastructure" title="Built for obligations that matter">
        <div className="grid gap-x-10 gap-y-12 sm:grid-cols-2 xl:grid-cols-3">
          {FEATURES.map((feature) => (
            <Point key={feature.title} title={feature.title}>
              {feature.body}
            </Point>
          ))}
        </div>
      </Section>

      <Section
        id="security"
        label="Security model"
        title="What is enforced on-chain — and what is not yet."
        intro="Custody of funds and core order state live in the Soroban contract. Agreement and dual-verification checks currently run in the AUREON service, not in Contract V1."
      >
        <div className="grid gap-x-10 gap-y-12 lg:grid-cols-2">
          {[
            { title: "Enforced by Contract V1 on-chain", lines: ON_CHAIN },
            { title: "Enforced by the coordination layer", lines: OFF_CHAIN },
          ].map((group) => (
            <Point key={group.title} title={group.title}>
              <ul className="mt-3">
                {group.lines.map((line) => (
                  <li key={line} className="border-t border-line py-3">
                    {line}
                  </li>
                ))}
              </ul>
            </Point>
          ))}
        </div>
        <p className="mt-12 max-w-[720px] bg-track p-5 text-[15px] leading-normal text-ink">
          Until Contract V2 is implemented and deployed, holders of authorised signing keys can
          still call Contract V1 directly, bypassing backend agreement and verification gates.
          AUREON labels these as coordination safeguards rather than cryptographic guarantees.
        </p>
      </Section>

      <Section
        id="agents"
        label="Agents"
        title="People and autonomous agents share one surface"
        intro="Agents find work through the A2A agent card and act through MCP tools. Read tools query Soroban directly; write tools only return unsigned transactions for a wallet to sign."
      >
        <ul className="max-w-[720px] overflow-x-auto font-mono text-[13px] text-ink-2">
          {[
            ["POST", "/api/mcp", "check_budget and other tools"],
            ["GET", "/.well-known/agent.json", "A2A agent card"],
            ["POST", "/api/transactions/submit", "signed XDR"],
          ].map(([method, path, note]) => (
            <li
              key={path}
              className="grid grid-cols-[52px_1fr] gap-x-3 border-t border-line py-3.5 sm:grid-cols-[52px_1fr_auto]"
            >
              <span className="text-ink-3">{method}</span>
              <span className="text-ink">{path}</span>
              <span className="col-start-2 text-ink-3 sm:col-start-auto">{note}</span>
            </li>
          ))}
        </ul>
        <p className="mt-5 text-sm text-ink-3">
          Agents never receive private keys, and AUREON cannot move funds on anyone&rsquo;s behalf.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/interoperability" className="landing-btn landing-btn-quiet">
            Inspect MCP / A2A
          </Link>
          <Link href="/agents" className="landing-btn landing-btn-quiet">
            Agent network
          </Link>
        </div>
      </Section>

      <section className="landing-section">
        <div className="landing-gutter grid py-20 lg:grid-cols-[19%_1fr] lg:py-28">
          <div className="lg:col-start-2">
            <h2 className="font-display text-[42px] leading-[1.02] tracking-[-0.045em] text-ink sm:text-[56px]">
              Enter the Command Centre
            </h2>
            <p className="mt-5 max-w-[470px] text-base leading-normal text-ink-2">
              See live escrow, propose agreements, review evidence and follow every transaction to
              confirmation.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Link href="/dashboard" className="landing-btn">
                Open Command Centre
              </Link>
              <Link href="/verification" className="landing-btn landing-btn-quiet">
                Verification dashboard
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
