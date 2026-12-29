export type ParentStatus = "Active" | "Closed";

export type AssetCode = "USDC" | "XLM";

export interface AssetOverviewTotals {
  assetCode: AssetCode;
  totalBudgetStroops: string;
  totalFundedStroops: string;
  totalAllocatedStroops: string;
  totalSettledStroops: string;
  totalRefundedStroops: string;
  totalEscrowRemainingStroops: string;
  totalBudget: string;
  totalFunded: string;
  totalAllocated: string;
  totalSettled: string;
  totalRefunded: string;
  totalEscrowRemaining: string;
}

export type ChildStatus =
  | "Created"
  | "Submitted"
  | "Accepted"
  | "Rejected"
  | "Disputed"
  | "Settled"
  | "Cancelled";

export type DisputeResolution = "ReleasePayment" | "UpholdRejection";

export interface ParentOrder {
  id: number;
  owner: string;
  approver: string;
  total_budget: string;
  funded_amount: string;
  allocated_budget: string;
  settled_amount: string;
  refunded_amount: string;
  unallocated_budget: string;
  remaining_escrow: string;
  open_child_count: number;
  status: ParentStatus;
  token_address: string | null;
  asset_code: AssetCode;
  asset_token_address: string;
  total_budget_usdc: string;
  funded_amount_usdc: string;
  allocated_budget_usdc: string;
  settled_amount_usdc: string;
  refunded_amount_usdc: string;
  remaining_escrow_usdc: string;
  unallocated_budget_usdc: string;
  explorer_url: string;
  source: "stellar-soroban";
  children?: ChildOrder[];
}

export interface ChildOrder {
  id: number;
  parent_id: number;
  provider: string;
  budget: string;
  budget_usdc: string;
  status: ChildStatus;
  evidence_hash: string | null;
  submission_count: number;
  rejection_reason: string | null;
  settled_amount: string;
  settled_amount_usdc: string;
  dispute_reason: string | null;
  dispute_resolution: boolean | null;
  dispute_resolution_label: DisputeResolution | null;
  asset_code: AssetCode;
  asset_token_address: string;
  explorer_url: string;
  source: "stellar-soroban";
}

export interface OverviewMetrics {
  contractId: string;
  network: string;
  latestLedger: number;
  parentCount: number;
  activeParentCount: number;
  closedParentCount: number;
  childCount: number;
  activeChildCount: number;
  settledChildCount: number;
  cancelledChildCount: number;
  disputedChildCount: number;
  rejectedChildCount: number;
  totalBudgetStroops: string;
  totalFundedStroops: string;
  totalAllocatedStroops: string;
  totalSettledStroops: string;
  totalRefundedStroops: string;
  totalEscrowRemainingStroops: string;
  totalBudgetUsdc: string;
  totalFundedUsdc: string;
  totalAllocatedUsdc: string;
  totalSettledUsdc: string;
  totalRefundedUsdc: string;
  totalEscrowRemainingUsdc: string;
  assets: Record<AssetCode, AssetOverviewTotals>;
  disputesRequiringAttention: ChildOrder[];
  recentParents: ParentOrder[];
  recentChildren: ChildOrder[];
  syncedAt: string;
}

export interface PreparedTransaction {
  operation: string;
  contractId: string;
  network: string;
  networkPassphrase: string;
  sourceAccount: string;
  requiredSigner: string;
  requiredRole: "owner" | "approver" | "provider" | "any";
  xdr: string;
  estimatedFeeStroops: string;
  simulationResult?: unknown;
  latestLedger: number;
  expiresInSeconds: number;
  assetCode?: AssetCode;
  assetTokenAddress?: string;
  disputeId?: string;
  disputeReason?: string;
  disputeEvidenceRefs?: string[];
}

export interface ParentAssetIntentChallenge {
  assetCode: AssetCode;
  assetTokenAddress: string;
  nonce: string;
  expiresAt: string;
  message: string;
  challengeXdr: string;
}

export interface SubmittedTransactionResult {
  hash: string;
  status: "PENDING" | "SUCCESS" | "FAILED" | "NOT_FOUND" | "ERROR";
  ledger?: number;
  createdAt?: string;
  returnValue?: unknown;
  explorerUrl: string;
  errorResultXdr?: string;
  assetCode?: AssetCode;
  amountStroops?: string;
  amountDisplay?: string;
}

export interface EvidenceRecord {
  id: string;
  child_onchain_id: number;
  task_id?: string | null;
  task_title?: string | null;
  submitted_by: string;
  version: number;
  title: string;
  description: string | null;
  evidence_links?: string[];
  original_filename: string;
  storage_key: string;
  mime_type: string;
  file_size_bytes: number;
  sha256_hash: string;
  onchain_recorded: boolean;
  onchain_tx_hash: string | null;
  review_status: string;
  created_at: string;
  disclaimer: string;
}

