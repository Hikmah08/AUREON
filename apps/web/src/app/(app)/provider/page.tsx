"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  FileCheck2,
  FileSignature,
  RefreshCw,
  Scale,
  Upload,
  UserCheck,
  Wallet,
} from "lucide-react";
import {
  api,
  ASSET_CODES,
  formatAssetFromStroops,
  resolveAgreementAsset,
  resolveOrderAsset,
  shortAddress,
} from "@/lib/api";
import type {
  AgreementRecord,
  AssetCode,
  ChildOrder,
  DeadlineItem,
  EvidenceRecord,
} from "@/lib/types";
import { useWallet } from "@/components/WalletProvider";
import {
  Button,
  EmptyState,
  ErrorBanner,
  HashChip,
  LoadingSkeleton,
  MetricCard,
  Modal,
  Notice,
  PageHeader,
  StatusBadge,
} from "@/components/ui";

export default function ProviderDeskPage() {
  const { address, authToken, ensureAuth, openTxReview } = useWallet();
  const [children, setChildren] = useState<ChildOrder[]>([]);
  const [agreements, setAgreements] = useState<AgreementRecord[]>([]);
  const [deadlines, setDeadlines] = useState<DeadlineItem[]>([]);
  const [evidence, setEvidence] = useState<EvidenceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [disputeChild, setDisputeChild] = useState<ChildOrder | null>(null);
  const [disputeReason, setDisputeReason] = useState("");
  const [disputeEvidenceIds, setDisputeEvidenceIds] = useState<string[]>([]);
  const [disputeError, setDisputeError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [c, a, d, e] = await Promise.all([
        api.listChildren(),
        api.listAgreements(),
        api.getDeadlines().catch(() => ({ serverUtcNow: "", events: [], timeouts: [] })),
        api.listEvidence().catch(() => ({ records: [], allowedMimeTypes: [] })),
      ]);
      setChildren(c);
      setAgreements(a);
      setDeadlines(d.events);
      setEvidence(e.records);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load provider workspace.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.listChildren(),
      api.listAgreements(),
      api.getDeadlines().catch(() => ({ serverUtcNow: "", events: [], timeouts: [] })),
      api.listEvidence().catch(() => ({ records: [], allowedMimeTypes: [] })),
    ])
      .then(([c, a, d, e]) => {
        if (!active) return;
        setChildren(c);
        setAgreements(a);
        setDeadlines(d.events);
        setEvidence(e.records);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load provider workspace.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authToken]);

  const scopedChildren = useMemo(
    () => (address ? children.filter((c) => c.provider === address) : children),
    [children, address],
  );
  const scopedAgreements = useMemo(
    () => (address ? agreements.filter((a) => a.providerAddress === address) : agreements),
    [agreements, address],
  );
  const scopedChildIds = useMemo(
    () => new Set(scopedChildren.map((c) => c.id)),
    [scopedChildren],
  );
  const scopedDeadlines = useMemo(
    () => (address ? deadlines.filter((d) => scopedChildIds.has(d.childOnchainId)) : deadlines),
    [deadlines, address, scopedChildIds],
  );

  const activeWork = scopedChildren.filter(
    (c) => !["Settled", "Cancelled"].includes(c.status),
  ).length;
  const awaitingConfirmation = scopedAgreements.filter((a) =>
    ["proposed", "modification_requested", "amendment_proposed"].includes(a.status),
  ).length;
  const settledByAsset = scopedChildren.reduce(
    (totals, c) => {
      const { code } = resolveOrderAsset(c);
      totals[code] += Number(c.settled_amount_usdc);
      return totals;
    },
    { USDC: 0, XLM: 0 } as Record<AssetCode, number>,
  );
  const settledSummary =
    ASSET_CODES.filter(
      (code) =>
        settledByAsset[code] > 0 ||
        scopedChildren.some((c) => resolveOrderAsset(c).code === code),
    )
      .map((code) => `${settledByAsset[code].toFixed(2)} ${code} settled`)
      .join(" · ") || "0.00 USDC settled";
  const rejectedChildren = scopedChildren.filter((c) => c.status === "Rejected");

  const childEvidence = useMemo(
    () => (disputeChild ? evidence.filter((e) => e.child_onchain_id === disputeChild.id) : []),
    [evidence, disputeChild],
  );

  async function handleConfirm(ag: AgreementRecord) {
    setError(null);
    setNotice(null);
    setBusy(`confirm-${ag.id}`);
    try {
      const token = await ensureAuth();
      if (!token) throw new Error("Authenticate with your provider wallet first.");
      const updated = await api.confirmAgreement(ag.id, "Confirmed as provider.");
      setNotice(
        `Agreement confirmed at v${updated.currentVersion}. Status: ${updated.status}.`,
      );
      void reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to confirm agreement.");
    } finally {
      setBusy(null);
    }
  }

  function openDispute(child: ChildOrder) {
    setDisputeChild(child);
    setDisputeReason("");
    setDisputeEvidenceIds([]);
    setDisputeError(null);
  }

  async function handleRaiseDispute(e: React.FormEvent) {
    e.preventDefault();
    if (!disputeChild) return;
    setDisputeError(null);
    if (disputeReason.trim().length < 5) {
      setDisputeError("Provide a dispute explanation of at least 5 characters.");
      return;
    }
    setBusy("raise-dispute");
    try {
      const wallet = address;
      if (!wallet) {
        setDisputeError("Connect the provider wallet assigned to this child order.");
        return;
      }
      const token = await ensureAuth();
      if (!token) {
        setDisputeError("Wallet signature authentication is required.");
        return;
      }
      const prepared = await api.prepareRaiseDispute(
        disputeChild.id,
        wallet,
        disputeReason.trim(),
        disputeEvidenceIds,
      );
      const child = disputeChild;
      setDisputeChild(null);
      const asset = resolveOrderAsset(child);
      openTxReview({
        prepared,
        title: `Raise dispute — Child #${child.id}`,
        description: `Record a provider dispute for Child #${child.id} (${child.budget_usdc} ${asset.code} budget). The dispute workflow record is only created after Stellar confirms the transaction.`,
        parentId: child.parent_id,
        childId: child.id,
        assetCode: asset.code,
        assetTokenAddress: asset.token,
        amountDisplay: `${child.budget_usdc} ${asset.code}`,
        onSuccess: () => {
          setNotice(`Dispute confirmed on-chain for Child #${child.id} (${asset.code} escrow).`);
          void reload();
        },
      });
    } catch (err) {
      setDisputeError(err instanceof Error ? err.message : "Failed to prepare dispute.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Contributor & agent workspace"
        title="Provider Desk"
        subtitle={
          address
            ? `Scoped to provider wallet ${shortAddress(address)}. Review proposed terms, submit deliverables, track verification and challenge unfair rejections.`
            : "Showing all workspace records. Connect your wallet to scope assignments, agreements and payments."
        }
        actions={
          <>
            <Link href="/evidence" className="btn btn-primary btn-sm">
              <Upload className="h-3.5 w-3.5" />
              Submit Evidence
            </Link>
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
              label="Assigned Orders"
              value={scopedChildren.length}
              icon={<UserCheck className="h-4 w-4" />}
              sublabel={settledSummary}
            />
            <MetricCard
              label="Active Assignments"
              value={activeWork}
              accent="accent"
              icon={<FileCheck2 className="h-4 w-4" />}
            />
            <MetricCard
              label="Pending Confirmations"
              value={awaitingConfirmation}
              accent="caution"
              icon={<FileSignature className="h-4 w-4" />}
              sublabel="Agreements awaiting your signature"
            />
            <MetricCard
              label="Deadlines Tracked"
              value={scopedDeadlines.length}
              icon={<Clock className="h-4 w-4" />}
              sublabel={`${scopedDeadlines.filter((d) => d.isOverdue).length} overdue`}
            />
          </div>

          {/* Agreement confirmations */}
          <section className="panel p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
                <FileSignature className="h-4 w-4 text-ink" />
                Agreements awaiting provider confirmation ({awaitingConfirmation})
              </h2>
              <Link href="/agreements" className="link text-xs">
                Agreement Engine
              </Link>
            </div>
            {scopedAgreements.length === 0 ? (
              <EmptyState
                title="No agreements proposed to this provider yet"
                description="When an owner proposes versioned terms, they appear here for your review and confirmation."
              />
            ) : (
              <div className="space-y-2.5">
                {scopedAgreements.map((ag) => {
                  const latest =
                    ag.versions.find((v) => v.version === ag.currentVersion) ??
                    ag.versions[ag.versions.length - 1];
                  if (!latest) return null;
                  const providerOk = ag.confirmations.some(
                    (c) =>
                      c.version === latest.version &&
                      c.partyRole === "provider" &&
                      c.action === "confirmed",
                  );
                  const ownerOk = ag.confirmations.some(
                    (c) =>
                      c.version === latest.version &&
                      c.partyRole === "owner" &&
                      c.action === "confirmed",
                  );
                  const canConfirm =
                    !providerOk &&
                    ["proposed", "modification_requested", "amendment_proposed"].includes(
                      ag.status,
                    );
                  return (
                    <div key={ag.id} className="inset p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-ink">
                              {latest.title}
                            </span>
                            <StatusBadge status={ag.status} />
                            <span className="chip">v{latest.version}</span>
                          </div>
                          <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-ink-2">
                            {latest.description}
                          </p>
                        </div>
                        <span className="text-sm font-semibold text-ink tabular-nums">
                          {formatAssetFromStroops(
                            latest.budgetStroops,
                            resolveAgreementAsset(latest.paymentAsset),
                          )}
                        </span>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 text-xs">
                        <div className="flex flex-wrap items-center gap-3 text-ink-3">
                          <span>
                            Owner ({ownerOk ? "Confirmed" : "Pending"}){" "}
                            {shortAddress(ag.ownerAddress)}
                          </span>
                          <span>
                            You ({providerOk ? "Confirmed" : "Pending"})
                          </span>
                          <span>
                            Deadline{" "}
                            <span className="font-mono text-ink-2">
                              {new Date(latest.submissionDeadline).toUTCString().slice(0, 22)}
                            </span>
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {canConfirm && (
                            <Button
                              variant="primary"
                              size="sm"
                              loading={busy === `confirm-${ag.id}`}
                              onClick={() => void handleConfirm(ag)}
                              icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                            >
                              Confirm v{latest.version}
                            </Button>
                          )}
                          <Link href="/agreements" className="btn btn-secondary btn-sm">
                            View terms
                          </Link>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {latest.acceptanceCriteria.map((c) => (
                          <span key={c.criterionKey} className="chip">
                            {c.criterionKey}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Assignments */}
          <section className="panel p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
                <FileCheck2 className="h-4 w-4 text-ink" />
                Assignments &amp; payment tracking ({scopedChildren.length})
              </h2>
              <Link href="/children" className="link text-xs">
                Manage child orders
              </Link>
            </div>
            {scopedChildren.length === 0 ? (
              <EmptyState
                title="No assignments found"
                description={
                  address
                    ? "No child orders are assigned to the connected provider wallet."
                    : "Connect a provider wallet to scope assignments."
                }
              />
            ) : (
              <div className="space-y-2.5">
                {scopedChildren.map((child) => (
                  <div key={child.id} className="inset p-4">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="text-sm font-semibold text-ink">
                          Child #{child.id}
                        </span>
                        <Link
                          href={`/orders/${child.parent_id}`}
                          className="link text-xs"
                        >
                          Parent #{child.parent_id}
                        </Link>
                        <StatusBadge status={child.status} />
                        <HashChip hash={child.evidence_hash} label="evidence" />
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <span className="text-ink tabular-nums">
                          {child.budget_usdc} {resolveOrderAsset(child).code}
                        </span>
                        <span className="text-ink tabular-nums">
                          settled {child.settled_amount_usdc}{" "}
                          {resolveOrderAsset(child).code}
                        </span>
                      </div>
                    </div>

                    {(child.rejection_reason || child.dispute_reason) && (
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {child.rejection_reason && (
                          <p className="rounded-lg bg-bad-soft p-2.5 text-xs text-bad">
                            <span className="font-semibold">Rejection:</span>{" "}
                            {child.rejection_reason}
                          </p>
                        )}
                        {child.dispute_reason && (
                          <p className="rounded-lg bg-warn-soft p-2.5 text-xs text-warn">
                            <span className="font-semibold">Dispute:</span>{" "}
                            {child.dispute_reason}
                          </p>
                        )}
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                      {!["Settled", "Cancelled", "Disputed"].includes(child.status) && (
                        <Link href="/evidence" className="btn btn-secondary btn-sm">
                          <Upload className="h-3.5 w-3.5" />
                          Upload evidence / anchor hash
                        </Link>
                      )}
                      {child.status === "Rejected" && (
                        <Button
                          variant="warning"
                          size="sm"
                          onClick={() => openDispute(child)}
                          icon={<Scale className="h-3.5 w-3.5" />}
                        >
                          Raise Dispute
                        </Button>
                      )}
                      {child.status === "Disputed" && (
                        <Link href="/disputes" className="btn btn-warning btn-sm">
                          View dispute
                        </Link>
                      )}
                      {child.status === "Settled" && (
                        <span className="inline-flex items-center gap-1.5 text-xs text-ok">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Payment settled on-chain ({child.settled_amount_usdc}{" "}
                          {resolveOrderAsset(child).code})
                        </span>
                      )}
                      <Link href="/children" className="btn btn-ghost btn-sm">
                        Manage submission
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Deadlines */}
          <section className="panel p-6">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
              <Clock className="h-4 w-4 text-ink" />
              Deadlines on your assignments
            </h2>
            {scopedDeadlines.length === 0 ? (
              <p className="text-xs text-ink-3">No deadline events recorded for your work.</p>
            ) : (
              <div className="space-y-2">
                {scopedDeadlines.map((d) => (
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

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-3">
            <span className="inline-flex items-center gap-2">
              <Wallet className="h-3.5 w-3.5" />
              Payments settle directly from the Soroban contract to the recorded provider wallet.
            </span>
            <span>
              {rejectedChildren.length > 0
                ? `${rejectedChildren.length} rejected assignment${rejectedChildren.length === 1 ? "" : "s"} can be challenged through dispute resolution.`
                : "Matching rejections never confiscate escrowed funds."}
            </span>
          </div>
        </>
      )}

      {/* Raise dispute modal */}
      <Modal
        open={Boolean(disputeChild)}
        onClose={() => setDisputeChild(null)}
        title={disputeChild ? `Raise dispute — Child #${disputeChild.id}` : "Raise dispute"}
      >
        <form onSubmit={handleRaiseDispute} className="space-y-4">
          <div className="inset p-3 text-xs text-ink-2">
            <p>
              <span className="text-ink-3">Rejection reason: </span>
              {disputeChild?.rejection_reason || "—"}
            </p>
            <p className="mt-1">
              <span className="text-ink-3">Provider wallet: </span>
              <span className="font-mono text-ink">
                {disputeChild?.provider ? shortAddress(disputeChild.provider) : "—"}
              </span>
            </p>
            {disputeChild && (
              <p className="mt-1">
                <span className="text-ink-3">Disputed escrow: </span>
                <span className="font-mono text-ink">
                  {disputeChild.budget_usdc} {resolveOrderAsset(disputeChild).code}
                </span>
              </p>
            )}
          </div>

          <div>
            <label className="label" htmlFor="dispute-reason">
              Dispute explanation
            </label>
            <textarea
              id="dispute-reason"
              rows={4}
              required
              value={disputeReason}
              onChange={(e) => setDisputeReason(e.target.value)}
              placeholder="Explain why the rejection should be reviewed, referencing the acceptance criteria and evidence…"
              className="textarea"
            />
          </div>

          {childEvidence.length > 0 && (
            <div>
              <p className="label">Attach evidence references (optional)</p>
              <div className="mt-1.5 space-y-1.5">
                {childEvidence.map((ev) => (
                  <label
                    key={ev.id}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-inset px-3 py-2 text-xs text-ink-2"
                  >
                    <input
                      type="checkbox"
                      checked={disputeEvidenceIds.includes(ev.id)}
                      onChange={(e) =>
                        setDisputeEvidenceIds((prev) =>
                          e.target.checked
                            ? [...prev, ev.id]
                            : prev.filter((id) => id !== ev.id),
                        )
                      }
                      className="checkbox"
                    />
                    <span>
                      {ev.title}{" "}
                      <span className="font-mono text-xs text-ink-3">
                        v{ev.version} · {ev.sha256_hash.slice(0, 10)}…
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {disputeError && (
            <div role="alert" className="rounded-lg bg-bad-soft p-3 text-xs text-bad">
              {disputeError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDisputeChild(null)}
              className="btn btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={busy === "raise-dispute"} className="btn btn-warning">
              {busy === "raise-dispute" ? "Preparing…" : "Prepare Dispute Transaction"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
