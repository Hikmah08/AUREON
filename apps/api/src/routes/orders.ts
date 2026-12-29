import type { FastifyInstance } from "fastify";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import {
  buildAcceptWorkTx,
  buildCancelChildTx,
  buildCloseParentTx,
  buildCreateChildTx,
  buildCreateParentTx,
  buildFundParentTx,
  buildRefundParentTx,
  buildRejectWorkTx,
  buildSettleChildTx,
  buildSubmitWorkTx,
  getChild,
  getOverview,
  getParent,
  getParentWithChildren,
  listChildren,
  listParents,
} from "../blockchain/aureon.js";
import { getConfig } from "../config/env.js";
import {
  listAuditLogsByResource,
  recordAuditLog,
  upsertChildIndex,
  upsertParentIndex,
} from "../db/repositories.js";
import { assertSettlementEligibility } from "../services/verification.js";
import {
  assertChildParticipant,
  assertParentOwner,
  getAccessibleChildWithParent,
  getAccessibleParent,
  loadAccessibleOrderSet,
} from "../services/orderAccess.js";
import { requireAuth } from "../middleware/auth.js";
import { ASSET_CODES } from "../utils/assets.js";
import { ForbiddenError, ValidationError } from "../utils/errors.js";
import { parseAmountToStroops } from "../utils/money.js";
import { buildPaginationMeta, sendSuccess } from "../utils/response.js";
import {
  paginationQuerySchema,
  parseOrThrow,
  positiveIntIdSchema,
  sanitizeText,
  sha256HexSchema,
  stellarContractIdSchema,
  stellarPublicKeySchema,
} from "../utils/validation.js";

const assetCodeSchema = z.enum(ASSET_CODES);

const createParentBodySchema = z.object({
  owner: stellarPublicKeySchema,
  approver: stellarPublicKeySchema,
  totalBudgetUsdc: z.string().optional(),
  totalBudgetStroops: z.string().regex(/^[1-9]\d*$/).optional(),
  assetCode: assetCodeSchema.optional(),
  assetTokenAddress: stellarContractIdSchema.optional(),
  tokenAddress: stellarContractIdSchema.optional(),
}).refine(
  (d) => Boolean(d.totalBudgetUsdc || d.totalBudgetStroops),
  { message: "Provide either totalBudgetUsdc or totalBudgetStroops." },
);

const createChildBodySchema = z.object({
  parentId: positiveIntIdSchema.optional(),
  sourceAccount: stellarPublicKeySchema,
  provider: stellarPublicKeySchema,
  budgetUsdc: z.string().optional(),
  budgetStroops: z.string().regex(/^[1-9]\d*$/).optional(),
}).refine(
  (d) => Boolean(d.budgetUsdc || d.budgetStroops),
  { message: "Provide either budgetUsdc or budgetStroops." },
);

const sourceAccountBodySchema = z.object({
  sourceAccount: stellarPublicKeySchema,
});

const fundParentBodySchema = z.object({
  sourceAccount: stellarPublicKeySchema,
  tokenAddress: stellarContractIdSchema.optional(),
  assetCode: assetCodeSchema.optional(),
  amountUsdc: z.string().optional(),
  amountStroops: z.string().regex(/^[1-9]\d*$/).optional(),
});

const submitWorkBodySchema = z.object({
  sourceAccount: stellarPublicKeySchema,
  evidenceHash: sha256HexSchema,
});

const rejectWorkBodySchema = z.object({
  sourceAccount: stellarPublicKeySchema,
  reason: z.string().min(3).max(500),
});

function resolveStroops(usdc?: string, stroops?: string): bigint {
  if (stroops) return BigInt(stroops);
  if (usdc) return parseAmountToStroops(usdc);
  throw new Error("Amount is required.");
}

function requireWallet(request: FastifyRequest, walletAddress: string, role: string) {
  if (request.authUser?.sub !== walletAddress) {
    throw new ForbiddenError(
      `Authenticated wallet must match the ${role} wallet (${walletAddress}).`,
    );
  }
}

