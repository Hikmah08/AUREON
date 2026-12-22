import crypto from "node:crypto";
import {
  appendAuditEvent,
  getAgreementRecordByChildId,
  getVerificationJobByKey,
  listEnhancedDisputes,
  listFounderReviews,
  listVerificationDecisions,
  listVerificationReports,
  saveEnhancedDispute,
  saveFounderReview,
  saveReputationFact,
  saveRevisionRecord,
  saveVerificationDecision,
  saveVerificationJob,
  saveVerificationReport,
} from "../db/workflowStore.js";
import {
  ConflictError,
  ForbiddenError,
  ValidationError,
} from "../utils/errors.js";
import { getActiveVersion } from "./agreements.js";
import {
  createConfiguredAiAdapter,
  runAiEvaluation,
  type AiProviderAdapter,
} from "./aiVerification.js";
import type {
  AiVerdict,
  AiVerificationReport,
  DisputeState,
  FounderReviewRecord,
  FounderVerdict,
  OverallVerificationStatus,
  SettlementState,
  VerificationCategory,
  VerificationDecisionRecord,
  VerificationJob,
} from "./agreementTypes.js";

const SYSTEM_ENGINE_ADDRESS =
  "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
import type { EvidenceSummary } from "./verificationStrategies.js";

/**
 * Pure Decision Matrix Engine matching Part 4 specification.
 *
 * | Founder  | AI           | Overall Status               |
 * |----------|--------------|------------------------------|
 * | APPROVED | APPROVED     | ELIGIBLE_FOR_SETTLEMENT      |
 * | REJECTED | REJECTED     | REJECTED_REVISION_OR_DISPUTE |
 * | APPROVED | REJECTED     | DISPUTE_ESCALATION           |
 * | REJECTED | APPROVED     | DISPUTE_ESCALATION           |
 * | APPROVED | INCONCLUSIVE | HUMAN_REVIEW_REQUIRED        |
 * | REJECTED | INCONCLUSIVE | HUMAN_REVIEW_REQUIRED        |
 * | PENDING  | Any          | AWAITING_VERIFICATION        |
 * | Any      | PENDING      | AWAITING_VERIFICATION        |
 */
export function evaluateVerificationMatrix(
  founderStatus: "PENDING" | FounderVerdict,
  aiStatus: "PENDING" | AiVerdict,
): {
  overallStatus: OverallVerificationStatus;
  disputeStatus: DisputeState;
  settlementStatus: SettlementState;
  rationale: string;
} {
  if (founderStatus === "PENDING" || aiStatus === "PENDING") {
    return {
      overallStatus: "AWAITING_VERIFICATION",
      disputeStatus: "NONE",
      settlementStatus: "LOCKED",
      rationale: `Awaiting independent verification (founder: ${founderStatus}, ai: ${aiStatus}).`,
    };
  }

  if (founderStatus === "APPROVED" && aiStatus === "APPROVED") {
    return {
      overallStatus: "ELIGIBLE_FOR_SETTLEMENT",
      disputeStatus: "NONE",
      settlementStatus: "ELIGIBLE",
      rationale:
        "Both independent founder/approver review and AI verification approved the submission against the agreed criteria.",
    };
  }

  if (founderStatus === "REJECTED" && aiStatus === "REJECTED") {
    return {
      overallStatus: "REJECTED_REVISION_OR_DISPUTE",
      disputeStatus: "NONE",
      settlementStatus: "LOCKED",
      rationale:
        "Both founder and AI rejected the submission. Allocated funds remain protected in escrow; provider may submit a revision or raise a formal dispute.",
    };
  }

  if (aiStatus === "INCONCLUSIVE") {
    return {
      overallStatus: "HUMAN_REVIEW_REQUIRED",
      disputeStatus: "NONE",
      settlementStatus: "LOCKED",
      rationale: `AI verification returned INCONCLUSIVE while founder returned ${founderStatus}. Additional human review is required; inconclusive results are never treated as automatic rejection.`,
    };
  }

  // Conflicting verdicts: APPROVED vs REJECTED or REJECTED vs APPROVED
  return {
    overallStatus: "DISPUTE_ESCALATION",
    disputeStatus: "OPEN",
    settlementStatus: "LOCKED",
    rationale: `Independent verdicts conflicted (founder: ${founderStatus}, ai: ${aiStatus}). Escalating to dispute resolution; automatic settlement is blocked.`,
  };
}

