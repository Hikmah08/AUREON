import { dbQuery, isDatabaseConfigured } from "./pool.js";
import type { ChildOrder, ParentOrder } from "../blockchain/types.js";
import { ServiceUnavailableError } from "../utils/errors.js";

function requireDb() {
  if (!isDatabaseConfigured()) {
    throw new ServiceUnavailableError(
      "PostgreSQL database is not configured. Set DATABASE_URL to enable persistence.",
      "DATABASE_NOT_CONFIGURED",
    );
  }
}

export interface AgentRecord {
  id: string;
  name: string;
  wallet_address: string;
  role: "orchestrator" | "provider" | "approver" | "validator" | "external";
  status: "active" | "paused" | "retired";
  description: string | null;
  endpoint_url: string | null;
  a2a_card_url: string | null;
  metadata: Record<string, unknown>;
  capabilities: string[];
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export async function upsertParentIndex(parent: ParentOrder, contractId: string, network: string) {
  if (!isDatabaseConfigured()) return;
  await dbQuery(
      `INSERT INTO parent_orders (
        onchain_id, contract_id, network, owner_address, approver_address,
        token_address, asset_code, asset_token_address,
        total_budget_stroops, funded_amount_stroops,
        allocated_budget_stroops, settled_amount_stroops, refunded_amount_stroops,
        open_child_count, status, last_synced_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NOW(),NOW())
      ON CONFLICT (onchain_id) DO UPDATE SET
        token_address = EXCLUDED.token_address,
        asset_code = EXCLUDED.asset_code,
        asset_token_address = EXCLUDED.asset_token_address,
        funded_amount_stroops = EXCLUDED.funded_amount_stroops,
        allocated_budget_stroops = EXCLUDED.allocated_budget_stroops,
        settled_amount_stroops = EXCLUDED.settled_amount_stroops,
        refunded_amount_stroops = EXCLUDED.refunded_amount_stroops,
        open_child_count = EXCLUDED.open_child_count,
        status = EXCLUDED.status,
        last_synced_at = NOW(),
        updated_at = NOW()`,
      [
        parent.id,
        contractId,
        network,
        parent.owner,
        parent.approver,
        parent.token_address,
        parent.asset_code,
        parent.asset_token_address,
        parent.total_budget,
        parent.funded_amount,
        parent.allocated_budget,
        parent.settled_amount,
        parent.refunded_amount,
        parent.open_child_count,
        parent.status,
      ],
  );
}

export async function upsertChildIndex(child: ChildOrder) {
  if (!isDatabaseConfigured()) return;
  await dbQuery(
      `INSERT INTO child_orders (
        onchain_id, parent_onchain_id, provider_address, budget_stroops,
        settled_amount_stroops, status, evidence_hash, submission_count,
        rejection_reason, dispute_reason, dispute_resolution,
        last_synced_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW(),NOW())
      ON CONFLICT (onchain_id) DO UPDATE SET
        settled_amount_stroops = EXCLUDED.settled_amount_stroops,
        status = EXCLUDED.status,
        evidence_hash = EXCLUDED.evidence_hash,
        submission_count = EXCLUDED.submission_count,
        rejection_reason = EXCLUDED.rejection_reason,
        dispute_reason = EXCLUDED.dispute_reason,
        dispute_resolution = EXCLUDED.dispute_resolution,
        last_synced_at = NOW(),
        updated_at = NOW()`,
      [
        child.id,
        child.parent_id,
        child.provider,
        child.budget,
        child.settled_amount,
        child.status,
        child.evidence_hash,
        child.submission_count,
        child.rejection_reason,
        child.dispute_reason,
        child.dispute_resolution,
      ],
  );
}

export async function recordAuditLog(entry: {
  actorAddress?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
  details?: Record<string, unknown>;
}) {
  if (!isDatabaseConfigured()) return;
  await dbQuery(
      `INSERT INTO audit_logs (
        actor_address, action, resource_type, resource_id, request_id, ip_address, details
      ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
      [
        entry.actorAddress ?? null,
        entry.action,
        entry.resourceType,
        entry.resourceId ?? null,
        entry.requestId ?? null,
        entry.ipAddress ?? null,
        JSON.stringify(entry.details ?? {}),
      ],
  );
}

export async function recordTransaction(tx: {
  txHash: string;
  network: string;
  contractId: string;
  operation: string;
  parentOnchainId?: number | null;
  childOnchainId?: number | null;
  senderAddress?: string | null;
  recipientAddress?: string | null;
  amountStroops?: string | null;
  status: "PENDING" | "SUCCESS" | "FAILED" | "ERROR";
  ledger?: number | null;
  errorMessage?: string | null;
  explorerUrl: string;
  signedXdrHash?: string;
  operationPayload?: Record<string, unknown>;
}) {
  if (!isDatabaseConfigured()) return;
  const reconciliationStatus =
    tx.status === "SUCCESS"
      ? "CONFIRMED_SUCCESS"
      : tx.status === "FAILED" || tx.status === "ERROR"
        ? "CONFIRMED_FAILED"
        : "PENDING_CONFIRMATION";
  await dbQuery(
      `INSERT INTO blockchain_transactions (
        tx_hash, network, contract_id, operation, parent_onchain_id, child_onchain_id,
        sender_address, recipient_address, amount_stroops, status, ledger, error_message,
        explorer_url, confirmed_at, reconciliation_status, operation_payload,
        signed_xdr_hash, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,
        CASE WHEN $10 IN ('SUCCESS','FAILED','ERROR') THEN NOW() ELSE NULL END,
        $14, $15::jsonb, $16, NOW())
      ON CONFLICT (tx_hash) DO UPDATE SET
        status = EXCLUDED.status,
        ledger = COALESCE(EXCLUDED.ledger, blockchain_transactions.ledger),
        error_message = COALESCE(EXCLUDED.error_message, blockchain_transactions.error_message),
        confirmed_at = CASE WHEN EXCLUDED.status IN ('SUCCESS','FAILED','ERROR') THEN NOW() ELSE blockchain_transactions.confirmed_at END,
        reconciliation_status = EXCLUDED.reconciliation_status,
        operation_payload = CASE
          WHEN EXCLUDED.operation_payload = '{}'::jsonb THEN blockchain_transactions.operation_payload
          ELSE EXCLUDED.operation_payload
        END,
        signed_xdr_hash = COALESCE(EXCLUDED.signed_xdr_hash, blockchain_transactions.signed_xdr_hash),
        updated_at = NOW()`,
      [
        tx.txHash,
        tx.network,
        tx.contractId,
        tx.operation,
        tx.parentOnchainId ?? null,
        tx.childOnchainId ?? null,
        tx.senderAddress ?? null,
        tx.recipientAddress ?? null,
        tx.amountStroops ?? null,
        tx.status,
        tx.ledger ?? null,
        tx.errorMessage ?? null,
        tx.explorerUrl,
        reconciliationStatus,
        JSON.stringify(tx.operationPayload ?? {}),
        tx.signedXdrHash ?? null,
      ],
  );
}

export async function listTransactionsFromDb(
  limit = 50,
  offset = 0,
  filters?: {
    accountAddress?: string;
    parentOnchainIds?: number[];
    childOnchainIds?: number[];
  },
) {
  requireDb();
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (filters?.accountAddress) {
    params.push(filters.accountAddress);
    conditions.push(
      `(sender_address = $${params.length} OR recipient_address = $${params.length})`,
    );
  }
  if (filters?.parentOnchainIds && filters.parentOnchainIds.length > 0) {
    params.push(filters.parentOnchainIds);
    conditions.push(`parent_onchain_id = ANY($${params.length}::int[])`);
  }
  if (filters?.childOnchainIds && filters.childOnchainIds.length > 0) {
    params.push(filters.childOnchainIds);
    conditions.push(`child_onchain_id = ANY($${params.length}::int[])`);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(" OR ")}` : "";
  const countRes = await dbQuery<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM blockchain_transactions ${where}`,
    params,
  );
  const pagedParams = [...params, limit, offset];
  const rows = await dbQuery(
    `SELECT * FROM blockchain_transactions ${where}
     ORDER BY submitted_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    pagedParams,
  );
  return {
    items: rows.rows,
    total: Number(countRes.rows[0]?.count ?? 0),
  };
}

export async function listAuditLogsByResource(resourceType: string, resourceId: string) {
  if (!isDatabaseConfigured()) return [];
  const res = await dbQuery(
      `SELECT id, actor_address, action, resource_type, resource_id, details, created_at
       FROM audit_logs
       WHERE resource_type = $1 AND resource_id = $2
       ORDER BY created_at DESC
       LIMIT 100`,
      [resourceType, resourceId],
  );
  return res.rows;
}

export async function listAgentsFromDb(filters?: {
  role?: string;
  status?: string;
  limit?: number;
  offset?: number;
}): Promise<{ items: AgentRecord[]; total: number }> {
  requireDb();
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters?.role) {
    params.push(filters.role);
    conditions.push(`a.role = $${params.length}`);
  }
  if (filters?.status) {
    params.push(filters.status);
    conditions.push(`a.status = $${params.length}`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = filters?.limit ?? 50;
  const offset = filters?.offset ?? 0;

  const res = await dbQuery(
    `SELECT a.*, COALESCE(
       ARRAY_AGG(c.capability) FILTER (WHERE c.capability IS NOT NULL), '{}'
     ) AS capabilities
     FROM agents a
     LEFT JOIN agent_capabilities c ON c.agent_id = a.id
     ${where}
     GROUP BY a.id
     ORDER BY a.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset],
  );

  const countRes = await dbQuery<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM agents a ${where}`,
    params,
  );

  return {
    items: res.rows as AgentRecord[],
    total: Number(countRes.rows[0]?.count ?? 0),
  };
}

export async function createAgentInDb(input: {
  name: string;
  walletAddress: string;
  role: AgentRecord["role"];
  description?: string | null;
  endpointUrl?: string | null;
  a2aCardUrl?: string | null;
  capabilities?: string[];
  createdBy?: string | null;
}): Promise<AgentRecord> {
  requireDb();
  const inserted = await dbQuery<AgentRecord>(
    `INSERT INTO agents (name, wallet_address, role, description, endpoint_url, a2a_card_url, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING *, '{}'::text[] AS capabilities`,
    [
      input.name,
      input.walletAddress,
      input.role,
      input.description ?? null,
      input.endpointUrl ?? null,
      input.a2aCardUrl ?? null,
      input.createdBy ?? null,
    ],
  );
  const agent = inserted.rows[0]!;

  const caps = input.capabilities ?? [];
  for (const cap of caps) {
    await dbQuery(
      `INSERT INTO agent_capabilities (agent_id, capability) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
      [agent.id, cap],
    );
  }
  agent.capabilities = caps;
  return agent;
}

export async function getAgentByIdFromDb(id: string): Promise<AgentRecord | null> {
  requireDb();
  const res = await dbQuery(
    `SELECT a.*, COALESCE(
       ARRAY_AGG(c.capability) FILTER (WHERE c.capability IS NOT NULL), '{}'
     ) AS capabilities
     FROM agents a
     LEFT JOIN agent_capabilities c ON c.agent_id = a.id
     WHERE a.id = $1
     GROUP BY a.id`,
    [id],
  );
  return (res.rows[0] as AgentRecord | undefined) ?? null;
}

export async function updateAgentInDb(
  id: string,
  patch: {
    name?: string;
    status?: AgentRecord["status"];
    description?: string | null;
    endpointUrl?: string | null;
    capabilities?: string[];
  },
): Promise<AgentRecord | null> {
  requireDb();
  const updates: string[] = [];
  const params: unknown[] = [];

  if (patch.name !== undefined) {
    params.push(patch.name);
    updates.push(`name = $${params.length}`);
  }
  if (patch.status !== undefined) {
    params.push(patch.status);
    updates.push(`status = $${params.length}`);
  }
  if (patch.description !== undefined) {
    params.push(patch.description);
    updates.push(`description = $${params.length}`);
  }
  if (patch.endpointUrl !== undefined) {
    params.push(patch.endpointUrl);
    updates.push(`endpoint_url = $${params.length}`);
  }

  if (updates.length > 0) {
    params.push(id);
    await dbQuery(
      `UPDATE agents SET ${updates.join(", ")}, updated_at = NOW() WHERE id = $${params.length}`,
      params,
    );
  }

  if (patch.capabilities !== undefined) {
    await dbQuery(`DELETE FROM agent_capabilities WHERE agent_id = $1`, [id]);
    for (const cap of patch.capabilities) {
      await dbQuery(
        `INSERT INTO agent_capabilities (agent_id, capability) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
        [id, cap],
      );
    }
  }

  return getAgentByIdFromDb(id);
}

export async function assignAgentToChildInDb(childOnchainId: number, agentId: string) {
  requireDb();
  await dbQuery(
    `UPDATE child_orders SET assigned_agent_id = $1, updated_at = NOW() WHERE onchain_id = $2`,
    [agentId, childOnchainId],
  );
}