export async function orderRoutes(app: FastifyInstance) {
  const config = getConfig();

  // Public protocol aggregate metrics without any account or order identities.
  app.get("/stats", {
    schema: { tags: ["Overview"], summary: "Public aggregate protocol metrics without account data" },
  }, async (_request, reply) => {
    const overview = await getOverview();
    return sendSuccess(reply, {
      ...overview,
      disputesRequiringAttention: [],
      recentParents: [],
      recentChildren: [],
    });
  });

  // Aggregated live on-chain overview scoped to the authenticated owner
  app.get("/overview", {
    preHandler: [requireAuth],
    schema: { tags: ["Overview"], summary: "Live dashboard metrics for the authenticated account" },
  }, async (request, reply) => {
    const overview = await getOverview(request.authUser!.sub);
    return sendSuccess(reply, overview);
  });

  // List parent orders owned by the authenticated account
  app.get("/parents", {
    preHandler: [requireAuth],
    schema: { tags: ["Parent Orders"], summary: "List parent orders owned by the authenticated wallet" },
  }, async (request, reply) => {
    const querySchema = paginationQuerySchema.extend({
      status: z.enum(["Active", "Closed"]).optional(),
      owner: stellarPublicKeySchema.optional(),
    });
    const query = parseOrThrow(querySchema, request.query);
    const authenticatedAddress = request.authUser!.sub;
    if (query.owner && query.owner !== authenticatedAddress) {
      throw new ForbiddenError(
        "Authenticated wallet may only list its own parent orders.",
      );
    }

    let items = (await listParents()).filter(
      (parent) => parent.owner === authenticatedAddress,
    );
    for (const parent of items) {
      // Soroban is authoritative; index mirroring must never crash the process or
      // hide live on-chain data when PostgreSQL is briefly unavailable.
      await upsertParentIndex(parent, config.STELLAR_CONTRACT_ID, config.STELLAR_NETWORK).catch(
        (error) => {
          request.log.warn({ err: error, parentId: parent.id }, "Parent index sync failed");
        },
      );
    }

    if (query.status) {
      items = items.filter((p) => p.status === query.status);
    }

    const total = items.length;
    const start = (query.page - 1) * query.limit;
    const paged = items.slice(start, start + query.limit);

    return sendSuccess(reply, paged, {
      meta: buildPaginationMeta(query.page, query.limit, total),
    });
  });

  // Prepare unsigned create_parent tx
  app.post("/parents", {
    preHandler: [requireAuth],
    schema: { tags: ["Parent Orders"], summary: "Build unsigned create_parent transaction XDR" },
  }, async (request, reply) => {
    const body = parseOrThrow(createParentBodySchema, request.body);
    requireWallet(request, body.owner, "parent owner");
    const totalBudgetStroops = resolveStroops(body.totalBudgetUsdc, body.totalBudgetStroops);
    if (
      body.assetTokenAddress &&
      body.tokenAddress &&
      body.assetTokenAddress !== body.tokenAddress
    ) {
      throw new ValidationError("Conflicting asset token contract addresses supplied.");
    }
    const requestedTokenAddress = body.assetTokenAddress ?? body.tokenAddress;

    const tx = await buildCreateParentTx({
      owner: body.owner,
      approver: body.approver,
      totalBudgetStroops,
      ...(body.assetCode ? { assetCode: body.assetCode } : {}),
      ...(requestedTokenAddress ? { assetTokenAddress: requestedTokenAddress } : {}),
    });

    await recordAuditLog({
      actorAddress: body.owner,
      action: "prepare_create_parent",
      resourceType: "parent_order",
      resourceId: null,
      requestId: request.id,
      ipAddress: request.ip,
      details: {
        approver: body.approver,
        totalBudgetStroops: totalBudgetStroops.toString(),
        assetCode: tx.assetCode,
        assetTokenAddress: tx.assetTokenAddress,
      },
    });

    return sendSuccess(reply, tx, { statusCode: 201 });
  });

  // Get single parent order (with optional children expansion)
  app.get("/parents/:parentId", {
    preHandler: [requireAuth],
    schema: { tags: ["Parent Orders"], summary: "Get an owned parent order by ID from Stellar Soroban" },
  }, async (request, reply) => {
    const { parentId } = parseOrThrow(
      z.object({ parentId: positiveIntIdSchema }),
      request.params,
    );
    const { includeChildren } = parseOrThrow(
      z.object({
        includeChildren: z
          .enum(["true", "false"])
          .optional()
          .transform((v) => v === "true"),
      }),
      request.query,
    );
    await getAccessibleParent(parentId, request.authUser!.sub);

    if (includeChildren) {
      const bundle = await getParentWithChildren(parentId);
      assertParentOwner(bundle.parent, request.authUser!.sub);
      await upsertParentIndex(
        bundle.parent,
        config.STELLAR_CONTRACT_ID,
        config.STELLAR_NETWORK,
      ).catch((error) => {
        request.log.warn({ err: error, parentId }, "Parent index sync failed");
      });
      for (const child of bundle.children) {
        await upsertChildIndex(child).catch((error) => {
          request.log.warn({ err: error, childId: child.id }, "Child index sync failed");
        });
      }
      return sendSuccess(reply, { ...bundle.parent, children: bundle.children });
    }

    const parent = await getParent(parentId);
    await upsertParentIndex(parent, config.STELLAR_CONTRACT_ID, config.STELLAR_NETWORK).catch(
      (error) => {
        request.log.warn({ err: error, parentId }, "Parent index sync failed");
      },
    );
    return sendSuccess(reply, parent);
  });

  // Parent activity history
  app.get("/parents/:parentId/activity", {
    preHandler: [requireAuth],
    schema: { tags: ["Parent Orders"], summary: "Get activity and audit history for an owned parent order" },
  }, async (request, reply) => {
    const { parentId } = parseOrThrow(
      z.object({ parentId: positiveIntIdSchema }),
      request.params,
    );
    const { parent, children } = await getParentWithChildren(parentId);
    assertParentOwner(parent, request.authUser!.sub);
    const auditEntries = await listAuditLogsByResource("parent_order", String(parentId));

    // Synthesize authoritative on-chain milestone summary from verified contract state
    const milestones: Array<{
      type: string;
      label: string;
      status: string;
      amountUsdc?: string;
      assetCode?: string;
    }> = [
      {
        type: "parent_created",
        label: `Parent #${parent.id} created with ${parent.total_budget_usdc} ${parent.asset_code} budget`,
        status: "recorded",
        assetCode: parent.asset_code,
      },
    ];
    if (BigInt(parent.funded_amount) > 0n) {
      milestones.push({
        type: "parent_funded",
        label: `Escrow funded with ${parent.funded_amount_usdc} ${parent.asset_code}`,
        status: "confirmed",
        amountUsdc: parent.funded_amount_usdc,
        assetCode: parent.asset_code,
      });
    }
    for (const child of children) {
      milestones.push({
        type: "child_status",
        label: `Child #${child.id} (${child.budget_usdc} ${child.asset_code}) — ${child.status}`,
        status: child.status.toLowerCase(),
        amountUsdc: child.budget_usdc,
        assetCode: child.asset_code,
      });
    }
    if (BigInt(parent.refunded_amount) > 0n) {
      milestones.push({
        type: "parent_refunded",
        label: `Unallocated reserve refunded: ${parent.refunded_amount_usdc} ${parent.asset_code}`,
        status: "confirmed",
        amountUsdc: parent.refunded_amount_usdc,
        assetCode: parent.asset_code,
      });
    }
    if (parent.status === "Closed") {
      milestones.push({
        type: "parent_closed",
        label: `Parent #${parent.id} closed with 0.00 ${parent.asset_code} remaining escrow`,
        status: "closed",
        assetCode: parent.asset_code,
      });
    }

    return sendSuccess(reply, { parentId, milestones, auditEntries });
  });

  // Prepare unsigned fund_parent tx
  app.post("/parents/:parentId/fund", {
    preHandler: [requireAuth],
    schema: { tags: ["Parent Orders"], summary: "Build unsigned fund_parent transaction XDR" },
  }, async (request, reply) => {
    const { parentId } = parseOrThrow(z.object({ parentId: positiveIntIdSchema }), request.params);
    const body = parseOrThrow(fundParentBodySchema, request.body);
    requireWallet(request, body.sourceAccount, "parent owner");
    const parent = await getParent(parentId);
    requireWallet(request, parent.owner, "parent owner");

    const amountStroops =
      body.amountStroops || body.amountUsdc
        ? resolveStroops(body.amountUsdc, body.amountStroops)
        : undefined;

    const tx = await buildFundParentTx({
      parentId,
      sourceAccount: body.sourceAccount,
      ...(body.tokenAddress ? { tokenAddress: body.tokenAddress } : {}),
      ...(body.assetCode ? { assetCode: body.assetCode } : {}),
      ...(amountStroops !== undefined ? { amountStroops } : {}),
    });

    return sendSuccess(reply, tx);
  });

  // Prepare unsigned refund_parent tx
  app.post("/parents/:parentId/refund", {
    preHandler: [requireAuth],
    schema: { tags: ["Parent Orders"], summary: "Build unsigned refund_parent transaction XDR" },
  }, async (request, reply) => {
    const { parentId } = parseOrThrow(z.object({ parentId: positiveIntIdSchema }), request.params);
    const body = parseOrThrow(sourceAccountBodySchema, request.body);
    requireWallet(request, body.sourceAccount, "parent owner");
    const parent = await getParent(parentId);
    requireWallet(request, parent.owner, "parent owner");
    const tx = await buildRefundParentTx({ parentId, sourceAccount: body.sourceAccount });
    return sendSuccess(reply, tx);
  });

  // Prepare unsigned close_parent tx
  app.post("/parents/:parentId/close", {
    preHandler: [requireAuth],
    schema: { tags: ["Parent Orders"], summary: "Build unsigned close_parent transaction XDR" },
  }, async (request, reply) => {
    const { parentId } = parseOrThrow(z.object({ parentId: positiveIntIdSchema }), request.params);
    const body = parseOrThrow(sourceAccountBodySchema, request.body);
    requireWallet(request, body.sourceAccount, "parent owner");
    const parent = await getParent(parentId);
    requireWallet(request, parent.owner, "parent owner");
    const tx = await buildCloseParentTx({ parentId, sourceAccount: body.sourceAccount });
    return sendSuccess(reply, tx);
  });

  // List child orders associated with the authenticated account
  app.get("/children", {
    preHandler: [requireAuth],
    schema: { tags: ["Child Orders"], summary: "List child orders accessible to the authenticated wallet" },
  }, async (request, reply) => {
    const querySchema = paginationQuerySchema.extend({
      parentId: positiveIntIdSchema.optional(),
      provider: stellarPublicKeySchema.optional(),
      status: z
        .enum(["Created", "Submitted", "Accepted", "Rejected", "Disputed", "Settled", "Cancelled"])
        .optional(),
    });
    const query = parseOrThrow(querySchema, request.query);

    let items = (await loadAccessibleOrderSet(request.authUser!.sub)).accessibleChildren;
    for (const child of items) {
      await upsertChildIndex(child).catch((error) => {
        request.log.warn({ err: error, childId: child.id }, "Child index sync failed");
      });
    }

    if (query.parentId) items = items.filter((c) => c.parent_id === query.parentId);
    if (query.provider) items = items.filter((c) => c.provider === query.provider);
    if (query.status) items = items.filter((c) => c.status === query.status);

    const total = items.length;
    const start = (query.page - 1) * query.limit;
    const paged = items.slice(start, start + query.limit);

    return sendSuccess(reply, paged, {
      meta: buildPaginationMeta(query.page, query.limit, total),
    });
  });

  // Prepare unsigned create_child tx
  app.post("/children", {
    preHandler: [requireAuth],
    schema: { tags: ["Child Orders"], summary: "Build unsigned create_child transaction XDR" },
  }, async (request, reply) => {
    const body = parseOrThrow(createChildBodySchema, request.body);
    if (!body.parentId) {
      return reply.code(400).send({
        success: false,
        error: { code: "VALIDATION_ERROR", message: "parentId is required." },
      });
    }
    requireWallet(request, body.sourceAccount, "parent owner");
    const parent = await getParent(body.parentId);
    requireWallet(request, parent.owner, "parent owner");
    const budgetStroops = resolveStroops(body.budgetUsdc, body.budgetStroops);
    const tx = await buildCreateChildTx({
      parentId: body.parentId,
      sourceAccount: body.sourceAccount,
      provider: body.provider,
      budgetStroops,
    });
    return sendSuccess(reply, tx, { statusCode: 201 });
  });

  // Get single child order
  app.get("/children/:childId", {
    preHandler: [requireAuth],
    schema: { tags: ["Child Orders"], summary: "Get an accessible child order by ID from Stellar Soroban" },
  }, async (request, reply) => {
    const { childId } = parseOrThrow(z.object({ childId: positiveIntIdSchema }), request.params);
    const { child } = await getAccessibleChildWithParent(childId, request.authUser!.sub);
    await upsertChildIndex(child).catch((error) => {
      request.log.warn({ err: error, childId }, "Child index sync failed");
    });
    return sendSuccess(reply, child);
  });

  // Submit work (unsigned XDR)
  app.post("/children/:childId/submit", {
    preHandler: [requireAuth],
    schema: { tags: ["Child Orders"], summary: "Build unsigned submit_work transaction XDR" },
  }, async (request, reply) => {
    const { childId } = parseOrThrow(z.object({ childId: positiveIntIdSchema }), request.params);
    const body = parseOrThrow(submitWorkBodySchema, request.body);
    requireWallet(request, body.sourceAccount, "child provider");
    const child = await getChild(childId);
    requireWallet(request, child.provider, "child provider");
    requireWallet(request, request.authUser!.sub, "child provider");
    const tx = await buildSubmitWorkTx({
      childId,
      sourceAccount: body.sourceAccount,
      evidenceHashHex: body.evidenceHash,
    });
    return sendSuccess(reply, tx);
  });

  // Accept work (unsigned XDR)
  app.post("/children/:childId/accept", {
    preHandler: [requireAuth],
    schema: { tags: ["Child Orders"], summary: "Build unsigned accept_work transaction XDR" },
  }, async (request, reply) => {
    const { childId } = parseOrThrow(z.object({ childId: positiveIntIdSchema }), request.params);
    const body = parseOrThrow(sourceAccountBodySchema, request.body);
    requireWallet(request, body.sourceAccount, "parent approver");
    const child = await getChild(childId);
    const parent = await getParent(child.parent_id);
    requireWallet(request, parent.approver, "parent approver");
    assertChildParticipant(child, parent, request.authUser!.sub);
    const tx = await buildAcceptWorkTx({ childId, sourceAccount: body.sourceAccount });
    return sendSuccess(reply, tx);
  });

  // Reject work (unsigned XDR)
  app.post("/children/:childId/reject", {
    preHandler: [requireAuth],
    schema: { tags: ["Child Orders"], summary: "Build unsigned reject_work transaction XDR" },
  }, async (request, reply) => {
    const { childId } = parseOrThrow(z.object({ childId: positiveIntIdSchema }), request.params);
    const body = parseOrThrow(rejectWorkBodySchema, request.body);
    requireWallet(request, body.sourceAccount, "parent approver");
    const child = await getChild(childId);
    const parent = await getParent(child.parent_id);
    requireWallet(request, parent.approver, "parent approver");
    assertChildParticipant(child, parent, request.authUser!.sub);
    const tx = await buildRejectWorkTx({
      childId,
      sourceAccount: body.sourceAccount,
      reason: sanitizeText(body.reason, 500),
    });
    return sendSuccess(reply, tx);
  });

  // Cancel child (unsigned XDR)
  app.post("/children/:childId/cancel", {
    preHandler: [requireAuth],
    schema: { tags: ["Child Orders"], summary: "Build unsigned cancel_child transaction XDR" },
  }, async (request, reply) => {
    const { childId } = parseOrThrow(z.object({ childId: positiveIntIdSchema }), request.params);
    const body = parseOrThrow(sourceAccountBodySchema, request.body);
    requireWallet(request, body.sourceAccount, "parent owner");
    const child = await getChild(childId);
    const parent = await getParent(child.parent_id);
    requireWallet(request, parent.owner, "parent owner");
    assertChildParticipant(child, parent, request.authUser!.sub);
    const tx = await buildCancelChildTx({ childId, sourceAccount: body.sourceAccount });
    return sendSuccess(reply, tx);
  });

  // Settle child (unsigned XDR — permissionless once Accepted AND passes dual verification gate)
  app.post("/children/:childId/settle", {
    preHandler: [requireAuth],
    schema: { tags: ["Child Orders"], summary: "Build unsigned settle_child transaction XDR (gated by dual verification)" },
  }, async (request, reply) => {
    const { childId } = parseOrThrow(z.object({ childId: positiveIntIdSchema }), request.params);
    const body = parseOrThrow(sourceAccountBodySchema, request.body);
    requireWallet(request, body.sourceAccount, "settlement source");
    const { child, parent } = await getAccessibleChildWithParent(
      childId,
      request.authUser!.sub,
    );
    assertChildParticipant(child, parent, request.authUser!.sub);

    await assertSettlementEligibility({
      childOnchainId: childId,
      onchainStatus: child.status,
      parentFundedAmount: parent.funded_amount,
      submissionCount: child.submission_count,
      childProvider: child.provider,
      parentOwner: parent.owner,
      parentApprover: parent.approver,
    });

    const tx = await buildSettleChildTx({ childId, sourceAccount: body.sourceAccount });
    return sendSuccess(reply, tx);
  });
}