export interface TaskDeliverablesResponse {
  taskId: string;
  taskTitle: string;
  childOnchainId: number | null;
  submissions: EvidenceRecord[];
  latestDecision: VerificationDecisionRecord | null;
  founderReviews: FounderReviewRecord[];
  aiReports: AiVerificationReport[];
  revisions: RevisionRecord[];
  disputes: EnhancedDisputeRecord[];
}

export interface OnchainParticipant {
  wallet_address: string;
  roles: string[];
  parent_ids: number[];
  child_ids: number[];
  settled_amount_stroops: string;
  settled_by_asset?: Record<AssetCode, string>;
  source: "stellar-soroban";
}

export interface RegisteredAgent {
  id: string;
  name: string;
  wallet_address: string;
  role: string;
  status: string;
  description: string | null;
  endpoint_url: string | null;
  capabilities: string[];
  created_by?: string | null;
  created_at: string;
}

export interface HorizonTransactionSummary {
  hash: string;
  successful: boolean;
  ledger: number;
  createdAt: string;
  sourceAccount: string;
  feeCharged: string;
  operationCount: number;
  explorerUrl: string;
}

export interface McpTool {
  name: string;
  description: string;
  requiresWalletSignature: boolean;
  inputSchema: Record<string, unknown>;
}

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

