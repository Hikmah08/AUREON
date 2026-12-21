import assert from "node:assert/strict";
import {
  getChild,
  getContractCounters,
  getOverview,
  getParent,
  getStellarHealth,
} from "../blockchain/aureon.js";
import { ContractCallError } from "../utils/errors.js";

console.log("Checking live Stellar Testnet RPC...");
const health = await getStellarHealth();
assert.equal(health.connected, true);
console.log(`RPC healthy: ledger ${health.rpc.latestLedger} (${health.latencyMs}ms)`);

const counters = await getContractCounters();
console.log("Contract counters:", counters);
assert.ok(counters.totalParentsCreated >= 2);
assert.ok(counters.totalChildrenCreated >= 4);

const parent2 = await getParent(2);
console.log("Parent 2:", {
  id: parent2.id,
  status: parent2.status,
  funded_usdc: parent2.funded_amount_usdc,
  settled_usdc: parent2.settled_amount_usdc,
  refunded_usdc: parent2.refunded_amount_usdc,
  remaining_escrow_usdc: parent2.remaining_escrow_usdc,
  open_child_count: parent2.open_child_count,
});
assert.equal(parent2.status, "Closed");
assert.equal(parent2.funded_amount_usdc, "20.00");
assert.equal(parent2.settled_amount_usdc, "14.00");
assert.equal(parent2.refunded_amount_usdc, "6.00");
assert.equal(parent2.remaining_escrow_usdc, "0.00");

const child3 = await getChild(3);
console.log("Child 3:", {
  id: child3.id,
  parent_id: child3.parent_id,
  budget_usdc: child3.budget_usdc,
  status: child3.status,
  evidence_hash: child3.evidence_hash,
});
assert.equal(child3.parent_id, 2);
assert.equal(child3.budget_usdc, "6.00");
assert.equal(child3.status, "Settled");

const child4 = await getChild(4);
console.log("Child 4:", {
  id: child4.id,
  parent_id: child4.parent_id,
  budget_usdc: child4.budget_usdc,
  status: child4.status,
  dispute_resolution: child4.dispute_resolution_label,
  rejection_reason: child4.rejection_reason,
  dispute_reason: child4.dispute_reason,
});
assert.equal(child4.parent_id, 2);
assert.equal(child4.budget_usdc, "8.00");
assert.equal(child4.status, "Settled");
assert.equal(child4.dispute_resolution_label, "ReleasePayment");

// Verify missing record maps cleanly to 404 ContractCallError
let got404 = false;
try {
  await getParent(99999);
} catch (error) {
  if (error instanceof ContractCallError && error.statusCode === 404) {
    got404 = true;
  }
}
assert.equal(got404, true, "Expected ParentNotFound to map to HTTP 404");

const overview = await getOverview();
console.log("Overview summary:", {
  parentCount: overview.parentCount,
  childCount: overview.childCount,
  totalFundedUsdc: overview.totalFundedUsdc,
  totalSettledUsdc: overview.totalSettledUsdc,
  totalRefundedUsdc: overview.totalRefundedUsdc,
  totalEscrowRemainingUsdc: overview.totalEscrowRemainingUsdc,
});

console.log("ALL LIVE STELLAR TESTNET CHECKS PASSED.");
