import { dbQuery } from "../db/pool.js";
import { canUsePostgres } from "../db/workflowStore.js";

/**
 * Generates a unique positive integer child ID for isolated test runs so
 * parallel test files never collide on PostgreSQL UNIQUE constraints.
 */
let seq = 0;
export function nextTestChildId(): number {
  seq += 1;
  // Combine timestamp low bits, pid, and local sequence inside JS safe int range
  const base = 900_000_000 + (process.pid % 10_000) * 10_000 + seq * 7;
  return base + Math.floor(Math.random() * 6);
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
  if (!(await canUsePostgres())) return;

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