export interface AcceptanceCriterion {
  criterionKey: string;
  title: string;
  description: string;
  required: boolean;
  verificationHint?: string;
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
  changeSummary: string | null;
  agreementHash: string;
  createdAt: string;
  verificationConfig?: {
    requireDualApproval: boolean;
    autoRunAiOnSubmit: boolean;
    minConfidenceForAutoEligibility: number;
  };
  disputePolicy?: {
    disputeWindowHours: number;
    allowPartialSettlement: boolean;
    requireIndependentResolver: boolean;
    lateSubmissionPolicy: string;
    reviewTimeoutPolicy: string;
  };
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

export type OpenTaskStatus = "open" | "assigned" | "completed" | "cancelled";
export type TaskApplicationStatus =
  | "pending"
  | "accepted"
  | "rejected"
  | "withdrawn"
  | "cancelled";

export interface TaskApplication {
  id: string;
  taskId: string;
  providerAddress: string;
  message: string;
  status: TaskApplicationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface OpenTaskSummary {
  id: string;
  parentOnchainId?: number;
  founderAddress: string;
  approverAddress?: string;
  title: string;
  description: string;
  deliverables: string[];
  acceptanceCriteria: AcceptanceCriterion[];
  budgetStroops: string;
  budgetUsdc: string;
  assetCode: AssetCode;
  paymentAsset: string;
  submissionDeadline: string;
  reviewPeriodHours: number;
  revisionAllowance: number;
  revisionWindowHours: number;
  verificationCategory: VerificationCategory;
  status: OpenTaskStatus;
  assignedProviderAddress: string | null;
  assignedChildOnchainId: number | null;
  createdAt: string;
  updatedAt: string;
  applicationCount: number;
  viewerApplication: TaskApplication | null;
}

export interface OpenTaskDetail extends OpenTaskSummary {
  isOwner: boolean;
  canApply: boolean;
  applications?: TaskApplication[];
}

export interface ProviderTaskApplication extends TaskApplication {
  task: OpenTaskSummary;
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
  verdict: "APPROVED" | "REJECTED" | "INCONCLUSIVE";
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
  childOnchainId: number;
  submissionVersion: number;
  approverAddress: string;
  verdict: "APPROVED" | "REJECTED";
  reason: string;
  unmetCriteria: string[];
  evidenceRefs: string[];
  isReassessment: boolean;
  supersedesReviewId: string | null;
  createdAt: string;
}

export interface VerificationDecisionRecord {
  id: string;
  childOnchainId: number;
  submissionVersion: number;
  submissionStatus: string;
  founderStatus: "PENDING" | "APPROVED" | "REJECTED";
  aiStatus: "PENDING" | "APPROVED" | "REJECTED" | "INCONCLUSIVE";
  overallStatus:
    | "AWAITING_VERIFICATION"
    | "ELIGIBLE_FOR_SETTLEMENT"
    | "REJECTED_REVISION_OR_DISPUTE"
    | "DISPUTE_ESCALATION"
    | "HUMAN_REVIEW_REQUIRED";
  disputeStatus: "NONE" | "OPEN" | "RESOLVED";
  settlementStatus: "LOCKED" | "ELIGIBLE" | "SETTLED" | "REFUNDED";
  founderReviewId: string | null;
  aiReportId: string | null;
  rationale: string;
  decidedAt: string;
}

export interface DeadlineItem {
  id: string;
  childOnchainId: number;
  deadlineType: string;
  dueAt: string;
  status: string;
  remainingSeconds: number;
  isOverdue: boolean;
  notes: string | null;
  triggeredAt?: string | null;
  agreementId?: string | null;
}

export interface ReviewTimeoutItem {
  id: string;
  childOnchainId: number;
  submissionVersion: number;
  dueAt: string;
  resolutionAction: string;
  detectedAt?: string;
  resolvedAt?: string | null;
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

export interface EnhancedDisputeRecord {
  id: string;
  childOnchainId: number;
  agreementId: string | null;
  agreementVersion: number | null;
  raisedBy: string;
  reason: string;
  triggerSource: string;
  founderReviewId: string | null;
  aiReportId: string | null;
  evidenceRefs: string[];
  status: "open" | "awaiting_evidence" | "resolved" | string;
  outcome: string | null;
  resolverAddress: string | null;
  resolutionReason: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface DisputeListItem extends ChildOrder {
  agreement: { id: string; version: number; agreementHash: string } | null;
  latestFounderReview: FounderReviewRecord | null;
  latestAiReport: AiVerificationReport | null;
  revisionCount: number;
  enhancedRecords: EnhancedDisputeRecord[];
}

export interface AuditLogEntry {
  id: string;
  action: string;
  actor_address: string | null;
  created_at: string;
  details?: unknown;
}

export interface DisputeDetailResponse {
  child: ChildOrder;
  hasDispute: boolean;
  agreement: AgreementRecord | null;
  founderReviews: FounderReviewRecord[];
  aiReports: AiVerificationReport[];
  revisions: RevisionRecord[];
  enhancedRecords: EnhancedDisputeRecord[];
  auditHistory: AuditLogEntry[];
}

export interface VerificationStatusResponse {
  aiProviderConfigured: boolean;
  aiProvider: string;
  aiModel: string | null;
  decisions: VerificationDecisionRecord[];
  reports: AiVerificationReport[];
  reviews: FounderReviewRecord[];
  revisions?: RevisionRecord[];
}

export interface VerificationChildResponse {
  childId: number;
  latestDecision: VerificationDecisionRecord | null;
  decisions: VerificationDecisionRecord[];
  reports: AiVerificationReport[];
  reviews: FounderReviewRecord[];
  revisions: RevisionRecord[];
}

export interface DeadlinesResponse {
  serverUtcNow: string;
  events: DeadlineItem[];
  timeouts: ReviewTimeoutItem[];
}

export interface ReputationProfile {
  walletAddress: string;
  notice: string;
  verifiedOnchainSummary: Record<
    string,
    | number
    | string
    | Record<string, { stroops: string; formatted: string }>
  >;
  verifiedWorkflowFacts: Record<string, number>;
  facts?: Array<{
    id: string;
    factType: string;
    childOnchainId: number | null;
    amountStroops: string | null;
    verifiedSource: string;
    recordedAt: string;
  }>;
}

export interface AuthSession {
  walletAddress: string;
  network: string;
  issuedAt: string;
  expiresAt: string;
}

export interface HealthResponse {
  status: string;
  service?: string;
  network: string;
  contractId?: string;
  database: { configured: boolean; connected: boolean; latencyMs?: number; error?: string };
  timestamp?: string;
}

export interface StellarHealthResponse {
  connected: boolean;
  network: string;
  rpcUrl: string;
  contractId: string;
  latencyMs: number;
  rpc: { status: string; latestLedger: number };
}

export interface ContractMetadata {
  name: string;
  contractId: string;
  usdcContractId: string;
  xlmContractId?: string;
  assets?: Record<AssetCode, string>;
  network: string;
  networkPassphrase: string;
  rpcUrl: string;
  horizonUrl: string;
  explorerUrl: string;
  methods: string[];
}

export interface EvidenceChildResponse {
  childId: number;
  onchainEvidenceHash: string | null;
  onchainStatus: string | null;
  submissionCount: number;
  records: EvidenceRecord[];
  assuranceStages: Array<{ stage: string; completed: boolean }>;
}

export interface EvidenceIntegrityResponse {
  evidenceId: string;
  recordedSha256: string;
  computedSha256: string;
  fileIntegrityValid: boolean;
  matchesOnchainHash: boolean | null;
  expectedOnchainHash: string | null;
  verifiedAt: string;
  disclaimer: string;
}

export interface ParentActivityResponse {
  parentId: number;
  milestones: Array<{
    type: string;
    label: string;
    status: string;
    amountUsdc?: string;
    assetCode?: AssetCode;
  }>;
  auditEntries: AuditLogEntry[];
}

export interface AgreementDetailRecord extends AgreementRecord {
  auditEvents?: Array<{
    id: string;
    eventType: string;
    actorAddress: string | null;
    createdAt: string;
  }>;
}
