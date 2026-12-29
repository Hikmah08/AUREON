import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getChild, getParent } from "../blockchain/aureon.js";
import { getConfig } from "../config/env.js";
import { scheduleReviewDeadline } from "../services/deadlines.js";
import { submitTaskDeliverable } from "../services/deliverables.js";
import {
  ALLOWED_EVIDENCE_MIME_TYPES,
  enrichEvidenceWithTaskContext,
  getEvidenceById,
  listEvidenceForChild,
  parseEvidenceLinksField,
  readEvidenceFile,
  saveEvidence,
  verifyEvidenceIntegrity,
} from "../services/evidence.js";
import { ForbiddenError, UnauthorizedError, ValidationError } from "../utils/errors.js";
import { requireAuth } from "../middleware/auth.js";
import {
  getAccessibleChildWithParent,
  loadAccessibleOrderSet,
} from "../services/orderAccess.js";
import { sendSuccess } from "../utils/response.js";
import {
  optionalStringField,
  parseEvidenceUpload,
} from "../utils/evidenceUpload.js";
import { parseOrThrow, positiveIntIdSchema, stellarAddressSchema } from "../utils/validation.js";

async function requireEvidenceParticipant(
  childOnchainId: number,
  submittedBy: string,
  authUserAddress: string,
) {
  if (submittedBy === authUserAddress) return;
  await requireChildEvidenceParticipant(childOnchainId, authUserAddress);
}

async function requireChildEvidenceParticipant(
  childOnchainId: number,
  authUserAddress: string,
) {
  const child = await getChild(childOnchainId);
  const parent = await getParent(child.parent_id);
  if (
    authUserAddress !== parent.owner &&
    authUserAddress !== parent.approver &&
    authUserAddress !== child.provider
  ) {
    throw new ForbiddenError(
      "Authenticated wallet is not authorized to access this evidence.",
    );
  }
}

export function assertEvidenceSubmitter(
  childProvider: string,
  submittedBy: string,
  authenticatedWallet: string,
) {
  if (submittedBy !== authenticatedWallet || childProvider !== authenticatedWallet) {
    throw new ForbiddenError(
      "Only the authenticated provider assigned to this child order may submit evidence.",
    );
  }
}

