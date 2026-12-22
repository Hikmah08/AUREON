"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Gavel,
  History,
  Info,
  RefreshCw,
  Scale,
  ShieldAlert,
} from "lucide-react";
import { api, shortAddress } from "@/lib/api";
import type {
  DisputeDetailResponse,
  DisputeListItem,
  DisputeResolution,
  EnhancedDisputeRecord,
} from "@/lib/types";
import { useWallet } from "@/components/WalletProvider";
import {
  AddressChip,
  Button,
  EmptyState,
  ErrorBanner,
  HashChip,
  LoadingSkeleton,
  Modal,
  Notice,
  PageHeader,
  StatusBadge,
} from "@/components/ui";

const OUTCOMES = [
  { value: "release_payment", label: "Release payment to provider" },
  { value: "uphold_rejection", label: "Uphold rejection (return to owner)" },
  { value: "partial_settlement", label: "Partial settlement" },
  { value: "request_evidence", label: "Request more evidence" },
  { value: "independent_human_review", label: "Independent human review" },
] as const;

type OutcomeValue = (typeof OUTCOMES)[number]["value"];

export default function DisputesPage() {
  const { address, ensureAuth, openTxReview } = useWallet();
  const [disputes, setDisputes] = useState<DisputeListItem[]>([]);
  const [enhanced, setEnhanced] = useState<EnhancedDisputeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [selectedChildId, setSelectedChildId] = useState<number | null>(null);
  const [detail, setDetail] = useState<DisputeDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [resolveTarget, setResolveTarget] = useState<{
    child: DisputeListItem;
    resolution: DisputeResolution;
  } | null>(null);

  const [decisionTarget, setDecisionTarget] = useState<EnhancedDisputeRecord | null>(null);
  const [decisionOutcome, setDecisionOutcome] = useState<OutcomeValue>("release_payment");
  const [decisionReason, setDecisionReason] = useState("");
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [list, enhancedList] = await Promise.all([
        api.listDisputes(),
        api.listEnhancedDisputes().catch(() => []),
      ]);
      setDisputes(Array.isArray(list) ? list : []);
      setEnhanced(Array.isArray(enhancedList) ? enhancedList : []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load disputes.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([api.listDisputes(), api.listEnhancedDisputes().catch(() => [])])
      .then(([list, enhancedList]) => {
        if (!active) return;
        setDisputes(Array.isArray(list) ? list : []);
        setEnhanced(Array.isArray(enhancedList) ? enhancedList : []);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load disputes.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadDetail = useCallback(async (childId: number) => {
    setDetailLoading(true);
    setDetail(null);
    try {
      const res = await api.getDisputeDetail(childId);
      if (res && res.child) setDetail(res);
    } catch {
      // Detail endpoint is supplemental — list data remains authoritative.
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  function toggleDetail(childId: number) {
    if (selectedChildId === childId) {
      setSelectedChildId(null);
      setDetail(null);
      return;
    }
    setSelectedChildId(childId);
    void loadDetail(childId);
  }

  /* Include workflow escalations for children that have not reached on-chain dispute yet */
  const workflowOnly = useMemo(() => {
    const represented = new Set(disputes.map((d) => d.id));
    return enhanced.filter((e) => !represented.has(e.childOnchainId));
  }, [disputes, enhanced]);

  const openEnhanced = enhanced.filter((e) => e.status !== "resolved");
  const resolvedEnhanced = enhanced.filter((e) => e.status === "resolved");

  async function confirmResolve() {
    if (!resolveTarget) return;
    const { child, resolution } = resolveTarget;
    setActionError(null);
    setNotice(null);
    setBusy("resolve");
    try {
      const wallet = address;
      if (!wallet) {
        setActionError("Connect the authorized wallet to resolve this dispute.");
        return;
      }
      const token = await ensureAuth();
      if (!token) {
        setActionError("Wallet signature authentication is required.");
        return;
      }
      const prepared = await api.prepareResolveDispute(child.id, wallet, resolution);
      setResolveTarget(null);
      openTxReview({
        prepared,
        title: `Resolve dispute — Child #${child.id}`,
        description:
          resolution === "ReleasePayment"
            ? `Release ${child.budget_usdc} USDC from escrow to the provider. This decision is final on-chain.`
            : `Uphold the rejection and return ${child.budget_usdc} USDC to the parent escrow. This decision is final on-chain.`,
        parentId: child.parent_id,
        childId: child.id,
        onSuccess: () => {
          setNotice(`Dispute resolution (${resolution}) confirmed on-chain for Child #${child.id}.`);
          void reload();
          if (selectedChildId === child.id) void loadDetail(child.id);
        },
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to prepare dispute resolution.");
    } finally {
      setBusy(null);
    }
  }

  async function submitWorkflowDecision(e: React.FormEvent) {
    e.preventDefault();
    if (!decisionTarget) return;
    setDecisionError(null);
    if (decisionReason.trim().length < 5) {
      setDecisionError("Provide a resolution reason of at least 5 characters.");
      return;
    }
    setBusy("decision");
    try {
      const token = await ensureAuth();
      if (!token) {
        setDecisionError("Wallet signature authentication is required.");
        return;
      }
      const res = await api.resolveDisputeDecision(decisionTarget.childOnchainId, {
        disputeId: decisionTarget.id,
        outcome: decisionOutcome,
        reason: decisionReason.trim(),
      });
      setNotice(
        `Workflow dispute decision recorded (${res.dispute.outcome}). Decision engine: ${res.decision.overallStatus}.`,
      );
      setDecisionTarget(null);
      setDecisionReason("");
      void reload();
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : "Failed to record decision.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Accountability & arbitration"
        title="Dispute Centre"
        subtitle="Review rejected submissions, provider dispute statements, evidence references and resolution outcomes across the on-chain contract and the workflow coordination layer."
        actions={
          <button type="button" onClick={() => void reload()} className="btn btn-secondary btn-sm">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        }
      />

      <Notice tone="warning" title="Enforcement boundary">
        Contract V1 permits the parent owner to call <code>resolve_dispute</code> directly
        on-chain. Independent resolver allowlists and workflow decisions are coordination-layer
        safeguards until Contract V2 is implemented. Disputed balances cannot be settled or
        cancelled by the contract while the dispute is open.
      </Notice>

      {error && <ErrorBanner message={error} onRetry={reload} />}
      {actionError && <ErrorBanner message={actionError} />}
      {notice && <Notice tone="success">{notice}</Notice>}

      {/* Summary */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="inset px-4 py-3 text-xs">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
            On-chain disputes
          </p>
          <p className="mt-1 font-mono text-xl font-semibold text-slate-100 tabular-nums">
            {disputes.length}
          </p>
        </div>
        <div className="inset px-4 py-3 text-xs">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
            Open workflow escalations
          </p>
          <p className="mt-1 font-mono text-xl font-semibold text-amber-300 tabular-nums">
            {openEnhanced.length}
          </p>
        </div>
        <div className="inset px-4 py-3 text-xs">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
            Resolved
          </p>
          <p className="mt-1 font-mono text-xl font-semibold text-emerald-300 tabular-nums">
            {resolvedEnhanced.length}
          </p>
        </div>
        <div className="inset px-4 py-3 text-xs">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
            Awaiting provider action
          </p>
          <p className="mt-1 font-mono text-xl font-semibold text-slate-100 tabular-nums">
            {disputes.filter((d) => d.status === "Rejected").length}
          </p>
        </div>
      </div>

      {loading && disputes.length === 0 ? (
        <LoadingSkeleton rows={3} height={150} />
      ) : disputes.length === 0 && enhanced.length === 0 ? (
        <EmptyState
          title="No disputes or rejections recorded"
          description="All child orders are progressing without active or historical disputes."
          icon={<Scale className="h-6 w-6" />}
        />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
          {/* Dispute list */}
          <div className="space-y-4">
            {disputes.map((child) => {
              const records = child.enhancedRecords ?? [];
              const isSelected = selectedChildId === child.id;
              return (
                <article
                  key={child.id}
                  className={`panel p-5 transition ${
                    isSelected ? "border-indigo-400/40" : ""
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Scale className="h-4 w-4 text-amber-300" />
                      <span className="font-mono text-base font-semibold text-slate-100">
                        Child #{child.id}
                      </span>
                      <Link
                        href={`/orders/${child.parent_id}`}
                        className="link font-mono text-[11px]"
                      >
                        Parent #{child.parent_id}
                      </Link>
                      <StatusBadge status={child.status} />
                    </div>
                    <div className="flex items-center gap-3">
                      <AddressChip address={child.provider} label="Provider" />
                      <span className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                        {child.budget_usdc} USDC
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 grid gap-3 md:grid-cols-2">
                    <div className="rounded-xl border border-rose-500/20 bg-rose-500/[0.05] p-3.5">
                      <p className="text-[10.5px] font-semibold uppercase tracking-wider text-rose-300">
                        Approver rejection reason
                      </p>
                      <p className="mt-1.5 text-[11.5px] leading-relaxed text-rose-100">
                        {child.rejection_reason || "No rejection reason recorded."}
                      </p>
                    </div>
                    <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.05] p-3.5">
                      <p className="text-[10.5px] font-semibold uppercase tracking-wider text-amber-300">
                        Provider dispute explanation
                      </p>
                      <p className="mt-1.5 text-[11.5px] leading-relaxed text-amber-100">
                        {child.dispute_reason || "Awaiting provider dispute filing."}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 grid gap-2 text-[11px] text-slate-400 sm:grid-cols-2">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-500">Evidence:</span>
                      <HashChip hash={child.evidence_hash} />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-slate-500">Resolution:</span>
                      <span className="font-mono text-emerald-300">
                        {child.dispute_resolution_label || "Unresolved"}
                      </span>
                    </div>
                  </div>

                  {(child.latestFounderReview || child.latestAiReport) && (
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {child.latestFounderReview && (
                        <div className="inset p-3 text-[11px]">
                          <p className="text-slate-500">Latest founder verdict</p>
                          <div className="mt-1 flex items-center gap-2">
                            <StatusBadge status={child.latestFounderReview.verdict} />
                            <span className="text-slate-400">
                              {child.latestFounderReview.reason}
                            </span>
                          </div>
                        </div>
                      )}
                      {child.latestAiReport && (
                        <div className="inset p-3 text-[11px]">
                          <p className="text-slate-500">Latest AI verdict</p>
                          <div className="mt-1 flex items-center gap-2">
                            <StatusBadge status={child.latestAiReport.verdict} />
                            <span className="text-slate-400">
                              confidence {(child.latestAiReport.confidence * 100).toFixed(0)}%
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {records.length > 0 && (
                    <div className="mt-3 space-y-1.5">
                      {records.map((r) => (
                        <div
                          key={r.id}
                          className="inset flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px]"
                        >
                          <span className="text-slate-300">
                            <span className="font-mono text-amber-300">{r.triggerSource}</span> —{" "}
                            {r.reason}
                          </span>
                          <div className="flex items-center gap-2">
                            <StatusBadge status={r.status} />
                            {r.status !== "resolved" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDecisionTarget(r);
                                  setDecisionOutcome("release_payment");
                                  setDecisionReason("");
                                  setDecisionError(null);
                                }}
                                className="btn btn-warning btn-sm"
                              >
                                Record decision
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleDetail(child.id)}
                        className="btn btn-secondary btn-sm"
                      >
                        <History className="h-3.5 w-3.5" />
                        {isSelected ? "Hide history" : "Inspect history"}
                      </button>
                      {workflowOnly
                        .filter((e) => e.childOnchainId === child.id)
                        .map((e) => (
                          <button
                            key={e.id}
                            type="button"
                            onClick={() => {
                              setDecisionTarget(e);
                              setDecisionOutcome("release_payment");
                              setDecisionReason("");
                              setDecisionError(null);
                            }}
                            className="btn btn-warning btn-sm"
                          >
                            Record workflow decision
                          </button>
                        ))}
                    </div>

                    {child.status === "Disputed" && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="success"
                          size="sm"
                          onClick={() =>
                            setResolveTarget({ child, resolution: "ReleasePayment" })
                          }
                          icon={<Gavel className="h-3.5 w-3.5" />}
                        >
                          Release Payment
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() =>
                            setResolveTarget({ child, resolution: "UpholdRejection" })
                          }
                          icon={<ShieldAlert className="h-3.5 w-3.5" />}
                        >
                          Uphold Rejection
                        </Button>
                      </div>
                    )}
                  </div>

                  {isSelected && (
                    <div className="mt-4 space-y-4 border-t border-slate-800 pt-4">
                      {detailLoading ? (
                        <LoadingSkeleton rows={2} height={48} />
                      ) : detail ? (
                        <>
                          {detail.agreement && (
                            <div className="inset p-3.5 text-[11px]">
                              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                                Agreement context
                              </p>
                              <div className="mt-1.5 flex flex-wrap items-center gap-3 text-slate-300">
                                <span>
                                  v{detail.agreement.activeVersion ?? detail.agreement.currentVersion}
                                </span>
                                <HashChip hash={detail.agreement.currentAgreementHash} />
                                <Link href="/agreements" className="link">
                                  Open agreement
                                </Link>
                              </div>
                            </div>
                          )}

                          {detail.founderReviews.length > 0 && (
                            <div>
                              <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                                Founder review history
                              </p>
                              <div className="space-y-1.5">
                                {detail.founderReviews.map((r) => (
                                  <div key={r.id} className="inset p-3 text-[11px]">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-mono text-slate-300">
                                        v{r.submissionVersion}
                                        {r.isReassessment ? " · reassessment" : ""}
                                      </span>
                                      <StatusBadge status={r.verdict} />
                                    </div>
                                    <p className="mt-1 text-slate-400">{r.reason}</p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {detail.aiReports.length > 0 && (
                            <div>
                              <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                                AI verification reports
                              </p>
                              <div className="space-y-1.5">
                                {detail.aiReports.map((r) => (
                                  <div key={r.id} className="inset p-3 text-[11px]">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-slate-400">
                                        {r.providerName}/{r.modelName} · confidence{" "}
                                        {(r.confidence * 100).toFixed(0)}%
                                      </span>
                                      <StatusBadge status={r.verdict} />
                                    </div>
                                    <p className="mt-1 text-slate-400">{r.explanation}</p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {detail.auditHistory.length > 0 && (
                            <div>
                              <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                                Audit trail
                              </p>
                              <div className="space-y-1">
                                {detail.auditHistory.slice(0, 8).map((a) => (
                                  <div
                                    key={a.id}
                                    className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-500"
                                  >
                                    <span className="font-mono text-slate-400">{a.action}</span>
                                    <span>
                                      {shortAddress(a.actor_address)} ·{" "}
                                      {new Date(a.created_at).toLocaleString()}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {detail.revisions.length > 0 && (
                            <div>
                              <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                                Revisions
                              </p>
                              <div className="space-y-1.5">
                                {detail.revisions.map((rev) => (
                                  <div key={rev.id} className="inset p-3 text-[11px] text-slate-400">
                                    v{rev.submissionVersion}
                                    {rev.resubmittedVersion ? ` → v${rev.resubmittedVersion}` : ""} —{" "}
                                    {rev.reason}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </>
                      ) : (
                        <p className="text-[11px] text-slate-500">
                          Detailed history is unavailable for this child order.
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })}

            {/* Workflow-only escalations */}
            {workflowOnly.length > 0 && (
              <section className="panel p-5">
                <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold text-slate-100">
                  <AlertTriangle className="h-4 w-4 text-amber-300" />
                  Workflow escalations ({workflowOnly.length})
                </h2>
                <div className="space-y-2">
                  {workflowOnly.map((e) => (
                    <div key={e.id} className="inset flex flex-wrap items-center justify-between gap-3 p-3.5 text-[11.5px]">
                      <div>
                        <p className="text-slate-200">
                          <span className="font-mono">Child #{e.childOnchainId}</span> ·{" "}
                          <span className="font-mono text-amber-300">{e.triggerSource}</span>
                        </p>
                        <p className="mt-1 text-slate-400">{e.reason}</p>
                        <p className="mt-1 text-[10.5px] text-slate-500">
                          Raised by {shortAddress(e.raisedBy)} ·{" "}
                          {new Date(e.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={e.status} />
                        {e.status !== "resolved" && (
                          <button
                            type="button"
                            onClick={() => {
                              setDecisionTarget(e);
                              setDecisionOutcome("release_payment");
                              setDecisionReason("");
                              setDecisionError(null);
                            }}
                            className="btn btn-warning btn-sm"
                          >
                            Record decision
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Guide / details side */}
          <aside className="space-y-4">
            <section className="panel p-6">
              <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-slate-100">
                <Info className="h-4 w-4 text-indigo-300" />
                How disputes resolve
              </h2>
              <ol className="mt-4 space-y-3 text-[12px] leading-relaxed text-slate-400">
                <li className="flex gap-3">
                  <span className="font-mono text-indigo-300">01</span>
                  <span>
                    A provider whose work was rejected may raise an on-chain dispute with a
                    written explanation. The workflow dispute record is created only after the
                    Stellar transaction is confirmed.
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="font-mono text-indigo-300">02</span>
                  <span>
                    While disputed, the child order cannot be settled or cancelled and the
                    escrowed budget remains locked.
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="font-mono text-indigo-300">03</span>
                  <span>
                    Resolving with <strong className="text-slate-200">ReleasePayment</strong>{" "}
                    pays the provider; <strong className="text-slate-200">UpholdRejection</strong>{" "}
                    returns the allocation to the parent escrow. Both outcomes are final on-chain.
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="font-mono text-indigo-300">04</span>
                  <span>
                    Conflicting founder and AI verdicts escalate automatically to dispute
                    resolution with both verdicts attached as context.
                  </span>
                </li>
              </ol>
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-slate-800 bg-[#060911]/60 p-3 text-[11px] text-slate-500">
                <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Deadline timeouts create escalations and never auto-approve subjective work.
              </div>
            </section>

            {address ? (
              <section className="panel p-6">
                <h2 className="text-[15px] font-semibold tracking-tight text-slate-100">
                  Connected wallet
                </h2>
                <div className="mt-3">
                  <AddressChip address={address} />
                </div>
                <p className="mt-3 text-[11.5px] leading-relaxed text-slate-500">
                  Wallet role determines which resolution actions succeed. The resolver allowlist
                  and independent-resolver policy are enforced server-side and any rejection is
                  shown verbatim.
                </p>
              </section>
            ) : (
              <section className="panel p-6">
                <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-slate-100">
                  <CheckCircle2 className="h-4 w-4 text-indigo-300" />
                  Connect to act
                </h2>
                <p className="mt-2 text-[12px] leading-relaxed text-slate-400">
                  Connect a Freighter wallet to prepare dispute transactions. The on-chain
                  resolution source must sign the transaction, and workflow decisions require an
                  authenticated resolver session.
                </p>
              </section>
            )}
          </aside>
        </div>
      )}

      {/* On-chain resolution confirm modal */}
      <Modal
        open={Boolean(resolveTarget)}
        onClose={() => setResolveTarget(null)}
        title={resolveTarget ? `Resolve dispute — Child #${resolveTarget.child.id}` : "Resolve dispute"}
      >
        {resolveTarget && (
          <div className="space-y-4">
            <p className="text-[13px] leading-relaxed text-slate-300">
              {resolveTarget.resolution === "ReleasePayment"
                ? `You are about to release ${resolveTarget.child.budget_usdc} USDC to the provider wallet ${shortAddress(resolveTarget.child.provider)}.`
                : `You are about to uphold the rejection and return ${resolveTarget.child.budget_usdc} USDC to the parent escrow.`}
            </p>
            <div className="inset p-3.5 text-xs text-slate-400">
              <p>
                Resolution:{" "}
                <span className="font-mono text-slate-200">{resolveTarget.resolution}</span>
              </p>
              <p className="mt-1">
                Rejection reason:{" "}
                <span className="text-slate-300">
                  {resolveTarget.child.rejection_reason || "—"}
                </span>
              </p>
              <p className="mt-1">
                Provider statement:{" "}
                <span className="text-slate-300">
                  {resolveTarget.child.dispute_reason || "—"}
                </span>
              </p>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500">
              This action records an on-chain decision. It cannot be undone once confirmed on
              Stellar.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setResolveTarget(null)}
                className="btn btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmResolve()}
                disabled={busy === "resolve"}
                className="btn btn-primary"
              >
                {busy === "resolve" ? "Preparing…" : "Prepare Resolution Transaction"}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Workflow decision modal */}
      <Modal
        open={Boolean(decisionTarget)}
        onClose={() => setDecisionTarget(null)}
        title={decisionTarget ? `Workflow decision — Child #${decisionTarget.childOnchainId}` : "Workflow decision"}
      >
        {decisionTarget && (
          <form onSubmit={submitWorkflowDecision} className="space-y-4">
            <div className="inset p-3.5 text-xs text-slate-400">
              <p>
                Trigger:{" "}
                <span className="font-mono text-amber-300">{decisionTarget.triggerSource}</span>
              </p>
              <p className="mt-1">{decisionTarget.reason}</p>
            </div>

            <div>
              <label className="label" htmlFor="wf-outcome">
                Outcome
              </label>
              <select
                id="wf-outcome"
                value={decisionOutcome}
                onChange={(e) => setDecisionOutcome(e.target.value as OutcomeValue)}
                className="select"
              >
                {OUTCOMES.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <p className="field-hint">
                Workflow decisions are recorded in the coordination layer. On-chain transfer
                still requires a separately signed contract transaction.
              </p>
            </div>

            <div>
              <label className="label" htmlFor="wf-reason">
                Resolution reason
              </label>
              <textarea
                id="wf-reason"
                rows={3}
                required
                value={decisionReason}
                onChange={(e) => setDecisionReason(e.target.value)}
                placeholder="Explain the independent basis for this outcome…"
                className="textarea"
              />
            </div>

            {decisionError && (
              <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                {decisionError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDecisionTarget(null)}
                className="btn btn-secondary"
              >
                Cancel
              </button>
              <button type="submit" disabled={busy === "decision"} className="btn btn-primary">
                {busy === "decision" ? "Recording…" : "Record Decision"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
