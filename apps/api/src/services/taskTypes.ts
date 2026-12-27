import type { AssetCode } from "../utils/assets.js";
import type { AcceptanceCriterion, VerificationCategory } from "./agreementTypes.js";

export type OpenTaskStatus = "open" | "assigned" | "completed" | "cancelled";
export type TaskApplicationStatus =
  | "pending"
  | "accepted"
  | "rejected"
  | "withdrawn"
  | "cancelled";

export interface OpenTask {
  id: string;
  parentOnchainId: number;
  founderAddress: string;
  approverAddress: string;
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
}

export interface TaskApplication {
  id: string;
  taskId: string;
  providerAddress: string;
  message: string;
  status: TaskApplicationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface OpenTaskSummary extends OpenTask {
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
