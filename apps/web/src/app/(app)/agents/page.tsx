"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Bot,
  Database,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import {
  api,
  ASSET_CODES,
  formatAssetFromStroops,
  isValidStellarAddress,
  resolveOrderAsset,
} from "@/lib/api";
import type {
  ChildOrder,
  OnchainParticipant,
  ParentOrder,
  RegisteredAgent,
} from "@/lib/types";
import { useWallet } from "@/components/WalletProvider";
import {
  AddressChip,
  Button,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  Modal,
  Notice,
  PageHeader,
  StatusBadge,
} from "@/components/ui";

const ROLES = ["provider", "orchestrator", "approver", "validator", "external"] as const;
type AgentRole = (typeof ROLES)[number];

export default function AgentsPage() {
  const { address, authToken, ensureAuth } = useWallet();
  const [registered, setRegistered] = useState<RegisteredAgent[]>([]);
  const [participants, setParticipants] = useState<OnchainParticipant[]>([]);
  const [dbAvailable, setDbAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<"participants" | "registry" | "activity">("participants");

  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [walletAddr, setWalletAddr] = useState("");
  const [role, setRole] = useState<AgentRole>("provider");
  const [description, setDescription] = useState("");
  const [endpointUrl, setEndpointUrl] = useState("");
  const [capabilities, setCapabilities] = useState("data-collection, research");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyAgentId, setBusyAgentId] = useState<string | null>(null);

  const [activityQuery, setActivityQuery] = useState("");
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [activity, setActivity] = useState<{
    address: string;
    ownedParents: ParentOrder[];
    approvedParents: ParentOrder[];
    assignedChildren: ChildOrder[];
  } | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await api.listAgents();
      setRegistered(Array.isArray(res.registeredAgents) ? res.registeredAgents : []);
      setParticipants(Array.isArray(res.onchainParticipants) ? res.onchainParticipants : []);
      setDbAvailable(Boolean(res.databaseAvailable));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load agents.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .listAgents()
      .then((res) => {
        if (!active) return;
        setRegistered(Array.isArray(res.registeredAgents) ? res.registeredAgents : []);
        setParticipants(Array.isArray(res.onchainParticipants) ? res.onchainParticipants : []);
        setDbAvailable(Boolean(res.databaseAvailable));
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load agents.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authToken]);

  const roleCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of participants) {
      for (const r of p.roles) counts[r] = (counts[r] ?? 0) + 1;
    }
    return counts;
  }, [participants]);

  function openRegister() {
    setFormError(null);
    setName("");
    setWalletAddr(address ?? "");
    setRole("provider");
    setDescription("");
    setEndpointUrl("");
    setCapabilities("data-collection, research");
    setModalOpen(true);
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (name.trim().length < 2) {
      setFormError("Agent name must be at least 2 characters.");
      return;
    }
    if (!isValidStellarAddress(walletAddr)) {
      setFormError("Enter a valid Stellar address (G…).");
      return;
    }
    if (endpointUrl.trim() && !/^https?:\/\/.+/i.test(endpointUrl.trim())) {
      setFormError("Endpoint URL must start with http:// or https://.");
      return;
    }
    setSaving(true);
    try {
      const token = await ensureAuth();
      if (!token) {
        setFormError("Wallet connection and signature authentication are required.");
        return;
      }
      await api.registerAgent({
        name: name.trim(),
        walletAddress: walletAddr.trim(),
        role,
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(endpointUrl.trim() ? { endpointUrl: endpointUrl.trim() } : {}),
        capabilities: capabilities
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s.length >= 2),
      });
      setModalOpen(false);
      setNotice(`Agent “${name.trim()}” registered.`);
      void reload();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to register agent.");
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(agent: RegisteredAgent, status: "active" | "paused" | "retired") {
    setError(null);
    setNotice(null);
    setBusyAgentId(agent.id);
    try {
      const token = await ensureAuth();
      if (!token) throw new Error("Wallet signature authentication is required.");
      await api.updateAgent(agent.id, { status });
      setNotice(`Agent “${agent.name}” set to ${status}.`);
      void reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update agent.");
    } finally {
      setBusyAgentId(null);
    }
  }

  async function handleActivity(e: React.FormEvent) {
    e.preventDefault();
    setActivityError(null);
    setActivity(null);
    const addr = activityQuery.trim();
    if (!isValidStellarAddress(addr)) {
      setActivityError("Enter a valid Stellar address (G…).");
      return;
    }
    setActivityLoading(true);
    try {
      const res = await api.getAgentActivity(addr);
      setActivity(res);
      setTab("activity");
    } catch (err) {
      setActivityError(err instanceof Error ? err.message : "Activity lookup failed.");
    } finally {
      setActivityLoading(false);
    }
  }

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Identity & participation"
        title="Agent Network"
        subtitle="Live on-chain participant wallets and registered autonomous agent metadata. Agents can also discover obligations through MCP and A2A."
        actions={
          <>
            <Link href="/interoperability" className="btn btn-secondary btn-sm">
              MCP / A2A
            </Link>
            <button type="button" onClick={() => void reload()} className="btn btn-secondary btn-sm">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <Button
              variant="primary"
              size="sm"
              onClick={openRegister}
              icon={<Plus className="h-3.5 w-3.5" />}
              disabled={!dbAvailable}
              title={
                dbAvailable
                  ? "Register agent"
                  : "Start PostgreSQL to enable persistent agent registry writes"
              }
            >
              Register Agent
            </Button>
          </>
        }
      />

      {error && <ErrorBanner message={error} onRetry={reload} />}
      {notice && <Notice tone="success">{notice}</Notice>}

      {!loading && !dbAvailable && (
        <div className="flex items-start gap-3 rounded-xl bg-warn-soft p-4 text-xs text-warn">
          <Database className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
          <div>
            <p className="font-medium text-warn">
              PostgreSQL registry is currently offline
            </p>
            <p className="mt-1 leading-relaxed text-warn">
              On-chain participants below are loaded live from the Stellar Soroban contract.
              Start PostgreSQL and configure <code className="font-mono">DATABASE_URL</code> to
              enable persistent agent profile registration.
            </p>
          </div>
        </div>
      )}

      {participants.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {Object.entries(roleCounts).map(([r, count]) => (
            <span key={r} className="chip">
              {count} {r}
              {count === 1 ? "" : "s"}
            </span>
          ))}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["participants", `On-chain participants (${participants.length})`],
            ["registry", `Registry (${registered.length})`],
            ["activity", "Activity lookup"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`btn btn-sm ${tab === key ? "btn-primary" : "btn-secondary"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} height={96} />
      ) : tab === "participants" ? (
        <section className="panel p-6">
          {participants.length === 0 ? (
            <EmptyState
              title="No on-chain participants discovered"
              description="Create parent or child orders to populate network participants."
              icon={<UserRound className="h-6 w-6" />}
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {participants.map((p) => (
                <div key={p.wallet_address} className="inset p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <AddressChip address={p.wallet_address} />
                    <div className="flex flex-wrap gap-1.5">
                      {p.roles.map((r) => (
                        <span
                          key={r}
                          className="rounded-md bg-info-soft px-2 py-0.5 text-xs font-medium tracking-wider text-info"
                        >
                          {r}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-3 text-xs">
                    <div>
                      <p className="text-ink-3">Parents</p>
                      <p className="mt-1 font-mono text-ink">
                        {p.parent_ids.length
                          ? p.parent_ids.map((id) => `#${id}`).join(", ")
                          : "—"}
                      </p>
                    </div>
                    <div>
                      <p className="text-ink-3">Children</p>
                      <p className="mt-1 font-mono text-ink">
                        {p.child_ids.length
                          ? p.child_ids.map((id) => `#${id}`).join(", ")
                          : "—"}
                      </p>
                    </div>
                    <div>
                      <p className="text-ink-3">Settled balances</p>
                      {p.settled_by_asset ? (
                        <div className="mt-1 space-y-0.5 text-ink tabular-nums">
                          {ASSET_CODES.map((code) => (
                            <p key={code}>
                              {formatAssetFromStroops(p.settled_by_asset?.[code] ?? "0", code)}
                            </p>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-1 text-ink tabular-nums">
                          {formatAssetFromStroops(p.settled_amount_stroops, "USDC")}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActivityQuery(p.wallet_address);
                      void (async () => {
                        setActivityLoading(true);
                        setActivityError(null);
                        try {
                          const res = await api.getAgentActivity(p.wallet_address);
                          setActivity(res);
                          setTab("activity");
                        } catch (err) {
                          setActivityError(
                            err instanceof Error ? err.message : "Activity lookup failed.",
                          );
                        } finally {
                          setActivityLoading(false);
                        }
                      })();
                    }}
                    className="btn btn-ghost btn-sm mt-4"
                  >
                    Inspect activity
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : tab === "registry" ? (
        <section className="panel p-6">
          {!dbAvailable ? (
            <div className="inset p-5 text-xs text-ink-2">
              The persistent agent registry is unavailable because PostgreSQL is not
              reachable. On-chain participant discovery remains live.
            </div>
          ) : registered.length === 0 ? (
            <EmptyState
              title="No registered agents yet"
              description="Register an agent profile to attach capabilities, endpoints and A2A metadata."
              icon={<Bot className="h-6 w-6" />}
              action={
                <Button variant="primary" onClick={openRegister} icon={<Plus className="h-3.5 w-3.5" />}>
                  Register Agent
                </Button>
              }
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {registered.map((agent) => (
                <div key={agent.id} className="inset p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">{agent.name}</span>
                    <StatusBadge status={agent.status} />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <AddressChip address={agent.wallet_address} />
                    <span className="chip">{agent.role}</span>
                  </div>
                  <p className="mt-2.5 text-xs leading-relaxed text-ink-2">
                    {agent.description || "No description provided."}
                  </p>
                  {agent.capabilities.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {agent.capabilities.map((cap) => (
                        <span key={cap} className="chip">
                          {cap}
                        </span>
                      ))}
                    </div>
                  )}
                  {agent.endpoint_url && (
                    <p className="mt-2 font-mono text-xs break-all text-ink-3">
                      {agent.endpoint_url}
                    </p>
                  )}
                  {address && agent.created_by === address ? (
                    <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                      {(["active", "paused", "retired"] as const)
                        .filter((s) => s !== agent.status)
                        .map((status) => (
                          <Button
                            key={status}
                            variant="secondary"
                            size="sm"
                            loading={busyAgentId === agent.id}
                            onClick={() => void updateStatus(agent, status)}
                          >
                            Set {status}
                          </Button>
                        ))}
                    </div>
                  ) : (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line pt-3 text-xs text-ink-3">
                      <span>Status changes are restricted to the registering wallet.</span>
                      {agent.created_by ? <AddressChip address={agent.created_by} /> : null}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="panel p-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
            <ShieldCheck className="h-4 w-4 text-ink" />
            Wallet activity lookup
          </h2>
          <p className="mt-1.5 text-xs text-ink-3">
            Query every parent and child obligation associated with a Stellar address using live
            on-chain state.
          </p>
          <form onSubmit={handleActivity} className="mt-4 flex flex-wrap items-end gap-2">
            <div className="min-w-[260px] flex-1">
              <label className="label" htmlFor="agent-activity">
                Stellar address (G…)
              </label>
              <input
                id="agent-activity"
                value={activityQuery}
                onChange={(e) => setActivityQuery(e.target.value)}
                placeholder="G..."
                spellCheck={false}
                className="input input-mono"
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              loading={activityLoading}
              icon={<Search className="h-3.5 w-3.5" />}
            >
              Look up activity
            </Button>
          </form>

          {activityError && (
            <div role="alert" className="mt-3 rounded-lg bg-bad-soft p-3 text-xs text-bad">
              {activityError}
            </div>
          )}

          {activity && (
            <div className="mt-5 space-y-4">
              <div className="inset flex flex-wrap items-center justify-between gap-2 p-3.5 text-xs">
                <span className="text-ink-3">Address</span>
                <AddressChip address={activity.address} />
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                <div className="inset p-4">
                  <p className="text-xs font-semibold text-ink-3">
                    Owned parents ({activity.ownedParents.length})
                  </p>
                  <div className="mt-2 space-y-1.5 text-xs">
                    {activity.ownedParents.length === 0 && (
                      <p className="text-ink-3">None</p>
                    )}
                    {activity.ownedParents.map((p) => (
                      <Link key={p.id} href={`/orders/${p.id}`} className="link block font-mono">
                        Parent #{p.id} · {p.status} · {p.total_budget_usdc}{" "}
                        {resolveOrderAsset(p).code}
                      </Link>
                    ))}
                  </div>
                </div>
                <div className="inset p-4">
                  <p className="text-xs font-semibold text-ink-3">
                    Approved parents ({activity.approvedParents.length})
                  </p>
                  <div className="mt-2 space-y-1.5 text-xs">
                    {activity.approvedParents.length === 0 && (
                      <p className="text-ink-3">None</p>
                    )}
                    {activity.approvedParents.map((p) => (
                      <Link key={p.id} href={`/orders/${p.id}`} className="link block font-mono">
                        Parent #{p.id} · {p.status}
                      </Link>
                    ))}
                  </div>
                </div>
                <div className="inset p-4">
                  <p className="text-xs font-semibold text-ink-3">
                    Assigned children ({activity.assignedChildren.length})
                  </p>
                  <div className="mt-2 space-y-1.5 text-xs">
                    {activity.assignedChildren.length === 0 && (
                      <p className="text-ink-3">None</p>
                    )}
                    {activity.assignedChildren.map((c) => (
                      <Link
                        key={c.id}
                        href={`/orders/${c.parent_id}`}
                        className="link block font-mono"
                      >
                        Child #{c.id} · {c.status} · {c.budget_usdc}{" "}
                        {resolveOrderAsset(c).code}
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Register agent modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Register agent profile">
        <form onSubmit={handleRegister} className="space-y-4">
          <div>
            <label className="label" htmlFor="agent-name">
              Agent name
            </label>
            <input
              id="agent-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Research Orchestrator 01"
              className="input"
            />
          </div>
          <div>
            <label className="label" htmlFor="agent-wallet">
              Stellar address (G…)
            </label>
            <input
              id="agent-wallet"
              type="text"
              required
              value={walletAddr}
              onChange={(e) => setWalletAddr(e.target.value)}
              placeholder="G..."
              spellCheck={false}
              className="input input-mono"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="agent-role">
                Role
              </label>
              <select
                id="agent-role"
                value={role}
                onChange={(e) => setRole(e.target.value as AgentRole)}
                className="select"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="agent-caps">
                Capabilities (comma separated)
              </label>
              <input
                id="agent-caps"
                type="text"
                value={capabilities}
                onChange={(e) => setCapabilities(e.target.value)}
                className="input"
              />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="agent-desc">
              Description (optional)
            </label>
            <textarea
              id="agent-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="textarea"
            />
          </div>
          <div>
            <label className="label" htmlFor="agent-endpoint">
              Endpoint URL (optional)
            </label>
            <input
              id="agent-endpoint"
              type="url"
              value={endpointUrl}
              onChange={(e) => setEndpointUrl(e.target.value)}
              placeholder="https://agent.example.com/a2a"
              className="input input-mono"
            />
          </div>
          {formError && (
            <div role="alert" className="rounded-lg bg-bad-soft p-3 text-xs text-bad">
              {formError}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="btn btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn btn-primary">
              {saving ? "Registering…" : "Register"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
