"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileSignature,
  GitCommitHorizontal,
  Plus,
  RefreshCw,
  Repeat,
  ShieldCheck,
} from "lucide-react";
import {
  api,
  formatAssetFromStroops,
  isValidStellarAddress,
  isPositiveAssetAmount,
  resolveAgreementAsset,
  resolveOrderAsset,
  shortAddress,
} from "@/lib/api";
import type { AgreementRecord, AssetCode, VerificationCategory } from "@/lib/types";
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

interface CriterionDraft {
  criterionKey: string;
  title: string;
  description: string;
  required: boolean;
}

const CRITERION_KEY_RE = /^[a-zA-Z0-9_-]{2,60}$/;

type ParentLookupState =
  | {
      key: string;
      status: "ready";
      assetCode: AssetCode;
      paymentAsset: string;
      owner: string;
      approver: string;
    }
  | {
      key: string;
      status: "error";
      error: string;
    };

export default function AgreementsPage() {
  const { address, authToken, ensureAuth } = useWallet();
  const [agreements, setAgreements] = useState<AgreementRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [parentId, setParentId] = useState("2");
  const [childId, setChildId] = useState("");
  const [providerAddr, setProviderAddr] = useState("");
  const [parentLookup, setParentLookup] = useState<ParentLookupState | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [deliverablesText, setDeliverablesText] = useState("Completed report\nSupporting evidence");
  const [criteria, setCriteria] = useState<CriterionDraft[]>([
    { criterionKey: "primary_requirement", title: "Primary requirement", description: "", required: true },
  ]);
  const [budget, setBudget] = useState("10");
  const [deadlineDays, setDeadlineDays] = useState("7");
  const [reviewHours, setReviewHours] = useState("120");
  const [revisionAllowance, setRevisionAllowance] = useState("2");
  const [category, setCategory] = useState<VerificationCategory>("research_analysis");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [amendTarget, setAmendTarget] = useState<AgreementRecord | null>(null);
  const [amendSummary, setAmendSummary] = useState("");
  const [amendDeadlineDays, setAmendDeadlineDays] = useState("");
  const [amendError, setAmendError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const list = await api.listAgreements();
      setAgreements(list);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load agreements.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .listAgreements()
      .then((list) => {
        if (active) {
          setAgreements(list);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load agreements.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authToken]);

  const parsedParentId = Number(parentId);
  const isValidParentId = Number.isSafeInteger(parsedParentId) && parsedParentId > 0;
  const parentLookupKey =
    createOpen && authToken && isValidParentId ? `${authToken}:${parsedParentId}` : null;
  const activeParentLookup =
    parentLookup && parentLookup.key === parentLookupKey ? parentLookup : null;
  const parentAssetCode = activeParentLookup?.status === "ready" ? activeParentLookup.assetCode : null;
  const parentPaymentAsset =
    activeParentLookup?.status === "ready" ? activeParentLookup.paymentAsset : null;
  const parentOwner = activeParentLookup?.status === "ready" ? activeParentLookup.owner : null;
  const parentApprover = activeParentLookup?.status === "ready" ? activeParentLookup.approver : null;
  const parentLoading = parentLookupKey !== null && activeParentLookup === null;
  const parentError =
    activeParentLookup?.status === "error" ? activeParentLookup.error : null;

  useEffect(() => {
    if (!parentLookupKey) return;
    const id = Number(parentId);
    let active = true;
    const timer = setTimeout(() => {
      api
        .getParent(id)
        .then((parent) => {
          if (!active) return;
          const asset = resolveOrderAsset(parent);
          setParentLookup({
            key: parentLookupKey,
            status: "ready",
            assetCode: asset.code,
            paymentAsset: asset.token,
            owner: parent.owner,
            approver: parent.approver,
          });
        })
        .catch((err) => {
          if (!active) return;
          setParentLookup({
            key: parentLookupKey,
            status: "error",
            error:
              err instanceof Error
                ? err.message
                : "Parent Order could not be loaded from the connected account.",
          });
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [parentLookupKey, parentId]);

  const sorted = useMemo(
    () => [...agreements].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
    [agreements],
  );

  async function handleConfirm(ag: AgreementRecord) {
    setError(null);
    setStatusMsg(null);
    setBusy(`confirm-${ag.id}`);
    try {
      const token = await ensureAuth();
      if (!token) throw new Error("Authenticate with your wallet first.");
      const updated = await api.confirmAgreement(ag.id, "Confirmed mutually.");
      setStatusMsg(
        `Confirmed agreement v${updated.currentVersion} as ${address ? shortAddress(address) : "party"}. Status: ${updated.status}.`,
      );
      void reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to confirm agreement.");
    } finally {
      setBusy(null);
    }
  }

  async function handleActivate(ag: AgreementRecord) {
    setError(null);
    setStatusMsg(null);
    setBusy(`activate-${ag.id}`);
    try {
      const token = await ensureAuth();
      if (!token) throw new Error("Authenticate with your wallet first.");
      const updated = await api.activateAgreement(
        ag.id,
        ag.childOnchainId ?? undefined,
      );
      setStatusMsg(
        updated.status === "active"
          ? `Agreement activated at v${updated.activeVersion}. Funding confirmed on-chain.`
          : `Activation evaluated. Current status: ${updated.status}.`,
      );
      void reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Activation failed.");
    } finally {
      setBusy(null);
    }
  }

  async function handleAmend(e: React.FormEvent) {
    e.preventDefault();
    if (!amendTarget) return;
    setAmendError(null);
    if (amendSummary.trim().length < 5) {
      setAmendError("Provide a change summary of at least 5 characters.");
      return;
    }
    setBusy(`amend-${amendTarget.id}`);
    try {
      const token = await ensureAuth();
      if (!token) throw new Error("Authenticate with your wallet first.");
      const payload: Parameters<typeof api.amendAgreement>[1] = {
        changeSummary: amendSummary.trim(),
      };
      if (amendDeadlineDays && Number(amendDeadlineDays) > 0) {
        payload.submissionDeadline = new Date(
          Date.now() + Number(amendDeadlineDays) * 86_400_000,
        ).toISOString();
      }
      const updated = await api.amendAgreement(amendTarget.id, payload);
      setStatusMsg(
        `Amendment proposed as v${updated.currentVersion}. Previous active terms remain in force until the other party confirms.`,
      );
      setAmendTarget(null);
      setAmendSummary("");
      setAmendDeadlineDays("");
      void reload();
    } catch (err) {
      setAmendError(err instanceof Error ? err.message : "Failed to amend agreement.");
    } finally {
      setBusy(null);
    }
  }

  function resetCreateForm() {
    setFormError(null);
    setTitle("");
    setDescription("");
    setProviderAddr("");
    setChildId("");
    setParentLookup(null);
    setCriteria([
      { criterionKey: "primary_requirement", title: "Primary requirement", description: "", required: true },
    ]);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setStatusMsg(null);

    if (!Number.isSafeInteger(Number(parentId)) || Number(parentId) <= 0) {
      setFormError("Parent on-chain ID must be a positive integer.");
      return;
    }
    if (!isValidStellarAddress(providerAddr)) {
      setFormError("Enter a valid provider Stellar address (G…).");
      return;
    }
    if (!address || !parentOwner || !parentApprover || !parentAssetCode || !parentPaymentAsset) {
      setFormError(
        parentLoading
          ? "Parent Order is still loading. Wait for the on-chain owner, approver and asset to resolve."
          : "Load a Parent Order owned by the connected wallet before proposing an agreement.",
      );
      return;
    }
    if (parentOwner !== address) {
      setFormError(
        `Only the on-chain owner of Parent Order #${parentId} (${shortAddress(parentOwner)}) may propose an agreement.`,
      );
      return;
    }
    if (title.trim().length < 3) {
      setFormError("Title must be at least 3 characters.");
      return;
    }
    if (description.trim().length < 10) {
      setFormError("Description must be at least 10 characters.");
      return;
    }
    if (!isPositiveAssetAmount(budget)) {
      setFormError(
        `Budget must be a positive ${parentAssetCode ?? "token"} amount with up to 7 decimals.`,
      );
      return;
    }
    const days = Number(deadlineDays);
    if (!Number.isFinite(days) || days < 1) {
      setFormError("Deadline must be at least 1 day from now.");
      return;
    }
    const deliverables = deliverablesText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (deliverables.length === 0 || deliverables.some((d) => d.length < 2)) {
      setFormError("Provide at least one deliverable (minimum 2 characters each).");
      return;
    }
    for (const [idx, c] of criteria.entries()) {
      if (!CRITERION_KEY_RE.test(c.criterionKey.trim())) {
        setFormError(
          `Criterion ${idx + 1}: key must be 2–60 characters using letters, numbers, underscore or hyphen.`,
        );
        return;
      }
      if (c.title.trim().length < 3) {
        setFormError(`Criterion ${idx + 1}: title must be at least 3 characters.`);
        return;
      }
      if (c.description.trim().length < 3) {
        setFormError(`Criterion ${idx + 1}: description must be at least 3 characters.`);
        return;
      }
    }

    setSaving(true);
    try {
      const wallet = address;
      const token = await ensureAuth();
      if (!token) {
        setFormError("Wallet connection and signature authentication are required.");
        return;
      }
      if (wallet !== parentOwner) {
        setFormError(
          `Only the on-chain owner of Parent Order #${parentId} may propose an agreement.`,
        );
        return;
      }
      const due = new Date(Date.now() + days * 86_400_000).toISOString();
      const created = await api.createAgreement({
        parentOnchainId: Number(parentId),
        childOnchainId: childId ? Number(childId) : null,
        ownerAddress: parentOwner,
        providerAddress: providerAddr.trim(),
        approverAddress: parentApprover,
        title: title.trim(),
        description: description.trim(),
        deliverables,
        acceptanceCriteria: criteria.map((c) => ({
          criterionKey: c.criterionKey.trim(),
          title: c.title.trim(),
          description: c.description.trim(),
          required: c.required,
        })),
        budgetUsdc: budget.trim(),
        paymentAsset: parentPaymentAsset,
        assetCode: parentAssetCode,
        submissionDeadline: due,
        reviewPeriodHours: Math.max(1, Number(reviewHours) || 120),
        revisionAllowance: Math.max(0, Number(revisionAllowance) || 0),
        verificationCategory: category,
      });
      setCreateOpen(false);
      resetCreateForm();
      setStatusMsg(
        `Agreement proposed for ${budget.trim()} ${parentAssetCode} (v1 hash ${created.currentAgreementHash.slice(0, 16)}…). Awaiting provider confirmation.`,
      );
      void reload();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to create agreement.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Mutual terms & immutability"
        title="Agreement Engine"
        subtitle="Structured, versioned, hash-anchored agreements requiring confirmation from both owner and provider before activation. Accepted criteria become the single source of truth for verification."
        actions={
          <>
            <button
              type="button"
              onClick={() => void reload()}
              className="btn btn-secondary btn-sm"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                resetCreateForm();
                setCreateOpen(true);
              }}
              className="btn btn-primary btn-sm"
            >
              <Plus className="h-3.5 w-3.5" />
              Propose Agreement
            </button>
          </>
        }
      />

      {error && <ErrorBanner message={error} onRetry={reload} />}
      {statusMsg && <Notice tone="success">{statusMsg}</Notice>}

      {loading && agreements.length === 0 ? (
        <LoadingSkeleton rows={3} height={160} />
      ) : agreements.length === 0 ? (
        <EmptyState
          title="No structured agreements proposed yet"
          description="Propose an agreement with deliverables, acceptance criteria and deadlines. Either party can confirm, amend or verify funding — but neither can unilaterally alter confirmed terms."
          icon={<FileSignature className="h-6 w-6" />}
          action={
            <button
              type="button"
              onClick={() => {
                resetCreateForm();
                setCreateOpen(true);
              }}
              className="btn btn-primary"
            >
              <Plus className="h-3.5 w-3.5" /> Propose Agreement
            </button>
          }
        />
      ) : (
        <div className="space-y-4">
          {sorted.map((ag) => {
            const latest =
              ag.versions.find((v) => v.version === ag.currentVersion) ??
              ag.versions[ag.versions.length - 1];
            if (!latest) return null;
            const ownerOk = ag.confirmations.some(
              (c) =>
                c.version === latest.version &&
                c.partyRole === "owner" &&
                c.action === "confirmed",
            );
            const providerOk = ag.confirmations.some(
              (c) =>
                c.version === latest.version &&
                c.partyRole === "provider" &&
                c.action === "confirmed",
            );
            const canConfirm =
              ag.status !== "active" && ag.status !== "completed" && ag.status !== "cancelled";
            const agreementAssetCode = resolveAgreementAsset(latest.paymentAsset);
            const isOpen = Boolean(expanded[ag.id]);
            const isParty = Boolean(
              address && (address === ag.ownerAddress || address === ag.providerAddress),
            );

            return (
              <article key={ag.id} className="panel p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <FileSignature className="h-4 w-4 text-ink" />
                      <h2 className="text-base font-semibold tracking-tight text-ink">
                        {latest.title}
                      </h2>
                      <StatusBadge status={ag.status} />
                      <span className="chip">
                        v{latest.version} · {latest.verificationCategory}
                      </span>
                    </div>
                    <p className="mt-2 max-w-2xl text-xs leading-relaxed text-ink-2">
                      {latest.description}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-semibold text-ink tabular-nums">
                      {formatAssetFromStroops(latest.budgetStroops, agreementAssetCode)}
                    </div>
                    <div className="mt-1 flex items-center justify-end gap-2 text-xs text-ink-3">
                      {ag.parentOnchainId > 0 && (
                        <Link href={`/orders/${ag.parentOnchainId}`} className="link">
                          Parent #{ag.parentOnchainId}
                        </Link>
                      )}
                      {ag.childOnchainId && (
                        <span className="font-mono">· Child #{ag.childOnchainId}</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-5 grid gap-3 border-t border-line pt-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <p className="text-ink-3">Owner ({ownerOk ? "Confirmed" : "Pending"})</p>
                    <div className="mt-1.5">
                      <AddressChip address={ag.ownerAddress} />
                    </div>
                  </div>
                  <div>
                    <p className="text-ink-3">
                      Provider ({providerOk ? "Confirmed" : "Pending"})
                    </p>
                    <div className="mt-1.5">
                      <AddressChip address={ag.providerAddress} />
                    </div>
                  </div>
                  <div>
                    <p className="text-ink-3">Submission deadline (UTC)</p>
                    <p className="mt-1.5 flex items-center gap-1.5 font-mono text-xs text-ink">
                      <Clock className="h-3 w-3 text-ink-3" />
                      {new Date(latest.submissionDeadline).toUTCString().slice(0, 22)}
                    </p>
                  </div>
                  <div>
                    <p className="text-ink-3">Agreement SHA-256</p>
                    <div className="mt-1.5">
                      <HashChip hash={ag.currentAgreementHash} />
                    </div>
                  </div>
                </div>

                <div className="mt-4 rounded-xl border border-line bg-inset p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-ink-3">
                      Acceptance criteria ({latest.acceptanceCriteria.length})
                    </p>
                    <p className="text-xs text-ink-3">
                      Deliverables: {latest.deliverables.join(", ")}
                    </p>
                  </div>
                  <ul className="mt-2.5 space-y-1.5 text-ink-2">
                    {latest.acceptanceCriteria.map((c) => (
                      <li key={c.criterionKey} className="flex flex-wrap gap-x-2 leading-relaxed">
                        <span className="font-mono text-info">{c.criterionKey}</span>
                        <span>
                          {c.title} — {c.description}
                        </span>
                        {!c.required && (
                          <span className="text-xs text-ink-3">optional</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                  <span className="text-xs text-ink-3">
                    Versions preserved: {ag.versions.length} · Confirmations:{" "}
                    {ag.confirmations.length}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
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
                    {canConfirm && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setAmendTarget(ag);
                          setAmendSummary("");
                          setAmendDeadlineDays("");
                          setAmendError(null);
                        }}
                        icon={<Repeat className="h-3.5 w-3.5" />}
                      >
                        Amend
                      </Button>
                    )}
                    {ag.status === "confirmed" && (
                      <Button
                        variant="success"
                        size="sm"
                        loading={busy === `activate-${ag.id}`}
                        onClick={() => void handleActivate(ag)}
                        icon={<ShieldCheck className="h-3.5 w-3.5" />}
                      >
                        Verify Funding &amp; Activate
                      </Button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setExpanded((prev) => ({ ...prev, [ag.id]: !prev[ag.id] }))
                      }
                      className="btn btn-ghost btn-sm"
                      aria-expanded={isOpen}
                    >
                      {isOpen ? (
                        <>
                          Hide history <ChevronUp className="h-3.5 w-3.5" />
                        </>
                      ) : (
                        <>
                          Versions &amp; audit <ChevronDown className="h-3.5 w-3.5" />
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {canConfirm && !isParty && (
                  <p className="mt-3 text-xs text-ink-3">
                    {address
                      ? "Connected wallet is not a party to this agreement. Confirmations and amendments require the owner or provider wallet."
                      : "Connect the owner or provider wallet to confirm or amend this agreement."}
                  </p>
                )}

                {isOpen && (
                  <div className="mt-5 space-y-4 border-t border-line pt-5">
                    <div>
                      <p className="mb-2.5 text-xs font-semibold text-ink-3">
                        Version history
                      </p>
                      <div className="space-y-2">
                        {ag.versions.map((v) => (
                          <div key={v.id} className="inset p-3.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="flex items-center gap-2 font-mono text-ink">
                                <GitCommitHorizontal className="h-3.5 w-3.5 text-info" />
                                v{v.version} · {v.title}
                              </span>
                              <span className="font-mono text-xs text-ink-3">
                                {new Date(v.createdAt).toLocaleString()}
                              </span>
                            </div>
                            <p className="mt-1.5 text-ink-2">
                              {v.changeSummary || "Initial proposal"}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-ink-3">
                              <span>
                                Proposed by <span className="font-mono">{shortAddress(v.proposedBy)}</span>
                              </span>
                              <HashChip hash={v.agreementHash} label="hash" />
                              <span>
                                Budget{" "}
                                {formatAssetFromStroops(
                                  v.budgetStroops,
                                  resolveAgreementAsset(v.paymentAsset),
                                )}
                              </span>
                              <span>
                                Review {v.reviewPeriodHours}h · revisions {v.revisionAllowance}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <p className="mb-2.5 text-xs font-semibold text-ink-3">
                        Confirmation &amp; amendment log
                      </p>
                      {ag.confirmations.length === 0 ? (
                        <p className="text-xs text-ink-3">No confirmations recorded yet.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {ag.confirmations.map((c) => (
                            <div
                              key={c.id}
                              className="inset flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                            >
                              <span className="text-ink-2">
                                <span className="font-mono">v{c.version}</span> · {c.partyRole}{" "}
                                <span className="text-ink-3">{c.action.replace(/_/g, " ")}</span>
                                {c.comment ? ` — “${c.comment}”` : ""}
                              </span>
                              <span className="font-mono text-xs text-ink-3">
                                {shortAddress(c.walletAddress)} ·{" "}
                                {new Date(c.createdAt).toLocaleString()}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Create modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Propose versioned child agreement"
        size="lg"
      >
        <form onSubmit={handleCreate} className="space-y-4 text-xs">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="ag-parent">
                Parent on-chain ID
              </label>
              <input
                id="ag-parent"
                value={parentId}
                onChange={(e) => {
                  setParentId(e.target.value);
                  setParentLookup(null);
                }}
                required
                inputMode="numeric"
                className="input input-mono"
              />
            </div>
            <div>
              <label className="label" htmlFor="ag-child">
                Child on-chain ID (optional)
              </label>
              <input
                id="ag-child"
                value={childId}
                onChange={(e) => setChildId(e.target.value)}
                inputMode="numeric"
                placeholder="Attach when child exists"
                className="input input-mono"
              />
            </div>
          </div>

          <div className="inset space-y-2 p-3 text-ink-2">
            <div>
              Connected wallet:{" "}
              <span className="font-mono text-ink">
                {address || "Not connected"}
              </span>
            </div>
            {!authToken ? (
              <p className="text-ink-3">
                Connect and authenticate your wallet to load the Parent Order&apos;s on-chain
                owner, approver and payment asset.
              </p>
            ) : parentLoading ? (
              <p className="text-ink-3">Loading Parent Order #{parentId} from chain…</p>
            ) : parentError ? (
              <p role="alert" className="text-bad">
                {parentError}
              </p>
            ) : parentOwner && parentApprover ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <span className="text-ink-3">On-chain owner: </span>
                  <AddressChip address={parentOwner} />
                </div>
                <div>
                  <span className="text-ink-3">On-chain approver: </span>
                  <AddressChip address={parentApprover} />
                </div>
                <div>
                  <span className="text-ink-3">Parent asset: </span>
                  <span className="font-mono font-semibold text-ink">
                    {parentAssetCode ?? "—"}
                  </span>
                </div>
                {address && parentOwner !== address && (
                  <p className="text-bad sm:col-span-2">
                    Connected wallet is not the on-chain owner of Parent Order #{parentId}.
                    Only {shortAddress(parentOwner)} may propose this agreement.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-ink-3">
                Enter a Parent Order ID owned by the connected wallet to load its on-chain
                owner, approver and asset.
              </p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="ag-provider">
                Provider wallet (G…)
              </label>
              <input
                id="ag-provider"
                value={providerAddr}
                onChange={(e) => setProviderAddr(e.target.value)}
                required
                placeholder="G..."
                spellCheck={false}
                className="input input-mono"
              />
            </div>
            <div>
              <label className="label" htmlFor="ag-approver">
                Approver wallet (from on-chain Parent Order)
              </label>
              <input
                id="ag-approver"
                value={parentApprover ?? ""}
                readOnly
                placeholder="Loaded from Parent Order"
                spellCheck={false}
                className="input input-mono"
                aria-readonly="true"
              />
            </div>
          </div>

          <div>
            <label className="label" htmlFor="ag-title">
              Title
            </label>
            <input
              id="ag-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              placeholder="Research brief: market structure analysis"
              className="input"
            />
          </div>

          <div>
            <label className="label" htmlFor="ag-description">
              Description
            </label>
            <textarea
              id="ag-description"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
              placeholder="Describe the work, context and what success means…"
              className="input textarea"
            />
          </div>

          <div>
            <label className="label" htmlFor="ag-deliverables">
              Deliverables (one per line)
            </label>
            <textarea
              id="ag-deliverables"
              rows={2}
              value={deliverablesText}
              onChange={(e) => setDeliverablesText(e.target.value)}
              required
              className="input textarea"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <p className="label">Acceptance criteria</p>
              <button
                type="button"
                onClick={() =>
                  setCriteria((prev) => [
                    ...prev,
                    { criterionKey: "", title: "", description: "", required: true },
                  ])
                }
                className="btn btn-ghost btn-sm"
              >
                <Plus className="h-3 w-3" /> Add criterion
              </button>
            </div>
            <div className="mt-2 space-y-2.5">
              {criteria.map((c, idx) => (
                <div key={idx} className="rounded-xl border border-line bg-inset p-3">
                  <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                    <div>
                      <label className="label" htmlFor={`crit-key-${idx}`}>
                        Key
                      </label>
                      <input
                        id={`crit-key-${idx}`}
                        value={c.criterionKey}
                        onChange={(e) =>
                          setCriteria((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, criterionKey: e.target.value } : row,
                            ),
                          )
                        }
                        placeholder="sources_verified"
                        className="input input-mono"
                      />
                    </div>
                    <div>
                      <label className="label" htmlFor={`crit-title-${idx}`}>
                        Title
                      </label>
                      <input
                        id={`crit-title-${idx}`}
                        value={c.title}
                        onChange={(e) =>
                          setCriteria((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, title: e.target.value } : row,
                            ),
                          )
                        }
                        placeholder="Primary sources verified"
                        className="input"
                      />
                    </div>
                    <div className="flex items-end gap-2 pb-1">
                      <label className="flex items-center gap-1.5 text-xs text-ink-2">
                        <input
                          type="checkbox"
                          checked={c.required}
                          onChange={(e) =>
                            setCriteria((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, required: e.target.checked } : row,
                              ),
                            )
                          }
                          className="checkbox"
                        />
                        Required
                      </label>
                      {criteria.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setCriteria((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="btn btn-ghost btn-sm text-bad"
                          aria-label={`Remove criterion ${idx + 1}`}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="mt-2">
                    <label className="label" htmlFor={`crit-desc-${idx}`}>
                      Description
                    </label>
                    <input
                      id={`crit-desc-${idx}`}
                      value={c.description}
                      onChange={(e) =>
                        setCriteria((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, description: e.target.value } : row,
                          ),
                        )
                      }
                      placeholder="What evidence satisfies this criterion?"
                      className="input"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="ag-budget">
                Budget ({parentAssetCode ?? "Parent Order asset"})
              </label>
              <input
                id="ag-budget"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                required
                inputMode="decimal"
                className="input input-mono"
              />
              <p className="field-hint">
                {parentAssetCode
                  ? `Inherited from Parent Order #${parentId || "—"}: amounts, payloads and confirmations use ${parentAssetCode}. Mismatched assets are rejected.`
                  : "Load a Parent Order to derive whether the budget is XLM or USDC. Assets are never mixed or silently converted."}
              </p>
            </div>
            <div>
              <label className="label" htmlFor="ag-days">
                Deadline (days from now)
              </label>
              <input
                id="ag-days"
                type="number"
                min={1}
                value={deadlineDays}
                onChange={(e) => setDeadlineDays(e.target.value)}
                required
                className="input input-mono"
              />
            </div>
            <div>
              <label className="label" htmlFor="ag-category">
                Verification category
              </label>
              <select
                id="ag-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as VerificationCategory)}
                className="select"
              >
                <option value="software_development">Software development</option>
                <option value="research_analysis">Research &amp; analysis</option>
                <option value="content_writing">Content writing</option>
                <option value="design">Design</option>
                <option value="general">General</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="ag-review">
                Review period (hours)
              </label>
              <input
                id="ag-review"
                type="number"
                min={1}
                value={reviewHours}
                onChange={(e) => setReviewHours(e.target.value)}
                className="input input-mono"
              />
            </div>
            <div>
              <label className="label" htmlFor="ag-revisions">
                Revision allowance
              </label>
              <input
                id="ag-revisions"
                type="number"
                min={0}
                value={revisionAllowance}
                onChange={(e) => setRevisionAllowance(e.target.value)}
                className="input input-mono"
              />
            </div>
          </div>

          {formError && (
            <div role="alert" className="rounded-lg bg-bad-soft p-3 text-bad">
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="btn btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn btn-primary">
              {saving ? "Proposing…" : "Propose Agreement"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Amend modal */}
      <Modal
        open={Boolean(amendTarget)}
        onClose={() => setAmendTarget(null)}
        title="Propose agreement amendment"
      >
        <form onSubmit={handleAmend} className="space-y-4 text-xs">
          <p className="leading-relaxed text-ink-2">
            An amendment creates a new version with a new canonical hash. Until the other party
            confirms, the currently active version remains in force and cannot be modified
            unilaterally.
          </p>
          <div>
            <label className="label" htmlFor="amend-summary">
              Change summary
            </label>
            <textarea
              id="amend-summary"
              rows={2}
              value={amendSummary}
              onChange={(e) => setAmendSummary(e.target.value)}
              required
              placeholder="Extend deadline by 48 hours for source verification…"
              className="input textarea"
            />
          </div>
          <div>
            <label className="label" htmlFor="amend-days">
              New submission deadline (days from now, optional)
            </label>
            <input
              id="amend-days"
              type="number"
              min={1}
              value={amendDeadlineDays}
              onChange={(e) => setAmendDeadlineDays(e.target.value)}
              placeholder="Leave blank to keep current deadline"
              className="input input-mono"
            />
          </div>
          {amendError && (
            <div role="alert" className="rounded-lg bg-bad-soft p-3 text-bad">
              {amendError}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAmendTarget(null)}
              className="btn btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={busy?.startsWith("amend-")} className="btn btn-primary">
              {busy?.startsWith("amend-") ? "Proposing…" : "Propose Amendment"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
