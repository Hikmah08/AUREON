"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Download,
  FileCheck2,
  FileUp,
  Link2,
  RefreshCw,
  ShieldAlert,
  Upload,
} from "lucide-react";
import { api, formatBytes, resolveOrderAsset, shortAddress } from "@/lib/api";
import type {
  ChildOrder,
  EvidenceChildResponse,
  EvidenceRecord,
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

const STAGES = [
  "evidence_submitted",
  "hash_recorded",
  "evidence_reviewed",
  "work_accepted",
  "payment_settled",
];

const MAX_CLIENT_BYTES = 10 * 1024 * 1024;

export default function EvidencePage() {
  const { address, authToken, connect, ensureAuth, openTxReview } = useWallet();
  const [children, setChildren] = useState<ChildOrder[]>([]);
  const [records, setRecords] = useState<EvidenceRecord[]>([]);
  const [allowedMimeTypes, setAllowedMimeTypes] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [childId, setChildId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [agreementVersion, setAgreementVersion] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);

  const [inspectChildId, setInspectChildId] = useState<number | null>(null);
  const [childEvidence, setChildEvidence] = useState<EvidenceChildResponse | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);

  const reload = useCallback(async () => {
    try {
      const [childList, evList] = await Promise.all([
        api.listChildren(),
        api.listEvidence(),
      ]);
      setChildren(Array.isArray(childList) ? childList : []);
      setRecords(Array.isArray(evList.records) ? evList.records : []);
      setAllowedMimeTypes(Array.isArray(evList.allowedMimeTypes) ? evList.allowedMimeTypes : []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load evidence data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([api.listChildren(), api.listEvidence()])
      .then(([childList, evList]) => {
        if (!active) return;
        setChildren(Array.isArray(childList) ? childList : []);
        setRecords(Array.isArray(evList.records) ? evList.records : []);
        setAllowedMimeTypes(Array.isArray(evList.allowedMimeTypes) ? evList.allowedMimeTypes : []);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load evidence.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authToken]);

  const selectedChild = useMemo(
    () => children.find((c) => String(c.id) === childId) ?? null,
    [children, childId],
  );

  const providerChildren = useMemo(
    () => (address ? children.filter((c) => c.provider === address) : []),
    [children, address],
  );

  const inspectableChildren = useMemo(
    () =>
      address
        ? children.filter(
            (c) =>
              c.provider === address ||
              records.some((r) => r.child_onchain_id === c.id),
          )
        : children,
    [children, address, records],
  );

  const loadChildEvidence = useCallback(async (id: number) => {
    setInspectLoading(true);
    try {
      const res = await api.getChildEvidence(id);
      if (res && typeof res === "object" && "records" in res) {
        setChildEvidence(res);
      } else {
        setChildEvidence(null);
      }
    } catch {
      setChildEvidence(null);
    } finally {
      setInspectLoading(false);
    }
  }, []);

  function selectInspectChild(value: string) {
    if (!value) {
      setInspectChildId(null);
      setChildEvidence(null);
      return;
    }
    const id = Number(value);
    setInspectChildId(id);
    void loadChildEvidence(id);
  }

  function handleFileChange(selected: File | null) {
    setFormError(null);
    if (!selected) {
      setFile(null);
      return;
    }
    if (allowedMimeTypes.length > 0 && !allowedMimeTypes.includes(selected.type)) {
      setFormError(
        `File type "${selected.type || "unknown"}" is not allowed. Accepted: ${allowedMimeTypes.join(", ")}.`,
      );
      setFile(null);
      return;
    }
    if (selected.size > MAX_CLIENT_BYTES) {
      setFormError(
        `File is ${formatBytes(selected.size)}; maximum upload size is ${formatBytes(MAX_CLIENT_BYTES)}.`,
      );
      setFile(null);
      return;
    }
    if (selected.size === 0) {
      setFormError("The selected file is empty.");
      setFile(null);
      return;
    }
    setFile(selected);
    if (!title) setTitle(selected.name);
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setNotice(null);
    if (!childId) {
      setFormError("Select an assigned child order.");
      return;
    }
    if (!file) {
      setFormError("Choose a deliverable file to upload.");
      return;
    }
    setUploading(true);
    setUploadProgress(0);
    try {
      let wallet = address;
      if (!wallet) {
        wallet = await connect();
        if (!wallet) {
          setFormError("Connect the provider wallet to upload evidence.");
          return;
        }
      }
      const token = await ensureAuth();
      if (!token) {
        setFormError("Wallet signature authentication is required to upload evidence.");
        return;
      }
      if (selectedChild && selectedChild.provider !== wallet) {
        setFormError(
          `Only the provider assigned to Child #${selectedChild.id} (${shortAddress(selectedChild.provider)}) may submit evidence.`,
        );
        return;
      }

      const fd = new FormData();
      fd.append("childId", childId);
      fd.append("submittedBy", wallet);
      fd.append("title", title.trim() || file.name);
      if (description.trim()) fd.append("description", description.trim());
      if (agreementVersion.trim()) fd.append("agreementVersion", agreementVersion.trim());
      fd.append("file", file);

      const saved = await api.uploadEvidence(fd, setUploadProgress);
      setTitle("");
      setDescription("");
      setAgreementVersion("");
      setFile(null);
      setUploadProgress(100);
      setNotice(
        `Evidence uploaded as v${saved.version}. SHA-256 ${saved.sha256_hash.slice(0, 20)}…. Anchor this hash on-chain via submit_work to bind it to the child order.`,
      );
      void reload();
      if (inspectChildId === saved.child_onchain_id) void loadChildEvidence(saved.child_onchain_id);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function handleVerify(id: string) {
    setError(null);
    setNotice(null);
    setBusy(`verify-${id}`);
    try {
      const res = await api.verifyEvidence(id);
      setNotice(
        res.fileIntegrityValid
          ? `File integrity verified · computed SHA-256 ${res.computedSha256.slice(0, 16)}… · on-chain match: ${
              res.matchesOnchainHash === null
                ? "no anchored hash yet"
                : res.matchesOnchainHash
                  ? "MATCH"
                  : "MISMATCH"
            }`
          : "WARNING: Stored file hash does not match the recorded digest.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setBusy(null);
    }
  }

  async function handleDownload(rec: EvidenceRecord) {
    setError(null);
    setBusy(`download-${rec.id}`);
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
      setError(err instanceof Error ? err.message : "Download failed.");
    } finally {
      setBusy(null);
    }
  }

  async function handleAnchor(rec: EvidenceRecord) {
    setError(null);
    if (!address) {
      setError("Connect the assigned provider wallet to anchor this evidence hash on-chain.");
      return;
    }
    setBusy(`anchor-${rec.id}`);
    try {
      const token = await ensureAuth();
      if (!token) {
        setError("Wallet signature authentication is required.");
        return;
      }
      const prepared = await api.prepareSubmitWork(
        rec.child_onchain_id,
        address,
        rec.sha256_hash,
      );
      const child = children.find((item) => item.id === rec.child_onchain_id);
      const asset = child ? resolveOrderAsset(child) : null;
      openTxReview({
        prepared,
        title: `Record evidence hash — Child #${rec.child_onchain_id}`,
        description: `Anchor SHA-256 digest ${rec.sha256_hash.slice(0, 16)}… on-chain via submit_work${
          asset ? ` for the ${asset.code} escrow assignment` : ""
        }. Select the exact file hash reviewed by the founder.`,
        childId: rec.child_onchain_id,
        ...(asset
          ? { assetCode: asset.code, assetTokenAddress: asset.token }
          : {}),
        onSuccess: () => {
          setNotice(
            `On-chain evidence hash recorded${asset ? ` for ${asset.code} assignment` : ""}.`,
          );
          void reload();
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to prepare submit_work transaction.");
    } finally {
      setBusy(null);
    }
  }

  const anchoredChildren = children.filter((c) => c.evidence_hash);

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Off-chain storage & cryptographic anchoring"
        title="Evidence & Verification"
        subtitle="Upload deliverable artifacts off-chain, generate SHA-256 digests, and anchor hashes on Stellar Soroban. Evidence is versioned per submission."
        actions={
          <button type="button" onClick={() => void reload()} className="btn btn-secondary btn-sm">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        }
      />

      {/* Pipeline legend */}
      <section className="panel p-5">
        <p className="mb-3 text-xs font-semibold text-ink-3">
          Verification pipeline — distinct assurance states
        </p>
        <div className="grid gap-2 sm:grid-cols-5">
          {STAGES.map((stage, idx) => (
            <div
              key={stage}
              className="flex items-center gap-2 rounded-lg border border-line bg-inset px-3 py-2 text-xs text-ink-2"
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-info-soft font-mono text-xs text-info">
                {idx + 1}
              </span>
              {stage.replace(/_/g, " ")}
            </div>
          ))}
        </div>
        <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-ink-3">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" />
          A blockchain hash proves that a specific byte sequence was referenced at ledger time.
          It does not independently verify the truth or quality of an off-chain deliverable.
        </p>
      </section>

      {error && <ErrorBanner message={error} onRetry={reload} />}
      {notice && <Notice tone="success">{notice}</Notice>}

      <div className="grid gap-6 xl:grid-cols-[1fr_0.95fr]">
        {/* Upload */}
        <form onSubmit={handleUpload} className="panel space-y-4 p-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
            <Upload className="h-4 w-4 text-ink" />
            Submit deliverable evidence
          </h2>
          <p className="text-xs leading-relaxed text-ink-3">
            Only the provider assigned to the chosen child order can upload evidence. Upload
            requires an authenticated wallet session (Ed25519 challenge signature).
          </p>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="label" htmlFor="ev-child">
                Child order
              </label>
              <select
                id="ev-child"
                value={childId}
                onChange={(e) => setChildId(e.target.value)}
                required
                className="select"
              >
                <option value="">Select child order…</option>
                {children.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    Child #{c.id} (Parent #{c.parent_id}) — {c.status}
                    {address && c.provider === address ? " · assigned to you" : ""}
                  </option>
                ))}
              </select>
              {selectedChild && address && selectedChild.provider !== address && (
                <p className="field-error">
                  Your wallet ({shortAddress(address)}) is not the provider for this child (
                  {shortAddress(selectedChild.provider)}).
                </p>
              )}
            </div>
            <div>
              <label className="label" htmlFor="ev-title">
                Title
              </label>
              <input
                id="ev-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Market research dataset v1"
                className="input"
              />
            </div>
          </div>

          <div>
            <label className="label" htmlFor="ev-description">
              Description
            </label>
            <textarea
              id="ev-description"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what this artifact demonstrates…"
              className="textarea"
            />
          </div>

          <div>
            <label className="label" htmlFor="ev-agreement">
              Agreement version (optional)
            </label>
            <input
              id="ev-agreement"
              type="number"
              min={1}
              value={agreementVersion}
              onChange={(e) => setAgreementVersion(e.target.value)}
              placeholder="e.g. 2"
              className="input input-mono w-40"
            />
          </div>

          <div>
            <label className="label" htmlFor="ev-file">
              Evidence file (PDF, JSON, CSV, TXT, MD, PNG, JPG, WEBP, ZIP — max 10 MB)
            </label>
            <input
              id="ev-file"
              type="file"
              onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
              className="input file:mr-3 file:rounded-md file:border-0 file:bg-track file:px-3 file:py-1.5 file:text-xs file:text-ink"
            />
            {file && (
              <p className="mt-2 flex items-center gap-2 text-xs text-ink-2">
                <FileCheck2 className="h-3.5 w-3.5 text-ok" />
                {file.name} · {formatBytes(file.size)} · {file.type || "unknown type"}
              </p>
            )}
          </div>

          {uploading && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-ink-2">
                <span>Uploading &amp; hashing…</span>
                <span className="font-mono">{uploadProgress}%</span>
              </div>
              <ProgressBar value={uploadProgress} />
            </div>
          )}

          {formError && (
            <div role="alert" className="rounded-lg bg-bad-soft p-3 text-xs text-bad">
              {formError}
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            loading={uploading}
            icon={<FileUp className="h-3.5 w-3.5" />}
          >
            {uploading ? "Uploading & Hashing…" : "Upload & Compute SHA-256"}
          </Button>
        </form>

        {/* Child evidence browser */}
        <section className="panel p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
              <FileCheck2 className="h-4 w-4 text-ink" />
              Version history by child order
            </h2>
            <select
              aria-label="Select child order to inspect evidence"
              value={inspectChildId ?? ""}
              onChange={(e) => selectInspectChild(e.target.value)}
              className="select mt-0 w-52"
            >
              <option value="">Select child order…</option>
              {inspectableChildren.map((c) => (
                <option key={c.id} value={c.id}>
                  Child #{c.id} — {c.status}
                </option>
              ))}
            </select>
          </div>

          {inspectChildId === null ? (
            <p className="text-xs text-ink-3">
              Select a child order to view its assurance stages, anchored hash and uploaded
              versions.
            </p>
          ) : inspectLoading ? (
            <LoadingSkeleton rows={2} height={64} />
          ) : childEvidence ? (
            <div className="space-y-4">
              <div className="inset grid gap-2 p-4 text-xs sm:grid-cols-2">
                <div className="flex justify-between gap-2">
                  <span className="text-ink-3">On-chain status</span>
                  <StatusBadge status={childEvidence.onchainStatus ?? "UNKNOWN"} />
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-ink-3">Submission count</span>
                  <span className="font-mono text-ink">
                    {childEvidence.submissionCount}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 sm:col-span-2">
                  <span className="text-ink-3">Anchored evidence hash</span>
                  <HashChip hash={childEvidence.onchainEvidenceHash} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                {childEvidence.assuranceStages.map((stage) => (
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

              {childEvidence.records.length === 0 ? (
                <p className="text-xs text-ink-3">
                  No off-chain evidence files exist for this child yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {childEvidence.records.map((rec) => (
                    <div key={rec.id} className="inset p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-ink">
                          {rec.title} <span className="font-mono text-ink-3">v{rec.version}</span>
                        </span>
                        <StatusBadge status={rec.review_status} />
                      </div>
                      {rec.description && (
                        <p className="mt-1 text-ink-2">{rec.description}</p>
                      )}
                      <p className="mt-1.5 font-mono text-xs break-all text-ink-3">
                        {rec.sha256_hash}
                      </p>
                      <p className="mt-1 text-xs text-ink-3">
                        {rec.original_filename} · {formatBytes(rec.file_size_bytes)} ·{" "}
                        {new Date(rec.created_at).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-ink-3">Evidence history is unavailable for this child.</p>
          )}
        </section>
      </div>

      {/* Uploaded records */}
      <section className="panel p-6">
        <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
          <FileCheck2 className="h-4 w-4 text-ink" />
          Uploaded off-chain evidence ({records.length})
        </h2>
        {loading && records.length === 0 ? (
          <LoadingSkeleton rows={3} height={72} />
        ) : records.length === 0 ? (
          <EmptyState
            title="No off-chain evidence files uploaded yet"
            description="Upload a deliverable above to compute its SHA-256 digest, verify integrity and anchor it on-chain."
          />
        ) : (
          <div className="space-y-2.5">
            {records.map((rec) => (
              <div
                key={rec.id}
                className="inset flex flex-wrap items-center justify-between gap-4 p-4"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-medium text-ink">{rec.title}</span>
                    <span className="chip">v{rec.version}</span>
                    <span className="text-xs text-info">
                      Child #{rec.child_onchain_id}
                    </span>
                    {rec.task_title && (
                      <span className="chip">Task: {rec.task_title}</span>
                    )}
                    <StatusBadge status={rec.review_status} />
                  </div>
                  <p className="mono-hash text-ink-3">SHA-256: {rec.sha256_hash}</p>
                  <p className="text-xs text-ink-3">
                    {rec.original_filename} · {formatBytes(rec.file_size_bytes)} ·{" "}
                    {shortAddress(rec.submitted_by)} · {new Date(rec.created_at).toLocaleString()}
                  </p>
                  {rec.onchain_tx_hash && (
                    <p className="text-xs text-ok">
                      On-chain record: <span className="font-mono">{shortAddress(rec.onchain_tx_hash)}</span>
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="success"
                    size="sm"
                    loading={busy === `verify-${rec.id}`}
                    onClick={() => void handleVerify(rec.id)}
                    icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                  >
                    Verify Hash
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={busy === `download-${rec.id}`}
                    onClick={() => void handleDownload(rec)}
                    icon={<Download className="h-3.5 w-3.5" />}
                  >
                    Download
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    loading={busy === `anchor-${rec.id}`}
                    onClick={() => void handleAnchor(rec)}
                    icon={<Link2 className="h-3.5 w-3.5" />}
                  >
                    Anchor On-Chain
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* On-chain anchored hashes */}
      <section className="panel p-6">
        <h2 className="mb-4 text-sm font-semibold tracking-tight text-ink">
          On-chain anchored evidence hashes ({anchoredChildren.length})
        </h2>
        {anchoredChildren.length === 0 ? (
          <p className="text-xs text-ink-3">
            No evidence hashes have been anchored to child orders yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {anchoredChildren.map((c) => (
              <div
                key={c.id}
                className="inset flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-ink">Child #{c.id}</span>
                    <StatusBadge status={c.status} />
                    <AddressChip address={c.provider} label="provider" />
                  </div>
                  <p className="mono-hash text-ink-2">{c.evidence_hash}</p>
                </div>
                <span className="text-xs text-ink-3">
                  Submission #{c.submission_count}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {providerChildren.length === 0 && address && (
        <Notice tone="info">
          No child orders are assigned to the connected wallet {shortAddress(address)}. Evidence
          uploads are restricted to the assigned provider for each child order.
        </Notice>
      )}

      <div className="text-xs text-ink-3">
        Evidence versions are immutable once uploaded. Supersede an artifact by uploading a new
        version and anchoring the new hash.
      </div>
    </div>
  );
}
