import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { checkDatabaseHealth, closePool, dbQuery } from "../db/pool.js";
import { resetConfigCache } from "../config/env.js";
import {
  saveEvidence,
  verifyEvidenceIntegrity,
} from "../services/evidence.js";
import { nextTestChildId } from "./testHelpers.js";

const dbHealth = await checkDatabaseHealth();
const pgAvailable = dbHealth.configured && dbHealth.connected;

after(async () => {
  await closePool();
});

describe("PostgreSQL integration tests", () => {
  it(
    pgAvailable
      ? "verifies Phase 1 and Phase 2 schema tables exist and accept writes"
      : "SKIPPED (PostgreSQL daemon is not running locally; start via docker compose up -d postgres)",
    { skip: !pgAvailable },
    async () => {
      const tablesRes = await dbQuery<{ tablename: string }>(
        `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
      );
      const names = new Set(tablesRes.rows.map((r) => r.tablename));
      for (const required of [
        "agreements",
        "agreement_versions",
        "agreement_confirmations",
        "verification_jobs",
        "verification_reports",
        "founder_reviews",
        "verification_decisions",
        "deadline_events",
        "review_timeouts",
        "reputation_facts",
      ]) {
        assert.ok(names.has(required), `Missing required table: ${required}`);
      }
      const txColumns = await dbQuery<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
         WHERE table_name = 'blockchain_transactions'`,
      );
      const txNames = new Set(txColumns.rows.map((r) => r.column_name));
      for (const required of [
        "reconciliation_status",
        "operation_payload",
        "reconciliation_attempted_at",
        "signed_xdr_hash",
        "updated_at",
      ]) {
        assert.ok(txNames.has(required), `Missing reconciliation column: ${required}`);
      }

      const eventId = crypto.randomUUID();
      try {
        await dbQuery(
          `INSERT INTO audit_events (id, entity_type, entity_id, event_type, payload)
           VALUES ($1,$2,$3,$4,$5::jsonb)`,
          [eventId, "postgres_integration_test", eventId, "write_test", JSON.stringify({ verified: true })],
        );
        const readBack = await dbQuery<{ payload: unknown }>(
          `SELECT payload FROM audit_events WHERE id = $1`,
          [eventId],
        );
        assert.equal(readBack.rowCount, 1);
        assert.deepEqual(readBack.rows[0]?.payload, { verified: true });
      } finally {
        await dbQuery(`DELETE FROM audit_events WHERE id = $1`, [eventId]);
      }
    },
  );

  it(
    pgAvailable
      ? "persists and versions uploaded evidence in PostgreSQL"
      : "SKIPPED (PostgreSQL daemon is not running locally; start via docker compose up -d postgres)",
    { skip: !pgAvailable },
    async () => {
      const tmpDir = path.join(os.tmpdir(), `aureon-evidence-pg-${Date.now()}`);
      const childId = nextTestChildId();
      const submitter = Keypair.random().publicKey();
      process.env.EVIDENCE_STORAGE_DIR = tmpDir;
      resetConfigCache();
      try {
        const v1 = await saveEvidence({
          childOnchainId: childId,
          submittedBy: submitter,
          title: "PG Evidence v1",
          originalFilename: "deliverable.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify({ version: 1 })),
        });
        assert.equal(v1.version, 1);

        const v2 = await saveEvidence({
          childOnchainId: childId,
          submittedBy: submitter,
          title: "PG Evidence v2",
          originalFilename: "deliverable.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify({ version: 2 })),
        });
        assert.equal(v2.version, 2);

        const integrity = await verifyEvidenceIntegrity(v1.id, v1.sha256_hash);
        assert.equal(integrity.fileIntegrityValid, true);
        assert.equal(integrity.matchesOnchainHash, true);

        const stored = await dbQuery<{ count: string }>(
          "SELECT COUNT(*)::text AS count FROM evidence_metadata WHERE child_onchain_id = $1",
          [childId],
        );
        assert.equal(Number(stored.rows[0]?.count ?? 0), 2);
      } finally {
        await dbQuery("DELETE FROM evidence_metadata WHERE child_onchain_id = $1", [childId]);
        await fs.rm(tmpDir, { recursive: true, force: true });
        delete process.env.EVIDENCE_STORAGE_DIR;
        resetConfigCache();
      }
    },
  );
});