export async function evidenceRoutes(app: FastifyInstance) {
  app.get("/evidence", {
    preHandler: [requireAuth],
    schema: { tags: ["Evidence"], summary: "List off-chain evidence metadata records for the authenticated account" },
  }, async (request, reply) => {
    const query = parseOrThrow(
      z.object({ childId: positiveIntIdSchema.optional() }),
      request.query,
    );
    if (query.childId) {
      await getAccessibleChildWithParent(query.childId, request.authUser!.sub);
      const records = await enrichEvidenceWithTaskContext(
        await listEvidenceForChild(query.childId),
      );
      return sendSuccess(reply, {
        records,
        allowedMimeTypes: Array.from(ALLOWED_EVIDENCE_MIME_TYPES),
      });
    }
    const [accessible, allRecords] = await Promise.all([
      loadAccessibleOrderSet(request.authUser!.sub),
      listEvidenceForChild(),
    ]);
    const records = await enrichEvidenceWithTaskContext(
      allRecords.filter((record) =>
        accessible.accessibleChildIds.has(record.child_onchain_id),
      ),
    );
    return sendSuccess(reply, {
      records,
      allowedMimeTypes: Array.from(ALLOWED_EVIDENCE_MIME_TYPES),
    });
  });

  app.get("/evidence/child/:childId", {
    preHandler: [requireAuth],
    schema: { tags: ["Evidence"], summary: "List evidence versions for an accessible child order" },
  }, async (request, reply) => {
    const { childId } = parseOrThrow(z.object({ childId: positiveIntIdSchema }), request.params);
    await getAccessibleChildWithParent(childId, request.authUser!.sub);
    const [rawRecords, child] = await Promise.all([
      listEvidenceForChild(childId),
      getChild(childId),
    ]);
    const records = await enrichEvidenceWithTaskContext(rawRecords);

    return sendSuccess(reply, {
      childId,
      onchainEvidenceHash: child?.evidence_hash ?? null,
      onchainStatus: child?.status ?? null,
      submissionCount: child?.submission_count ?? 0,
      records,
      assuranceStages: [
        {
          stage: "evidence_submitted",
          completed: records.length > 0 || (child?.submission_count ?? 0) > 0,
        },
        {
          stage: "hash_recorded",
          completed: Boolean(child?.evidence_hash),
        },
        {
          stage: "evidence_reviewed",
          completed: Boolean(
            child && ["Accepted", "Rejected", "Disputed", "Settled"].includes(child.status),
          ),
        },
        {
          stage: "work_accepted",
          completed: Boolean(child && ["Accepted", "Settled"].includes(child.status)),
        },
        {
          stage: "payment_settled",
          completed: child?.status === "Settled",
        },
      ],
    });
  });

  app.post("/evidence", {
    preHandler: [requireAuth],
    schema: { tags: ["Evidence"], summary: "Upload off-chain evidence deliverable and compute SHA-256" },
  }, async (request, reply) => {
    const { fields, file } = await parseEvidenceUpload(request);
    const taskId = optionalStringField(fields.taskId);
    const submittedBy = parseOrThrow(
      stellarAddressSchema,
      fields.submittedBy ?? request.authUser?.sub,
      "Invalid submittedBy wallet address",
    );
    if (getConfig().EVIDENCE_REQUIRE_AUTH && !request.authUser) {
      throw new UnauthorizedError("Authentication is required to upload evidence.");
    }
    const agreementVersionRaw =
      typeof fields.agreementVersion === "string" ||
      typeof fields.agreementVersion === "number"
        ? Number(fields.agreementVersion)
        : null;
    const agreementVersion =
      agreementVersionRaw &&
      Number.isInteger(agreementVersionRaw) &&
      agreementVersionRaw > 0
        ? agreementVersionRaw
        : null;
    const evidenceLinks =
      fields.evidenceLinks !== undefined
        ? parseEvidenceLinksField(fields.evidenceLinks)
        : [];

    if (taskId) {
      const parsedTaskId = parseOrThrow(
        z.object({ taskId: z.string().uuid() }),
        { taskId },
      ).taskId;
      const childIdRaw = optionalStringField(
        typeof fields.childId === "number" || typeof fields.childId === "string"
          ? String(fields.childId)
          : undefined,
      );
      const childId = childIdRaw
        ? parseOrThrow(positiveIntIdSchema, childIdRaw, "Invalid childId")
        : undefined;
      const record = await submitTaskDeliverable({
        taskId: parsedTaskId,
        actorAddress: request.authUser!.sub,
        submittedBy,
        ...(childId !== undefined ? { childId } : {}),
        ...(optionalStringField(fields.title) !== undefined
          ? { title: optionalStringField(fields.title) as string }
          : {}),
        ...(optionalStringField(fields.description) !== undefined
          ? { description: optionalStringField(fields.description) as string }
          : {}),
        evidenceLinks,
        file,
        agreementVersion,
      });
      await scheduleReviewDeadline({
        childOnchainId: record.child_onchain_id,
        submissionVersion: record.version,
        submittedAt: record.created_at,
      }).catch((error) => {
        request.log.error(
          { err: error, childId: record.child_onchain_id, taskId: parsedTaskId },
          "Failed to schedule review deadline",
        );
      });
      const [enriched] = await enrichEvidenceWithTaskContext([record]);
      return sendSuccess(reply, enriched ?? record, { statusCode: 201 });
    }

    if (!file) {
      throw new ValidationError("Multipart file upload field is required.");
    }
    const childId = parseOrThrow(positiveIntIdSchema, fields.childId, "Invalid childId");
    const child = await getChild(childId);
    assertEvidenceSubmitter(child.provider, submittedBy, request.authUser!.sub);
    const title = optionalStringField(fields.title) ?? file.filename;
    const description = optionalStringField(fields.description) ?? null;

    const record = await saveEvidence({
      childOnchainId: childId,
      submittedBy,
      title,
      description,
      originalFilename: file.filename,
      mimeType: file.mimeType,
      buffer: file.buffer,
      agreementVersion,
      evidenceLinks,
    });

    await scheduleReviewDeadline({
      childOnchainId: childId,
      submissionVersion: record.version,
      submittedAt: record.created_at,
    }).catch((error) => {
      request.log.error({ err: error, childId }, "Failed to schedule review deadline");
    });
    const [enriched] = await enrichEvidenceWithTaskContext([record]);

    return sendSuccess(reply, enriched ?? record, { statusCode: 201 });
  });

  app.get("/evidence/:id", {
    preHandler: [requireAuth],
    schema: { tags: ["Evidence"], summary: "Get evidence metadata by ID" },
  }, async (request, reply) => {
    const { id } = parseOrThrow(z.object({ id: z.string().uuid() }), request.params);
    const record = await getEvidenceById(id);
    await requireEvidenceParticipant(
      record.child_onchain_id,
      record.submitted_by,
      request.authUser!.sub,
    );
    const [enriched] = await enrichEvidenceWithTaskContext([record]);
    return sendSuccess(reply, enriched ?? record);
  });

  app.get("/evidence/:id/download", {
    preHandler: [requireAuth],
    schema: { tags: ["Evidence"], summary: "Download stored off-chain evidence file" },
  }, async (request, reply) => {
    const { id } = parseOrThrow(z.object({ id: z.string().uuid() }), request.params);
    const { record, buffer } = await readEvidenceFile(id);
    await requireEvidenceParticipant(
      record.child_onchain_id,
      record.submitted_by,
      request.authUser!.sub,
    );
    return reply
      .header("Content-Type", record.mime_type)
      .header(
        "Content-Disposition",
        `attachment; filename="${record.original_filename.replace(/["\r\n]/g, "")}"`,
      )
      .header("X-Content-SHA256", record.sha256_hash)
      .send(buffer);
  });

  app.post("/evidence/:id/verify", {
    preHandler: [requireAuth],
    schema: { tags: ["Evidence"], summary: "Recompute SHA-256 hash and compare against on-chain record" },
  }, async (request, reply) => {
    const { id } = parseOrThrow(z.object({ id: z.string().uuid() }), request.params);
    const record = await getEvidenceById(id);
    await requireEvidenceParticipant(
      record.child_onchain_id,
      record.submitted_by,
      request.authUser!.sub,
    );
    const child = await getChild(record.child_onchain_id).catch(() => null);
    const verification = await verifyEvidenceIntegrity(id, child?.evidence_hash ?? null);
    return sendSuccess(reply, verification);
  });
}
