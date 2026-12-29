import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import {
  acceptTaskApplication,
  applyToOpenTask,
  cancelOpenTask,
  createOpenTask,
  getOpenTaskDetail,
  linkTaskChildOrder,
  listAvailableOpenTasks,
  listFounderOpenTasks,
  listProviderTaskApplications,
  listTaskDeliverables,
  rejectTaskApplication,
} from "../services/tasks.js";
import { scheduleReviewDeadline } from "../services/deadlines.js";
import { submitTaskDeliverable } from "../services/deliverables.js";
import { parseEvidenceLinksField } from "../services/evidence.js";
import { MAX_STROOPS, parseAmountToStroops } from "../utils/money.js";
import {
  optionalStringField,
  parseEvidenceUpload,
} from "../utils/evidenceUpload.js";
import { sendSuccess } from "../utils/response.js";
import {
  parseOrThrow,
  positiveIntIdSchema,
  sanitizeText,
  stellarAddressSchema,
} from "../utils/validation.js";

const taskCategorySchema = z.enum([
  "software_development",
  "research_analysis",
  "content_writing",
  "design",
  "general",
]);

const criterionSchema = z.object({
  criterionKey: z.string().min(2).max(60).regex(/^[a-zA-Z0-9_-]+$/),
  title: z.string().min(3).max(160),
  description: z.string().min(3).max(1000),
  required: z.boolean().default(true),
  verificationHint: z.string().max(500).optional(),
});

const budgetStroopsSchema = z
  .string()
  .regex(/^[1-9]\d{0,38}$/, "Budget in stroops must be a positive integer with at most 39 digits.")
  .refine((value) => BigInt(value) <= MAX_STROOPS, {
    message: "Budget in stroops exceeds the supported token range.",
  });

const budgetUsdcSchema = z
  .string()
  .trim()
  .regex(
    /^\d{1,39}(?:\.\d{1,7})?$/,
    "Budget must be a positive USDC amount with at most 7 decimal places.",
  )
  .refine(
    (value) => {
      try {
        const stroops = parseAmountToStroops(value);
        return stroops > 0n && stroops <= MAX_STROOPS;
      } catch {
        return false;
      }
    },
    { message: "Budget must be greater than zero and within the supported token range." },
  );

const createTaskBodySchema = z
  .object({
    parentOnchainId: positiveIntIdSchema,
    title: z.string().min(3).max(200),
    description: z.string().min(10).max(5000),
    deliverables: z.array(z.string().min(2).max(300)).min(1).max(30),
    acceptanceCriteria: z.array(criterionSchema).min(1).max(30),
    budgetUsdc: budgetUsdcSchema.optional(),
    budgetStroops: budgetStroopsSchema.optional(),
    submissionDeadline: z.string().datetime(),
    reviewPeriodHours: z.coerce.number().int().min(1).max(720).optional(),
    revisionAllowance: z.coerce.number().int().min(0).max(20).optional(),
    revisionWindowHours: z.coerce.number().int().min(1).max(720).optional(),
    verificationCategory: taskCategorySchema.optional(),
  })
  .refine((d) => Boolean(d.budgetUsdc) !== Boolean(d.budgetStroops), {
    message: "Provide exactly one of budgetUsdc or budgetStroops.",
  });

const listTasksQuerySchema = z.object({
  search: z.string().max(200).optional(),
  category: taskCategorySchema.optional(),
  sort: z.enum(["recent", "deadline", "budget_high", "budget_low"]).default("recent"),
});

const applyBodySchema = z.object({
  message: z.string().min(5).max(2000),
});

const taskIdParamsSchema = z.object({
  taskId: z.string().uuid(),
});

const applicationParamsSchema = z.object({
  taskId: z.string().uuid(),
  applicationId: z.string().uuid(),
});

const linkChildBodySchema = z.object({
  childOnchainId: positiveIntIdSchema,
});

