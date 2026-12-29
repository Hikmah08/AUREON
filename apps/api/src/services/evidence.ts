import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { getConfig } from "../config/env.js";
import { dbQuery, isDatabaseConfigured, withTransaction } from "../db/pool.js";
import { listOpenTaskRecords } from "../db/taskStore.js";
import { NotFoundError, ValidationError } from "../utils/errors.js";
import { sanitizeText } from "../utils/validation.js";
import { getEvidenceStorageAdapter } from "./evidenceStorage.js";

export const ALLOWED_EVIDENCE_MIME_TYPES = new Set([
  "application/pdf",
  "application/json",
  "text/plain",
  "text/csv",
  "text/markdown",
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/zip",
]);

export type EvidenceStage =
  | "evidence_submitted"
  | "hash_recorded"
  | "evidence_reviewed"
  | "work_accepted"
  | "work_rejected"
  | "payment_settled";

export interface EvidenceRecord {
  id: string;
  child_onchain_id: number;
  task_id: string | null;
  task_title?: string | null;
  submitted_by: string;
  version: number;
  title: string;
  description: string | null;
  evidence_links: string[];
  original_filename: string;
  storage_key: string;
  mime_type: string;
  file_size_bytes: number;
  sha256_hash: string;
  onchain_recorded: boolean;
  onchain_tx_hash: string | null;
  review_status: "submitted" | "hash_recorded" | "under_review" | "accepted" | "rejected";
  agreement_version?: number | null;
  storage_backend?: "local" | "s3";
  created_at: string;
  disclaimer: string;
}

const MAX_EVIDENCE_LINKS = 20;
const MAX_EVIDENCE_LINK_LENGTH = 2000;

function normalizeStoredLinks(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

/**
 * Validates provider-supplied evidence links. Links are stored as metadata only;
 * AUREON never fetches them during upload.
 */
export function normalizeEvidenceLinks(input: unknown): string[] {
  const candidates = Array.isArray(input)
    ? input
    : typeof input === "string"
      ? input
          .split(/[\n,]/)
          .map((value) => value.trim())
          .filter(Boolean)
      : [];

  if (candidates.length > MAX_EVIDENCE_LINKS) {
    throw new ValidationError(
      `At most ${MAX_EVIDENCE_LINKS} evidence links may be submitted.`,
    );
  }

  const normalized: string[] = [];
  for (const candidate of candidates) {
    const raw = String(candidate).trim();
    if (!raw) continue;
    if (raw.length > MAX_EVIDENCE_LINK_LENGTH) {
      throw new ValidationError(
        `Evidence links must be at most ${MAX_EVIDENCE_LINK_LENGTH} characters.`,
      );
    }
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      throw new ValidationError(`Invalid evidence link: ${raw}.`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new ValidationError(
        "Evidence links must use http:// or https:// URLs.",
      );
    }
    if (!normalized.includes(raw)) normalized.push(raw);
  }
  return normalized;
}

/** Accepts a multipart field containing newline-separated links or a JSON array. */
export function parseEvidenceLinksField(raw: unknown): string[] {
  if (Array.isArray(raw)) return normalizeEvidenceLinks(raw);
  if (typeof raw !== "string") return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!Array.isArray(parsed)) {
        throw new ValidationError("Evidence links must be a JSON array or one link per line.");
      }
      return normalizeEvidenceLinks(parsed);
    } catch (error) {
      if (error instanceof ValidationError) throw error;
      throw new ValidationError("Evidence links must be valid JSON or one link per line.");
    }
  }
  return normalizeEvidenceLinks(trimmed.split(/\r?\n/));
}

const TRUST_DISCLAIMER =
  "A blockchain hash proves that this exact byte sequence was referenced at the recorded ledger time. It does not independently prove the truth, accuracy, or quality of off-chain deliverables.";

function getStorageRoot(): string {
  return path.resolve(getConfig().EVIDENCE_STORAGE_DIR);
}

function getIndexFilePath(): string {
  return path.join(getStorageRoot(), "_metadata_index.json");
}

async function ensureStorageDir() {
  await fs.mkdir(getStorageRoot(), { recursive: true });
}

function sanitizeFilename(name: string): string {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, "_");
  return base.slice(0, 120) || "evidence.bin";
}

export function computeSha256Hex(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

async function readSidecarIndex(): Promise<EvidenceRecord[]> {
  try {
    const raw = await fs.readFile(getIndexFilePath(), "utf8");
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as EvidenceRecord[]) : [];
  } catch {
    return [];
  }
}

async function writeSidecarIndex(records: EvidenceRecord[]): Promise<void> {
  await ensureStorageDir();
  await fs.writeFile(getIndexFilePath(), JSON.stringify(records, null, 2), "utf8");
}