export async function recomputeDecision(params: {
  childOnchainId: number;
  submissionVersion: number;
  submissionStatus?: string | undefined;
}): Promise<VerificationDecisionRecord> {
  const [agreement, founderReviews, aiReports, existingDisputes] =
    await Promise.all([
      getAgreementRecordByChildId(params.childOnchainId),
      listFounderReviews(params.childOnchainId),
      listVerificationReports(params.childOnchainId),
      listEnhancedDisputes(params.childOnchainId),
    ]);

  const latestFounder = founderReviews.find(
    (r) => r.submissionVersion === params.submissionVersion,
  );
  const latestAi = aiReports.find(
    (r) => r.submissionVersion === params.submissionVersion,
  );

  const founderStatus: "PENDING" | FounderVerdict = latestFounder?.verdict ?? "PENDING";
  const aiStatus: "PENDING" | AiVerdict = latestAi?.verdict ?? "PENDING";
  const evaluated = evaluateVerificationMatrix(founderStatus, aiStatus);

  const openDispute = existingDisputes.some((d) => d.status !== "resolved");
  const resolvedDispute = existingDisputes.find((d) => d.status === "resolved");

  let disputeStatus: DisputeState = evaluated.disputeStatus;
  let settlementStatus: SettlementState = evaluated.settlementStatus;
  let overallStatus = evaluated.overallStatus;
  let rationale = evaluated.rationale;

  if (openDispute) {
    disputeStatus = "OPEN";
    settlementStatus = "LOCKED";
  } else if (resolvedDispute) {
    disputeStatus = "RESOLVED";
    if (resolvedDispute.outcome === "release_payment") {
      settlementStatus = "ELIGIBLE";
      overallStatus = "ELIGIBLE_FOR_SETTLEMENT";
      rationale = `Dispute resolved in favor of payment release (${resolvedDispute.outcome}).`;
    } else if (resolvedDispute.outcome === "uphold_rejection") {
      settlementStatus = "LOCKED";
      overallStatus = "REJECTED_REVISION_OR_DISPUTE";
      rationale = "Dispute resolved upholding rejection.";
    }
  }

  const now = new Date().toISOString();
  const decision: VerificationDecisionRecord = {
    id: crypto.randomUUID(),
    agreementId: agreement?.id ?? null,
    childOnchainId: params.childOnchainId,
    submissionVersion: params.submissionVersion,
    submissionStatus: params.submissionStatus ?? "SUBMITTED",
    founderStatus,
    aiStatus,
    overallStatus,
    disputeStatus,
    settlementStatus,
    founderReviewId: latestFounder?.id ?? null,
    aiReportId: latestAi?.id ?? null,
    rationale,
    decidedAt: now,
  };

  await saveVerificationDecision(decision);

  // Auto-open a dispute record when founder and AI conflict and no open dispute exists
  if (
    evaluated.overallStatus === "DISPUTE_ESCALATION" &&
    !openDispute &&
    !resolvedDispute &&
    latestFounder
  ) {
    const activeVer = agreement ? getActiveVersion(agreement) : null;
    await saveEnhancedDispute({
      id: crypto.randomUUID(),
      childOnchainId: params.childOnchainId,
      agreementId: agreement?.id ?? null,
      agreementVersion: activeVer?.version ?? null,
      raisedBy: latestFounder?.approverAddress ?? SYSTEM_ENGINE_ADDRESS,
      reason: `Automated escalation: Founder verdict (${founderStatus}) conflicted with AI verdict (${aiStatus}).`,
      triggerSource: "verdict_conflict",
      founderReviewId: latestFounder?.id ?? null,
      aiReportId: latestAi?.id ?? null,
      evidenceRefs: latestFounder?.evidenceRefs ?? [],
      status: "open",
      outcome: null,
      resolverAddress: null,
      resolutionReason: null,
      createdAt: now,
      resolvedAt: null,
    });
  }

  await appendAuditEvent({
    id: crypto.randomUUID(),
    entityType: "verification_decision",
    entityId: String(params.childOnchainId),
    eventType: `decision:${overallStatus}`,
    actorAddress: null,
    payload: {
      submissionVersion: params.submissionVersion,
      founderStatus,
      aiStatus,
      overallStatus,
      disputeStatus,
      settlementStatus,
    },
    createdAt: now,
  });

  return decision;
}

