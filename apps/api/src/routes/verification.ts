import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getChild, getParent } from "../blockchain/aureon.js";
import {
  listFounderReviews,
  listRevisionRecords,
  listVerificationDecisions,
  listVerificationReports,
} from "../db/workflowStore.js";
import { requireAuth } from "../middleware/auth.js";
import {
  getAccessibleChildWithParent,
  loadAccessibleOrderSet,
} from "../services/orderAccess.js";
import { listEvidenceForChild, readEvidenceFile } from "../services/evidence.js";
import {
  assertCurrentSubmissionVersion,
  submitFounderReview,
  triggerAiVerification,
} from "../services/verification.js";
import { getConfig } from "../config/env.js";
import { ConflictError, ForbiddenError } from "../utils/errors.js";
import { sendSuccess } from "../utils/response.js";
import {
  parseOrThrow,
  positiveIntIdSchema,
  sanitizeText,
  sha256HexSchema,
} from "../utils/validation.js";

const founderReviewBodySchema = z.object({
  submissionVersion: z.coerce.number().int().positive().default(1),
  verdict: z.enum(["APPROVED", "REJECTED"]),
  reason: z.string().min(3).max(2000),
  unmetCriteria: z.array(z.string().max(200)).max(30).optional(),
  evidenceRefs: z.array(z.string().max(200)).max(30).optional(),
  isReassessment: z.boolean().optional(),
});

const runAiBodySchema = z.object({
  submissionVersion: z.coerce.number().int().positive().optional(),
  evidenceHash: sha256HexSchema.optional(),
  category: z
    .enum([
      "software_development",
      "research_analysis",
      "content_writing",
      "design",
      "general",
    ])
    .optional(),
  forceRetry: z.boolean().optional(),
});

const TEXT_MIME_TYPES = new Set([
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
]);

