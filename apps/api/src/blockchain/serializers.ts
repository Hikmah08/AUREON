import { z } from "zod";
import {
  ASSET_TOKEN_CONTRACT_PATTERN,
  DEFAULT_ASSET_CODE,
  DEFAULT_USDC_CONTRACT_ID,
  DEFAULT_XLM_CONTRACT_ID,
  assetCodeForToken,
  isAssetCode,
  type AssetCode,
} from "../utils/assets.js";
import { formatStroopsToUsdc } from "../utils/money.js";
import { ContractCallError, extractContractErrorCode, CONTRACT_ERROR_MAP } from "../utils/errors.js";
import type {
  ChildOrder,
  ChildStatus,
  DisputeResolution,
  ParentOrder,
  ParentStatus,
} from "./types.js";

const parentStatusValues = ["Active", "Closed"] as const;
const childStatusValues = [
  "Created",
  "Submitted",
  "Accepted",
  "Rejected",
  "Disputed",
  "Settled",
  "Cancelled",
] as const;

const rawParentSchema = z.object({
  owner: z.string().regex(/^[GC][A-Z2-7]{55}$/),
  approver: z.string().regex(/^[GC][A-Z2-7]{55}$/),
  total_budget: z.string().regex(/^-?\d+$/),
  funded_amount: z.string().regex(/^-?\d+$/),
  allocated_budget: z.string().regex(/^-?\d+$/),
  settled_amount: z.string().regex(/^-?\d+$/),
  refunded_amount: z.string().regex(/^-?\d+$/),
  open_child_count: z.number().int().nonnegative(),
  status: z.enum(parentStatusValues),
  token_address: z.string().regex(/^[GC][A-Z2-7]{55}$/).nullable(),
});

const rawChildSchema = z.object({
  parent_id: z.number().int().positive(),
  provider: z.string().regex(/^[GC][A-Z2-7]{55}$/),
  budget: z.string().regex(/^-?\d+$/),
  status: z.enum(childStatusValues),
  evidence_hash: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
  submission_count: z.number().int().nonnegative(),
  rejection_reason: z.string().nullable(),
  settled_amount: z.string().regex(/^-?\d+$/),
  dispute_reason: z.string().nullable(),
  dispute_resolution: z.boolean().nullable(),
});

/**
 * Unwraps Soroban `RustResult` values (`Ok`/`Err`) returned by `@stellar/stellar-sdk` v17
 * `contract.Client` / `rpc.Server.queryContract`.
 */
export function unwrapRustResult<T = unknown>(value: unknown): T {
  if (value && typeof value === "object") {
    const candidate = value as {
      isOk?: () => boolean;
      isErr?: () => boolean;
      unwrap?: () => T;
      unwrapErr?: () => unknown;
      value?: unknown;
      error?: unknown;
    };

    if (typeof candidate.isOk === "function" && typeof candidate.isErr === "function") {
      if (candidate.isOk() && typeof candidate.unwrap === "function") {
        return candidate.unwrap();
      }
      if (candidate.isErr()) {
        const errVal =
          typeof candidate.unwrapErr === "function"
            ? candidate.unwrapErr()
            : candidate.error;
        const code =
          typeof errVal === "number"
            ? errVal
            : typeof errVal === "bigint"
              ? Number(errVal)
              : extractContractErrorCode(errVal);
        if (code !== null && CONTRACT_ERROR_MAP[code]) {
          const mapped = CONTRACT_ERROR_MAP[code];
          throw new ContractCallError(mapped.message, {
            code: `CONTRACT_${mapped.name.toUpperCase()}`,
            statusCode: mapped.statusCode,
            contractErrorCode: code,
          });
        }
        throw new ContractCallError(
          `Contract returned error result: ${String(errVal)}`,
          { code: "CONTRACT_RESULT_ERROR", statusCode: 400 },
        );
      }
    }
  }

  return value as T;
}

/**
 * Converts Soroban spec enum objects (e.g. `{ tag: "Closed" }`) or raw strings into strings.
 */