/**
 * Append-only founder / approver independent review.
 * Never mutates or silently overwrites a previous verdict — reassessments must set
 * `isReassessment: true` and are chained via `supersedesReviewId`.
 */
export async function submitFounderReview(params: {
  childOnchainId: number;
  submissionVersion: number;
  approverAddress: string;
  expectedApproverAddress: string;
  verdict: FounderVerdict;
  reason: string;
  unmetCriteria?: string[] | undefined;
  evidenceRefs?: string[] | undefined;
  isReassessment?: boolean | undefined;
}): Promise<{ review: FounderReviewRecord; decision: VerificationDecisionRecord }> {
  if (params.approverAddress !== params.expectedApproverAddress) {
    throw new ForbiddenError(
      `Only the authorized approver (${params.expectedApproverAddress}) may submit a founder verdict.`,
    );
  }

  if (params.verdict === "REJECTED" && params.reason.trim().length < 10) {
    throw new ValidationError(
      "Rejections must contain a meaningful explanation of at least 10 characters.",
    );
  }

  const existingReviews = await listFounderReviews(params.childOnchainId);
  const previousForVersion = existingReviews.find(
    (r) => r.submissionVersion === params.submissionVersion,
  );

  if (previousForVersion && !params.isReassessment) {
    throw new ConflictError(
      `A founder verdict already exists for Child #${params.childOnchainId} v${params.submissionVersion}. Existing verdicts cannot be overwritten; submit a separate reassessment event if permitted.`,
    );
  }

  const agreement = await getAgreementRecordByChildId(params.childOnchainId);
  const now = new Date().toISOString();

  const review: FounderReviewRecord = {
    id: crypto.randomUUID(),
    agreementId: agreement?.id ?? null,
    childOnchainId: params.childOnchainId,
    submissionVersion: params.submissionVersion,
    approverAddress: params.approverAddress,
    verdict: params.verdict,
    reason: params.reason.trim() || "Approved against agreed acceptance criteria.",
    unmetCriteria: params.unmetCriteria ?? [],
    evidenceRefs: params.evidenceRefs ?? [],
    isReassessment: Boolean(previousForVersion && params.isReassessment),
    supersedesReviewId: previousForVersion?.id ?? null,
    createdAt: now,
  };

  await saveFounderReview(review);

  if (params.verdict === "REJECTED") {
    const revHours = agreement ? getActiveVersion(agreement).revisionWindowHours : 72;
    await saveRevisionRecord({
      id: crypto.randomUUID(),
      agreementId: agreement?.id ?? null,
      childOnchainId: params.childOnchainId,
      submissionVersion: params.submissionVersion,
      requestedBy: params.approverAddress,
      reason: review.reason,
      revisionDeadline: new Date(Date.now() + revHours * 3600_000).toISOString(),
      resubmittedVersion: null,
      createdAt: now,
    });
    if (agreement) {
      await saveReputationFact({
        id: crypto.randomUUID(),
        walletAddress: agreement.providerAddress,
        factType: "submission_rejected",
        childOnchainId: params.childOnchainId,
        amountStroops: null,
        verifiedSource: "dual_verification",
        referenceId: review.id,
        recordedAt: now,
      });
    }
  } else if (agreement) {
    await saveReputationFact({
      id: crypto.randomUUID(),
      walletAddress: agreement.providerAddress,
      factType: "submission_accepted",
      childOnchainId: params.childOnchainId,
      amountStroops: null,
      verifiedSource: "dual_verification",
      referenceId: review.id,
      recordedAt: now,
    });
  }

  await appendAuditEvent({
    id: crypto.randomUUID(),
    entityType: "founder_review",
    entityId: review.id,
    eventType: review.isReassessment ? "founder_reassessment" : "founder_verdict_recorded",
    actorAddress: params.approverAddress,
    payload: {
      childOnchainId: params.childOnchainId,
      submissionVersion: params.submissionVersion,
      verdict: params.verdict,
      supersedesReviewId: review.supersedesReviewId,
    },
    createdAt: now,
  });

  const decision = await recomputeDecision({
    childOnchainId: params.childOnchainId,
    submissionVersion: params.submissionVersion,
  });

  return { review, decision };
}