export async function verificationRoutes(app: FastifyInstance) {
  app.get("/verifications/status", {
    preHandler: [requireAuth],
    schema: { tags: ["Verification"], summary: "List accessible dual verification decisions, reports, and reviews" },
  }, async (request, reply) => {
    const query = parseOrThrow(
      z.object({ childId: positiveIntIdSchema.optional() }),
      request.query,
    );
    if (query.childId) {
      await getAccessibleChildWithParent(query.childId, request.authUser!.sub);
    }
    const config = getConfig();
    const [allDecisions, allReports, allReviews, allRevisions] = await Promise.all([
      listVerificationDecisions(query.childId),
      listVerificationReports(query.childId),
      listFounderReviews(query.childId),
      listRevisionRecords(query.childId),
    ]);
    let decisions = allDecisions;
    let reports = allReports;
    let reviews = allReviews;
    let revisions = allRevisions;
    if (!query.childId) {
      const accessible = await loadAccessibleOrderSet(request.authUser!.sub);
      const ids = accessible.accessibleChildIds;
      decisions = allDecisions.filter((record) => ids.has(record.childOnchainId));
      reports = allReports.filter((record) => ids.has(record.childOnchainId));
      reviews = allReviews.filter((record) => ids.has(record.childOnchainId));
      revisions = allRevisions.filter((record) => ids.has(record.childOnchainId));
    }

    return sendSuccess(reply, {
      aiProviderConfigured: config.AI_VERIFICATION_PROVIDER !== "none",
      aiProvider: config.AI_VERIFICATION_PROVIDER,
      aiModel: config.AI_VERIFICATION_MODEL ?? null,
      decisions,
      reports,
      reviews,
      revisions,
    });
  });

  app.get("/verifications/child/:childId", {
    preHandler: [requireAuth],
    schema: { tags: ["Verification"], summary: "Get full dual verification record for an accessible Child Order" },
  }, async (request, reply) => {
    const { childId } = parseOrThrow(z.object({ childId: positiveIntIdSchema }), request.params);
    await getAccessibleChildWithParent(childId, request.authUser!.sub);
    const [decisions, reports, reviews, revisions] = await Promise.all([
      listVerificationDecisions(childId),
      listVerificationReports(childId),
      listFounderReviews(childId),
      listRevisionRecords(childId),
    ]);

    return sendSuccess(reply, {
      childId,
      latestDecision: decisions[0] ?? null,
      decisions,
      reports,
      reviews,
      revisions,
    });
  });

  app.post("/verifications/child/:childId/founder-review", {
    preHandler: [requireAuth],
    schema: { tags: ["Verification"], summary: "Submit independent append-only founder/approver verdict" },
  }, async (request, reply) => {
    const { childId } = parseOrThrow(z.object({ childId: positiveIntIdSchema }), request.params);
    const body = parseOrThrow(founderReviewBodySchema, request.body);

    const child = await getChild(childId);
    const parent = await getParent(child.parent_id);
    if (request.authUser!.sub !== parent.approver) {
      throw new ForbiddenError(
        `Only the authorized approver (${parent.approver}) may submit a founder verdict.`,
      );
    }
    const submissionVersion = assertCurrentSubmissionVersion({
      childOnchainId: childId,
      submissionCount: child.submission_count,
      requestedVersion: body.submissionVersion,
    });

    const result = await submitFounderReview({
      childOnchainId: childId,
      submissionVersion,
      approverAddress: request.authUser!.sub,
      expectedApproverAddress: parent.approver,
      verdict: body.verdict,
      reason: sanitizeText(body.reason, 2000),
      unmetCriteria: body.unmetCriteria?.map((u) => sanitizeText(u, 200)),
      evidenceRefs: body.evidenceRefs?.map((e) => sanitizeText(e, 200)),
      isReassessment: body.isReassessment,
    });

    return sendSuccess(reply, result, { statusCode: 201 });
  });

  app.post("/verifications/child/:childId/run-ai", {
    preHandler: [requireAuth],
    schema: { tags: ["Verification"], summary: "Trigger independent AI Verification Engine evaluation (wallet auth required)" },
  }, async (request, reply) => {
    const { childId } = parseOrThrow(z.object({ childId: positiveIntIdSchema }), request.params);
    const body = parseOrThrow(runAiBodySchema, request.body ?? {});

    const child = await getChild(childId);
    const parent = await getParent(child.parent_id);
    const actor = request.authUser!.sub;
    if (actor !== child.provider && actor !== parent.owner && actor !== parent.approver) {
      throw new ForbiddenError(
        "Only the child provider or the parent owner/approver may trigger AI verification.",
      );
    }
    const submissionVersion = assertCurrentSubmissionVersion({
      childOnchainId: childId,
      submissionCount: child.submission_count,
      requestedVersion: body.submissionVersion,
    });
    const onchainEvidenceHash = child.evidence_hash;
    if (!onchainEvidenceHash || /^0+$/.test(onchainEvidenceHash)) {
      return reply.code(409).send({
        success: false,
        error: {
          code: "NO_EVIDENCE_HASH",
          message: "No evidence hash is recorded yet for this child order.",
        },
      });
    }
    if (body.evidenceHash && body.evidenceHash.toLowerCase() !== onchainEvidenceHash.toLowerCase()) {
      throw new ConflictError(
        "Provided evidence hash does not match the current on-chain submission for this child order.",
      );
    }
    const evidenceHash = onchainEvidenceHash;

    const evidenceRecords = await listEvidenceForChild(childId);
    const evidences = await Promise.all(
      evidenceRecords.slice(0, 10).map(async (rec) => {
        let textExcerpt: string | undefined;
        if (TEXT_MIME_TYPES.has(rec.mime_type) && rec.file_size_bytes <= 200_000) {
          try {
            const payload = await readEvidenceFile(rec.id);
            textExcerpt = payload.buffer.toString("utf8").slice(0, 8000);
          } catch {
            textExcerpt = undefined;
          }
        }
        return {
          id: rec.id,
          originalFilename: rec.original_filename,
          mimeType: rec.mime_type,
          fileSizeBytes: rec.file_size_bytes,
          sha256Hash: rec.sha256_hash,
          textExcerpt,
        };
      }),
    );

    const result = await triggerAiVerification({
      childOnchainId: childId,
      submissionVersion,
      evidenceHash,
      category: body.category,
      evidences,
      forceRetry: body.forceRetry,
    });

    return sendSuccess(reply, result);
  });
}
