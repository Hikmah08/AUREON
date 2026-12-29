import crypto from "node:crypto";
import { dbQuery } from "../db/pool.js";
import { canUsePostgres } from "../db/workflowStore.js";

/**
 * Generates a unique synthetic child ID for isolated test runs.
 * Uses a random range far above real on-chain IDs (4e12..8e12) so repeated
 * runs and reused PIDs can never collide with stale fixtures or on-chain IDs.
 */
let seq = 0;
export function nextTestChildId(): number {
  seq += 1;
  return 4_000_000_000_000 + crypto.randomInt(0, 4_000_000_000_000) + seq;
}

/**
 * Deletes only the PostgreSQL rows created by a test for specific IDs.
 * Safe for parallel test files and never touches unrelated or production data.
 */
export async function cleanupTestFixtures(params: {
  agreementIds?: string[];
  childIds?: number[];
  walletAddresses?: string[];
}): Promise<void> {
  try {
    if (!(await canUsePostgres())) return;
  } catch {
    // Test cleanup must not turn a missing PostgreSQL service into a new
    // test failure. Production workflowStore paths still fail closed.
    return;
  }

  const childIds = params.childIds ?? [];
  const agreementIds = params.agreementIds ?? [];
  const wallets = params.walletAddresses ?? [];

  if (childIds.length > 0) {
    await dbQuery("DELETE FROM verification_decisions WHERE child_onchain_id = ANY($1::bigint[])", [childIds]);
    await dbQuery("DELETE FROM verification_reports WHERE child_onchain_id = ANY($1::bigint[])", [childIds]);
    await dbQuery("DELETE FROM verification_jobs WHERE child_onchain_id = ANY($1::bigint[])", [childIds]);
    await dbQuery("DELETE FROM founder_reviews WHERE child_onchain_id = ANY($1::bigint[])", [childIds]);
    await dbQuery("DELETE FROM review_timeouts WHERE child_onchain_id = ANY($1::bigint[])", [childIds]);
    await dbQuery("DELETE FROM revision_history WHERE child_onchain_id = ANY($1::bigint[])", [childIds]);
    await dbQuery("DELETE FROM deadline_events WHERE child_onchain_id = ANY($1::bigint[])", [childIds]);
    await dbQuery("DELETE FROM disputes WHERE child_onchain_id = ANY($1::bigint[])", [childIds]);
    await dbQuery("DELETE FROM reputation_facts WHERE child_onchain_id = ANY($1::bigint[])", [childIds]);
    await dbQuery("DELETE FROM evidence_submissions WHERE child_onchain_id = ANY($1::bigint[])", [childIds]);
    await dbQuery("DELETE FROM evidence_metadata WHERE child_onchain_id = ANY($1::bigint[])", [childIds]);
    await dbQuery("DELETE FROM audit_events WHERE entity_type = 'verification_decision' AND entity_id = ANY($1::text[])", [
      childIds.map(String),
    ]);
    await dbQuery("DELETE FROM agreements WHERE child_onchain_id = ANY($1::bigint[])", [childIds]);
  }

  if (agreementIds.length > 0) {
    await dbQuery("DELETE FROM audit_events WHERE entity_type = 'agreement' AND entity_id = ANY($1::text[])", [
      agreementIds,
    ]);
    await dbQuery("DELETE FROM agreements WHERE id = ANY($1::uuid[])", [agreementIds]);
  }

  if (wallets.length > 0) {
    await dbQuery("DELETE FROM wallet_challenges WHERE wallet_address = ANY($1::text[])", [wallets]);
    await dbQuery("DELETE FROM reputation_facts WHERE wallet_address = ANY($1::text[])", [wallets]);
  }
}