/**
 * Runs the independent AI Verification Engine against the original agreement criteria.
 * Idempotent per (childOnchainId, submissionVersion, evidenceHash) unless `forceRetry=true`.
 */
export async function triggerAiVerification(params: {
  childOnchainId: number;
  submissionVersion: number;
  evidenceHash: string;
  title?: string | undefined;
  description?: string | undefined;
  category?: VerificationCategory | undefined;
  evidences: EvidenceSummary[];
  submittedAt?: string | undefined;
  forceRetry?: boolean | undefined;
  adapter?: AiProviderAdapter | null | undefined;
}): Promise<{
  job: VerificationJob;
  report: AiVerificationReport | null;
  decision: VerificationDecisionRecord;
  deduplicated: boolean;
}> {
  const idempotencyKey = `ai:${params.childOnchainId}:v${params.submissionVersion}:${params.evidenceHash}`;
  const existingJob = await getVerificationJobByKey(idempotencyKey);

  if (existingJob && existingJob.status === "completed" && !params.forceRetry) {
    const reports = await listVerificationReports(params.childOnchainId);
    const existingReport =
      reports.find(
        (r) =>
          r.submissionVersion === params.submissionVersion &&
          r.evaluatedEvidenceHash === params.evidenceHash,
      ) ?? null;
    const decisions = await listVerificationDecisions(params.childOnchainId);
    const latestDecision =
      decisions.find((d) => d.submissionVersion === params.submissionVersion) ??
      (await recomputeDecision({
        childOnchainId: params.childOnchainId,
        submissionVersion: params.submissionVersion,
      }));
    return {
      job: existingJob,
      report: existingReport,
      decision: latestDecision,
      deduplicated: true,
    };
  }

  const agreement = await getAgreementRecordByChildId(params.childOnchainId);
  const activeVer = agreement ? getActiveVersion(agreement) : null;
  const now = new Date().toISOString();

  const job: VerificationJob = {
    id: existingJob?.id ?? crypto.randomUUID(),
    idempotencyKey,
    agreementId: agreement?.id ?? null,
    childOnchainId: params.childOnchainId,
    submissionVersion: params.submissionVersion,
    evidenceHash: params.evidenceHash,
    status: "running",
    attempts: (existingJob?.attempts ?? 0) + 1,
    lastError: null,
    createdAt: existingJob?.createdAt ?? now,
    updatedAt: now,
  };
  await saveVerificationJob(job);

  try {
    const report = await runAiEvaluation({
      jobId: job.id,
      agreementId: agreement?.id ?? null,
      childOnchainId: params.childOnchainId,
      adapter: params.adapter,
      input: {
        category: activeVer?.verificationCategory ?? params.category ?? "general",
        title: activeVer?.title ?? params.title ?? `Child Order #${params.childOnchainId}`,
        description:
          activeVer?.description ??
          params.description ??
          "Evaluate deliverable completeness against available evidence.",
        deliverables: activeVer?.deliverables ?? [],
        acceptanceCriteria: activeVer?.acceptanceCriteria ?? [],
        submissionDeadline:
          activeVer?.submissionDeadline ?? new Date(Date.now() + 86400_000).toISOString(),
        submittedAt: params.submittedAt ?? now,
        submissionVersion: params.submissionVersion,
        evidenceHash: params.evidenceHash,
        evidences: params.evidences,
      },
    });

    await saveVerificationReport(report);
    job.status = "completed";
    job.updatedAt = new Date().toISOString();
    await saveVerificationJob(job);

    await appendAuditEvent({
      id: crypto.randomUUID(),
      entityType: "ai_verification",
      entityId: report.id,
      eventType: "ai_verdict_recorded",
      actorAddress: null,
      payload: {
        childOnchainId: params.childOnchainId,
        submissionVersion: params.submissionVersion,
        verdict: report.verdict,
        confidence: report.confidence,
        provider: report.providerName,
        model: report.modelName,
      },
      createdAt: job.updatedAt,
    });

    const decision = await recomputeDecision({
      childOnchainId: params.childOnchainId,
      submissionVersion: params.submissionVersion,
    });

    return { job, report, decision, deduplicated: false };
  } catch (error) {
    const failureMessage = error instanceof Error ? error.message : "AI verification failed.";
    job.status = "failed";
    job.lastError = failureMessage;
    job.updatedAt = new Date().toISOString();
    await saveVerificationJob(job);

    const configuredAdapter =
      params.adapter === undefined ? createConfiguredAiAdapter() : params.adapter;
    const category = activeVer?.verificationCategory ?? params.category ?? "general";
    const criteria = activeVer?.acceptanceCriteria ?? [];
    const fallbackReport: AiVerificationReport = {
      id: crypto.randomUUID(),
      jobId: job.id,
      agreementId: agreement?.id ?? null,
      childOnchainId: params.childOnchainId,
      submissionVersion: params.submissionVersion,
      category,
      verdict: "INCONCLUSIVE",
      confidence: 0,
      criteriaResults:
        criteria.length > 0
          ? criteria.map((criterion) => ({
              criterionKey: criterion.criterionKey,
              title: criterion.title,
              status: "INCONCLUSIVE" as const,
              evidence: "AI provider evaluation failed before producing a verdict.",
              notes: `Provider failure recorded: ${failureMessage.slice(0, 300)}`,
            }))
          : [
              {
                criterionKey: "overall_deliverable",
                title: "Overall deliverable completeness",
                status: "INCONCLUSIVE" as const,
                evidence: "AI provider evaluation failed before producing a verdict.",
                notes: `Provider failure recorded: ${failureMessage.slice(0, 300)}`,
              },
            ],
      supportingEvidence: [],
      identifiedShortcomings: [
        `AI verification provider failed: ${failureMessage.slice(0, 300)}`,
        "No AI approval or rejection was fabricated; human review is required.",
      ],
      explanation:
        "AI verification provider failed or returned an invalid response. Recorded as INCONCLUSIVE so settlement remains locked and human review is required.",
      providerName: configuredAdapter?.providerName ?? "unavailable",
      modelName: configuredAdapter?.modelName ?? "unknown",
      evaluatedEvidenceHash: params.evidenceHash,
      createdAt: job.updatedAt,
    };
    await saveVerificationReport(fallbackReport);
    await appendAuditEvent({
      id: crypto.randomUUID(),
      entityType: "ai_verification",
      entityId: fallbackReport.id,
      eventType: "ai_verdict_recorded",
      actorAddress: null,
      payload: {
        childOnchainId: params.childOnchainId,
        submissionVersion: params.submissionVersion,
        verdict: "INCONCLUSIVE",
        confidence: 0,
        provider: fallbackReport.providerName,
        model: fallbackReport.modelName,
        failure: failureMessage,
      },
      createdAt: job.updatedAt,
    });

    const decision = await recomputeDecision({
      childOnchainId: params.childOnchainId,
      submissionVersion: params.submissionVersion,
    });

    return { job, report: fallbackReport, decision, deduplicated: false };
  }
}

