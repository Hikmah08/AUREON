import { X509Certificate } from "node:crypto";
import { z } from "zod";
import {
  DEFAULT_USDC_CONTRACT_ID,
  DEFAULT_XLM_CONTRACT_ID,
} from "../utils/assets.js";

const DEFAULT_CONTRACT_ID =
  "CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),

  STELLAR_NETWORK: z
    .enum(["testnet", "mainnet", "futurenet", "standalone"])
    .default("testnet"),
  STELLAR_NETWORK_PASSPHRASE: z
    .string()
    .min(1)
    .default("Test SDF Network ; September 2015"),
  STELLAR_RPC_URL: z
    .string()
    .url()
    .default("https://soroban-testnet.stellar.org"),
  STELLAR_HORIZON_URL: z
    .string()
    .url()
    .default("https://horizon-testnet.stellar.org"),
  STELLAR_CONTRACT_ID: z
    .string()
    .regex(/^C[A-Z2-7]{55}$/, "Invalid Stellar contract ID")
    .default(DEFAULT_CONTRACT_ID),
  STELLAR_USDC_CONTRACT_ID: z
    .string()
    .regex(/^C[A-Z2-7]{55}$/, "Invalid Stellar USDC contract ID")
    .default(DEFAULT_USDC_CONTRACT_ID),
  STELLAR_XLM_CONTRACT_ID: z
    .string()
    .regex(/^C[A-Z2-7]{55}$/, "Invalid Stellar XLM SAC contract ID")
    .default(DEFAULT_XLM_CONTRACT_ID),
  STELLAR_RPC_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(60000)
    .default(15000),
  STELLAR_EXPLORER_URL: z
    .string()
    .url()
    .default("https://stellar.expert/explorer/testnet"),

  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000,http://127.0.0.1:3000"),

  RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10000).default(120),
  RATE_LIMIT_WINDOW_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(3600000)
    .default(60000),

  AUTH_TOKEN_SECRET: z.string().optional(),
  AUTH_TOKEN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(60)
    .max(604800)
    .default(86400),

  DATABASE_URL: z.string().optional(),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  DATABASE_SSL: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  // Optional PEM-encoded CA certificate for cloud PostgreSQL providers
  // (e.g. Supabase). Literal "\n" escape sequences are converted to newlines.
  DATABASE_CA_CERT: z.string().optional(),
  DATABASE_SSL_REJECT_UNAUTHORIZED: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  REDIS_URL: z.string().url().optional(),

  // Shared secret for the serverless scheduler endpoint GET /api/cron/deadlines
  // (sent by Vercel Cron or an external scheduler as "Authorization: Bearer <secret>").
  CRON_SECRET: z.string().min(16).optional(),

  // Evidence Storage (local filesystem or S3 / Cloudflare R2 compatible)
  EVIDENCE_STORAGE_BACKEND: z.enum(["local", "s3"]).default("local"),
  EVIDENCE_STORAGE_DIR: z.string().min(1).default("./storage/evidence"),
  EVIDENCE_MAX_FILE_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .max(52428800)
    .default(10485760),
  EVIDENCE_REQUIRE_AUTH: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),

  // S3 / R2 object storage settings (required when EVIDENCE_STORAGE_BACKEND=s3)
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().min(1).default("auto"),
  S3_BUCKET: z.string().min(1).optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),

  // AI Verification Engine (server-side ONLY; never exposed to frontend)
  AI_VERIFICATION_PROVIDER: z
    .enum(["none", "openai", "anthropic", "gemini", "custom"])
    .default("none"),
  AI_VERIFICATION_MODEL: z.string().min(1).optional(),
  AI_VERIFICATION_API_KEY: z.string().optional(),
  AI_VERIFICATION_BASE_URL: z.string().url().optional(),
  AI_VERIFICATION_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(2000)
    .max(120000)
    .default(30000),
  AI_VERIFICATION_MAX_RETRIES: z.coerce.number().int().min(0).max(3).default(2),

  // Dispute resolver allowlist (comma-separated Stellar G... addresses)
  DISPUTE_RESOLVER_ADDRESSES: z.string().default(""),
  REQUIRE_INDEPENDENT_RESOLVER: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  TRANSACTION_RECONCILER_ADDRESSES: z.string().default(""),

  // Deadline engine
  DEFAULT_REVIEW_PERIOD_HOURS: z.coerce
    .number()
    .int()
    .min(1)
    .max(720)
    .default(120), // 5 days
  DEFAULT_REVISION_WINDOW_HOURS: z.coerce
    .number()
    .int()
    .min(1)
    .max(720)
    .default(72),
  DEFAULT_DISPUTE_WINDOW_HOURS: z.coerce
    .number()
    .int()
    .min(1)
    .max(720)
    .default(168), // 7 days
  DEADLINE_SWEEP_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(0)
    .max(3600000)
    .default(0), // 0 disables background interval (useful for tests/serverless)

  PUBLIC_API_URL: z.string().url().default("http://localhost:4000"),
});

export type AppConfig = z.infer<typeof envSchema> & {
  corsOrigins: string[];
  allowHttpRpc: boolean;
  disputeResolvers: string[];
  transactionReconcilerAddresses: string[];
  databaseCaCert: string | null;
};

let cachedConfig: AppConfig | null = null;