export function validateEvidenceFile(mimeType: string, sizeBytes: number): void {
  const maxBytes = getConfig().EVIDENCE_MAX_FILE_BYTES;
  if (!ALLOWED_EVIDENCE_MIME_TYPES.has(mimeType)) {
    throw new ValidationError(
      `Unsupported MIME type "${mimeType}". Allowed: ${Array.from(ALLOWED_EVIDENCE_MIME_TYPES).join(", ")}`,
    );
  }
  if (sizeBytes <= 0) {
    throw new ValidationError("Evidence file must not be empty.");
  }
  if (sizeBytes > maxBytes) {
    throw new ValidationError(
      `Evidence file exceeds maximum allowed size of ${maxBytes} bytes.`,
    );
  }
}

export async function saveEvidence(input: {
  childOnchainId: number;
  submittedBy: string;
  title: string;
  description?: string | null;
  originalFilename: string;
  mimeType: string;
  buffer: Buffer;
  agreementVersion?: number | null;
  taskId?: string | null;
  evidenceLinks?: string[];
}): Promise<EvidenceRecord> {
  validateEvidenceFile(input.mimeType, input.buffer.byteLength);
  const evidenceLinks = normalizeEvidenceLinks(input.evidenceLinks ?? []);

  const storage = getEvidenceStorageAdapter();
  const sha256Hash = computeSha256Hex(input.buffer);
  const id = crypto.randomUUID();
  const safeName = sanitizeFilename(input.originalFilename);
  const extRaw = path.extname(safeName).replace(".", "").toLowerCase();
  const safeExt = /^[a-z0-9]{1,10}$/.test(extRaw) ? extRaw : "bin";
  const storageKey = `${id}.${safeExt}`;

  await storage.putObject(storageKey, input.buffer, input.mimeType);

  const cleanTitle = sanitizeText(input.title, 200) || safeName;
  const cleanDescription = input.description
    ? sanitizeText(input.description, 2000)
    : null;

  if (isDatabaseConfigured()) {
    try {
      return await withTransaction(async (client) => {
        // Advisory transaction lock serializes version assignment per child order.
        // (PostgreSQL rejects FOR UPDATE on aggregate queries.)
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
          `evidence_metadata:${input.childOnchainId}`,
        ]);
        const versionRes = await client.query<{ next_version: number }>(
          `SELECT COALESCE(MAX(version), 0) + 1 AS next_version
           FROM evidence_metadata
           WHERE child_onchain_id = $1`,
          [input.childOnchainId],
        );
        const version = Number(versionRes.rows[0]?.next_version ?? 1);
        const inserted = await client.query<Omit<EvidenceRecord, "disclaimer">>(
          `INSERT INTO evidence_metadata (
            id, child_onchain_id, task_id, submitted_by, version, title, description,
            evidence_links, original_filename, storage_key, mime_type, file_size_bytes, sha256_hash
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13)
          RETURNING *`,
          [
            id,
            input.childOnchainId,
            input.taskId ?? null,
            input.submittedBy,
            version,
            cleanTitle,
            cleanDescription,
            JSON.stringify(evidenceLinks),
            safeName,
            storageKey,
            input.mimeType,
            input.buffer.byteLength,
            sha256Hash,
          ],
        );
        await client.query(
          `INSERT INTO evidence_submissions (evidence_id, child_onchain_id, submitter_address, stage, notes)
           VALUES ($1,$2,$3,'evidence_submitted',$4)`,
          [id, input.childOnchainId, input.submittedBy, `Uploaded version ${version}: ${safeName}`],
        );
        const insertedRecord = inserted.rows[0]!;
        return {
          ...insertedRecord,
          task_id: insertedRecord.task_id ?? null,
          evidence_links: normalizeStoredLinks(insertedRecord.evidence_links),
          agreement_version: input.agreementVersion ?? null,
          storage_backend: storage.backend,
          disclaimer: TRUST_DISCLAIMER,
        };
      });
    } catch (error) {
      if (storage.deleteObject) {
        await storage.deleteObject(storageKey).catch(() => undefined);
      }
      throw error;
    }
  }

  const index = await readSidecarIndex();
  const existingForChild = index.filter(
    (item) => item.child_onchain_id === input.childOnchainId,
  );
  const version =
    existingForChild.reduce((max, item) => Math.max(max, item.version), 0) + 1;

  const record: EvidenceRecord = {
    id,
    child_onchain_id: input.childOnchainId,
    task_id: input.taskId ?? null,
    submitted_by: input.submittedBy,
    version,
    title: cleanTitle,
    description: cleanDescription,
    evidence_links: evidenceLinks,
    original_filename: safeName,
    storage_key: storageKey,
    mime_type: input.mimeType,
    file_size_bytes: input.buffer.byteLength,
    sha256_hash: sha256Hash,
    onchain_recorded: false,
    onchain_tx_hash: null,
    review_status: "submitted",
    agreement_version: input.agreementVersion ?? null,
    storage_backend: storage.backend,
    created_at: new Date().toISOString(),
    disclaimer: TRUST_DISCLAIMER,
  };

  index.unshift(record);
  await writeSidecarIndex(index);
  return record;
}

