import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { checkDatabaseHealth, closePool, dbQuery } from "../db/pool.js";

const dbHealth = await checkDatabaseHealth();
const pgAvailable = dbHealth.configured && dbHealth.connected;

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
      await closePool();
    },
  );
});
