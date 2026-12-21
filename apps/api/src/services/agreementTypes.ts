export type VerificationCategory =
  | "software_development"
  | "research_analysis"
  | "content_writing"
  | "design"
  | "general";

export type AgreementStatus =
  | "draft"
  | "proposed"
  | "modification_requested"
  | "confirmed"
  | "active"
  | "amendment_proposed"
  | "completed"
  | "disputed"
  | "cancelled";

export type FounderVerdict = "APPROVED" | "REJECTED";
export type AiVerdict = "APPROVED" | "REJECTED" | "INCONCLUSIVE";

export type OverallVerificationStatus =
  | "AWAITING_VERIFICATION"
  | "ELIGIBLE_FOR_SETTLEMENT"
  | "REJECTED_REVISION_OR_DISPUTE"
  | "DISPUTE_ESCALATION"
  | "HUMAN_REVIEW_REQUIRED";

export type DisputeState = "NONE" | "OPEN" | "RESOLVED";
export type SettlementState = "LOCKED" | "ELIGIBLE" | "SETTLED" | "REFUNDED";

export interface AcceptanceCriterion {
  criterionKey: string;
  title: string;
  description: string;
  required: boolean;
  verificationHint?: string | undefined;
}

export interface VerificationConfig {
  requireDualApproval: boolean;
  autoRunAiOnSubmit: boolean;
  minConfidenceForAutoEligibility: number;
}

export interface DisputePolicy {
  disputeWindowHours: number;
  allowPartialSettlement: boolean;
  requireIndependentResolver: boolean;
  lateSubmissionPolicy: "flag_for_review" | "penalty_allowed" | "strict_reject";
  reviewTimeoutPolicy: "escalate_to_resolver" | "notify_and_extend";
}

export interface AgreementVersion {
  id: string;
  agreementId: string;
  version: number;
  proposedBy: string;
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
  changeSummary: string | null;
  agreementHash: string;
  createdAt: string;
}

export interface AgreementConfirmation {
  id: string;
  agreementId: string;
  version: number;
  partyRole: "owner" | "provider";
  walletAddress: string;
  action: "confirmed" | "modification_requested" | "rejected";
  comment: string | null;
  agreementHash: string;
  createdAt: string;
}

export interface AgreementRecord {
  id: string;
  parentOnchainId: number;
  childOnchainId: number | null;
  ownerAddress: string;
  providerAddress: string;
  approverAddress: string;
  status: AgreementStatus;
  currentVersion: number;
  activeVersion: number | null;
  currentAgreementHash: string;
  onchainAnchorTxHash: string | null;
  fundedVerified: boolean;
  activatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  versions: AgreementVersion[];
  confirmations: AgreementConfirmation[];
}

export interface CriterionEvaluation {
  criterionKey: string;
  title: string;
  status: "MET" | "NOT_MET" | "INCONCLUSIVE";
  evidence: string;
  notes: string;
}

export interface AiVerificationReport {
  id: string;
  jobId: string;
  agreementId: string | null;
  childOnchainId: number;
  submissionVersion: number;
  category: VerificationCategory;
  verdict: AiVerdict;
  confidence: number;
  criteriaResults: CriterionEvaluation[];
  supportingEvidence: string[];
  identifiedShortcomings: string[];
  explanation: string;
  providerName: string;
  modelName: string;
  evaluatedEvidenceHash: string;
  createdAt: string;
}

export interface FounderReviewRecord {
  id: string;
  agreementId: string | null;
  childOnchainId: number;
  submissionVersion: number;
  approverAddress: string;
  verdict: FounderVerdict;
  reason: string;
  unmetCriteria: string[];
  evidenceRefs: string[];
  isReassessment: boolean;
  supersedesReviewId: string | null;
  createdAt: string;
}

export interface VerificationDecisionRecord {
  id: string;
  agreementId: string | null;
  childOnchainId: number;
  submissionVersion: number;
  submissionStatus: string;
  founderStatus: "PENDING" | FounderVerdict;
  aiStatus: "PENDING" | AiVerdict;
  overallStatus: OverallVerificationStatus;
  disputeStatus: DisputeState;
  settlementStatus: SettlementState;
  founderReviewId: string | null;
  aiReportId: string | null;
  rationale: string;
  decidedAt: string;
}

export interface VerificationJob {
  id: string;
  idempotencyKey: string;
  agreementId: string | null;
  childOnchainId: number;
  submissionVersion: number;
  evidenceHash: string;
  status: "queued" | "running" | "completed" | "failed";
  attempts: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeadlineEvent {
  id: string;
  idempotencyKey: string;
  agreementId: string | null;
  childOnchainId: number;
  deadlineType:
    | "submission"
    | "review"
    | "revision"
    | "dispute_raise"
    | "dispute_evidence"
    | "dispute_resolution";
  dueAt: string;
  status: "scheduled" | "reminded" | "met" | "missed" | "cancelled";
  triggeredAt: string | null;
  notes: string | null;
  createdAt: string;
}

export interface ReviewTimeoutRecord {
  id: string;
  deadlineEventId: string | null;
  agreementId: string | null;
  childOnchainId: number;
  submissionVersion: number;
  approverAddress: string;
  dueAt: string;
  detectedAt: string;
  resolutionAction: string;
  resolvedAt: string | null;
}

export interface RevisionRecord {
  id: string;
  agreementId: string | null;
  childOnchainId: number;
  submissionVersion: number;
  requestedBy: string;
  reason: string;
  revisionDeadline: string | null;
  resubmittedVersion: number | null;
  createdAt: string;
}

export type ReputationFactType =
  | "assignment_completed"
  | "submission_accepted"
  | "submission_rejected"
  | "revision_succeeded"
  | "deadline_met"
  | "deadline_missed"
  | "review_timeout_missed"
  | "dispute_resolved_release"
  | "dispute_resolved_uphold"
  | "settlement_received";

export interface ReputationFact {
  id: string;
  walletAddress: string;
  factType: ReputationFactType;
  childOnchainId: number | null;
  amountStroops: string | null;
  verifiedSource: "soroban" | "dual_verification" | "deadline_engine" | "dispute_resolver";
  referenceId: string;
  recordedAt: string;
}

export interface AuditEvent {
  id: string;
  entityType: string;
  entityId: string;
  eventType: string;
  actorAddress: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface EnhancedDisputeRecord {
  id: string;
  childOnchainId: number;
  agreementId: string | null;
  agreementVersion: number | null;
  raisedBy: string;
  reason: string;
  triggerSource: "verdict_conflict" | "provider_challenge" | "owner_challenge" | "inconclusive_review" | "deadline_timeout" | "agreement_violation";
  founderReviewId: string | null;
  aiReportId: string | null;
  evidenceRefs: string[];
  status: "open" | "awaiting_evidence" | "resolved";
  outcome: "release_payment" | "uphold_rejection" | "partial_settlement" | "request_evidence" | "independent_human_review" | null;
  resolverAddress: string | null;
  resolutionReason: string | null;
  createdAt: string;
  resolvedAt: string | null;
}
