import { z } from "zod";
import { ValidationError } from "./errors.js";

export const stellarPublicKeySchema = z
  .string()
  .trim()
  .regex(/^G[A-Z2-7]{55}$/, "Must be a valid Stellar public key (G...)");

export const stellarContractIdSchema = z
  .string()
  .trim()
  .regex(/^C[A-Z2-7]{55}$/, "Must be a valid Stellar contract ID (C...)");

export const stellarAddressSchema = z
  .string()
  .trim()
  .regex(/^[GC][A-Z2-7]{55}$/, "Must be a valid Stellar account (G...) or contract (C...) address");

export const positiveIntIdSchema = z.coerce
  .number()
  .int()
  .positive()
  .refine((val) => Number.isSafeInteger(val), "ID must be a safe positive integer");

export const sha256HexSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[0-9a-f]{64}$/, "Must be a 64-character lowercase hex SHA-256 hash")
  .refine(
    (hash) => !/^0+$/.test(hash),
    "Evidence hash cannot be all zeroes",
  );

export const stroopsStringSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d*$/, "Amount in stroops must be a positive integer string");

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const txHashSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[0-9a-f]{64}$/, "Must be a valid 64-character hex transaction hash");

export function parseOrThrow<T extends z.ZodTypeAny>(
  schema: T,
  value: unknown,
  label = "Request validation failed",
): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ValidationError(
      label,
      result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  }
  return result.data;
}

export function sanitizeText(value: string, maxLength = 500): string {
  // Strip ASCII control characters except newline/tab
  const cleaned = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  return cleaned.slice(0, maxLength);
}