/**
 * Binds verification requests to the current on-chain submission version.
 * Prevents decisions for a fabricated or stale submission version from being
 * recorded and later treated as settlement eligibility for another version.
 */
export function assertCurrentSubmissionVersion(params: {
  childOnchainId: number;
  submissionCount: number;
  requestedVersion?: number | undefined;
}): number {
  if (!Number.isInteger(params.submissionCount) || params.submissionCount <= 0) {
    throw new ConflictError(
      `Child #${params.childOnchainId} has no confirmed on-chain submission yet; verification cannot be recorded.`,
    );
  }
  if (
    params.requestedVersion !== undefined &&
    params.requestedVersion !== params.submissionCount
  ) {
    throw new ConflictError(
      `Submission version v${params.requestedVersion} does not match the current on-chain submission (v${params.submissionCount}).`,
    );
  }
  return params.submissionCount;
}

/**
 * Settlement Guard enforced before building a `settle_child` Soroban transaction XDR.
 * Blocks automatic settlement if:
 * - an open dispute exists, OR
 * - an active dual-verification agreement exists and the latest decision for the
 *   CURRENT on-chain submission is NOT `ELIGIBLE_FOR_SETTLEMENT`, OR
 * - the coordination agreement is not bound to the on-chain participants.
 * On-chain Soroban contract remains the final authority for escrow balances and `Accepted` status.
 */
