export type ParentStatus = "Active" | "Closed";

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
  total_budget_usdc: string;
  funded_amount_usdc: string;
  allocated_budget_usdc: string;
  settled_amount_usdc: string;
  refunded_amount_usdc: string;
  remaining_escrow_usdc: string;
  unallocated_budget_usdc: string;
  explorer_url: string;
  source: "stellar-soroban";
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
  explorer_url: string;
  source: "stellar-soroban";
}

export interface ContractCounters {
  nextParentId: number;
  nextChildId: number;
  totalParentsCreated: number;
  totalChildrenCreated: number;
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
}

export interface SubmittedTransactionResult {
  hash: string;
  status: "PENDING" | "SUCCESS" | "FAILED" | "NOT_FOUND" | "ERROR";
  ledger?: number;
  createdAt?: string;
  returnValue?: unknown;
  explorerUrl: string;
  errorResultXdr?: string;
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
  disputesRequiringAttention: ChildOrder[];
  recentParents: ParentOrder[];
  recentChildren: ChildOrder[];
  syncedAt: string;
}
