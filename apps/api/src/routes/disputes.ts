import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  buildRaiseDisputeTx,
  buildResolveDisputeTx,
  getChild,
  getParent,
  listChildren,
} from "../blockchain/aureon.js";
import { getConfig } from "../config/env.js";
import { listAuditLogsByResource, recordAuditLog } from "../db/repositories.js";
import {
  getAgreementRecordByChildId,
  listEnhancedDisputes,
  listFounderReviews,
  listRevisionRecords,
  listVerificationReports,
  saveEnhancedDispute,
  saveReputationFact,
} from "../db/workflowStore.js";
import { requireAuth } from "../middleware/auth.js";
import {
  assertChildParticipant,
  getAccessibleChildWithParent,
  loadAccessibleOrderSet,
} from "../services/orderAccess.js";
import { scheduleDisputeDeadlines } from "../services/deadlines.js";
import { recomputeDecision } from "../services/verification.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../utils/errors.js";
import { sendSuccess } from "../utils/response.js";
import {
  parseOrThrow,
  positiveIntIdSchema,
  sanitizeText,
  stellarPublicKeySchema,
} from "../utils/validation.js";

const raiseDisputeBodySchema = z.object({
  sourceAccount: stellarPublicKeySchema,
  reason: z.string().min(5).max(500),
  triggerSource: z
    .enum([
      "provider_challenge",
      "owner_challenge",
      "inconclusive_review",
      "deadline_timeout",
      "agreement_violation",
    ])
    .optional(),
  evidenceRefs: z.array(z.string().max(200)).max(20).optional(),
});

const resolveDisputeBodySchema = z.object({
  sourceAccount: stellarPublicKeySchema,
  resolution: z.enum(["ReleasePayment", "UpholdRejection"]),
});

const recordDecisionBodySchema = z.object({
  disputeId: z.string().uuid(),
  outcome: z.enum([
    "release_payment",
    "uphold_rejection",
    "partial_settlement",
    "request_evidence",
    "independent_human_review",
  ]),
  reason: z.string().min(5).max(1000),
});