function normalizeDatabaseCaCert(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  let value = raw.trim();
  if (!value) return null;

  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim();
  }

  // Accept real multiline PEM values as well as single-line Vercel env
  // values that use literal "\n" escapes, CRLF line endings, or a UTF-8 BOM.
  value = value.replace(/\\r\\n|\\n|\\r/g, "\n").replace(/\r\n?/g, "\n").trim();
  if (!value) return null;

  const blocks = value.match(
    /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g,
  );
  if (!blocks || blocks.length === 0) {
    throw new Error(
      "DATABASE_CA_CERT must contain a PEM encoded X.509 certificate (BEGIN CERTIFICATE ... END CERTIFICATE).",
    );
  }

  const normalizedBlocks = blocks.map((block) => {
    const normalized = block.replace(/\r\n?/g, "\n").trim();
    try {
      new X509Certificate(normalized);
    } catch {
      throw new Error("DATABASE_CA_CERT contains an invalid X.509 certificate.");
    }
    return normalized;
  });

  return `${normalizedBlocks.join("\n")}\n`;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }

  const data = parsed.data;
  const databaseCaCert = normalizeDatabaseCaCert(data.DATABASE_CA_CERT);
  if (databaseCaCert) {
    if (!data.DATABASE_SSL) {
      throw new Error("DATABASE_CA_CERT requires DATABASE_SSL=true.");
    }
    if (!data.DATABASE_SSL_REJECT_UNAUTHORIZED) {
      throw new Error(
        "DATABASE_CA_CERT requires DATABASE_SSL_REJECT_UNAUTHORIZED=true.",
      );
    }
  }

  if (data.NODE_ENV === "production") {
    if (!data.AUTH_TOKEN_SECRET || data.AUTH_TOKEN_SECRET.length < 32) {
      throw new Error(
        "AUTH_TOKEN_SECRET must be set to at least 32 characters in production.",
      );
    }
    if (!data.CORS_ORIGINS.trim()) {
      throw new Error("CORS_ORIGINS must list explicit allowed origins in production.");
    }
    if (!data.DATABASE_URL) {
      throw new Error("DATABASE_URL is required in production.");
    }
    if (!data.EVIDENCE_REQUIRE_AUTH) {
      throw new Error("EVIDENCE_REQUIRE_AUTH=true is required in production.");
    }
    if (!data.STELLAR_RPC_URL.startsWith("https://")) {
      throw new Error("STELLAR_RPC_URL must use https:// in production.");
    }
    if (data.CORS_ORIGINS.includes("*")) {
      throw new Error("Wildcard CORS_ORIGINS (*) is forbidden in production.");
    }
    if (data.S3_ENDPOINT && !data.S3_ENDPOINT.startsWith("https://")) {
      throw new Error("S3_ENDPOINT must use https:// in production.");
    }
    if (data.AI_VERIFICATION_BASE_URL && !data.AI_VERIFICATION_BASE_URL.startsWith("https://")) {
      throw new Error("AI_VERIFICATION_BASE_URL must use https:// in production.");
    }
    if (env.VERCEL && data.EVIDENCE_STORAGE_BACKEND !== "s3") {
      throw new Error(
        "EVIDENCE_STORAGE_BACKEND=s3 is required on Vercel because the serverless filesystem is ephemeral.",
      );
    }
  }

  if (data.EVIDENCE_STORAGE_BACKEND === "s3") {
    if (
      !data.S3_ENDPOINT ||
      !data.S3_BUCKET ||
      !data.S3_ACCESS_KEY_ID ||
      !data.S3_SECRET_ACCESS_KEY
    ) {
      throw new Error(
        "S3 evidence backend requires S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.",
      );
    }
  }

  if (
    data.AI_VERIFICATION_PROVIDER !== "none" &&
    data.AI_VERIFICATION_PROVIDER !== "custom" &&
    !data.AI_VERIFICATION_API_KEY
  ) {
    throw new Error(
      `AI_VERIFICATION_API_KEY is required when AI_VERIFICATION_PROVIDER=${data.AI_VERIFICATION_PROVIDER}.`,
    );
  }

  if (data.AI_VERIFICATION_PROVIDER === "custom" && !data.AI_VERIFICATION_BASE_URL) {
    throw new Error(
      "AI_VERIFICATION_BASE_URL is required when AI_VERIFICATION_PROVIDER=custom.",
    );
  }

  const corsOrigins = data.CORS_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  const disputeResolvers = data.DISPUTE_RESOLVER_ADDRESSES.split(",")
    .map((addr) => addr.trim())
    .filter((addr) => /^G[A-Z2-7]{55}$/.test(addr));
  const transactionReconcilerAddresses = data.TRANSACTION_RECONCILER_ADDRESSES
    .split(",")
    .map((addr) => addr.trim())
    .filter(Boolean);
  if (transactionReconcilerAddresses.some((addr) => !/^G[A-Z2-7]{55}$/.test(addr))) {
    throw new Error(
      "TRANSACTION_RECONCILER_ADDRESSES must contain only valid Stellar G... addresses.",
    );
  }

  return {
    ...data,
    corsOrigins,
    disputeResolvers,
    transactionReconcilerAddresses,
    databaseCaCert,
    allowHttpRpc: data.STELLAR_RPC_URL.startsWith("http://"),
  };
}

export function getConfig(): AppConfig {
  if (!cachedConfig) {
    cachedConfig = loadConfig();
  }
  return cachedConfig;
}

export function resetConfigCache(): void {
  cachedConfig = null;
}
