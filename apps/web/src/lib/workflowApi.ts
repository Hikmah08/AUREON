import { api } from "./api";

/**
 * Convenience facade over the workflow endpoints used by multiple workspaces.
 * All authenticated calls attach the bearer token set by WalletProvider.
 */
export const workflowApi = {
  listAgreements: api.listAgreements,
  getAgreement: api.getAgreement,
  getAgreementByChild: api.getAgreementByChild,
  createAgreement: api.createAgreement,
  confirmAgreement: api.confirmAgreement,
  amendAgreement: api.amendAgreement,
  activateAgreement: api.activateAgreement,

  getVerificationStatus: api.getVerificationStatus,
  getChildVerification: api.getChildVerification,
  submitFounderReview: api.submitFounderReview,
  runAiVerification: api.runAiVerification,

  getDeadlines: api.getDeadlines,
  sweepDeadlines: api.sweepDeadlines,

  getReputation: api.getReputation,

  listEnhancedDisputes: api.listEnhancedDisputes,
  getDisputeDetail: api.getDisputeDetail,
  resolveDisputeDecision: api.resolveDisputeDecision,
};