export async function disputeRoutes(app: FastifyInstance) {
  const config = getConfig();

  app.get("/disputes", {
    preHandler: [requireAuth],
    schema: { tags: ["Disputes"], summary: "List accessible on-chain and enhanced disputes" },
  }, async (request, reply) => {
    const [accessible, allEnhancedDisputes] = await Promise.all([
      loadAccessibleOrderSet(request.authUser!.sub),
      listEnhancedDisputes(),
    ]);
    const accessibleChildIds = accessible.accessibleChildIds;
    const enhancedDisputes = allEnhancedDisputes.filter((dispute) =>
      accessibleChildIds.has(dispute.childOnchainId),
    );
    const onchainDisputes = accessible.accessibleChildren.filter(
      (c) =>
        c.status === "Disputed" ||
        c.dispute_reason !== null ||
        c.dispute_resolution !== null ||
        c.status === "Rejected",
    );

    const enriched = await Promise.all(
      onchainDisputes.map(async (child) => {
        const [agreement, reviews, reports, revisions] = await Promise.all([
          getAgreementRecordByChildId(child.id),
          listFounderReviews(child.id),
          listVerificationReports(child.id),
          listRevisionRecords(child.id),
        ]);
        return {
          ...child,
          agreement: agreement
            ? {
                id: agreement.id,
                version: agreement.activeVersion ?? agreement.currentVersion,
                agreementHash: agreement.currentAgreementHash,
              }
            : null,
          latestFounderReview: reviews[0] ?? null,
          latestAiReport: reports[0] ?? null,
          revisionCount: revisions.length,
          enhancedRecords: enhancedDisputes.filter((d) => d.childOnchainId === child.id),
        };
      }),
    );

    return sendSuccess(reply, enriched);
  });

  app.get("/disputes/enhanced", {
    preHandler: [requireAuth],
    schema: { tags: ["Disputes"], summary: "List accessible workflow dispute escalation records" },
  }, async (request, reply) => {
    const query = parseOrThrow(
      z.object({ childId: positiveIntIdSchema.optional() }),
      request.query,
    );
    if (query.childId) {
      await getAccessibleChildWithParent(query.childId, request.authUser!.sub);
      const records = await listEnhancedDisputes(query.childId);
      return sendSuccess(reply, records);
    }
    const [accessible, allRecords] = await Promise.all([
      loadAccessibleOrderSet(request.authUser!.sub),
      listEnhancedDisputes(),
    ]);
    const records = allRecords.filter((record) =>
      accessible.accessibleChildIds.has(record.childOnchainId),
    );
    return sendSuccess(reply, records);
  });

  app.get("/disputes/:childId", {
    preHandler: [requireAuth],
    schema: { tags: ["Disputes"], summary: "Get accessible dispute context including agreement, verdicts, and history" },
  }, async (request, reply) => {
    const { childId } = parseOrThrow(z.object({ childId: positiveIntIdSchema }), request.params);
    const { child } = await getAccessibleChildWithParent(
      childId,
      request.authUser!.sub,
    );
    const [agreement, reviews, reports, revisions, enhancedRecords, auditHistory] =
      await Promise.all([
        getAgreementRecordByChildId(childId),
        listFounderReviews(childId),
        listVerificationReports(childId),
        listRevisionRecords(childId),
        listEnhancedDisputes(childId),
        listAuditLogsByResource("dispute", String(childId)),
      ]);

    return sendSuccess(reply, {
      child,
      hasDispute: Boolean(
        child.dispute_reason ||
          child.status === "Disputed" ||
          enhancedRecords.some((d) => d.status !== "resolved"),
      ),
      agreement,
      founderReviews: reviews,
      aiReports: reports,
      revisions,
      enhancedRecords,
      auditHistory,
    });
  });

  app.post("/disputes/:childId/raise", {
    preHandler: [requireAuth],
    schema: { tags: ["Disputes"], summary: "Build unsigned raise_dispute transaction XDR" },
  }, async (request, reply) => {
    const { childId } = parseOrThrow(z.object({ childId: positiveIntIdSchema }), request.params);
    const body = parseOrThrow(raiseDisputeBodySchema, request.body);
    const child = await getChild(childId);
    if (request.authUser!.sub !== body.sourceAccount || body.sourceAccount !== child.provider) {
      throw new ForbiddenError("Authenticated wallet must match the child provider.");
    }
    const reason = sanitizeText(body.reason, 500);

    const tx = await buildRaiseDisputeTx({
      childId,
      sourceAccount: body.sourceAccount,
      reason,
    });

    const disputeId = crypto.randomUUID();

    await recordAuditLog({
      actorAddress: body.sourceAccount,
      action: "prepare_raise_dispute",
      resourceType: "dispute",
      resourceId: String(childId),
      requestId: request.id,
      ipAddress: request.ip,
      details: { reason, disputeId },
    });

    return sendSuccess(reply, {
      ...tx,
      disputeId,
      disputeReason: reason,
      disputeEvidenceRefs: body.evidenceRefs ?? [],
    });
  });

  app.post("/disputes/:childId/resolve", {
    preHandler: [requireAuth],
    schema: { tags: ["Disputes"], summary: "Build unsigned resolve_dispute transaction XDR" },
  }, async (request, reply) => {
    const { childId } = parseOrThrow(z.object({ childId: positiveIntIdSchema }), request.params);
    const body = parseOrThrow(resolveDisputeBodySchema, request.body);
    if (request.authUser!.sub !== body.sourceAccount) {
      throw new ForbiddenError("Authenticated wallet must match the dispute resolution source.");
    }

    const { child: disputeChild, parent: disputeParent } =
      await getAccessibleChildWithParent(childId, request.authUser!.sub);
    const isAuthorizedResolver = config.disputeResolvers.includes(
      request.authUser!.sub,
    );
    if (!isAuthorizedResolver) {
      assertChildParticipant(
        disputeChild,
        disputeParent,
        request.authUser!.sub,
      );
    }

    const agreement = await getAgreementRecordByChildId(childId);
    const requireIndependent =
      config.REQUIRE_INDEPENDENT_RESOLVER ||
      agreement?.versions.at(-1)?.disputePolicy.requireIndependentResolver === true;
    if (requireIndependent) {
      const child = await getChild(childId);
      const parent = await getParent(child.parent_id);
      const isProjectParty =
        body.sourceAccount === parent.owner ||
        body.sourceAccount === parent.approver ||
        body.sourceAccount === agreement?.providerAddress;
      if (isProjectParty && !config.disputeResolvers.includes(body.sourceAccount)) {
        throw new ForbiddenError(
          "Independent dispute resolution is required; project parties cannot unilaterally resolve this dispute.",
        );
      }
      if (config.disputeResolvers.length === 0) {
        throw new ForbiddenError(
          "Independent dispute resolution is required but DISPUTE_RESOLVER_ADDRESSES is not configured.",
        );
      }
      if (!config.disputeResolvers.includes(body.sourceAccount)) {
        throw new ForbiddenError(
          "Connected wallet is not on the authorized DISPUTE_RESOLVER_ADDRESSES allowlist.",
        );
      }
    }

    const tx = await buildResolveDisputeTx({
      childId,
      sourceAccount: body.sourceAccount,
      resolution: body.resolution,
    });

    await recordAuditLog({
      actorAddress: body.sourceAccount,
      action: "prepare_resolve_dispute",
      resourceType: "dispute",
      resourceId: String(childId),
      requestId: request.id,
      ipAddress: request.ip,
      details: { resolution: body.resolution },
    });

    return sendSuccess(reply, tx);
  });

  /**
   * Records an authenticated resolver's decision on a workflow/verification dispute.
   * Enforces independent resolver rules when configured.
   */
  app.post("/disputes/:childId/resolve-decision", {
    preHandler: [requireAuth],
    schema: { tags: ["Disputes"], summary: "Record authorized resolver decision for a workflow dispute" },
  }, async (request, reply) => {
    const { childId } = parseOrThrow(z.object({ childId: positiveIntIdSchema }), request.params);
    const body = parseOrThrow(recordDecisionBodySchema, request.body);
    const actor = request.authUser!.sub;

    const existingList = await listEnhancedDisputes(childId);
    const dispute = existingList.find((d) => d.id === body.disputeId);
    if (!dispute) {
      throw new NotFoundError(`Dispute ${body.disputeId} was not found for Child #${childId}.`);
    }
    if (dispute.status === "resolved") {
      throw new ConflictError("This dispute has already been resolved.");
    }

    const agreement = await getAgreementRecordByChildId(childId);
    const requireIndependent =
      config.REQUIRE_INDEPENDENT_RESOLVER ||
      agreement?.versions.at(-1)?.disputePolicy.requireIndependentResolver === true;

    if (requireIndependent) {
      if (agreement && (actor === agreement.ownerAddress || actor === agreement.providerAddress || actor === agreement.approverAddress)) {
        throw new ForbiddenError(
          "An independent resolver is required; project parties may not resolve this dispute.",
        );
      }
      if (config.disputeResolvers.length === 0) {
        throw new ForbiddenError(
          "Independent dispute resolution is required but DISPUTE_RESOLVER_ADDRESSES is not configured.",
        );
      }
      if (!config.disputeResolvers.includes(actor)) {
        throw new ForbiddenError(
          "Connected wallet is not on the authorized DISPUTE_RESOLVER_ADDRESSES allowlist.",
        );
      }
    } else if (
      config.disputeResolvers.length > 0 &&
      !config.disputeResolvers.includes(actor)
    ) {
      throw new ForbiddenError(
        "Connected wallet is not on the authorized DISPUTE_RESOLVER_ADDRESSES allowlist.",
      );
    } else if (config.disputeResolvers.length === 0) {
      await getAccessibleChildWithParent(childId, actor);
    }

    const now = new Date().toISOString();
    dispute.outcome = body.outcome;
    dispute.resolverAddress = actor;
    dispute.resolutionReason = sanitizeText(body.reason, 1000);
    if (
      body.outcome === "release_payment" ||
      body.outcome === "uphold_rejection" ||
      body.outcome === "partial_settlement"
    ) {
      dispute.status = "resolved";
      dispute.resolvedAt = now;
    } else if (body.outcome === "request_evidence") {
      dispute.status = "awaiting_evidence";
    }

    await saveEnhancedDispute(dispute);

    if (agreement && (body.outcome === "release_payment" || body.outcome === "uphold_rejection")) {
      await saveReputationFact({
        id: crypto.randomUUID(),
        walletAddress: agreement.providerAddress,
        factType:
          body.outcome === "release_payment"
            ? "dispute_resolved_release"
            : "dispute_resolved_uphold",
        childOnchainId: childId,
        amountStroops: null,
        verifiedSource: "dispute_resolver",
        referenceId: dispute.id,
        recordedAt: now,
      });
    }

    const latestChild = await getChild(childId).catch(() => null);
    const activeSubVersion = Math.max(1, latestChild?.submission_count ?? 1);
    const decision = await recomputeDecision({
      childOnchainId: childId,
      submissionVersion: activeSubVersion,
    });

    return sendSuccess(reply, { dispute, decision });
  });
}
