import crypto from "node:crypto";
import { appendAuditEvent } from "../db/workflowStore.js";
import {
  ForbiddenError,
  ValidationError,
} from "../utils/errors.js";
import { sanitizeText } from "../utils/validation.js";
import {
  normalizeEvidenceLinks,
  saveEvidence,
  type EvidenceRecord,
} from "./evidence.js";
import { createNotification } from "./notifications.js";
import { resolveTaskDeliverableTarget } from "./tasks.js";

export interface DeliverableFileInput {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}

export interface SubmitTaskDeliverableInput {
  taskId: string;
  actorAddress: string;
  submittedBy?: string | undefined;
  childId?: number | undefined;
  title?: string | undefined;
  description?: string | undefined;
  evidenceLinks?: string[] | undefined;
  file?: DeliverableFileInput | null | undefined;
  agreementVersion?: number | null | undefined;
}

export async function submitTaskDeliverable(
  input: SubmitTaskDeliverableInput,
): Promise<EvidenceRecord> {
  if (input.submittedBy && input.submittedBy !== input.actorAddress) {
    throw new ForbiddenError(
      "submittedBy must match the authenticated provider wallet.",
    );
  }

  const { task, child } = await resolveTaskDeliverableTarget({
    taskId: input.taskId,
    actorAddress: input.actorAddress,
    ...(input.childId !== undefined ? { childId: input.childId } : {}),
  });

  const evidenceLinks = normalizeEvidenceLinks(input.evidenceLinks ?? []);
  const description =
    input.description && input.description.trim().length > 0
      ? sanitizeText(input.description, 2000)
      : null;
  let file = input.file ?? null;

  if (!file && !description && evidenceLinks.length === 0) {
    throw new ValidationError(
      "Provide a file, a description, or at least one evidence link.",
    );
  }

  if (!file) {
    const manifest = {
      protocol: "AUREON",
      type: "task_deliverable_manifest",
      taskId: task.id,
      taskTitle: task.title,
      childOnchainId: child.id,
      providerAddress: input.actorAddress,
      description,
      evidenceLinks,
      submittedAt: new Date().toISOString(),
    };
    file = {
      filename: `deliverable-task-${task.id}.json`,
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(manifest, null, 2), "utf8"),
    };
  }

  const rawTitle = input.title?.trim();
  const title = rawTitle
    ? sanitizeText(rawTitle, 200)
    : sanitizeText(file.filename, 200) || file.filename;

  const record = await saveEvidence({
    childOnchainId: child.id,
    submittedBy: input.actorAddress,
    title,
    description,
    originalFilename: file.filename,
    mimeType: file.mimeType,
    buffer: file.buffer,
    agreementVersion: input.agreementVersion ?? null,
    taskId: task.id,
    evidenceLinks,
  });

  const now = new Date().toISOString();
  await appendAuditEvent({
    id: crypto.randomUUID(),
    entityType: "open_task",
    entityId: task.id,
    eventType: "task_deliverable_submitted",
    actorAddress: input.actorAddress,
    payload: {
      evidenceId: record.id,
      childOnchainId: child.id,
      taskId: task.id,
      version: record.version,
      fileSizeBytes: record.file_size_bytes,
      evidenceLinkCount: evidenceLinks.length,
    },
    createdAt: now,
  });

  await createNotification({
    walletAddress: task.founderAddress,
    severity: "info",
    title: "New deliverable submitted",
    body: `Version ${record.version} was submitted for "${task.title}". Review it in the task workspace or Evidence page.`,
    link: `/tasks?taskId=${encodeURIComponent(task.id)}`,
  });

  return record;
}