export async function assertSettlementEligibility(params: {
  childOnchainId: number;
  onchainStatus: string;
  parentFundedAmount: string;
  submissionCount?: number | undefined;
  childProvider?: string | undefined;
  parentOwner?: string | undefined;
  parentApprover?: string | undefined;
}): Promise<void> {
  if (BigInt(params.parentFundedAmount) <= 0n) {
    throw new ConflictError("Parent escrow is not funded; settlement is blocked.");
  }
  if (params.onchainStatus === "Settled") {
    throw new ConflictError("Child order has already been settled.");
  }
  if (params.onchainStatus === "Disputed") {
    throw new ConflictError("Unresolved on-chain dispute blocks settlement.");
  }
  if (params.onchainStatus !== "Accepted") {
    throw new ConflictError(
      `Child order status is "${params.onchainStatus}". Settlement requires on-chain "Accepted" status.`,
    );
  }

  const disputes = await listEnhancedDisputes(params.childOnchainId);
  if (disputes.some((d) => d.status !== "resolved")) {
    throw new ConflictError("An unresolved verification dispute blocks settlement.");
  }

  const agreement = await getAgreementRecordByChildId(params.childOnchainId);
  if (agreement) {
    if (agreement.status !== "active" && agreement.status !== "completed") {
      throw new ConflictError(
        `Associated agreement is "${agreement.status}". Settlement requires a mutually confirmed and funded active agreement.`,
      );
    }

    if (params.childProvider !== undefined && agreement.providerAddress !== params.childProvider) {
      throw new ConflictError(
        "Agreement provider does not match the on-chain child provider; settlement is blocked.",
      );
    }
    if (params.parentOwner !== undefined && agreement.ownerAddress !== params.parentOwner) {
      throw new ConflictError(
        "Agreement owner does not match the on-chain parent owner; settlement is blocked.",
      );
    }
    if (params.parentApprover !== undefined && agreement.approverAddress !== params.parentApprover) {
      throw new ConflictError(
        "Agreement approver does not match the on-chain parent approver; settlement is blocked.",
      );
    }

    const activeVer = getActiveVersion(agreement);
    if (activeVer.verificationConfig.requireDualApproval) {
      const decisions = await listVerificationDecisions(params.childOnchainId);
      const currentVersion =
        params.submissionCount !== undefined ? Math.max(1, params.submissionCount) : undefined;
      const latest =
        currentVersion !== undefined
          ? decisions.find((d) => d.submissionVersion === currentVersion)
          : decisions[0];
      if (!latest || latest.overallStatus !== "ELIGIBLE_FOR_SETTLEMENT") {
        throw new ConflictError(
          `Dual verification gate blocked settlement (current decision: ${latest?.overallStatus ?? "AWAITING_VERIFICATION"}). Both founder and AI approval (or a resolved dispute) are required.`,
        );
      }
    }
  }
}