export async function taskRoutes(app: FastifyInstance) {
  app.get("/tasks", {
    schema: {
      tags: ["Tasks"],
      summary: "Explore genuinely available open tasks posted by other founders",
    },
  }, async (request, reply) => {
    const query = parseOrThrow(listTasksQuerySchema, request.query);
    const items = await listAvailableOpenTasks({
      viewerAddress: request.authUser?.sub ?? null,
      ...(query.search ? { search: query.search } : {}),
      ...(query.category ? { verificationCategory: query.category } : {}),
      sort: query.sort,
    });
    return sendSuccess(reply, items);
  });

  app.get("/tasks/mine", {
    preHandler: [requireAuth],
    schema: { tags: ["Tasks"], summary: "List tasks published by the authenticated founder and their applications" },
  }, async (request, reply) => {
    const items = await listFounderOpenTasks(request.authUser!.sub);
    return sendSuccess(reply, items);
  });

  app.get("/tasks/applications/mine", {
    preHandler: [requireAuth],
    schema: { tags: ["Tasks"], summary: "List task applications submitted by the authenticated provider" },
  }, async (request, reply) => {
    const items = await listProviderTaskApplications(request.authUser!.sub);
    return sendSuccess(reply, items);
  });

  app.get("/tasks/:taskId", {
    schema: { tags: ["Tasks"], summary: "Get open task details, criteria and permitted application data" },
  }, async (request, reply) => {
    const { taskId } = parseOrThrow(taskIdParamsSchema, request.params);
    const detail = await getOpenTaskDetail(taskId, request.authUser?.sub ?? null);
    return sendSuccess(reply, detail);
  });

  app.post("/tasks", {
    preHandler: [requireAuth],
    schema: { tags: ["Tasks"], summary: "Publish an open task backed by the founder's funded parent order" },
  }, async (request, reply) => {
    const body = parseOrThrow(createTaskBodySchema, request.body);
    const created = await createOpenTask(
      {
        parentOnchainId: body.parentOnchainId,
        title: sanitizeText(body.title, 200),
        description: sanitizeText(body.description, 5000),
        deliverables: body.deliverables.map((item) => sanitizeText(item, 300)),
        acceptanceCriteria: body.acceptanceCriteria.map((criterion) => ({
          criterionKey: criterion.criterionKey,
          title: sanitizeText(criterion.title, 160),
          description: sanitizeText(criterion.description, 1000),
          required: criterion.required,
          ...(criterion.verificationHint
            ? { verificationHint: sanitizeText(criterion.verificationHint, 500) }
            : {}),
        })),
        ...(body.budgetUsdc ? { budgetUsdc: body.budgetUsdc } : {}),
        ...(body.budgetStroops ? { budgetStroops: body.budgetStroops } : {}),
        submissionDeadline: body.submissionDeadline,
        ...(body.reviewPeriodHours !== undefined
          ? { reviewPeriodHours: body.reviewPeriodHours }
          : {}),
        ...(body.revisionAllowance !== undefined
          ? { revisionAllowance: body.revisionAllowance }
          : {}),
        ...(body.revisionWindowHours !== undefined
          ? { revisionWindowHours: body.revisionWindowHours }
          : {}),
        ...(body.verificationCategory
          ? { verificationCategory: body.verificationCategory }
          : {}),
      },
      request.authUser!.sub,
    );
    return sendSuccess(reply, created, { statusCode: 201 });
  });

  app.post("/tasks/:taskId/applications", {
    preHandler: [requireAuth],
    schema: { tags: ["Tasks"], summary: "Apply to an open task as a provider (wallet auth required)" },
  }, async (request, reply) => {
    const { taskId } = parseOrThrow(taskIdParamsSchema, request.params);
    const body = parseOrThrow(applyBodySchema, request.body);
    const application = await applyToOpenTask({
      taskId,
      providerAddress: request.authUser!.sub,
      message: sanitizeText(body.message, 2000),
    });
    return sendSuccess(reply, application, { statusCode: 201 });
  });

  app.post("/tasks/:taskId/applications/:applicationId/accept", {
    preHandler: [requireAuth],
    schema: { tags: ["Tasks"], summary: "Accept a provider application as the task founder" },
  }, async (request, reply) => {
    const params = parseOrThrow(applicationParamsSchema, request.params);
    const detail = await acceptTaskApplication({
      taskId: params.taskId,
      applicationId: params.applicationId,
      actorAddress: request.authUser!.sub,
    });
    return sendSuccess(reply, detail);
  });

  app.post("/tasks/:taskId/applications/:applicationId/reject", {
    preHandler: [requireAuth],
    schema: { tags: ["Tasks"], summary: "Reject a provider application as the task founder" },
  }, async (request, reply) => {
    const params = parseOrThrow(applicationParamsSchema, request.params);
    const detail = await rejectTaskApplication({
      taskId: params.taskId,
      applicationId: params.applicationId,
      actorAddress: request.authUser!.sub,
    });
    return sendSuccess(reply, detail);
  });

  app.post("/tasks/:taskId/cancel", {
    preHandler: [requireAuth],
    schema: { tags: ["Tasks"], summary: "Cancel an open or not-yet-linked accepted task listing as the founder" },
  }, async (request, reply) => {
    const { taskId } = parseOrThrow(taskIdParamsSchema, request.params);
    const detail = await cancelOpenTask({
      taskId,
      actorAddress: request.authUser!.sub,
    });
    return sendSuccess(reply, detail);
  });

  app.post("/tasks/:taskId/child-order", {
    preHandler: [requireAuth],
    schema: {
      tags: ["Tasks"],
      summary: "Link or refresh the on-chain Child Order for an accepted marketplace task",
    },
  }, async (request, reply) => {
    const { taskId } = parseOrThrow(taskIdParamsSchema, request.params);
    const body = parseOrThrow(linkChildBodySchema, request.body);
    const detail = await linkTaskChildOrder({
      taskId,
      childOnchainId: body.childOnchainId,
      actorAddress: request.authUser!.sub,
    });
    return sendSuccess(reply, detail);
  });

  app.get("/tasks/:taskId/deliverables", {
    preHandler: [requireAuth],
    schema: {
      tags: ["Tasks"],
      summary: "List task deliverables, verification feedback and dispute history for the founder or accepted provider",
    },
  }, async (request, reply) => {
    const { taskId } = parseOrThrow(taskIdParamsSchema, request.params);
    const result = await listTaskDeliverables(taskId, request.authUser!.sub);
    return sendSuccess(reply, result);
  });

  app.post("/tasks/:taskId/deliverables", {
    preHandler: [requireAuth],
    schema: {
      tags: ["Tasks"],
      summary: "Submit a deliverable for an accepted task as its assigned provider",
    },
  }, async (request, reply) => {
    const { taskId } = parseOrThrow(taskIdParamsSchema, request.params);
    const { fields, file } = await parseEvidenceUpload(request);
    const actorAddress = request.authUser!.sub;
    const submittedByRaw = optionalStringField(fields.submittedBy);
    const submittedBy = submittedByRaw
      ? parseOrThrow(
          stellarAddressSchema,
          submittedByRaw,
          "Invalid submittedBy wallet address",
        )
      : actorAddress;
    const childIdRaw =
      typeof fields.childId === "number" || typeof fields.childId === "string"
        ? optionalStringField(String(fields.childId))
        : undefined;
    const childId = childIdRaw
      ? parseOrThrow(positiveIntIdSchema, childIdRaw, "Invalid childId")
      : undefined;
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

    const record = await submitTaskDeliverable({
      taskId,
      actorAddress,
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
        { err: error, childId: record.child_onchain_id, taskId },
        "Failed to schedule review deadline",
      );
    });

    return sendSuccess(reply, record, { statusCode: 201 });
  });
}
