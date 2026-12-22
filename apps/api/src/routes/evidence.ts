import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getChild, getParent } from "../blockchain/aureon.js";
import { getConfig } from "../config/env.js";
import { scheduleReviewDeadline } from "../services/deadlines.js";
import {
  ALLOWED_EVIDENCE_MIME_TYPES,
  getEvidenceById,
  listEvidenceForChild,
  readEvidenceFile,
  saveEvidence,
  verifyEvidenceIntegrity,
} from "../services/evidence.js";
import { ForbiddenError, UnauthorizedError, ValidationError } from "../utils/errors.js";
import { requireAuth } from "../middleware/auth.js";
import { sendSuccess } from "../utils/response.js";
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

function requireEvidenceReadAuth(authUserAddress?: string) {
  if (getConfig().EVIDENCE_REQUIRE_AUTH && !authUserAddress) {
    throw new UnauthorizedError("Authentication is required to access evidence.");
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
    schema: { tags: ["Evidence"], summary: "List off-chain evidence metadata records" },
  }, async (request, reply) => {
    requireEvidenceReadAuth(request.authUser?.sub);
    const query = parseOrThrow(
      z.object({ childId: positiveIntIdSchema.optional() }),
      request.query,
    );
    if (getConfig().EVIDENCE_REQUIRE_AUTH) {
      if (!query.childId) {
        throw new ValidationError(
          "childId is required when protected evidence access is enabled.",
        );
      }
      await requireChildEvidenceParticipant(query.childId, request.authUser!.sub);
    }
    const records = await listEvidenceForChild(query.childId);
    return sendSuccess(reply, {
      records,
      allowedMimeTypes: Array.from(ALLOWED_EVIDENCE_MIME_TYPES),
    });
  });

  app.get("/evidence/child/:childId", {
    schema: { tags: ["Evidence"], summary: "List evidence versions for a specific child order" },
  }, async (request, reply) => {
    requireEvidenceReadAuth(request.authUser?.sub);
    const { childId } = parseOrThrow(z.object({ childId: positiveIntIdSchema }), request.params);
    if (request.authUser) {
      await requireChildEvidenceParticipant(childId, request.authUser.sub);
    }
    const [records, child] = await Promise.all([
      listEvidenceForChild(childId),
      getChild(childId),
    ]);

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
    const file = await request.file();
    if (!file) {
      throw new ValidationError("Multipart file upload field is required.");
    }

    const fields = file.fields as Record<string, { value?: string } | undefined>;
    const childId = parseOrThrow(positiveIntIdSchema, fields.childId?.value, "Invalid childId");
    const submittedBy = parseOrThrow(
      stellarAddressSchema,
      fields.submittedBy?.value ?? request.authUser?.sub,
      "Invalid submittedBy wallet address",
    );
    if (getConfig().EVIDENCE_REQUIRE_AUTH && !request.authUser) {
      throw new UnauthorizedError("Authentication is required to upload evidence.");
    }
    const child = await getChild(childId);
    assertEvidenceSubmitter(child.provider, submittedBy, request.authUser!.sub);
    const title = fields.title?.value || file.filename;
    const description = fields.description?.value ?? null;

    const buffer = await file.toBuffer();
    const agreementVersion = fields.agreementVersion?.value
      ? Number(fields.agreementVersion.value)
      : null;

    const record = await saveEvidence({
      childOnchainId: childId,
      submittedBy,
      title,
      description,
      originalFilename: file.filename,
      mimeType: file.mimetype,
      buffer,
      agreementVersion:
        agreementVersion && Number.isInteger(agreementVersion) && agreementVersion > 0
          ? agreementVersion
          : null,
    });

    await scheduleReviewDeadline({
      childOnchainId: childId,
      submissionVersion: record.version,
      submittedAt: record.created_at,
    }).catch((error) => {
      request.log.error({ err: error, childId }, "Failed to schedule review deadline");
    });

    return sendSuccess(reply, record, { statusCode: 201 });
  });

  app.get("/evidence/:id", {
    schema: { tags: ["Evidence"], summary: "Get evidence metadata by ID" },
  }, async (request, reply) => {
    requireEvidenceReadAuth(request.authUser?.sub);
    const { id } = parseOrThrow(z.object({ id: z.string().uuid() }), request.params);
    const record = await getEvidenceById(id);
    if (request.authUser) {
      await requireEvidenceParticipant(
        record.child_onchain_id,
        record.submitted_by,
        request.authUser.sub,
      );
    }
    return sendSuccess(reply, record);
  });

  app.get("/evidence/:id/download", {
    schema: { tags: ["Evidence"], summary: "Download stored off-chain evidence file" },
  }, async (request, reply) => {
    requireEvidenceReadAuth(request.authUser?.sub);
    const { id } = parseOrThrow(z.object({ id: z.string().uuid() }), request.params);
    const { record, buffer } = await readEvidenceFile(id);
    if (request.authUser) {
      await requireEvidenceParticipant(
        record.child_onchain_id,
        record.submitted_by,
        request.authUser.sub,
      );
    }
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
    schema: { tags: ["Evidence"], summary: "Recompute SHA-256 hash and compare against on-chain record" },
  }, async (request, reply) => {
    requireEvidenceReadAuth(request.authUser?.sub);
    const { id } = parseOrThrow(z.object({ id: z.string().uuid() }), request.params);
    const record = await getEvidenceById(id);
    if (request.authUser) {
      await requireEvidenceParticipant(
        record.child_onchain_id,
        record.submitted_by,
        request.authUser.sub,
      );
    }
    const child = await getChild(record.child_onchain_id).catch(() => null);
    const verification = await verifyEvidenceIntegrity(id, child?.evidence_hash ?? null);
    return sendSuccess(reply, verification);
  });
}