function normalizeEvidenceRecord(
  row: Partial<EvidenceRecord> & Omit<EvidenceRecord, "disclaimer" | "evidence_links" | "task_id">,
  overrides?: Partial<EvidenceRecord>,
): EvidenceRecord {
  return {
    ...row,
    ...overrides,
    task_id: row.task_id ?? null,
    evidence_links: normalizeStoredLinks(row.evidence_links),
    disclaimer: TRUST_DISCLAIMER,
  };
}

export async function listEvidenceForChild(
  childOnchainId?: number,
): Promise<EvidenceRecord[]> {
  if (isDatabaseConfigured()) {
    const res = childOnchainId
      ? await dbQuery<Omit<EvidenceRecord, "disclaimer">>(
          `SELECT * FROM evidence_metadata
           WHERE child_onchain_id = $1
           ORDER BY version DESC, created_at DESC`,
          [childOnchainId],
        )
      : await dbQuery<Omit<EvidenceRecord, "disclaimer">>(
          `SELECT * FROM evidence_metadata ORDER BY created_at DESC LIMIT 100`,
        );
    return res.rows.map((row) => normalizeEvidenceRecord(row));
  }

  const index = await readSidecarIndex();
  const filtered = childOnchainId
    ? index.filter((item) => item.child_onchain_id === childOnchainId)
    : index;
  return filtered.map((item) => normalizeEvidenceRecord(item));
}

export async function getEvidenceById(id: string): Promise<EvidenceRecord> {
  if (isDatabaseConfigured()) {
    const res = await dbQuery<Omit<EvidenceRecord, "disclaimer">>(
      "SELECT * FROM evidence_metadata WHERE id = $1",
      [id],
    );
    if (res.rows[0]) {
      return normalizeEvidenceRecord(res.rows[0]);
    }
    throw new NotFoundError(`Evidence record ${id} was not found.`);
  }

  const index = await readSidecarIndex();
  const found = index.find((item) => item.id === id);
  if (!found) {
    throw new NotFoundError(`Evidence record ${id} was not found.`);
  }
  return normalizeEvidenceRecord(found);
}

/** Adds marketplace task context without exposing parent or private account data. */
export async function enrichEvidenceWithTaskContext(
  records: EvidenceRecord[],
): Promise<EvidenceRecord[]> {
  if (records.length === 0) return records;
  const tasks = await listOpenTaskRecords();
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const taskByChildId = new Map(
    tasks
      .filter((task) => task.assignedChildOnchainId !== null)
      .map((task) => [task.assignedChildOnchainId as number, task]),
  );
  return records.map((record) => {
    const task =
      (record.task_id ? taskById.get(record.task_id) : undefined) ??
      taskByChildId.get(record.child_onchain_id);
    return {
      ...record,
      task_id: record.task_id ?? task?.id ?? null,
      task_title: task?.title ?? null,
      evidence_links: normalizeStoredLinks(record.evidence_links),
    };
  });
}

export async function readEvidenceFile(id: string): Promise<{
  record: EvidenceRecord;
  buffer: Buffer;
}> {
  const record = await getEvidenceById(id);
  const storage = getEvidenceStorageAdapter();
  const buffer = await storage.getObject(record.storage_key);
  return { record, buffer };
}

export async function verifyEvidenceIntegrity(
  id: string,
  expectedOnchainHash?: string | null,
): Promise<{
  evidenceId: string;
  recordedSha256: string;
  computedSha256: string;
  fileIntegrityValid: boolean;
  matchesOnchainHash: boolean | null;
  expectedOnchainHash: string | null;
  verifiedAt: string;
  disclaimer: string;
}> {
  const { record, buffer } = await readEvidenceFile(id);
  const computedSha256 = computeSha256Hex(buffer);
  const fileIntegrityValid = computedSha256 === record.sha256_hash;
  const normalizedExpected = expectedOnchainHash?.toLowerCase() ?? null;
  const matchesOnchainHash = normalizedExpected
    ? computedSha256 === normalizedExpected
    : null;

  return {
    evidenceId: record.id,
    recordedSha256: record.sha256_hash,
    computedSha256,
    fileIntegrityValid,
    matchesOnchainHash,
    expectedOnchainHash: normalizedExpected,
    verifiedAt: new Date().toISOString(),
    disclaimer: TRUST_DISCLAIMER,
  };
}
