"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Brain,
  CheckCircle2,
  Clock,
  RefreshCw,
  Scale,
  ShieldCheck,
  UserCheck,
  XCircle,
} from "lucide-react";
import { api, shortAddress } from "@/lib/api";
import type {
  AgreementRecord,
  AiVerificationReport,
  ChildOrder,
  CriterionEvaluation,
  FounderReviewRecord,
  ParentOrder,
  RevisionRecord,
  VerificationDecisionRecord,
} from "@/lib/types";
import { useWallet } from "@/components/WalletProvider";
import {
  AddressChip,
  Button,
  EmptyState,
  ErrorBanner,
  HashChip,
  LoadingSkeleton,
  Notice,
  PageHeader,
  ProgressBar,
  StatusBadge,
} from "@/components/ui";

function criterionTone(status: CriterionEvaluation["status"]): string {
  if (status === "MET") return "border-ok-line bg-ok-soft text-ok";
  if (status === "NOT_MET") return "border-bad-line bg-bad-soft text-bad";
  return "border-warn-line bg-warn-soft text-warn";
}

export default function VerificationPage() {
  const { address, authToken, connect, ensureAuth } = useWallet();
  const [children, setChildren] = useState<ChildOrder[]>([]);
  const [parents, setParents] = useState<ParentOrder[]>([]);
  const [decisions, setDecisions] = useState<VerificationDecisionRecord[]>([]);
  const [reports, setReports] = useState<AiVerificationReport[]>([]);
  const [reviews, setReviews] = useState<FounderReviewRecord[]>([]);
  const [revisions, setRevisions] = useState<RevisionRecord[]>([]);
  const [aiInfo, setAiInfo] = useState<{
    configured: boolean;
    provider: string;
    model: string | null;
  }>({ configured: false, provider: "none", model: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [selectedChildId, setSelectedChildId] = useState("");
  const [verdict, setVerdict] = useState<"APPROVED" | "REJECTED">("APPROVED");
  const [reason, setReason] = useState("");
  const [unmetCriteria, setUnmetCriteria] = useState<string[]>([]);
  const [isReassessment, setIsReassessment] = useState(false);
  const [forceRetry, setForceRetry] = useState(false);
  const [runningAi, setRunningAi] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [childAgreement, setChildAgreement] = useState<AgreementRecord | null>(null);

  const reload = useCallback(async () => {
    try {
      const [childList, parentList, ver] = await Promise.all([
        api.listChildren(),
        api.listParents().catch(() => []),
        api.getVerificationStatus(),
      ]);
      setChildren(childList);
      setParents(parentList);
      setDecisions(ver.decisions);
      setReports(ver.reports);
      setReviews(ver.reviews);
      setRevisions(ver.revisions ?? []);
      setAiInfo({
        configured: ver.aiProviderConfigured,
        provider: ver.aiProvider,
        model: ver.aiModel,
      });
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load verification dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.listChildren(),
      api.listParents().catch(() => []),
      api.getVerificationStatus(),
    ])
      .then(([childList, parentList, ver]) => {
        if (!active) return;
        setChildren(childList);
        setParents(parentList);
        setDecisions(ver.decisions);
        setReports(ver.reports);
        setReviews(ver.reviews);
        setRevisions(ver.revisions ?? []);
        setAiInfo({
          configured: ver.aiProviderConfigured,
          provider: ver.aiProvider,
          model: ver.aiModel,
        });
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load verification status.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authToken]);

  const selectedChild = useMemo(
    () => children.find((c) => String(c.id) === selectedChildId) ?? null,
    [children, selectedChildId],
  );
  const selectedParent = useMemo(
    () => (selectedChild ? parents.find((p) => p.id === selectedChild.parent_id) ?? null : null),
    [parents, selectedChild],
  );

  useEffect(() => {
    let active = true;
    if (!selectedChildId) return;
    api
      .getAgreementByChild(Number(selectedChildId))
      .then((ag) => {
        if (active) setChildAgreement(ag);
      })
      .catch(() => {
        if (active) setChildAgreement(null);
      });
    return () => {
      active = false;
    };
  }, [selectedChildId]);

  function selectVerificationChild(value: string) {
    setSelectedChildId(value);
    if (!value) setChildAgreement(null);
  }

  const selectedLatestAgreementVersion = useMemo(() => {
    if (!childAgreement) return null;
    return (
      childAgreement.versions.find((v) => v.version === childAgreement.currentVersion) ??
      childAgreement.versions[childAgreement.versions.length - 1] ??
      null
    );
  }, [childAgreement]);

  const selectedDecisions = useMemo(
    () => decisions.filter((d) => String(d.childOnchainId) === selectedChildId),
    [decisions, selectedChildId],
  );
  const selectedReports = useMemo(
    () => reports.filter((r) => String(r.childOnchainId) === selectedChildId),
    [reports, selectedChildId],
  );
  const selectedReviews = useMemo(
    () => reviews.filter((r) => String(r.childOnchainId) === selectedChildId),
    [reviews, selectedChildId],
  );

  const selectedVersion =
    selectedChild && selectedChild.submission_count > 0 ? selectedChild.submission_count : 1;

  async function handleRunAi() {
    if (!selectedChildId) return;
    setRunningAi(true);
    setError(null);
    setMsg(null);
    try {
      if (!address) {
        const connected = await connect();
        if (!connected) return;
      }
      const token = authToken ?? (await ensureAuth());
      if (!token) throw new Error("Authenticate with your wallet to run AI verification.");
      const res = await api.runAiVerification(Number(selectedChildId), {
        submissionVersion: selectedVersion,
        ...(forceRetry ? { forceRetry: true } : {}),
      });
      setMsg(
        res.report
          ? `AI verdict recorded: ${res.report.verdict} (confidence ${(res.report.confidence * 100).toFixed(0)}%) — Overall decision: ${res.decision.overallStatus}.`
          : `AI verification job ${res.job.status}: ${res.job.lastError || "No report generated"}.`,
      );
      void reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI verification failed.");
    } finally {
      setRunningAi(false);
    }
  }

  async function handleFounderReview(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedChildId) return;
    setError(null);
    setMsg(null);
    if (verdict === "REJECTED" && reason.trim().length < 3) {
      setError("A detailed, evidence-based reason is required to reject submitted work.");
      return;
    }
    setSubmittingReview(true);
    try {
      if (!address) {
        const connected = await connect();
        if (!connected) return;
      }
      const token = authToken ?? (await ensureAuth());
      if (!token) throw new Error("Authenticate your approver wallet to submit a verdict.");
      const res = await api.submitFounderReview(Number(selectedChildId), {
        submissionVersion: selectedVersion,
        verdict,
        reason: reason.trim(),
        ...(unmetCriteria.length > 0 ? { unmetCriteria } : {}),
        ...(isReassessment ? { isReassessment: true } : {}),
      });
      setReason("");
      setUnmetCriteria([]);
      setIsReassessment(false);
      setMsg(
        `Founder verdict recorded (${res.review.verdict}). Decision engine: ${res.decision.overallStatus}.`,
      );
      void reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Founder review failed.");
    } finally {
      setSubmittingReview(false);
    }
  }

  const aiConfigured = aiInfo.configured;

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Independent dual verification"
        title="Verification Dashboard"
        subtitle="Compare independent founder verdicts with AI Verification Engine reports. Matching approvals make settlement eligible; conflicting verdicts escalate to dispute resolution."
        actions={
          <button
            type="button"
            onClick={() => void reload()}
            className="btn btn-secondary btn-sm"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        }
      />

      {/* AI provider status */}
      <div className="panel flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
          <Bot className="h-4 w-4 text-info" />
          <span>AI Verification Provider:</span>
          <span className="font-mono text-ink">{aiInfo.provider}</span>
          {aiInfo.model && <span className="font-mono text-ink-3">({aiInfo.model})</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={aiConfigured ? "ACTIVE" : "INCONCLUSIVE"} />
          <span className="text-xs text-ink-3">
            {aiConfigured
              ? "AI verdicts are generated against original acceptance criteria."
              : "No AI provider configured — runs return an honest INCONCLUSIVE report."}
          </span>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={reload} />}
      {msg && <Notice tone="success">{msg}</Notice>}

      {/* Action panels */}
      <div className="grid gap-6 xl:grid-cols-2">
        <form onSubmit={handleFounderReview} className="panel space-y-4 p-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
            <UserCheck className="h-4 w-4 text-ink" />
            Submit Founder / Approver Verdict
          </h2>
          <p className="text-xs leading-relaxed text-ink-3">
            Founder verdicts are append-only and evaluated independently of the AI report. Only
            the parent approver wallet (
            {selectedParent ? shortAddress(selectedParent.approver) : "selected after choosing a child"}
            ) can submit one.
          </p>

          <div>
            <label className="label" htmlFor="ver-child">
              Child order
            </label>
            <select
              id="ver-child"
              value={selectedChildId}
              onChange={(e) => selectVerificationChild(e.target.value)}
              required
              className="select"
            >
              <option value="">Select child order…</option>
              {children.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  Child #{c.id} (Parent #{c.parent_id}) — {c.status}
                </option>
              ))}
            </select>
          </div>

          {selectedParent && (
            <div className="inset p-3 text-xs text-ink-2">
              Expected approver:{" "}
              <AddressChip address={selectedParent.approver} />
            </div>
          )}

          <div className="flex gap-3">
            {(["APPROVED", "REJECTED"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setVerdict(v)}
                aria-pressed={verdict === v}
                className={`flex-1 rounded-lg border px-3 py-2.5 text-xs font-semibold tracking-wide transition ${
                  verdict === v
                    ? v === "APPROVED"
                      ? "border-ok-line bg-ok-soft text-ok"
                      : "border-bad-line bg-bad-soft text-bad"
                    : "border-line bg-inset text-ink-2 hover:border-line-strong"
                }`}
              >
                {v}
              </button>
            ))}
          </div>

          {selectedLatestAgreementVersion && (
            <div className="space-y-2">
              <p className="label">Unmet criteria (for rejections)</p>
              <div className="space-y-1.5">
                {selectedLatestAgreementVersion.acceptanceCriteria.map((c) => (
                  <label
                    key={c.criterionKey}
                    className="flex cursor-pointer items-start gap-2 rounded-lg border border-line bg-inset px-3 py-2 text-xs text-ink-2"
                  >
                    <input
                      type="checkbox"
                      checked={unmetCriteria.includes(c.criterionKey)}
                      onChange={(e) =>
                        setUnmetCriteria((prev) =>
                          e.target.checked
                            ? [...prev, c.criterionKey]
                            : prev.filter((k) => k !== c.criterionKey),
                        )
                      }
                      className="checkbox mt-0.5"
                    />
                    <span>
                      <span className="font-mono text-info">{c.criterionKey}</span> —{" "}
                      {c.title}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="label" htmlFor="ver-reason">
              Detailed reason (required for rejections)
            </label>
            <textarea
              id="ver-reason"
              rows={3}
              required={verdict === "REJECTED"}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reference specific acceptance criteria and submitted evidence…"
              className="textarea"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-ink-2">
            <input
              type="checkbox"
              checked={isReassessment}
              onChange={(e) => setIsReassessment(e.target.checked)}
              className="checkbox"
            />
            This is a reassessment of a revised submission
          </label>

          <Button
            type="submit"
            variant="primary"
            loading={submittingReview}
            disabled={!selectedChildId}
            icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          >
            Record Append-Only Verdict
          </Button>
        </form>

        <div className="panel flex flex-col justify-between gap-5 p-6">
          <div className="space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
              <Brain className="h-4 w-4 text-ink" />
              Independent AI Verification Run
            </h2>
            <p className="text-xs leading-relaxed text-ink-2">
              The AI Verification Engine evaluates the submitted deliverable strictly against
              the same original acceptance criteria — it never sees the founder verdict. When
              no external AI provider is configured, it records an honest{" "}
              <code className="font-mono text-warn">INCONCLUSIVE</code> result and cannot
              approve settlement.
            </p>

            <div className="inset space-y-2 p-4 text-xs">
              <div className="flex items-center gap-2 text-ok">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span className="font-semibold">APPROVED + APPROVED</span>
                <span className="text-ink-2">→ eligible for settlement</span>
              </div>
              <div className="flex items-center gap-2 text-warn">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span className="font-semibold">REJECTED + REJECTED</span>
                <span className="text-ink-2">
                  → revision or dispute, funds protected
                </span>
              </div>
              <div className="flex items-center gap-2 text-bad">
                <Scale className="h-3.5 w-3.5" />
                <span className="font-semibold">Conflicting verdicts</span>
                <span className="text-ink-2">→ dispute escalation</span>
              </div>
              <div className="flex items-center gap-2 text-warn">
                <Clock className="h-3.5 w-3.5" />
                <span className="font-semibold">INCONCLUSIVE</span>
                <span className="text-ink-2">
                  → human review required, never approval
                </span>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-ink-2">
              <input
                type="checkbox"
                checked={forceRetry}
                onChange={(e) => setForceRetry(e.target.checked)}
                className="checkbox"
              />
              Force a fresh evaluation even if a report already exists for this version
            </label>
          </div>

          <Button
            variant={aiConfigured ? "success" : "secondary"}
            className="w-full"
            disabled={!selectedChildId}
            loading={runningAi}
            onClick={() => void handleRunAi()}
            icon={<Bot className="h-3.5 w-3.5" />}
          >
            {runningAi
              ? "Evaluating…"
              : `Run AI Verification${selectedChildId ? ` on Child #${selectedChildId}` : ""}`}
          </Button>
        </div>
      </div>

      {/* Selected child detail */}
      {selectedChild && (
        <section className="panel p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
              <ShieldCheck className="h-4 w-4 text-ink" />
              Child #{selectedChild.id} · submission v{selectedVersion}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={selectedChild.status} />
              <HashChip hash={selectedChild.evidence_hash} label="on-chain evidence" />
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="inset p-4">
              <p className="text-xs font-semibold text-ink-3">
                Founder verdicts
              </p>
              {selectedReviews.length === 0 ? (
                <p className="mt-2 text-xs text-ink-3">No founder review recorded yet.</p>
              ) : (
                <div className="mt-2.5 space-y-2.5">
                  {selectedReviews.map((r) => (
                    <div key={r.id} className="rounded-lg border border-line bg-inset p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs text-ink-2">
                          v{r.submissionVersion}
                          {r.isReassessment ? " · reassessment" : ""}
                        </span>
                        <StatusBadge status={r.verdict} />
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-ink-2">
                        {r.reason}
                      </p>
                      {r.unmetCriteria.length > 0 && (
                        <p className="mt-1.5 font-mono text-xs text-bad">
                          Unmet: {r.unmetCriteria.join(", ")}
                        </p>
                      )}
                      <p className="mt-1.5 text-xs text-ink-3">
                        {shortAddress(r.approverAddress)} · {new Date(r.createdAt).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="inset p-4">
              <p className="text-xs font-semibold text-ink-3">
                AI verdicts
              </p>
              {selectedReports.length === 0 ? (
                <p className="mt-2 text-xs text-ink-3">No AI report recorded for this child yet.</p>
              ) : (
                <div className="mt-2.5 space-y-2.5">
                  {selectedReports.map((r) => (
                    <div key={r.id} className="rounded-lg border border-line bg-inset p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs text-ink-2">
                          v{r.submissionVersion} · {r.providerName}/{r.modelName}
                        </span>
                        <StatusBadge status={r.verdict} />
                      </div>
                      <div className="mt-2">
                        <div className="mb-1 flex justify-between text-xs text-ink-3">
                          <span>Confidence</span>
                          <span className="font-mono">{(r.confidence * 100).toFixed(0)}%</span>
                        </div>
                        <ProgressBar
                          value={r.confidence * 100}
                          tone={
                            r.verdict === "APPROVED"
                              ? "positive"
                              : r.verdict === "REJECTED"
                                ? "danger"
                                : "caution"
                          }
                        />
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-ink-2">
                        {r.explanation}
                      </p>
                      <p className="mt-1.5 text-xs text-ink-3">
                        {new Date(r.createdAt).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="inset p-4">
              <p className="text-xs font-semibold text-ink-3">
                Decision record
              </p>
              {selectedDecisions.length === 0 ? (
                <p className="mt-2 text-xs text-ink-3">
                  No decision computed for this submission version yet.
                </p>
              ) : (
                <div className="mt-2.5 space-y-2.5">
                  {selectedDecisions.map((d) => (
                    <div key={d.id} className="rounded-lg border border-line bg-inset p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs text-ink-2">
                          v{d.submissionVersion}
                        </span>
                        <StatusBadge status={d.overallStatus} />
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
                        <span className="text-ink-3">
                          Founder: <strong className="text-ink">{d.founderStatus}</strong>
                        </span>
                        <span className="text-ink-3">
                          AI: <strong className="text-ink">{d.aiStatus}</strong>
                        </span>
                        <span className="text-ink-3">
                          Dispute: <strong className="text-ink">{d.disputeStatus}</strong>
                        </span>
                        <span className="text-ink-3">
                          Settlement: <strong className="text-ink">{d.settlementStatus}</strong>
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-ink-2">
                        {d.rationale}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {selectedLatestAgreementVersion && (
            <div className="mt-5">
              <p className="mb-2.5 text-xs font-semibold text-ink-3">
                Original acceptance criteria (agreement v{selectedLatestAgreementVersion.version})
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {selectedLatestAgreementVersion.acceptanceCriteria.map((c) => (
                  <div key={c.criterionKey} className="inset p-3 text-xs">
                    <p className="font-medium text-ink">
                      <span className="font-mono text-info">{c.criterionKey}</span> —{" "}
                      {c.title}
                    </p>
                    <p className="mt-1 text-ink-2">{c.description}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Decision matrix */}
      <section className="panel p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
            <ShieldCheck className="h-4 w-4 text-ink" />
            Verification Decisions ({decisions.length})
          </h2>
          <span className="text-xs text-ink-3">
            Conflict detection runs automatically across founder and AI verdicts.
          </span>
        </div>
        {loading ? (
          <LoadingSkeleton rows={3} height={72} />
        ) : decisions.length === 0 ? (
          <EmptyState
            title="No verification decisions recorded yet"
            description="Run AI verification or submit a founder review on a child order above."
          />
        ) : (
          <div className="space-y-3">
            {decisions.map((d) => {
              const conflict =
                d.overallStatus === "DISPUTE_ESCALATION" ||
                (d.founderStatus !== "PENDING" &&
                  d.aiStatus !== "PENDING" &&
                  d.aiStatus !== "INCONCLUSIVE" &&
                  d.founderStatus !== d.aiStatus);
              return (
                <div
                  key={d.id}
                  className={`rounded-xl border p-4 text-xs ${
                    conflict
                      ? "border-bad-line bg-bad-soft"
                      : "border-line bg-inset"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-ink">
                        Child #{d.childOnchainId}
                      </span>
                      <span className="font-mono text-xs text-ink-3">
                        v{d.submissionVersion}
                      </span>
                      <StatusBadge status={d.overallStatus} />
                      {conflict && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-bad">
                          <AlertTriangle className="h-3 w-3" /> Verdict conflict
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
                      <span>
                        Founder: <strong className="text-ink">{d.founderStatus}</strong>
                      </span>
                      <span>
                        AI: <strong className="text-ink">{d.aiStatus}</strong>
                      </span>
                      <StatusBadge status={d.settlementStatus} />
                    </div>
                  </div>
                  <p className="mt-2 leading-relaxed text-ink-2">{d.rationale}</p>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-3">
                    <span>
                      Dispute: <span className="font-mono">{d.disputeStatus}</span> ·{" "}
                      {new Date(d.decidedAt).toLocaleString()}
                    </span>
                    {d.aiStatus === "INCONCLUSIVE" && (
                      <span className="text-warn">
                        Inconclusive AI result — human review required, not approval.
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* AI reports */}
      {reports.length > 0 && (
        <section className="panel p-6">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
            <Brain className="h-4 w-4 text-ink" />
            AI Verification Reports ({reports.length})
          </h2>
          <div className="space-y-4">
            {reports.map((r) => (
              <article key={r.id} className="inset space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-ink">
                      Child #{r.childOnchainId} v{r.submissionVersion}
                    </span>
                    <span className="chip">
                      {r.providerName}/{r.modelName}
                    </span>
                    <span className="chip">{r.category}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-ink-2">
                      confidence {(r.confidence * 100).toFixed(0)}%
                    </span>
                    <StatusBadge status={r.verdict} />
                  </div>
                </div>

                {r.verdict === "INCONCLUSIVE" && (
                  <Notice tone="warning">
                    This is an inconclusive AI result. It does not approve or reject the work and
                    cannot independently make settlement eligible.
                  </Notice>
                )}

                <p className="text-[13px] leading-relaxed text-ink-2">{r.explanation}</p>

                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-ink-3">
                    Criteria-level findings
                  </p>
                  {r.criteriaResults.map((c) => (
                    <div
                      key={c.criterionKey}
                      className="rounded-lg border border-line bg-inset p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium text-ink">
                          {c.title}{" "}
                          <span className="font-mono text-xs text-ink-3">
                            {c.criterionKey}
                          </span>
                        </span>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${criterionTone(c.status)}`}
                        >
                          {c.status}
                        </span>
                      </div>
                      {c.evidence && (
                        <p className="mt-1.5 text-xs text-ink-2">
                          <span className="text-ink-3">Evidence: </span>
                          {c.evidence}
                        </p>
                      )}
                      {c.notes && (
                        <p className="mt-1 text-xs text-ink-3">{c.notes}</p>
                      )}
                    </div>
                  ))}
                </div>

                {(r.supportingEvidence.length > 0 || r.identifiedShortcomings.length > 0) && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {r.supportingEvidence.length > 0 && (
                      <div>
                        <p className="mb-1 text-xs font-semibold text-ok">
                          Supporting evidence
                        </p>
                        <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">
                          {r.supportingEvidence.map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {r.identifiedShortcomings.length > 0 && (
                      <div>
                        <p className="mb-1 text-xs font-semibold text-bad">
                          Identified shortcomings
                        </p>
                        <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">
                          {r.identifiedShortcomings.map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs text-ink-3">
                  <HashChip hash={r.evaluatedEvidenceHash} label="evaluated evidence" />
                  <span>{new Date(r.createdAt).toLocaleString()}</span>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Founder review log */}
      {reviews.length > 0 && (
        <section className="panel p-6">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
            <UserCheck className="h-4 w-4 text-ink" />
            Append-Only Founder Review Log ({reviews.length})
          </h2>
          <div className="space-y-2.5">
            {reviews.map((rev) => (
              <div key={rev.id} className="inset p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-ink">
                    Child #{rev.childOnchainId} v{rev.submissionVersion}
                    {rev.isReassessment ? " · reassessment" : ""}
                  </span>
                  <StatusBadge status={rev.verdict} />
                </div>
                <p className="mt-1.5 leading-relaxed text-ink-2">{rev.reason}</p>
                {rev.unmetCriteria.length > 0 && (
                  <p className="mt-1.5 font-mono text-xs text-bad">
                    Unmet criteria: {rev.unmetCriteria.join(", ")}
                  </p>
                )}
                <p className="mt-1.5 text-xs text-ink-3">
                  {shortAddress(rev.approverAddress)} · {new Date(rev.createdAt).toLocaleString()}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {revisions.length > 0 && (
        <section className="panel p-6">
          <h2 className="mb-4 text-sm font-semibold tracking-tight text-ink">
            Revision History ({revisions.length})
          </h2>
          <div className="space-y-2">
            {revisions.map((rev) => (
              <div key={rev.id} className="inset flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                <span className="text-ink">
                  Child #{rev.childOnchainId} v{rev.submissionVersion}
                  {rev.resubmittedVersion ? ` → v${rev.resubmittedVersion}` : ""}
                </span>
                <span className="text-ink-2">{rev.reason}</span>
                <span className="text-xs text-ink-3">
                  {new Date(rev.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="flex items-center gap-2 text-xs text-ink-3">
        <XCircle className="h-3.5 w-3.5 text-ink-3" />
        An inconclusive or pending result can never make settlement eligible. A rejection alone
        never confiscates provider funds.
      </div>
    </div>
  );
}
