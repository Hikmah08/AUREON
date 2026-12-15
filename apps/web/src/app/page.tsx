"use client";

import { useEffect, useState } from "react";

const API = "http://localhost:4000/api";

type RecordData = {
  success?: boolean;
  data?: Record<string, any>;
  error?: string;
};

function usdc(value: unknown) {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount)
    ? `${(amount / 10_000_000).toFixed(2)} USDC`
    : "—";
}

function shortAddress(value?: string) {
  if (!value) return "Not available";
  return `${value.slice(0, 7)}...${value.slice(-5)}`;
}

function Status({ value }: { value?: string }) {
  const status = value || "UNKNOWN";
  const good = ["CLOSED", "SETTLED", "ACCEPTED"].includes(
    status.toUpperCase(),
  );

  return (
    <span
      className={`rounded-full border px-3 py-1 text-xs font-semibold ${
        good
          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
          : "border-amber-500/30 bg-amber-500/10 text-amber-400"
      }`}
    >
      {status}
    </span>
  );
}

export default function Home() {
  const [parent, setParent] = useState<RecordData | null>(null);
  const [children, setChildren] = useState<RecordData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadDashboard() {
    setLoading(true);
    setError("");

    try {
      const [parentResponse, dataResponse, researchResponse] =
        await Promise.all([
          fetch(`${API}/parents/2`),
          fetch(`${API}/children/3`),
          fetch(`${API}/children/4`),
        ]);

      const responses = [
        parentResponse,
        dataResponse,
        researchResponse,
      ];

      if (responses.some((response) => !response.ok)) {
        throw new Error("Unable to retrieve one or more Stellar records.");
      }

      const [parentData, dataChild, researchChild] =
        await Promise.all(responses.map((response) => response.json()));

      setParent(parentData);
      setChildren([dataChild, researchChild]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Dashboard connection failed.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  const parentData = parent?.data || {};
  const childData = children.map((child) => child.data || {});

  const settled = Number(parentData.settled_amount || 0);
  const refunded = Number(parentData.refunded_amount || 0);
  const funded = Number(parentData.funded_amount || 0);

  return (
    <main className="min-h-screen bg-[#080b12] text-white">
      <aside className="fixed left-0 top-0 hidden h-screen w-64 border-r border-white/10 bg-[#0b0f18] p-7 lg:block">
        <div className="mb-14">
          <div className="text-2xl font-bold tracking-[0.25em]">
            AUREON<span className="text-cyan-400">.</span>
          </div>
          <p className="mt-2 text-xs tracking-widest text-gray-500">
            AGENT TRANSACTION INFRASTRUCTURE
          </p>
        </div>

        <p className="mb-4 text-xs uppercase tracking-widest text-gray-600">
          Workspace
        </p>

        <div className="rounded-xl border border-cyan-400/20 bg-cyan-400/10 px-4 py-3 text-sm text-cyan-300">
          ◈ Overview
        </div>

        <div className="mt-4 space-y-5 px-4 text-sm text-gray-500">
          <p>▤ Work Orders</p>
          <p>◇ Agent Network</p>
          <p>⇄ Transactions</p>
          <p>◷ Disputes</p>
        </div>

        <div className="absolute bottom-8 left-7 right-7 border-t border-white/10 pt-5">
          <div className="text-xs text-gray-500">NETWORK</div>
          <div className="mt-2 flex items-center gap-2 text-sm">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            Stellar Testnet
          </div>
        </div>
      </aside>

      <section className="lg:ml-64">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-6 py-6 md:px-10">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-gray-500">
              Autonomous commerce
            </p>
            <h1 className="mt-2 text-2xl font-semibold">
              Command Centre
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-400">
              ● TESTNET
            </span>
            <button
              onClick={loadDashboard}
              className="rounded-lg border border-white/15 px-4 py-2 text-sm hover:bg-white/5"
            >
              ↻ Refresh
            </button>
          </div>
        </header>

        <div className="space-y-8 p-6 md:p-10">
          <div>
            <h2 className="text-xl font-medium">
              Transaction assurance overview
            </h2>
            <p className="mt-2 text-sm text-gray-500">
              Monitor delegated work, evidence, approvals and settlement.
            </p>
          </div>

          {loading && (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-6 text-sm text-gray-400">
              Connecting to AUREON on Stellar...
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-5 text-sm text-red-300">
              {error}
              <p className="mt-2 text-xs text-red-200/70">
                Check that the API server is running and the contract endpoints
                are responding.
              </p>
            </div>
          )}

          {!loading && !error && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  ["Total funded", usdc(funded)],
                  ["Successfully settled", usdc(settled)],
                  ["Funds refunded", usdc(refunded)],
                  ["Active child orders", parentData.open_child_count ?? "—"],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="rounded-2xl border border-white/10 bg-[#101622] p-6"
                  >
                    <p className="text-sm text-gray-500">{label}</p>
                    <p className="mt-4 text-2xl font-semibold">{value}</p>
                  </div>
                ))}
              </div>

              <div className="grid gap-5 xl:grid-cols-3">
                <div className="rounded-2xl border border-white/10 bg-[#101622] p-6 xl:col-span-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-semibold">Parent work order</h3>
                      <p className="mt-1 text-xs text-gray-500">
                        Order #{parentData.id ?? 2}
                      </p>
                    </div>
                    <Status value={parentData.status} />
                  </div>

                  <div className="mt-8 grid gap-6 sm:grid-cols-2">
                    <div>
                      <p className="text-xs text-gray-500">Owner</p>
                      <p className="mt-2 text-sm">
                        {shortAddress(parentData.owner)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500">Approver</p>
                      <p className="mt-2 text-sm">
                        {shortAddress(parentData.approver)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500">Total budget</p>
                      <p className="mt-2 text-lg font-semibold">
                        {usdc(parentData.total_budget)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500">Allocated budget</p>
                      <p className="mt-2 text-lg font-semibold">
                        {usdc(parentData.allocated_budget)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-cyan-400/20 bg-gradient-to-br from-cyan-500/10 to-[#101622] p-6">
                  <p className="text-xs uppercase tracking-widest text-cyan-300">
                    Assurance layer
                  </p>
                  <h3 className="mt-4 text-xl font-semibold">
                    Funds accounted for
                  </h3>
                  <p className="mt-3 text-sm leading-6 text-gray-400">
                    Track how the parent budget moves through agent execution,
                    approval, settlement and refund.
                  </p>
                  <div className="mt-6 h-2 overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-cyan-400"
                      style={{
                        width: funded
                          ? `${Math.min(100, ((settled + refunded) / funded) * 100)}%`
                          : "0%",
                      }}
                    />
                  </div>
                  <p className="mt-3 text-xs text-gray-500">
                    {funded
                      ? `${((settled + refunded) / funded * 100).toFixed(0)}% accounted for`
                      : "Waiting for funding data"}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#101622] p-6">
                <div className="mb-6 flex items-center justify-between">
                  <div>
                    <h3 className="font-semibold">Delegated work orders</h3>
                    <p className="mt-1 text-xs text-gray-500">
                      Child agents operating under Parent #2
                    </p>
                  </div>
                  <span className="text-xs text-gray-500">
                    {childData.length} records
                  </span>
                </div>

                <div className="space-y-4">
                  {childData.map((child, index) => (
                    <div
                      key={index}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 p-5"
                    >
                      <div>
                        <p className="font-medium">
                          {index === 0 ? "Data Collection Agent" : "Research Agent"}
                        </p>
                        <p className="mt-2 text-xs text-gray-500">
                          Child #{index === 0 ? 3 : 4} ·{" "}
                          {shortAddress(child.provider)}
                        </p>
                      </div>

                      <div className="flex items-center gap-5">
                        <span className="text-sm font-medium">
                          {usdc(child.budget)}
                        </span>
                        <Status value={child.status} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <p className="text-xs leading-6 text-gray-600">
                Blockchain records confirm transaction execution and recorded
                approvals. They do not independently establish the truth or
                quality of off-chain deliverables.
              </p>
            </>
          )}
        </div>
      </section>
    </main>
  );
}