export function normalizeEnumTag(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (value && typeof value === "object" && "tag" in value) {
    const tag = (value as { tag?: unknown }).tag;
    if (typeof tag === "string") {
      return tag;
    }
  }
  if (Array.isArray(value) && typeof value[0] === "string") {
    return value[0];
  }
  throw new ContractCallError("Unable to decode contract enum value.", {
    code: "CONTRACT_DECODE_ERROR",
    statusCode: 502,
    details: { receivedType: typeof value },
  });
}

/**
 * Recursively converts Soroban decoded values (`bigint`, `Uint8Array`, `Map`, enum `{ tag }`)
 * into JSON-safe plain JavaScript values.
 */
export function serializeScValue(value: unknown): unknown {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === "bigint") {
    return value.toString();
  }

  if (value instanceof Uint8Array) {
    return Buffer.from(value).toString("hex");
  }

  if (Buffer.isBuffer(value)) {
    return value.toString("hex");
  }

  if (Array.isArray(value)) {
    return value.map(serializeScValue);
  }

  if (value instanceof Map) {
    const entries: Record<string, unknown> = {};
    for (const [k, v] of value.entries()) {
      entries[String(k)] = serializeScValue(v);
    }
    return entries;
  }

  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    // Detect Soroban spec unit enum { tag: "Variant" }
    const keys = Object.keys(obj);
    if (
      keys.length >= 1 &&
      keys.length <= 2 &&
      "tag" in obj &&
      typeof obj.tag === "string" &&
      (keys.length === 1 || obj.values === undefined)
    ) {
      return obj.tag;
    }

    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(obj)) {
      result[key] = serializeScValue(item);
    }
    return result;
  }

  return value;
}

export interface AssetMetadata {
  assetCode: AssetCode;
  assetTokenAddress: string;
}

function resolveParentAssetMetadata(
  tokenAddress: string | null | undefined,
  metadata?: AssetMetadata | null,
): AssetMetadata {
  const derived =
    tokenAddress
      ? assetCodeForToken(
          tokenAddress,
          DEFAULT_USDC_CONTRACT_ID,
          DEFAULT_XLM_CONTRACT_ID,
        )
      : null;
  const assetCode =
    metadata && isAssetCode(metadata.assetCode)
      ? metadata.assetCode
      : derived ?? DEFAULT_ASSET_CODE;
  const assetTokenAddress =
    metadata?.assetTokenAddress &&
    ASSET_TOKEN_CONTRACT_PATTERN.test(metadata.assetTokenAddress)
      ? metadata.assetTokenAddress
      : tokenAddress ?? DEFAULT_USDC_CONTRACT_ID;
  return { assetCode, assetTokenAddress };
}

