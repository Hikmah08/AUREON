import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { getConfig } from "../config/env.js";
import { NotFoundError, ValidationError } from "../utils/errors.js";

export interface EvidenceStorageAdapter {
  readonly backend: "local" | "s3";
  putObject(storageKey: string, data: Buffer, mimeType: string): Promise<void>;
  getObject(storageKey: string): Promise<Buffer>;
  deleteObject?(storageKey: string): Promise<void>;
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function hmac(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}

function getSigningKey(secret: string, dateStamp: string, region: string, service: string) {
  const kDate = hmac(`AWS4${secret}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  return hmac(kService, "aws4_request");
}

function validateStorageKey(storageKey: string) {
  if (!/^[a-f0-9-]{36}\.[a-zA-Z0-9]{1,10}$/.test(storageKey)) {
    throw new ValidationError("Invalid evidence storage key.");
  }
}

export function createLocalStorageAdapter(): EvidenceStorageAdapter {
  const resolveSafe = (storageKey: string): string => {
    validateStorageKey(storageKey);
    const root = path.resolve(getConfig().EVIDENCE_STORAGE_DIR);
    const full = path.resolve(root, storageKey);
    if (!full.startsWith(root + path.sep)) {
      throw new ValidationError("Path traversal attempt rejected.");
    }
    return full;
  };

  return {
    backend: "local",
    async putObject(storageKey, data) {
      const fullPath = resolveSafe(storageKey);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, data);
    },
    async getObject(storageKey) {
      const fullPath = resolveSafe(storageKey);
      try {
        return await fs.readFile(fullPath);
      } catch {
        throw new NotFoundError("Evidence file payload is missing from storage.");
      }
    },
    async deleteObject(storageKey) {
      const fullPath = resolveSafe(storageKey);
      await fs.rm(fullPath, { force: true });
    },
  };
}

/**
 * Pure-Node AWS SigV4 S3 / Cloudflare R2 compatible adapter (zero extra SDK dependencies).
 */
export function buildSigV4Headers(params: {
  method: "GET" | "PUT" | "DELETE";
  url: URL;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  payloadHash: string;
  contentType?: string;
  now?: Date;
}): Record<string, string> {
  const now = params.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const host = params.url.host;

  const headers: Record<string, string> = {
    host,
    "x-amz-content-sha256": params.payloadHash,
    "x-amz-date": amzDate,
  };
  if (params.contentType) {
    headers["content-type"] = params.contentType;
  }

  const sortedHeaderKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((k) => `${k}:${headers[k]}\n`)
    .join("");
  const signedHeaders = sortedHeaderKeys.join(";");

  const canonicalRequest = [
    params.method,
    params.url.pathname,
    "",
    canonicalHeaders,
    signedHeaders,
    params.payloadHash,
  ].join("\n");

  const scope = `${dateStamp}/${params.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const signingKey = getSigningKey(params.secretAccessKey, dateStamp, params.region, "s3");
  const signature = crypto
    .createHmac("sha256", signingKey)
    .update(stringToSign, "utf8")
    .digest("hex");

  return {
    ...headers,
    Authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

/**
 * Builds the object URL for an S3-compatible endpoint while preserving any
 * endpoint path prefix (for example Supabase Storage's `/storage/v1/s3`).
 */
export function buildS3ObjectUrl(
  endpoint: URL,
  bucket: string,
  storageKey: string,
  forcePathStyle: boolean,
): URL {
  validateStorageKey(storageKey);
  const prefix = endpoint.pathname.replace(/\/+$/, "");
  if (forcePathStyle) {
    return new URL(`${prefix}/${bucket}/${storageKey}`, endpoint.origin);
  }
  const virtualHost = new URL(`${prefix}/${storageKey}`, endpoint.origin);
  virtualHost.hostname = `${bucket}.${endpoint.hostname}`;
  return virtualHost;
}

export function createS3StorageAdapter(): EvidenceStorageAdapter {
  const config = getConfig();
  const endpoint = new URL(config.S3_ENDPOINT!);
  const bucket = config.S3_BUCKET!;
  const region = config.S3_REGION;
  const accessKeyId = config.S3_ACCESS_KEY_ID!;
  const secretAccessKey = config.S3_SECRET_ACCESS_KEY!;

  const buildUrl = (storageKey: string): URL =>
    buildS3ObjectUrl(endpoint, bucket, storageKey, config.S3_FORCE_PATH_STYLE);

  return {
    backend: "s3",
    async putObject(storageKey, data, mimeType) {
      const url = buildUrl(storageKey);
      const headers = buildSigV4Headers({
        method: "PUT",
        url,
        region,
        accessKeyId,
        secretAccessKey,
        payloadHash: sha256Hex(data),
        contentType: mimeType,
      });
      const res = await fetch(url, {
        method: "PUT",
        headers,
        body: new Uint8Array(data),
      });
      if (!res.ok) {
        throw new Error(`S3/R2 upload failed with HTTP ${res.status}.`);
      }
    },
    async getObject(storageKey) {
      const url = buildUrl(storageKey);
      const headers = buildSigV4Headers({
        method: "GET",
        url,
        region,
        accessKeyId,
        secretAccessKey,
        payloadHash: sha256Hex(""),
      });
      const res = await fetch(url, { method: "GET", headers });
      if (res.status === 404) {
        throw new NotFoundError("Evidence file payload was not found in S3/R2 storage.");
      }
      if (!res.ok) {
        throw new Error(`S3/R2 download failed with HTTP ${res.status}.`);
      }
      return Buffer.from(await res.arrayBuffer());
    },
    async deleteObject(storageKey) {
      const url = buildUrl(storageKey);
      const headers = buildSigV4Headers({
        method: "DELETE",
        url,
        region,
        accessKeyId,
        secretAccessKey,
        payloadHash: sha256Hex(""),
      });
      const res = await fetch(url, { method: "DELETE", headers });
      if (!res.ok && res.status !== 404) {
        throw new Error(`S3/R2 delete failed with HTTP ${res.status}.`);
      }
    },
  };
}

export function getEvidenceStorageAdapter(): EvidenceStorageAdapter {
  return getConfig().EVIDENCE_STORAGE_BACKEND === "s3"
    ? createS3StorageAdapter()
    : createLocalStorageAdapter();
}
