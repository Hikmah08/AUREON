import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  getAccountExplorerUrl,
  getAccountTransactionsFromHorizon,
  getContractExplorerUrl,
  getTokenBalance,
  getTransactionStatus,
  getTxExplorerUrl,
  listChildren,
  listParents,
  submitSignedTransaction,
} from "../blockchain/aureon.js";
import crypto from "node:crypto";
import { getConfig } from "../config/env.js";
import { dbQuery, isDatabaseConfigured } from "../db/pool.js";
import { saveParentAssetMetadata } from "../db/parentAssetStore.js";
import {
  parseCreatedParentId,
  resolveSelectedAsset,
} from "../blockchain/assets.js";
import { ASSET_CODES } from "../utils/assets.js";
import { requireAuth } from "../middleware/auth.js";
import {
  createParentAssetIntentChallenge,
  validateDisputeEvidenceReferences,
  validateSignedTransaction,
} from "../services/transactionValidation.js";
import {
  listTransactionsFromDb,
  recordAuditLog,
  recordTransaction,
} from "../db/repositories.js";
import { buildPaginationMeta, sendSuccess } from "../utils/response.js";
import {
  paginationQuerySchema,
  parseOrThrow,
  positiveIntIdSchema,
  stellarAddressSchema,
  stellarContractIdSchema,
  stellarPublicKeySchema,
  txHashSchema,
} from "../utils/validation.js";
import {
  getAgreementRecordByChildId,
  listEnhancedDisputes,
  saveEnhancedDispute,
} from "../db/workflowStore.js";
import { scheduleDisputeDeadlines } from "../services/deadlines.js";
import { ForbiddenError, ValidationError } from "../utils/errors.js";
import { loadAccessibleOrderSet } from "../services/orderAccess.js";
import { getEvidenceById } from "../services/evidence.js";

const submitTxBodySchema = z.object({
  signedXdr: z.string().min(20).max(20000),
  operation: z.string().min(1).max(60).optional(),
  parentId: positiveIntIdSchema.optional(),
  childId: positiveIntIdSchema.optional(),
  senderAddress: stellarAddressSchema.optional(),
  recipientAddress: stellarAddressSchema.optional(),
  amountStroops: z.string().regex(/^\d+$/).optional(),
  assetCode: z.enum(ASSET_CODES).optional(),
  assetTokenAddress: stellarContractIdSchema.optional(),
  tokenAddress: stellarContractIdSchema.optional(),
  assetIntent: z.object({
    nonce: z.string().regex(/^[0-9a-f]{48}$/),
    expiresAt: z.string().datetime(),
    signature: z.string().min(1).optional(),
    signedChallengeXdr: z.string().min(20).max(20000).optional(),
  }).optional(),
  waitForConfirmation: z.boolean().optional(),
  disputeReason: z.string().min(1).max(500).optional(),
  disputeEvidenceRefs: z.array(z.string().max(500)).max(20).optional(),
}).superRefine((body, ctx) => {
  if (body.operation === "raise_dispute") {
    if (!body.childId) {
      ctx.addIssue({
        code: "custom",
        path: ["childId"],
        message: "childId is required for raise_dispute submission.",
      });
    }
    if (!body.senderAddress) {
      ctx.addIssue({
        code: "custom",
        path: ["senderAddress"],
        message: "senderAddress is required for raise_dispute submission.",
      });
    }
  }
});