export function normalizeParentOrder(
  parentId: number,
  rawResult: unknown,
  explorerBaseUrl: string,
  contractId: string,
  initialAssetMetadata?: AssetMetadata | null,
): ParentOrder {
  const unwrapped = unwrapRustResult(rawResult);
  const serialized = serializeScValue(unwrapped);

  const normalizedCandidate = {
    ...(typeof serialized === "object" && serialized !== null
      ? (serialized as Record<string, unknown>)
      : {}),
    status: normalizeEnumTag(
      typeof serialized === "object" && serialized !== null
        ? (serialized as Record<string, unknown>).status
        : undefined,
    ),
    open_child_count: Number(
      typeof serialized === "object" && serialized !== null
        ? (serialized as Record<string, unknown>).open_child_count
        : NaN,
    ),
  };

  const parsed = rawParentSchema.safeParse(normalizedCandidate);
  if (!parsed.success) {
    throw new ContractCallError("Unexpected ParentOrder shape returned by contract.", {
      code: "CONTRACT_SCHEMA_MISMATCH",
      statusCode: 502,
      details: parsed.error.issues,
    });
  }

  const data = parsed.data;
  const totalBudget = BigInt(data.total_budget);
  const fundedAmount = BigInt(data.funded_amount);
  const allocatedBudget = BigInt(data.allocated_budget);
  const settledAmount = BigInt(data.settled_amount);
  const refundedAmount = BigInt(data.refunded_amount);

  const unallocated = totalBudget - allocatedBudget;
  const remainingEscrow = fundedAmount - settledAmount - refundedAmount;
  const assetMetadata = resolveParentAssetMetadata(
    data.token_address,
    initialAssetMetadata,
  );

  return {
    id: parentId,
    owner: data.owner,
    approver: data.approver,
    total_budget: data.total_budget,
    funded_amount: data.funded_amount,
    allocated_budget: data.allocated_budget,
    settled_amount: data.settled_amount,
    refunded_amount: data.refunded_amount,
    unallocated_budget: (unallocated > 0n ? unallocated : 0n).toString(),
    remaining_escrow: (remainingEscrow > 0n ? remainingEscrow : 0n).toString(),
    open_child_count: data.open_child_count,
    status: data.status as ParentStatus,
    token_address: data.token_address,
    asset_code: assetMetadata.assetCode,
    asset_token_address: assetMetadata.assetTokenAddress,
    total_budget_usdc: formatStroopsToUsdc(totalBudget),
    funded_amount_usdc: formatStroopsToUsdc(fundedAmount),
    allocated_budget_usdc: formatStroopsToUsdc(allocatedBudget),
    settled_amount_usdc: formatStroopsToUsdc(settledAmount),
    refunded_amount_usdc: formatStroopsToUsdc(refundedAmount),
    remaining_escrow_usdc: formatStroopsToUsdc(remainingEscrow > 0n ? remainingEscrow : 0n),
    unallocated_budget_usdc: formatStroopsToUsdc(unallocated > 0n ? unallocated : 0n),
    explorer_url: `${explorerBaseUrl}/contract/${contractId}`,
    source: "stellar-soroban",
  };
}

export function normalizeChildOrder(
  childId: number,
  rawResult: unknown,
  explorerBaseUrl: string,
  contractId: string,
  initialAssetMetadata?: AssetMetadata | null,
): ChildOrder {
  const unwrapped = unwrapRustResult(rawResult);
  const serialized = serializeScValue(unwrapped);

  const obj =
    typeof serialized === "object" && serialized !== null
      ? (serialized as Record<string, unknown>)
      : {};

  const normalizedCandidate = {
    ...obj,
    parent_id: Number(obj.parent_id),
    submission_count: Number(obj.submission_count),
    status: normalizeEnumTag(obj.status),
  };

  const parsed = rawChildSchema.safeParse(normalizedCandidate);
  if (!parsed.success) {
    throw new ContractCallError("Unexpected ChildOrder shape returned by contract.", {
      code: "CONTRACT_SCHEMA_MISMATCH",
      statusCode: 502,
      details: parsed.error.issues,
    });
  }

  const data = parsed.data;
  let disputeResolutionLabel: DisputeResolution | null = null;
  if (data.dispute_resolution === true) {
    disputeResolutionLabel = "ReleasePayment";
  } else if (data.dispute_resolution === false) {
    disputeResolutionLabel = "UpholdRejection";
  }

  const assetMetadata = resolveParentAssetMetadata(null, initialAssetMetadata);

  return {
    id: childId,
    parent_id: data.parent_id,
    provider: data.provider,
    budget: data.budget,
    budget_usdc: formatStroopsToUsdc(data.budget),
    status: data.status as ChildStatus,
    evidence_hash: data.evidence_hash,
    submission_count: data.submission_count,
    rejection_reason: data.rejection_reason,
    settled_amount: data.settled_amount,
    settled_amount_usdc: formatStroopsToUsdc(data.settled_amount),
    dispute_reason: data.dispute_reason,
    dispute_resolution: data.dispute_resolution,
    dispute_resolution_label: disputeResolutionLabel,
    asset_code: assetMetadata.assetCode,
    asset_token_address: assetMetadata.assetTokenAddress,
    explorer_url: `${explorerBaseUrl}/contract/${contractId}`,
    source: "stellar-soroban",
  };
}
