import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getChild, getParent } from "../blockchain/aureon.js";
import { listAuditEvents } from "../db/workflowStore.js";
import { requireAuth } from "../middleware/auth.js";
import {
  activateAgreementWithFunding,
  confirmAgreementVersion,
  createAgreement,
  getAgreement,
  getAgreementForChild,
  listAgreements,
  proposeAgreementAmendment,
} from "../services/agreements.js";
import { NotFoundError } from "../utils/errors.js";
import { sendSuccess } from "../utils/response.js";
import {
  parseOrThrow,
  positiveIntIdSchema,
  sanitizeText,
  stellarAddressSchema,
  stellarPublicKeySchema,
  txHashSchema,
} from "../utils/validation.js";

const criterionSchema = z.object({
  criterionKey: z.string().min(2).max(60).regex(/^[a-zA-Z0-9_-]+$/),
  title: z.string().min(3).max(160),
  description: z.string().min(3).max(1000),
  required: z.boolean().default(true),
  verificationHint: z.string().max(500).optional(),
});

const categorySchema = z.enum([
  "software_development",
  "research_analysis",
  "content_writing",
  "design",
  "general",
]);

const createAgreementSchema = z
  .object({
    parentOnchainId: positiveIntIdSchema,
    childOnchainId: positiveIntIdSchema.nullable().optional(),
    ownerAddress: stellarPublicKeySchema,
    providerAddress: stellarPublicKeySchema,
    approverAddress: stellarPublicKeySchema,
    title: z.string().min(3).max(200),
    description: z.string().min(10).max(5000),
    deliverables: z.array(z.string().min(2).max(300)).min(1).max(30),
    acceptanceCriteria: z.array(criterionSchema).min(1).max(30),
    budgetUsdc: z.string().optional(),
    budgetStroops: z.string().regex(/^[1-9]\d*$/).optional(),
    paymentAsset: stellarAddressSchema.optional(),
    startDate: z.string().datetime().optional(),
    submissionDeadline: z.string().datetime(),
    reviewPeriodHours: z.coerce.number().int().min(1).max(720).optional(),
    revisionAllowance: z.coerce.number().int().min(0).max(20).optional(),
    revisionWindowHours: z.coerce.number().int().min(1).max(720).optional(),
    verificationCategory: categorySchema.optional(),
    verificationConfig: z
      .object({
        requireDualApproval: z.boolean().optional(),
        autoRunAiOnSubmit: z.boolean().optional(),
        minConfidenceForAutoEligibility: z.number().min(0).max(1).optional(),
      })
      .optional(),
    disputePolicy: z
      .object({
        disputeWindowHours: z.number().int().min(1).max(720).optional(),
        allowPartialSettlement: z.boolean().optional(),
        requireIndependentResolver: z.boolean().optional(),
        lateSubmissionPolicy: z
          .enum(["flag_for_review", "penalty_allowed", "strict_reject"])
          .optional(),
        reviewTimeoutPolicy: z
          .enum(["escalate_to_resolver", "notify_and_extend"])
          .optional(),
      })
      .optional(),
  })
  .refine((d) => Boolean(d.budgetUsdc || d.budgetStroops), {
    message: "Provide either budgetUsdc or budgetStroops.",
  });

const confirmBodySchema = z.object({
  comment: z.string().max(500).optional(),
});

const amendBodySchema = z.object({
  changeSummary: z.string().min(5).max(500),
  title: z.string().min(3).max(200).optional(),
  description: z.string().min(10).max(5000).optional(),
  deliverables: z.array(z.string().min(2).max(300)).min(1).max(30).optional(),
  acceptanceCriteria: z.array(criterionSchema).min(1).max(30).optional(),
  budgetStroops: z.string().regex(/^[1-9]\d*$/).optional(),
  submissionDeadline: z.string().datetime().optional(),
  reviewPeriodHours: z.coerce.number().int().min(1).max(720).optional(),
  revisionAllowance: z.coerce.number().int().min(0).max(20).optional(),
  revisionWindowHours: z.coerce.number().int().min(1).max(720).optional(),
  verificationCategory: categorySchema.optional(),
});

const activateBodySchema = z.object({
  childOnchainId: positiveIntIdSchema.optional(),
  anchorTxHash: txHashSchema.optional(),
});

