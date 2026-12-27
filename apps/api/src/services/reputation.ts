import { listReputationFacts } from "../db/workflowStore.js";
import { listChildren, listParents } from "../blockchain/aureon.js";
import { formatStroopsToUsdc } from "../utils/money.js";

/**
 * Produces strictly factual, evidence-backed performance histories.
 * Does NOT compute manipulative subjective reputation scores or penalize legitimate disputes.
 */
export async function getWalletReputationProfile(walletAddress: string) {
  const [facts, parents, children] = await Promise.all([
    listReputationFacts(walletAddress),
    listParents().catch(() => []),
    listChildren().catch(() => []),
  ]);

  const providerChildren = children.filter((c) => c.provider === walletAddress);
  const ownedParents = parents.filter((p) => p.owner === walletAddress);
  const approverParents = parents.filter((p) => p.approver === walletAddress);

  const settledByAsset = {
    USDC: 0n,
    XLM: 0n,
  };
  for (const child of providerChildren) {
    settledByAsset[child.asset_code] += BigInt(child.settled_amount);
  }
  const onchainSettledStroops = settledByAsset.USDC;

  const countFact = (type: string) => facts.filter((f) => f.factType === type).length;

  return {
    walletAddress,
    notice:
      "Factual performance history only. Subjective marketplace scoring is intentionally excluded, and raising legitimate disputes is never penalized.",
    verifiedOnchainSummary: {
      ownedParentOrders: ownedParents.length,
      approverParentOrders: approverParents.length,
      assignedChildOrders: providerChildren.length,
      settledChildOrders: providerChildren.filter((c) => c.status === "Settled").length,
      totalSettledStroops: onchainSettledStroops.toString(),
      totalSettledUsdc: formatStroopsToUsdc(onchainSettledStroops),
      settledByAsset: {
        USDC: {
          stroops: settledByAsset.USDC.toString(),
          formatted: formatStroopsToUsdc(settledByAsset.USDC),
        },
        XLM: {
          stroops: settledByAsset.XLM.toString(),
          formatted: formatStroopsToUsdc(settledByAsset.XLM),
        },
      },
    },
    verifiedWorkflowFacts: {
      assignmentsCompleted: countFact("assignment_completed"),
      submissionsAccepted: countFact("submission_accepted"),
      submissionsRejected: countFact("submission_rejected"),
      revisionsSucceeded: countFact("revision_succeeded"),
      deadlinesMet: countFact("deadline_met"),
      deadlinesMissed: countFact("deadline_missed"),
      reviewTimeoutsMissed: countFact("review_timeout_missed"),
      disputesResolvedRelease: countFact("dispute_resolved_release"),
      disputesResolvedUphold: countFact("dispute_resolved_uphold"),
    },
    rawFacts: facts,
  };
}
