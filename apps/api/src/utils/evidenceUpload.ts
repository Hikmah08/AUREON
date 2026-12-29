import type { FastifyRequest } from "fastify";

export interface ParsedEvidenceFile {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}

export interface ParsedEvidenceUpload {
  fields: Record<string, unknown>;
  file: ParsedEvidenceFile | null;
}

const ALLOWED_FIELD_KEYS = new Set([
  "childId",
  "taskId",
  "submittedBy",
  "title",
  "description",
  "evidenceLinks",
  "agreementVersion",
]);

export async function parseEvidenceUpload(
  request: FastifyRequest,
): Promise<ParsedEvidenceUpload> {
  if (request.isMultipart()) {
    const fields: Record<string, unknown> = {};
    let file: ParsedEvidenceFile | null = null;

    for await (const part of request.parts()) {
      if (part.type === "file") {
        const buffer = await part.toBuffer();
        if (!file) {
          file = {
            filename: part.filename,
            mimeType: part.mimetype,
            buffer,
          };
        }
        continue;
      }
      if (ALLOWED_FIELD_KEYS.has(part.fieldname)) {
        fields[part.fieldname] = part.value;
      }
    }

    return { fields, file };
  }

  const body =
    request.body && typeof request.body === "object"
      ? (request.body as Record<string, unknown>)
      : {};
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (ALLOWED_FIELD_KEYS.has(key)) {
      fields[key] = value;
    }
  }
  return { fields, file: null };
}

export function optionalStringField(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}
