"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Briefcase,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  FileSignature,
  RefreshCw,
  Scale,
  ShieldCheck,
  Timer,
} from "lucide-react";
import { api, formatBytes, resolveOrderAsset, shortAddress } from "@/lib/api";
import type {
  AgreementRecord,
  ChildOrder,
  DeadlineItem,
  EvidenceChildResponse,
  EvidenceRecord,
  ParentOrder,
  VerificationDecisionRecord,
} from "@/lib/types";
import { useWallet } from "@/components/WalletProvider";
import {
  Button,
  EmptyState,
  ErrorBanner,
  HashChip,
  LoadingSkeleton,
  MetricCard,
  Notice,
  PageHeader,
  StatusBadge,
} from "@/components/ui";

export default function FounderDeskPage() {
  const { address, authToken, ensureAuth } = useWallet();
  const [parents, setParents] = useState<ParentOrder[]>([]);
  const [children, setChildren] = useState<ChildOrder[]>([]);
  const [agreements, setAgreements] = useState<AgreementRecord[]>([]);
  const [decisions, setDecisions] = useState<VerificationDecisionRecord[]>([]);
  const [deadlines, setDeadlines] = useState<DeadlineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sweeping, setSweeping] = useState(false);

  const [selectedChildId, setSelectedChildId] = useState<number | null>(null);
  const selectedChildIdRef = useRef<number | null>(null);
  const [evidenceState, setEvidenceState] = useState<EvidenceChildResponse | null>(null);
  const [evidenceLoading, setEvidenceLoading] = useState(false);
  const [evidenceError, setEvidenceError] = useState<string | null>(null);
  const [verifyResult, setVerifyResult] = useState<string | null>(null);
  const [busyEvidence, setBusyEvidence] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [p, c, a, v, d] = await Promise.all([
        api.listParents(),
        api.listChildren(),
        api.listAgreements(),
        api.getVerificationStatus(),
        api.getDeadlines(),
      ]);
      setParents(p);
      setChildren(c);
      setAgreements(a);
      setDecisions(v.decisions);
      setDeadlines(d.events);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load founder workspace.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadEvidence = useCallback(async (childId: number) => {
    setEvidenceLoading(true);
    setEvidenceError(null);
    setVerifyResult(null);
    try {
      const data = await api.getChildEvidence(childId);
      setEvidenceState(data);
    } catch (err) {
      setEvidenceState(null);
      setEvidenceError(err instanceof Error ? err.message : "Failed to load evidence.");
    } finally {
      setEvidenceLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.listParents(),
      api.listChildren(),
      api.listAgreements(),
      api.getVerificationStatus(),
      api.getDeadlines(),
    ])
      .then(([p, c, a, v, d]) => {
        if (!active) return;
        setParents(p);
        setChildren(c);
        setAgreements(a);
        setDecisions(v.decisions);
        setDeadlines(d.events);
        setError(null);

        const pendingIds = Array.from(
          new Set([
            ...v.decisions
              .filter((item) => item.founderStatus === "PENDING")
              .map((item) => item.childOnchainId),
            ...c.filter((item) => item.status === "Submitted").map((item) => item.id),
          ]),
        );
        if (pendingIds.length > 0 && selectedChildIdRef.current === null) {
          selectedChildIdRef.current = pendingIds[0]!;
          setSelectedChildId(pendingIds[0]!);
          void loadEvidence(pendingIds[0]!);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load founder workspace.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadEvidence, authToken]);

  function inspectChild(childId: number | null) {
    selectedChildIdRef.current = childId;
    setSelectedChildId(childId);
    if (childId === null) {
      setEvidenceState(null);
      return;
    }
    void loadEvidence(childId);
  }

  const scopedParents = useMemo(
    () =>
      address
        ? parents.filter((p) => p.owner === address || p.approver === address)
        : parents,
    [parents, address],
  );
  const scopedAgreements = useMemo(
    () =>
      address
        ? agreements.filter(
            (a) => a.ownerAddress === address || a.approverAddress === address,
          )
        : agreements,
    [agreements, address],
  );

  const parentById = useMemo(() => new Map(parents.map((p) => [p.id, p])), [parents]);
  const childById = useMemo(() => new Map(children.map((c) => [c.id, c])), [children]);

  const pendingConfirmations = scopedAgreements.filter((a) =>
    ["proposed", "modification_requested", "amendment_proposed"].includes(a.status),
  ).length;
  const overdueReviews = deadlines.filter(
    (d) => d.deadlineType === "review" && d.isOverdue,
  ).length;

  const awaitingReview = useMemo(() => {
    const decisionPending = decisions
      .filter((d) => d.founderStatus === "PENDING")
      .map((d) => d.childOnchainId);
    const submitted = children
      .filter((c) => c.status === "Submitted")
      .map((c) => c.id);
    return Array.from(new Set([...decisionPending, ...submitted]));
  }, [decisions, children]);

  async function handleVerify(rec: EvidenceRecord) {
    setBusyEvidence(`verify-${rec.id}`);
    setEvidenceError(null);
    try {
      const res = await api.verifyEvidence(rec.id);
      setVerifyResult(
        res.fileIntegrityValid
          ? `Integrity valid · SHA-256 ${res.computedSha256.slice(0, 16)}… · on-chain match: ${
              res.matchesOnchainHash === null
                ? "no anchored hash yet"
                : res.matchesOnchainHash
                  ? "MATCH"
                  : "MISMATCH"
            }`
          : "WARNING: stored file hash does not match its recorded digest.",
      );
    } catch (err) {
      setEvidenceError(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setBusyEvidence(null);
    }
  }

  async function handleDownload(rec: EvidenceRecord) {
    setBusyEvidence(`download-${rec.id}`);
    setEvidenceError(null);
    try {
      const { blob, filename } = await api.downloadEvidence(rec.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setEvidenceError(err instanceof Error ? err.message : "Download failed.");
    } finally {
      setBusyEvidence(null);
    }
  }

  async function handleSweep() {
    setSweeping(true);
    setNotice(null);
    setError(null);
    try {
      const token = await ensureAuth();
      if (!token) throw new Error("Wallet authentication is required to sweep deadlines.");
      const result = await api.sweepDeadlines();
      setNotice(
        `Deadline sweep complete: checked ${result.checked}, reminded ${result.reminded}, missed ${result.missed}. Timeouts escalate disputes and never auto-approve work.`,
      );
      void reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Deadline sweep failed.");
    } finally {
      setSweeping(false);
    }
  }

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Project owner workspace"
        title="Founder Desk"
        subtitle={
          address
            ? `Scoped to connected wallet ${shortAddress(address)}. Review submitted evidence, issue independent verdicts and monitor deadlines.`
            : "Showing all workspace records. Connect your wallet to scope to your own orders and reviews."
        }
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              loading={sweeping}
              onClick={() => void handleSweep()}
              icon={<Timer className="h-3.5 w-3.5" />}
            >
              Process Deadlines
            </Button>
            <button
              type="button"
              onClick={() => void reload()}
              className="btn btn-secondary btn-sm"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </>
        }
      />

      {error && <ErrorBanner message={error} onRetry={reload} />}
      {notice && <Notice tone="success">{notice}</Notice>}

      {loading ? (
        <LoadingSkeleton rows={4} height={88} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Parent Orders"
              value={scopedParents.length}
              icon={<Briefcase className="h-4 w-4" />}
              sublabel={`${scopedParents.filter((p) => p.status === "Active").length} active`}
            />
            <MetricCard
              label="Pending Agreements"
              value={pendingConfirmations}
              accent="accent"
              icon={<FileSignature className="h-4 w-4" />}
              sublabel="Awaiting mutual confirmation"
            />
            <MetricCard
              label="Dispute Escalations"
              value={decisions.filter((d) => d.disputeStatus === "OPEN").length}
              accent="caution"
              icon={<Scale className="h-4 w-4" />}
            />
            <MetricCard
              label="Overdue Reviews"
              value={overdueReviews}
              accent={overdueReviews > 0 ? "danger" : "default"}
              icon={<Clock className="h-4 w-4" />}
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-[0.95fr_1.05fr]">
            {/* Review queue */}
            <section className="panel p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
                  <ShieldCheck className="h-4 w-4 text-ink" />
                  Review Queue ({awaitingReview.length})
                </h2>
                <Link href="/verification" className="link text-xs">
                  Full verification matrix
                </Link>
              </div>

              {awaitingReview.length === 0 ? (
                <EmptyState
                  title="Nothing awaiting a founder verdict"
                  description="When a provider submits work on an assigned child order it appears here for independent review."
                />
              ) : (
                <div className="space-y-2.5">
                  {awaitingReview.map((childId) => {
                    const child = childById.get(childId);
                    if (!child) return null;
                    const parent = parentById.get(child.parent_id);
                    const isSelected = selectedChildId === childId;
                    return (
                      <div
                        key={childId}
                        className={`rounded-xl border p-4 transition ${
                          isSelected
                            ? "border-info-line bg-info-soft"
                            : "border-line bg-inset"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-ink">
                              Child #{child.id}
                            </span>
                            <span className="text-xs text-ink-3">
                              Parent #{child.parent_id}
                            </span>
                            <StatusBadge status={child.status} />
                          </div>
                          <span className="font-mono text-xs text-ok">
                            {child.budget_usdc} {resolveOrderAsset(child).code}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-3">
                          <span>
                            Provider{" "}
                            <span className="font-mono text-ink-2">
                              {shortAddress(child.provider)}
                            </span>
                            {parent && (
                              <>
                                {" "}
                                · approver{" "}
                                <span className="font-mono text-ink-2">
                                  {shortAddress(parent.approver)}
                                </span>
                              </>
                            )}
                          </span>
                          <HashChip hash={child.evidence_hash} label="hash" />
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => inspectChild(child.id)}
                            className={`btn btn-sm ${
                              isSelected ? "btn-primary" : "btn-secondary"
                            }`}
                          >
                            <FileCheck2 className="h-3.5 w-3.5" /> Inspect evidence
                          </button>
                          <Link href="/verification" className="btn btn-primary btn-sm">
                            Open verdict form
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Evidence inspector */}
            <section className="panel p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
                  <FileCheck2 className="h-4 w-4 text-ink" />
                  Evidence Inspector
                </h2>
                {children.length > 0 && (
                  <select
                    aria-label="Select child order for evidence inspection"
                    value={selectedChildId ?? ""}
                    onChange={(e) =>
                      inspectChild(e.target.value ? Number(e.target.value) : null)
                    }
                    className="select mt-0 w-56"
                  >
                    <option value="">Select child order…</option>
                    {children.map((c) => (
                      <option key={c.id} value={c.id}>
                        Child #{c.id} — {c.status}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {selectedChildId === null ? (
                <p className="text-xs text-ink-3">
                  Select a child order to inspect submitted evidence, verify integrity and
                  download artifacts.
                </p>
              ) : evidenceLoading ? (
                <LoadingSkeleton rows={2} height={64} />
              ) : evidenceError ? (
                <ErrorBanner message={evidenceError} onRetry={() => void loadEvidence(selectedChildId)} />
              ) : evidenceState ? (
                <div className="space-y-4">
                  <p className="text-xs leading-relaxed text-ink-3">
                    An on-chain evidence hash proves which bytes were referenced at ledger time.
                    It does not independently verify the truth or quality of a deliverable.
                  </p>
                  <div className="inset grid gap-2 p-4 text-xs sm:grid-cols-2">
                    <div className="flex justify-between gap-2">
                      <span className="text-ink-3">On-chain status</span>
                      <StatusBadge status={evidenceState.onchainStatus ?? "UNKNOWN"} />
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-ink-3">Submissions</span>
                      <span className="font-mono text-ink">
                        {evidenceState.submissionCount}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 sm:col-span-2">
                      <span className="text-ink-3">Anchored evidence hash</span>
                      <HashChip hash={evidenceState.onchainEvidenceHash} />
                    </div>
                  </div>

                  <div>
                    <p className="mb-2 text-xs font-semibold text-ink-3">
                      Assurance pipeline
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                      {evidenceState.assuranceStages.map((stage) => (
                        <div
                          key={stage.stage}
                          className={`rounded-lg border px-2.5 py-2 text-xs ${
                            stage.completed
                              ? "border-ok-line bg-ok-soft text-ok"
                              : "border-line bg-inset text-ink-3"
                          }`}
                        >
                          {stage.completed ? "✓ " : "○ "}
                          {stage.stage.replace(/_/g, " ")}
                        </div>
                      ))}
                    </div>
                  </div>

                  {verifyResult && (
                    <Notice tone={verifyResult.includes("WARNING") ? "danger" : "success"}>
                      {verifyResult}
                    </Notice>
                  )}

                  {evidenceState.records.length === 0 ? (
                    <p className="text-xs text-ink-3">
                      No off-chain evidence files have been uploaded for this child yet.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {evidenceState.records.map((rec) => (
                        <div key={rec.id} className="inset p-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[13px] font-medium text-ink">
                              {rec.title}{" "}
                              <span className="font-mono text-xs text-ink-3">
                                v{rec.version}
                              </span>
                            </span>
                            <StatusBadge status={rec.review_status} />
                          </div>
                          {rec.description && (
                            <p className="mt-1 text-xs text-ink-2">{rec.description}</p>
                          )}
                          <p className="mt-1.5 font-mono text-xs break-all text-ink-3">
                            {rec.sha256_hash}
                          </p>
                          <p className="mt-1 text-xs text-ink-3">
                            {rec.original_filename} · {formatBytes(rec.file_size_bytes)} ·{" "}
                            {new Date(rec.created_at).toLocaleString()}
                          </p>
                          <div className="mt-2.5 flex flex-wrap gap-2">
                            <Button
                              variant="success"
                              size="sm"
                              loading={busyEvidence === `verify-${rec.id}`}
                              onClick={() => void handleVerify(rec)}
                              icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                            >
                              Verify Hash
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              loading={busyEvidence === `download-${rec.id}`}
                              onClick={() => void handleDownload(rec)}
                              icon={<Download className="h-3.5 w-3.5" />}
                            >
                              Download
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}
            </section>
          </div>

          {/* Deadlines */}
          <section className="panel p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
                <Clock className="h-4 w-4 text-ink" />
                Active Deadlines (server UTC)
              </h2>
              <span className="text-xs text-ink-3">
                Silence never auto-approves subjective work — missed reviews escalate to dispute
                resolution.
              </span>
            </div>
            {deadlines.length === 0 ? (
              <p className="text-xs text-ink-3">No deadline events scheduled yet.</p>
            ) : (
              <div className="space-y-2">
                {deadlines.map((d) => (
                  <div
                    key={d.id}
                    className="inset flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                  >
                    <span className="text-ink">
                      Child #{d.childOnchainId} · {d.deadlineType}
                    </span>
                    <span className="font-mono text-xs text-ink-2">
                      {new Date(d.dueAt).toUTCString()}
                    </span>
                    <StatusBadge status={d.isOverdue ? "MISSED" : d.status} />
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Pending agreements */}
          {pendingConfirmations > 0 && (
            <section className="panel p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold tracking-tight text-ink">
                  Agreements awaiting confirmation ({pendingConfirmations})
                </h2>
                <Link href="/agreements" className="link text-xs">
                  Agreement Engine
                </Link>
              </div>
              <div className="space-y-2">
                {scopedAgreements
                  .filter((a) =>
                    ["proposed", "modification_requested", "amendment_proposed"].includes(a.status),
                  )
                  .map((ag) => {
                    const latest =
                      ag.versions.find((v) => v.version === ag.currentVersion) ??
                      ag.versions[ag.versions.length - 1];
                    return (
                      <Link
                        key={ag.id}
                        href="/agreements"
                        className="inset flex flex-wrap items-center justify-between gap-2 p-3.5 text-xs transition hover:border-info-line"
                      >
                        <span className="font-medium text-ink">
                          {latest?.title ?? "Agreement"}
                        </span>
                        <span className="flex items-center gap-2">
                          <span className="font-mono text-xs text-ink-3">
                            v{ag.currentVersion} · {shortAddress(ag.ownerAddress)} ↔{" "}
                            {shortAddress(ag.providerAddress)}
                          </span>
                          <StatusBadge status={ag.status} />
                        </span>
                      </Link>
                    );
                  })}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