export async function transactionRoutes(app: FastifyInstance) {
  const config = getConfig();

  app.post("/transactions/asset-intent", {
    preHandler: [requireAuth],
    schema: { tags: ["Transactions"], summary: "Create a wallet-signable Parent Order asset intent" },
  }, async (request, reply) => {
    const body = parseOrThrow(
      z.object({
        signedXdr: z.string().min(20).max(20000),
        assetCode: z.enum(ASSET_CODES),
        assetTokenAddress: stellarContractIdSchema,
      }),
      request.body,
    );
    const challenge = await createParentAssetIntentChallenge({
      ...body,
      actorAddress: request.authUser!.sub,
    });
    return sendSuccess(reply, challenge, { statusCode: 201 });
  });

  /**
   * Lists indexed transactions from PostgreSQL when configured, otherwise fetches
   * real on-chain transaction history from Stellar Horizon for known contract participants.
   */
  app.get("/transactions", {
    preHandler: [requireAuth],
    schema: { tags: ["Transactions"], summary: "List transactions for the authenticated account" },
  }, async (request, reply) => {
    const query = parseOrThrow(paginationQuerySchema, request.query);
    const authenticatedAddress = request.authUser!.sub;
    const accessible = await loadAccessibleOrderSet(authenticatedAddress);
    const ownedParentIds = accessible.ownedParents.map((parent) => parent.id);
    const accessibleChildIds = Array.from(accessible.accessibleChildIds);

    if (isDatabaseConfigured()) {
      // Database errors must propagate; only an empty index falls back to Horizon.
      const res = await listTransactionsFromDb(
        query.limit,
        (query.page - 1) * query.limit,
        {
          accountAddress: authenticatedAddress,
          parentOnchainIds: ownedParentIds,
          childOnchainIds: accessibleChildIds,
        },
      );
      if (res.total > 0) {
        return sendSuccess(
          reply,
          {
            source: "database",
            contractExplorerUrl: getContractExplorerUrl(),
            items: res.items,
          },
          { meta: buildPaginationMeta(query.page, query.limit, res.total) },
        );
      }
    }

    // Horizon fallback is limited to the authenticated wallet itself.
    let allItems: Awaited<ReturnType<typeof getAccountTransactionsFromHorizon>> = [];
    try {
      allItems = await getAccountTransactionsFromHorizon(authenticatedAddress, 15);
    } catch {
      allItems = [];
    }
    const start = (query.page - 1) * query.limit;
    const paged = allItems.slice(start, start + query.limit);

    return sendSuccess(
      reply,
      {
        source: "stellar-horizon",
        contractExplorerUrl: getContractExplorerUrl(),
        items: paged,
      },
      { meta: buildPaginationMeta(query.page, query.limit, allItems.length) },
    );
  });

  app.post("/transactions/submit", {
    preHandler: [requireAuth],
    schema: { tags: ["Transactions"], summary: "Submit a wallet-signed Soroban transaction XDR" },
  }, async (request, reply) => {
    const body = parseOrThrow(submitTxBodySchema, request.body);
    if (
      body.assetTokenAddress &&
      body.tokenAddress &&
      body.assetTokenAddress !== body.tokenAddress
    ) {
      throw new ValidationError("Conflicting asset token contract addresses supplied.");
    }

    const actorAddress = request.authUser!.sub;
    const canonical = await validateSignedTransaction({
      signedXdr: body.signedXdr,
      actorAddress,
      metadata: body,
    });
    if (canonical.operation === "raise_dispute" && canonical.childId !== null) {
      await validateDisputeEvidenceReferences({
        evidenceIds: body.disputeEvidenceRefs ?? [],
        childId: canonical.childId,
        actorAddress,
        loadEvidence: getEvidenceById,
      });
    }
    const serverDisputeId =
      canonical.operation === "raise_dispute" ? crypto.randomUUID() : null;

    const result = await submitSignedTransaction(body.signedXdr, {
      waitForConfirmation: body.waitForConfirmation ?? true,
      expectedOperation: canonical.operation,
      ...(canonical.childId !== null ? { expectedChildId: canonical.childId } : {}),
      expectedSenderAddress: canonical.senderAddress,
    });

    const dbStatus =
      result.status === "SUCCESS"
        ? "SUCCESS"
        : result.status === "FAILED"
          ? "FAILED"
          : result.status === "ERROR"
            ? "ERROR"
            : "PENDING";

    await recordTransaction({
      txHash: result.hash,
      network: config.STELLAR_NETWORK,
      contractId: config.STELLAR_CONTRACT_ID,
      operation: canonical.operation,
      parentOnchainId: canonical.parentId,
      childOnchainId: canonical.childId,
      senderAddress: canonical.senderAddress,
      recipientAddress: canonical.recipientAddress,
      amountStroops: canonical.amountStroops,
      status: dbStatus,
      ledger: result.ledger ?? null,
      explorerUrl: result.explorerUrl,
      signedXdrHash: crypto.createHash("sha256").update(body.signedXdr).digest("hex"),
      operationPayload: {
        operation: canonical.operation,
        parentId: canonical.parentId,
        childId: canonical.childId,
        senderAddress: canonical.senderAddress,
        recipientAddress: canonical.recipientAddress,
        amountStroops: canonical.amountStroops,
        assetCode: canonical.assetCode,
        assetTokenAddress: canonical.assetTokenAddress,
        evidenceHash: canonical.evidenceHash,
        rejectionReason: canonical.rejectionReason,
        disputeId: serverDisputeId,
        disputeReason: canonical.disputeReason,
        disputeEvidenceRefs:
          canonical.operation === "raise_dispute"
            ? (body.disputeEvidenceRefs ?? [])
            : [],
        resolution: canonical.resolution,
      },
    });

    if (result.status === "SUCCESS" && canonical.operation === "create_parent") {
      const createdParentId = parseCreatedParentId(result.returnValue);
      if (createdParentId) {
        await saveParentAssetMetadata({
          parentOnchainId: createdParentId,
          assetCode: canonical.assetCode,
          assetTokenAddress: canonical.assetTokenAddress,
        });
      } else {
        request.log.warn(
          { txHash: result.hash, returnValue: result.returnValue },
          "create_parent succeeded without a decodable parent ID; asset metadata not persisted",
        );
      }
    }

    await recordAuditLog({
      actorAddress: canonical.senderAddress,
      action: `submit_tx:${canonical.operation}`,
      resourceType: "transaction",
      resourceId: result.hash,
      requestId: request.id,
      ipAddress: request.ip,
      details: { status: result.status, ledger: result.ledger },
    });

    if (
      result.status === "SUCCESS" &&
      canonical.operation === "raise_dispute" &&
      canonical.childId !== null &&
      canonical.disputeReason !== null &&
      serverDisputeId
    ) {
      const agreement = await getAgreementRecordByChildId(canonical.childId);
      await saveEnhancedDispute({
        id: serverDisputeId,
        childOnchainId: canonical.childId,
        agreementId: agreement?.id ?? null,
        agreementVersion: agreement?.activeVersion ?? agreement?.currentVersion ?? null,
        raisedBy: canonical.senderAddress,
        reason: canonical.disputeReason,
        triggerSource: "provider_challenge",
        founderReviewId: null,
        aiReportId: null,
        evidenceRefs: body.disputeEvidenceRefs ?? [],
        status: "open",
        outcome: null,
        resolverAddress: null,
        resolutionReason: null,
        createdAt: new Date().toISOString(),
        resolvedAt: null,
      });
      await scheduleDisputeDeadlines({
        childOnchainId: canonical.childId,
        disputeId: serverDisputeId,
      });
    }

    return sendSuccess(reply, result);
  });

  app.post("/transactions/reconcile", {
    preHandler: [requireAuth],
    schema: { tags: ["Transactions"], summary: "Reconcile pending submitted transactions against Stellar RPC" },
  }, async (request, reply) => {
    if (!config.transactionReconcilerAddresses.includes(request.authUser!.sub)) {
      throw new ForbiddenError(
        "Authenticated wallet is not authorized to reconcile transactions.",
      );
    }
    if (!isDatabaseConfigured()) {
      throw new Error("PostgreSQL is required for transaction reconciliation.");
    }

    const rows = await dbQuery<{
      tx_hash: string;
      operation: string;
      parent_onchain_id: number | null;
      child_onchain_id: number | null;
      sender_address: string | null;
      recipient_address: string | null;
      amount_stroops: string | null;
      explorer_url: string;
      operation_payload: Record<string, unknown>;
    }>(
      `SELECT tx_hash, operation, parent_onchain_id, child_onchain_id,
              sender_address, recipient_address, amount_stroops,
              explorer_url, operation_payload
       FROM blockchain_transactions
       WHERE status = 'PENDING'
          OR reconciliation_status = 'PENDING_CONFIRMATION'
          OR reconciliation_status = 'RECONCILIATION_REQUIRED'
       ORDER BY submitted_at ASC
       LIMIT 100`,
    );

    let reconciled = 0;
    let successful = 0;
    let failed = 0;
    let pending = 0;

    for (const row of rows.rows) {
      const status = await getTransactionStatus(row.tx_hash);
      const dbStatus =
        status.status === "SUCCESS"
          ? "SUCCESS"
          : status.status === "FAILED"
            ? "FAILED"
            : status.status === "ERROR"
              ? "ERROR"
              : "PENDING";

      await recordTransaction({
        txHash: row.tx_hash,
        network: config.STELLAR_NETWORK,
        contractId: config.STELLAR_CONTRACT_ID,
        operation: row.operation,
        parentOnchainId: row.parent_onchain_id,
        childOnchainId: row.child_onchain_id,
        senderAddress: row.sender_address,
        recipientAddress: row.recipient_address,
        amountStroops: row.amount_stroops,
        status: dbStatus,
        ledger: status.ledger ?? null,
        explorerUrl: status.explorerUrl,
        operationPayload: row.operation_payload ?? {},
      });

      if (status.status === "SUCCESS") {
        successful++;
        reconciled++;

        if (row.operation === "create_parent") {
          const createdParentId = parseCreatedParentId(status.returnValue);
          if (createdParentId) {
            const payload = row.operation_payload ?? {};
            const selectedAsset = resolveSelectedAsset(
              {
                assetCode:
                  typeof payload.assetCode === "string"
                    ? payload.assetCode
                    : undefined,
                tokenAddress:
                  typeof payload.assetTokenAddress === "string"
                    ? payload.assetTokenAddress
                    : undefined,
              },
              config,
            );
            await saveParentAssetMetadata({
              parentOnchainId: createdParentId,
              assetCode: selectedAsset.assetCode,
              assetTokenAddress: selectedAsset.assetTokenAddress,
            });
          }
        }

        if (row.operation === "raise_dispute" && row.child_onchain_id) {
          const payload = row.operation_payload ?? {};
          const disputeId =
            typeof payload.disputeId === "string"
              ? payload.disputeId
              : crypto.randomUUID();
          const existing = await listEnhancedDisputes(row.child_onchain_id);
          if (!existing.some((d) => d.id === disputeId)) {
            const agreement = await getAgreementRecordByChildId(row.child_onchain_id);
            await saveEnhancedDispute({
              id: disputeId,
              childOnchainId: row.child_onchain_id,
              agreementId: agreement?.id ?? null,
              agreementVersion: agreement?.activeVersion ?? agreement?.currentVersion ?? null,
              raisedBy: row.sender_address ?? request.authUser!.sub,
              reason:
                typeof payload.disputeReason === "string"
                  ? payload.disputeReason
                  : "Provider raised a dispute after signed transaction confirmation.",
              triggerSource: "provider_challenge",
              founderReviewId: null,
              aiReportId: null,
              evidenceRefs: Array.isArray(payload.disputeEvidenceRefs)
                ? payload.disputeEvidenceRefs.filter((value): value is string => typeof value === "string")
                : [],
              status: "open",
              outcome: null,
              resolverAddress: null,
              resolutionReason: null,
              createdAt: new Date().toISOString(),
              resolvedAt: null,
            });
            await scheduleDisputeDeadlines({
              childOnchainId: row.child_onchain_id,
              disputeId,
            });
          }
        }
      } else if (status.status === "FAILED" || status.status === "ERROR") {
        failed++;
        reconciled++;
      } else {
        pending++;
      }
    }

    await dbQuery(
      `UPDATE blockchain_transactions
       SET reconciliation_status =
         CASE WHEN status = 'SUCCESS' THEN 'RECONCILED'
              WHEN status IN ('FAILED','ERROR') THEN 'CONFIRMED_FAILED'
              ELSE 'RECONCILIATION_REQUIRED'
         END,
           reconciliation_attempted_at = NOW(),
           updated_at = NOW()
       WHERE tx_hash = ANY($1::text[])`,
      [rows.rows.map((row) => row.tx_hash)],
    );

    return sendSuccess(reply, {
      checked: rows.rows.length,
      reconciled,
      successful,
      failed,
      pending,
    });
  });

  app.get("/transactions/:txHash", {
    preHandler: [requireAuth],
    schema: { tags: ["Transactions"], summary: "Get transaction confirmation status and explorer link" },
  }, async (request, reply) => {
    const { txHash } = parseOrThrow(z.object({ txHash: txHashSchema }), request.params);
    const status = await getTransactionStatus(txHash);
    await recordTransaction({
      txHash,
      network: config.STELLAR_NETWORK,
      contractId: config.STELLAR_CONTRACT_ID,
      operation: "contract_invocation",
      status:
        status.status === "SUCCESS"
          ? "SUCCESS"
          : status.status === "FAILED"
            ? "FAILED"
            : status.status === "ERROR"
              ? "ERROR"
              : "PENDING",
      ledger: status.ledger ?? null,
      explorerUrl: status.explorerUrl,
    });
    return sendSuccess(reply, status);
  });

  app.get("/transactions/account/:address", {
    preHandler: [requireAuth],
    schema: { tags: ["Transactions"], summary: "Get Horizon transaction history for the authenticated Stellar account" },
  }, async (request, reply) => {
    const { address } = parseOrThrow(
      z.object({ address: stellarPublicKeySchema }),
      request.params,
    );
    if (address !== request.authUser!.sub) {
      throw new ForbiddenError(
        "Authenticated wallet may only inspect its own transaction history.",
      );
    }
    const query = parseOrThrow(
      z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) }),
      request.query,
    );
    const items = await getAccountTransactionsFromHorizon(address, query.limit);
    return sendSuccess(reply, {
      address,
      explorerUrl: getAccountExplorerUrl(address),
      items,
    });
  });

  app.get("/balances/:address", {
    schema: { tags: ["Transactions"], summary: "Get USDC or XLM token balance for a Stellar address" },
  }, async (request, reply) => {
    const { address } = parseOrThrow(
      z.object({ address: stellarAddressSchema }),
      request.params,
    );
    const query = parseOrThrow(
      z.object({
        tokenAddress: stellarContractIdSchema.optional(),
        assetCode: z.enum(ASSET_CODES).optional(),
      }),
      request.query,
    );
    const balance = await getTokenBalance(
      address,
      query.tokenAddress,
      query.assetCode,
    );
    return sendSuccess(reply, balance);
  });

  app.get("/explorer/tx/:txHash", {
    schema: { tags: ["Transactions"], summary: "Get Stellar Expert explorer URL for a transaction" },
  }, async (request, reply) => {
    const { txHash } = parseOrThrow(z.object({ txHash: txHashSchema }), request.params);
    return sendSuccess(reply, { txHash, explorerUrl: getTxExplorerUrl(txHash) });
  });
}
