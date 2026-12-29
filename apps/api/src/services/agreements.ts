import crypto from "node:crypto";
import {
  appendAuditEvent,
  getAgreementRecordByChildId,
  getAgreementRecordById,
  listAgreementRecords,
  saveAgreementConfirmationRecord,
  saveAgreementRecord,
  saveAgreementVersionRecord,
  saveDeadlineEvent,
} from "../db/workflowStore.js";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../utils/errors.js";
import { parseAmountToStroops } from "../utils/money.js";
import { getConfig } from "../config/env.js";
import {
  resolveAgreementPaymentAsset,
  type SelectedAsset,
} from "../blockchain/assets.js";
import type {
  AcceptanceCriterion,
  AgreementConfirmation,
  AgreementRecord,
  AgreementVersion,
  DisputePolicy,
  VerificationCategory,
  VerificationConfig,
} from "./agreementTypes.js";

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalize((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

/**
 * Computes a deterministic SHA-256 hash over the immutable commercial terms of an agreement version.
 * This hash can be anchored on Stellar without leaking private agreement text on-chain.
 */
export function computeAgreementHash(terms: {
  parentOnchainId: number;
  ownerAddress: string;
  providerAddress: string;
  approverAddress: string;
  version: number;
  title: string;
  description: string;
  deliverables: string[];
  acceptanceCriteria: AcceptanceCriterion[];
  budgetStroops: string;
  paymentAsset: string;
  startDate: string;
  submissionDeadline: string;
  reviewPeriodHours: number;
  revisionAllowance: number;
  revisionWindowHours: number;
  verificationCategory: VerificationCategory;
  verificationConfig: VerificationConfig;
  disputePolicy: DisputePolicy;
}): string {
  const canonicalJson = JSON.stringify(canonicalize(terms));
  return crypto.createHash("sha256").update(canonicalJson, "utf8").digest("hex");
}

export interface CreateAgreementInput {
  parentOnchainId: number;
  childOnchainId?: number | null | undefined;
  ownerAddress: string;
  providerAddress: string;
  approverAddress: string;
  title: string;
  description: string;
  deliverables: string[];
  acceptanceCriteria: AcceptanceCriterion[];
  budgetUsdc?: string | undefined;
  budgetStroops?: string | undefined;
  paymentAsset?: string | undefined;
  assetCode?: string | undefined;
  /** Authoritative on-chain Parent Order asset, used by the API route. */
  parentAsset?: SelectedAsset | undefined;
  startDate?: string | undefined;
  submissionDeadline: string;
  reviewPeriodHours?: number | undefined;
  revisionAllowance?: number | undefined;
  revisionWindowHours?: number | undefined;
  verificationCategory?: VerificationCategory | undefined;
  verificationConfig?: Partial<VerificationConfig> | undefined;
  disputePolicy?: Partial<DisputePolicy> | undefined;
}

export function assertAgreementParentIdentity(
  parent: { owner: string; approver: string },
  identities: { ownerAddress: string; approverAddress?: string | null | undefined },
): { ownerAddress: string; approverAddress: string } {
  const approverAddress =
    identities.approverAddress?.trim() || parent.approver;
  if (
    parent.owner !== identities.ownerAddress ||
    parent.approver !== approverAddress
  ) {
    throw new ForbiddenError(
      "Agreement owner and approver must match the on-chain parent owner and approver.",
    );
  }
  return { ownerAddress: parent.owner, approverAddress: parent.approver };
}

export async function createAgreement(
  input: CreateAgreementInput,
  actorAddress: string,
): Promise<AgreementRecord> {
  if (actorAddress !== input.ownerAddress) {
    throw new ForbiddenError("Only the project owner wallet may create and propose an agreement.");
  }

  const config = getConfig();
  const budgetStroops = input.budgetStroops
    ? BigInt(input.budgetStroops).toString()
    : input.budgetUsdc
      ? parseAmountToStroops(input.budgetUsdc).toString()
      : null;

  if (!budgetStroops || BigInt(budgetStroops) <= 0n) {
    throw new ValidationError("Agreement budget must be greater than zero.");
  }

  const startDate = input.startDate
    ? new Date(input.startDate).toISOString()
    : new Date().toISOString();
  const submissionDeadline = new Date(input.submissionDeadline).toISOString();

  if (Number.isNaN(new Date(submissionDeadline).getTime())) {
    throw new ValidationError("Invalid submission deadline timestamp.");
  }
  if (new Date(submissionDeadline).getTime() <= new Date(startDate).getTime()) {
    throw new ValidationError("Submission deadline must be after the agreement start date.");
  }

  if (input.acceptanceCriteria.length === 0) {
    throw new ValidationError("At least one structured acceptance criterion is required.");
  }

  const verificationConfig: VerificationConfig = {
    requireDualApproval: input.verificationConfig?.requireDualApproval ?? true,
    autoRunAiOnSubmit: input.verificationConfig?.autoRunAiOnSubmit ?? true,
    minConfidenceForAutoEligibility:
      input.verificationConfig?.minConfidenceForAutoEligibility ?? 0.6,
  };

  const disputePolicy: DisputePolicy = {
    disputeWindowHours:
      input.disputePolicy?.disputeWindowHours ?? config.DEFAULT_DISPUTE_WINDOW_HOURS,
    allowPartialSettlement: input.disputePolicy?.allowPartialSettlement ?? false,
    requireIndependentResolver:
      input.disputePolicy?.requireIndependentResolver ??
      config.REQUIRE_INDEPENDENT_RESOLVER,
    lateSubmissionPolicy:
      input.disputePolicy?.lateSubmissionPolicy ?? "flag_for_review",
    reviewTimeoutPolicy:
      input.disputePolicy?.reviewTimeoutPolicy ?? "escalate_to_resolver",
  };

  const now = new Date().toISOString();
  const agreementId = crypto.randomUUID();
  const paymentAsset = await resolveAgreementPaymentAsset(
    input.parentOnchainId,
    input.paymentAsset,
    config,
    {
      parentAsset: input.parentAsset,
      explicitAssetCode: input.assetCode,
    },
  );
  const reviewPeriodHours = input.reviewPeriodHours ?? config.DEFAULT_REVIEW_PERIOD_HOURS;
  const revisionAllowance = input.revisionAllowance ?? 2;
  const revisionWindowHours =
    input.revisionWindowHours ?? config.DEFAULT_REVISION_WINDOW_HOURS;
  const verificationCategory: VerificationCategory =
    input.verificationCategory ?? "general";

  const agreementHash = computeAgreementHash({
    parentOnchainId: input.parentOnchainId,
    ownerAddress: input.ownerAddress,
    providerAddress: input.providerAddress,
    approverAddress: input.approverAddress,
    version: 1,
    title: input.title,
    description: input.description,
    deliverables: input.deliverables,
    acceptanceCriteria: input.acceptanceCriteria,
    budgetStroops,
    paymentAsset,
    startDate,
    submissionDeadline,
    reviewPeriodHours,
    revisionAllowance,
    revisionWindowHours,
    verificationCategory,
    verificationConfig,
    disputePolicy,
  });

  const version: AgreementVersion = {
    id: crypto.randomUUID(),
    agreementId,
    version: 1,
    proposedBy: actorAddress,
    title: input.title,
    description: input.description,
    deliverables: input.deliverables,
    acceptanceCriteria: input.acceptanceCriteria,
    budgetStroops,
    paymentAsset,
    startDate,
    submissionDeadline,
    reviewPeriodHours,
    revisionAllowance,
    revisionWindowHours,
    verificationCategory,
    verificationConfig,
    disputePolicy,
    changeSummary: "Initial proposed agreement",
    agreementHash,
    createdAt: now,
  };

  // Owner creating & proposing counts as owner's confirmation of v1
  const ownerConfirmation: AgreementConfirmation = {
    id: crypto.randomUUID(),
    agreementId,
    version: 1,
    partyRole: "owner",
    walletAddress: actorAddress,
    action: "confirmed",
    comment: "Proposed initial agreement terms.",
    agreementHash,
    createdAt: now,
  };

  const record: AgreementRecord = {
    id: agreementId,
    parentOnchainId: input.parentOnchainId,
    childOnchainId: input.childOnchainId ?? null,
    ownerAddress: input.ownerAddress,
    providerAddress: input.providerAddress,
    approverAddress: input.approverAddress,
    status: "proposed",
    currentVersion: 1,
    activeVersion: null,
    currentAgreementHash: agreementHash,
    onchainAnchorTxHash: null,
    fundedVerified: false,
    activatedAt: null,
    createdAt: now,
    updatedAt: now,
    versions: [version],
    confirmations: [ownerConfirmation],
  };

  await saveAgreementRecord(record);
  await saveAgreementVersionRecord(version);
  await saveAgreementConfirmationRecord(ownerConfirmation);
  await appendAuditEvent({
    id: crypto.randomUUID(),
    entityType: "agreement",
    entityId: agreementId,
    eventType: "agreement_proposed",
    actorAddress,
    payload: { version: 1, agreementHash, childOnchainId: record.childOnchainId },
    createdAt: now,
  });

  return record;
}

export async function getAgreement(id: string): Promise<AgreementRecord> {
  const found = await getAgreementRecordById(id);
  if (!found) {
    throw new NotFoundError(`Agreement ${id} was not found.`);
  }
  return found;
}

export async function getAgreementForChild(childOnchainId: number) {
  return getAgreementRecordByChildId(childOnchainId);
}

export async function listAgreements(filters?: {
  ownerAddress?: string;
  providerAddress?: string;
  parentOnchainId?: number;
  status?: string;
}) {
  return listAgreementRecords(filters);
}

export function getLatestVersion(agreement: AgreementRecord): AgreementVersion {
  const v = agreement.versions.find((item) => item.version === agreement.currentVersion);
  if (!v) {
    throw new ConflictError("Agreement is missing its current version record.");
  }
  return v;
}

export function getActiveVersion(agreement: AgreementRecord): AgreementVersion {
  const target = agreement.activeVersion ?? agreement.currentVersion;
  const v = agreement.versions.find((item) => item.version === target);
  if (!v) {
    throw new ConflictError("Agreement is missing its active version record.");
  }
  return v;
}

function getPartyRole(
  agreement: AgreementRecord,
  actorAddress: string,
): "owner" | "provider" {
  if (actorAddress === agreement.ownerAddress) return "owner";
  if (actorAddress === agreement.providerAddress) return "provider";
  throw new ForbiddenError(
    "Only the agreement owner or assigned provider may confirm or propose amendments.",
  );
}

function hasBothConfirmationsForVersion(
  agreement: AgreementRecord,
  version: number,
  hash: string,
): boolean {
  const matching = agreement.confirmations.filter(
    (c) => c.version === version && c.agreementHash === hash && c.action === "confirmed",
  );
  const ownerOk = matching.some((c) => c.partyRole === "owner");
  const providerOk = matching.some((c) => c.partyRole === "provider");
  return ownerOk && providerOk;
}

/**
 * Records owner or provider confirmation of the current agreement version.
 * Once BOTH parties confirm the same version hash, the agreement becomes `confirmed`
 * (or activates immediately if funding has already been verified).
 */
export async function confirmAgreementVersion(params: {
  agreementId: string;
  actorAddress: string;
  comment?: string | undefined;
}): Promise<AgreementRecord> {
  const agreement = await getAgreement(params.agreementId);
  const role = getPartyRole(agreement, params.actorAddress);
  const latest = getLatestVersion(agreement);

  if (["cancelled", "completed"].includes(agreement.status)) {
    throw new ConflictError(`Cannot confirm an agreement in status "${agreement.status}".`);
  }

  const alreadyConfirmed = agreement.confirmations.some(
    (c) =>
      c.version === latest.version &&
      c.partyRole === role &&
      c.action === "confirmed" &&
      c.agreementHash === latest.agreementHash,
  );
  if (alreadyConfirmed) {
    return agreement;
  }

  const now = new Date().toISOString();
  const confirmation: AgreementConfirmation = {
    id: crypto.randomUUID(),
    agreementId: agreement.id,
    version: latest.version,
    partyRole: role,
    walletAddress: params.actorAddress,
    action: "confirmed",
    comment: params.comment ?? null,
    agreementHash: latest.agreementHash,
    createdAt: now,
  };

  agreement.confirmations.push(confirmation);
  agreement.updatedAt = now;

  if (hasBothConfirmationsForVersion(agreement, latest.version, latest.agreementHash)) {
    agreement.activeVersion = latest.version;
    if (agreement.fundedVerified) {
      agreement.status = "active";
      agreement.activatedAt = agreement.activatedAt ?? now;
      if (agreement.childOnchainId) {
        await saveDeadlineEvent({
          id: crypto.randomUUID(),
          idempotencyKey: `submission:${agreement.id}:v${latest.version}`,
          agreementId: agreement.id,
          childOnchainId: agreement.childOnchainId,
          deadlineType: "submission",
          dueAt: latest.submissionDeadline,
          status: "scheduled",
          triggeredAt: null,
          notes: `Submission deadline for agreement v${latest.version}`,
          createdAt: now,
        });
      }
    } else {
      agreement.status = "confirmed";
    }
  }

  await saveAgreementRecord(agreement);
  await saveAgreementConfirmationRecord(confirmation);
  await appendAuditEvent({
    id: crypto.randomUUID(),
    entityType: "agreement",
    entityId: agreement.id,
    eventType: "agreement_confirmed",
    actorAddress: params.actorAddress,
    payload: {
      version: latest.version,
      role,
      agreementHash: latest.agreementHash,
      resultingStatus: agreement.status,
    },
    createdAt: now,
  });

  return agreement;
}

/**
 * Allows either party to request modifications prior to activation, or propose a new
 * versioned amendment after activation. Previous versions are ALWAYS preserved immutably.
 */
export async function proposeAgreementAmendment(params: {
  agreementId: string;
  actorAddress: string;
  changeSummary: string;
  patch: Partial<{
    title: string;
    description: string;
    deliverables: string[];
    acceptanceCriteria: AcceptanceCriterion[];
    budgetStroops: string;
    submissionDeadline: string;
    reviewPeriodHours: number;
    revisionAllowance: number;
    revisionWindowHours: number;
    verificationCategory: VerificationCategory;
    verificationConfig: Partial<VerificationConfig>;
    disputePolicy: Partial<DisputePolicy>;
  }>;
}): Promise<AgreementRecord> {
  const agreement = await getAgreement(params.agreementId);
  const role = getPartyRole(agreement, params.actorAddress);

  if (["cancelled", "completed"].includes(agreement.status)) {
    throw new ConflictError(`Cannot amend an agreement in status "${agreement.status}".`);
  }

  if (!params.changeSummary || params.changeSummary.trim().length < 5) {
    throw new ValidationError("A clear changeSummary explaining the proposed amendment is required.");
  }

  const prev = getLatestVersion(agreement);
  const nextVersionNum = agreement.currentVersion + 1;

  const submissionDeadline = params.patch.submissionDeadline
    ? new Date(params.patch.submissionDeadline).toISOString()
    : prev.submissionDeadline;

  const budgetStroops = params.patch.budgetStroops
    ? BigInt(params.patch.budgetStroops).toString()
    : prev.budgetStroops;

  if (BigInt(budgetStroops) <= 0n) {
    throw new ValidationError("Amended budget must be greater than zero.");
  }

  const acceptanceCriteria =
    params.patch.acceptanceCriteria ?? prev.acceptanceCriteria;
  if (acceptanceCriteria.length === 0) {
    throw new ValidationError("At least one acceptance criterion is required.");
  }

  const verificationConfig: VerificationConfig = {
    ...prev.verificationConfig,
    ...(params.patch.verificationConfig ?? {}),
  };
  const disputePolicy: DisputePolicy = {
    ...prev.disputePolicy,
    ...(params.patch.disputePolicy ?? {}),
  };

  const title = params.patch.title ?? prev.title;
  const description = params.patch.description ?? prev.description;
  const deliverables = params.patch.deliverables ?? prev.deliverables;
  const reviewPeriodHours = params.patch.reviewPeriodHours ?? prev.reviewPeriodHours;
  const revisionAllowance = params.patch.revisionAllowance ?? prev.revisionAllowance;
  const revisionWindowHours =
    params.patch.revisionWindowHours ?? prev.revisionWindowHours;
  const verificationCategory =
    params.patch.verificationCategory ?? prev.verificationCategory;

  const agreementHash = computeAgreementHash({
    parentOnchainId: agreement.parentOnchainId,
    ownerAddress: agreement.ownerAddress,
    providerAddress: agreement.providerAddress,
    approverAddress: agreement.approverAddress,
    version: nextVersionNum,
    title,
    description,
    deliverables,
    acceptanceCriteria,
    budgetStroops,
    paymentAsset: prev.paymentAsset,
    startDate: prev.startDate,
    submissionDeadline,
    reviewPeriodHours,
    revisionAllowance,
    revisionWindowHours,
    verificationCategory,
    verificationConfig,
    disputePolicy,
  });

  const now = new Date().toISOString();
  const nextVersion: AgreementVersion = {
    id: crypto.randomUUID(),
    agreementId: agreement.id,
    version: nextVersionNum,
    proposedBy: params.actorAddress,
    title,
    description,
    deliverables,
    acceptanceCriteria,
    budgetStroops,
    paymentAsset: prev.paymentAsset,
    startDate: prev.startDate,
    submissionDeadline,
    reviewPeriodHours,
    revisionAllowance,
    revisionWindowHours,
    verificationCategory,
    verificationConfig,
    disputePolicy,
    changeSummary: params.changeSummary.trim(),
    agreementHash,
    createdAt: now,
  };

  // Proposing an amendment counts as the proposer's confirmation ONLY — the other party MUST confirm.
  const proposerConfirmation: AgreementConfirmation = {
    id: crypto.randomUUID(),
    agreementId: agreement.id,
    version: nextVersionNum,
    partyRole: role,
    walletAddress: params.actorAddress,
    action: "confirmed",
    comment: `Proposed v${nextVersionNum}: ${params.changeSummary.trim()}`,
    agreementHash,
    createdAt: now,
  };

  agreement.versions.push(nextVersion);
  agreement.confirmations.push(proposerConfirmation);
  agreement.currentVersion = nextVersionNum;
  agreement.currentAgreementHash = agreementHash;
  agreement.status =
    agreement.activeVersion !== null ? "amendment_proposed" : "modification_requested";
  agreement.updatedAt = now;

  await saveAgreementRecord(agreement);
  await saveAgreementVersionRecord(nextVersion);
  await saveAgreementConfirmationRecord(proposerConfirmation);
  await appendAuditEvent({
    id: crypto.randomUUID(),
    entityType: "agreement",
    entityId: agreement.id,
    eventType: "agreement_amendment_proposed",
    actorAddress: params.actorAddress,
    payload: {
      previousVersion: prev.version,
      newVersion: nextVersionNum,
      role,
      agreementHash,
      changeSummary: params.changeSummary.trim(),
    },
    createdAt: now,
  });

  return agreement;
}

/**
 * Links an agreement to an on-chain Child Order and activates it ONLY if:
 * 1) Both owner and provider confirmed the current version, AND
 * 2) Funding has been verified on-chain (or explicitly passed from on-chain check).
 */
export async function activateAgreementWithFunding(params: {
  agreementId: string;
  childOnchainId?: number | undefined;
  fundedVerified: boolean;
  actorAddress: string;
  anchorTxHash?: string | undefined;
}): Promise<AgreementRecord> {
  const agreement = await getAgreement(params.agreementId);
  if (
    params.actorAddress !== agreement.ownerAddress &&
    params.actorAddress !== agreement.providerAddress
  ) {
    throw new ForbiddenError("Only agreement participants may link or activate an agreement.");
  }

  const latest = getLatestVersion(agreement);
  const bothConfirmed = hasBothConfirmationsForVersion(
    agreement,
    agreement.activeVersion ?? latest.version,
    latest.agreementHash,
  );

  // Validate preconditions BEFORE mutating agreement state
  if (!bothConfirmed) {
    throw new ConflictError(
      "Agreement cannot be activated until both owner and provider confirm the same version.",
    );
  }
  if (!params.fundedVerified) {
    throw new ConflictError(
      "Agreement cannot be activated until escrow funding is verified on Stellar Soroban.",
    );
  }

  if (params.childOnchainId !== undefined) {
    agreement.childOnchainId = params.childOnchainId;
  }
  if (params.anchorTxHash) {
    agreement.onchainAnchorTxHash = params.anchorTxHash;
  }
  agreement.fundedVerified = true;

  const now = new Date().toISOString();
  agreement.activeVersion = latest.version;
  agreement.status = "active";
  agreement.activatedAt = agreement.activatedAt ?? now;
  agreement.updatedAt = now;

  await saveAgreementRecord(agreement);

  if (agreement.childOnchainId) {
    await saveDeadlineEvent({
      id: crypto.randomUUID(),
      idempotencyKey: `submission:${agreement.id}:v${latest.version}`,
      agreementId: agreement.id,
      childOnchainId: agreement.childOnchainId,
      deadlineType: "submission",
      dueAt: latest.submissionDeadline,
      status: "scheduled",
      triggeredAt: null,
      notes: `Submission deadline for agreement v${latest.version}`,
      createdAt: now,
    });
  }

  await appendAuditEvent({
    id: crypto.randomUUID(),
    entityType: "agreement",
    entityId: agreement.id,
    eventType: "agreement_activated",
    actorAddress: params.actorAddress,
    payload: {
      childOnchainId: agreement.childOnchainId,
      activeVersion: agreement.activeVersion,
      agreementHash: latest.agreementHash,
    },
    createdAt: now,
  });

  return agreement;
}