export async function agreementRoutes(app: FastifyInstance) {
  app.get("/agreements", {
    schema: { tags: ["Agreements"], summary: "List work agreements and mutual confirmation statuses" },
  }, async (request, reply) => {
    const query = parseOrThrow(
      z.object({
        ownerAddress: stellarPublicKeySchema.optional(),
        providerAddress: stellarPublicKeySchema.optional(),
        parentOnchainId: positiveIntIdSchema.optional(),
        status: z.string().optional(),
      }),
      request.query,
    );
    const items = await listAgreements({
      ...(query.ownerAddress ? { ownerAddress: query.ownerAddress } : {}),
      ...(query.providerAddress ? { providerAddress: query.providerAddress } : {}),
      ...(query.parentOnchainId ? { parentOnchainId: query.parentOnchainId } : {}),
      ...(query.status ? { status: query.status } : {}),
    });
    return sendSuccess(reply, items);
  });

  app.get("/agreements/child/:childId", {
    schema: { tags: ["Agreements"], summary: "Get agreement attached to an on-chain Child Order" },
  }, async (request, reply) => {
    const { childId } = parseOrThrow(z.object({ childId: positiveIntIdSchema }), request.params);
    const agreement = await getAgreementForChild(childId);
    if (!agreement) throw new NotFoundError(`No agreement found for Child Order #${childId}.`);
    return sendSuccess(reply, agreement);
  });

  app.get("/agreements/:id", {
    schema: { tags: ["Agreements"], summary: "Get agreement details, version history, and audit trail" },
  }, async (request, reply) => {
    const { id } = parseOrThrow(z.object({ id: z.string().uuid() }), request.params);
    const [agreement, auditEvents] = await Promise.all([
      getAgreement(id),
      listAuditEvents("agreement", id),
    ]);
    return sendSuccess(reply, { ...agreement, auditEvents });
  });

  app.post("/agreements", {
    preHandler: [requireAuth],
    schema: { tags: ["Agreements"], summary: "Create & propose a new versioned Child Order agreement (owner wallet auth)" },
  }, async (request, reply) => {
    const body = parseOrThrow(createAgreementSchema, request.body);
    const created = await createAgreement(
      {
        parentOnchainId: body.parentOnchainId,
        childOnchainId: body.childOnchainId ?? null,
        ownerAddress: body.ownerAddress,
        providerAddress: body.providerAddress,
        approverAddress: body.approverAddress,
        title: sanitizeText(body.title, 200),
        description: sanitizeText(body.description, 5000),
        deliverables: body.deliverables.map((d) => sanitizeText(d, 300)),
        acceptanceCriteria: body.acceptanceCriteria.map((c) => ({
          criterionKey: c.criterionKey,
          title: sanitizeText(c.title, 160),
          description: sanitizeText(c.description, 1000),
          required: c.required,
          verificationHint: c.verificationHint
            ? sanitizeText(c.verificationHint, 500)
            : undefined,
        })),
        budgetUsdc: body.budgetUsdc,
        budgetStroops: body.budgetStroops,
        paymentAsset: body.paymentAsset,
        startDate: body.startDate,
        submissionDeadline: body.submissionDeadline,
        reviewPeriodHours: body.reviewPeriodHours,
        revisionAllowance: body.revisionAllowance,
        revisionWindowHours: body.revisionWindowHours,
        verificationCategory: body.verificationCategory,
        verificationConfig: body.verificationConfig
          ? {
              ...(body.verificationConfig.requireDualApproval !== undefined
                ? { requireDualApproval: body.verificationConfig.requireDualApproval }
                : {}),
              ...(body.verificationConfig.autoRunAiOnSubmit !== undefined
                ? { autoRunAiOnSubmit: body.verificationConfig.autoRunAiOnSubmit }
                : {}),
              ...(body.verificationConfig.minConfidenceForAutoEligibility !== undefined
                ? { minConfidenceForAutoEligibility: body.verificationConfig.minConfidenceForAutoEligibility }
                : {}),
            }
          : undefined,
        disputePolicy: body.disputePolicy
          ? {
              ...(body.disputePolicy.disputeWindowHours !== undefined
                ? { disputeWindowHours: body.disputePolicy.disputeWindowHours }
                : {}),
              ...(body.disputePolicy.allowPartialSettlement !== undefined
                ? { allowPartialSettlement: body.disputePolicy.allowPartialSettlement }
                : {}),
              ...(body.disputePolicy.requireIndependentResolver !== undefined
                ? { requireIndependentResolver: body.disputePolicy.requireIndependentResolver }
                : {}),
              ...(body.disputePolicy.lateSubmissionPolicy !== undefined
                ? { lateSubmissionPolicy: body.disputePolicy.lateSubmissionPolicy }
                : {}),
              ...(body.disputePolicy.reviewTimeoutPolicy !== undefined
                ? { reviewTimeoutPolicy: body.disputePolicy.reviewTimeoutPolicy }
                : {}),
            }
          : undefined,
      },
      request.authUser!.sub,
    );

    return sendSuccess(reply, created, { statusCode: 201 });
  });

  app.post("/agreements/:id/confirm", {
    preHandler: [requireAuth],
    schema: { tags: ["Agreements"], summary: "Confirm current agreement version as owner or provider" },
  }, async (request, reply) => {
    const { id } = parseOrThrow(z.object({ id: z.string().uuid() }), request.params);
    const body = parseOrThrow(confirmBodySchema, request.body ?? {});
    const updated = await confirmAgreementVersion({
      agreementId: id,
      actorAddress: request.authUser!.sub,
      comment: body.comment ? sanitizeText(body.comment, 500) : undefined,
    });
    return sendSuccess(reply, updated);
  });

  app.post("/agreements/:id/amend", {
    preHandler: [requireAuth],
    schema: { tags: ["Agreements"], summary: "Propose a new versioned amendment (requires mutual confirmation)" },
  }, async (request, reply) => {
    const { id } = parseOrThrow(z.object({ id: z.string().uuid() }), request.params);
    const body = parseOrThrow(amendBodySchema, request.body);

    const patch: Parameters<typeof proposeAgreementAmendment>[0]["patch"] = {};
    if (body.title !== undefined) patch.title = sanitizeText(body.title, 200);
    if (body.description !== undefined) patch.description = sanitizeText(body.description, 5000);
    if (body.deliverables !== undefined) {
      patch.deliverables = body.deliverables.map((d) => sanitizeText(d, 300));
    }
    if (body.acceptanceCriteria !== undefined) {
      patch.acceptanceCriteria = body.acceptanceCriteria.map((c) => ({
        criterionKey: c.criterionKey,
        title: sanitizeText(c.title, 160),
        description: sanitizeText(c.description, 1000),
        required: c.required,
        verificationHint: c.verificationHint
          ? sanitizeText(c.verificationHint, 500)
          : undefined,
      }));
    }
    if (body.budgetStroops !== undefined) patch.budgetStroops = body.budgetStroops;
    if (body.submissionDeadline !== undefined) patch.submissionDeadline = body.submissionDeadline;
    if (body.reviewPeriodHours !== undefined) patch.reviewPeriodHours = body.reviewPeriodHours;
    if (body.revisionAllowance !== undefined) patch.revisionAllowance = body.revisionAllowance;
    if (body.revisionWindowHours !== undefined) patch.revisionWindowHours = body.revisionWindowHours;
    if (body.verificationCategory !== undefined) patch.verificationCategory = body.verificationCategory;

    const updated = await proposeAgreementAmendment({
      agreementId: id,
      actorAddress: request.authUser!.sub,
      changeSummary: sanitizeText(body.changeSummary, 500),
      patch,
    });
    return sendSuccess(reply, updated);
  });

  app.post("/agreements/:id/activate", {
    preHandler: [requireAuth],
    schema: { tags: ["Agreements"], summary: "Verify on-chain funding on Soroban and activate mutually confirmed agreement" },
  }, async (request, reply) => {
    const { id } = parseOrThrow(z.object({ id: z.string().uuid() }), request.params);
    const body = parseOrThrow(activateBodySchema, request.body ?? {});
    const existing = await getAgreement(id);
    const parent = await getParent(existing.parentOnchainId);
    let fundedVerified = BigInt(parent.funded_amount) > 0n;

    if (body.childOnchainId) {
      const child = await getChild(body.childOnchainId);
      fundedVerified = fundedVerified && child.parent_id === existing.parentOnchainId;
    }

    const activated = await activateAgreementWithFunding({
      agreementId: id,
      childOnchainId: body.childOnchainId,
      fundedVerified,
      actorAddress: request.authUser!.sub,
      anchorTxHash: body.anchorTxHash,
    });

    return sendSuccess(reply, activated);
  });
}
