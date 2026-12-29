import crypto from "node:crypto";
import Fastify from "fastify";
import { Redis } from "ioredis";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import multipart from "@fastify/multipart";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { getConfig } from "./config/env.js";
import { getContractExplorerUrl, getStellarHealth } from "./blockchain/aureon.js";
import { checkDatabaseHealth } from "./db/pool.js";
import { authenticateOptional } from "./middleware/auth.js";
import { orderRoutes } from "./routes/orders.js";
import { disputeRoutes } from "./routes/disputes.js";
import { agentRoutes } from "./routes/agents.js";
import { evidenceRoutes } from "./routes/evidence.js";
import { transactionRoutes } from "./routes/transactions.js";
import { authRoutes } from "./routes/auth.js";
import { interopRoutes, wellKnownRoutes } from "./routes/interop.js";
import { agreementRoutes } from "./routes/agreements.js";
import { verificationRoutes } from "./routes/verification.js";
import { deadlineRoutes } from "./routes/deadlines.js";
import { reputationRoutes } from "./routes/reputation.js";
import { taskRoutes } from "./routes/tasks.js";
import { notificationRoutes } from "./routes/notifications.js";
import { processDueDeadlines } from "./services/deadlines.js";
import { PostgresRateLimitStore } from "./services/rateLimitStore.js";
import { AppError, isDatabaseConnectionError } from "./utils/errors.js";
import { sendError, sendSuccess } from "./utils/response.js";

let activeRedis: Redis | null = null;

export function getActiveRedisClient(): Redis | null {
  return activeRedis;
}

/** Constant-time comparison for shared secrets such as CRON_SECRET. */
function secretsMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function connectRateLimitRedis(
  redisUrl: string,
  nodeEnv: "development" | "test" | "production",
): Promise<Redis | null> {
  const candidate = new Redis(redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 3,
    connectTimeout: 5000,
    retryStrategy: (times) => (times >= 3 ? null : 250),
  });
  candidate.on("error", () => {
    // Connection errors are handled by the connect() attempt below.
  });
  try {
    await candidate.connect();
    await candidate.ping();
    return candidate;
  } catch (error) {
    candidate.disconnect();
    if (nodeEnv === "production") {
      throw new Error(
        `REDIS_URL is configured but Redis is unavailable: ${
          error instanceof Error ? error.message : "connection failed"
        }`,
      );
    }
    // Local/test only: Redis is optional for single-instance development;
    // @fastify/rate-limit falls back to its per-process store.
    return null;
  }
}

export async function buildApp(options?: { logger?: boolean }) {
  const config = getConfig();
  const redis = config.REDIS_URL
    ? await connectRateLimitRedis(config.REDIS_URL, config.NODE_ENV)
    : null;
  activeRedis = redis;
  // Production without Upstash Redis uses a shared PostgreSQL-backed store so
  // serverless instances still enforce one rate limit and fail closed on DB errors.
  const usePostgresRateLimit = redis === null && config.NODE_ENV === "production";
  const rateLimitStoreKind = redis
    ? "redis"
    : usePostgresRateLimit
      ? "postgres"
      : "memory";

  const app = Fastify({
    logger:
      options?.logger === false
        ? false
        : {
            level: config.LOG_LEVEL,
            redact: [
              "req.headers.authorization",
              "req.headers['x-api-key']",
              "req.headers['x-goog-api-key']",
              "req.body.signature",
              "req.body.signedXdr",
              "req.body.assetIntent.signature",
              "req.body.assetIntent.signedChallengeXdr",
              "req.body.apiKey",
            ],
          },
    bodyLimit: 1024 * 1024, // 1 MB JSON body limit
    trustProxy: true,
  });

  if (redis) {
    app.addHook("onClose", async () => {
      if (redis.status === "ready") {
        await redis.quit();
      } else {
        redis.disconnect();
      }
    });
  }

  // Security headers
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:"],
      },
    },
  });

  // Strict CORS allowlist
  await app.register(cors, {
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (config.corsOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Origin not allowed by CORS"), false);
    },
    credentials: true,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id"],
    exposedHeaders: ["Content-Disposition", "X-Content-SHA256"],
  });

  // Rate limiting
  await app.register(rateLimit, {
    max: config.RATE_LIMIT_MAX,
    timeWindow: config.RATE_LIMIT_WINDOW_MS,
    ...(redis ? { redis, nameSpace: "aureon-api:" } : {}),
    ...(usePostgresRateLimit ? { store: PostgresRateLimitStore } : {}),
  });
  if (options?.logger !== false) {
    app.log.info({ rateLimitStore: rateLimitStoreKind }, "API rate limiter configured");
  }

  // Multipart evidence uploads with strict size & file count limits
  await app.register(multipart, {
    limits: {
      fileSize: config.EVIDENCE_MAX_FILE_BYTES,
      files: 1,
      fields: 10,
    },
  });

  // OpenAPI 3.1 Documentation
  await app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: {
        title: "AUREON API",
        description:
          "Agent Transaction Assurance Infrastructure REST API on Stellar Soroban. State-changing financial operations return unsigned simulated XDR transactions for wallet signing.",
        version: "1.0.0",
      },
      servers: [{ url: config.PUBLIC_API_URL }],
      components: {
        securitySchemes: {
          bearerAuth: {
            type: "http",
            scheme: "bearer",
            description: "Session token issued via /api/auth/verify after Stellar wallet signature.",
          },
        },
      },
    },
  });

  await app.register(swaggerUi, {
    routePrefix: "/docs",
  });

  // Populate optional auth user on all requests
  app.addHook("onRequest", authenticateOptional);

  // Unified structured error handler (never leaks secrets or stack traces in prod)
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      request.log.warn(
        { code: error.code, statusCode: error.statusCode, path: request.url },
        error.message,
      );
      return sendError(reply, error.statusCode, error.code, error.message, error.details);
    }

    const fastifyErr = error as { statusCode?: number; code?: string; message?: string };
    if (isDatabaseConnectionError(error)) {
      request.log.error({ err: error }, "PostgreSQL connection error");
      return sendError(
        reply,
        503,
        "DATABASE_UNAVAILABLE",
        "PostgreSQL is configured but unavailable.",
      );
    }
    if (fastifyErr.code === "23505") {
      return sendError(
        reply,
        409,
        "CONFLICT",
        "A record with these unique values already exists.",
      );
    }
    if (fastifyErr.statusCode && fastifyErr.statusCode >= 400 && fastifyErr.statusCode < 500) {
      const errorCode =
        fastifyErr.statusCode === 429
          ? "RATE_LIMITED"
          : fastifyErr.code ?? "BAD_REQUEST";
      return sendError(
        reply,
        fastifyErr.statusCode,
        errorCode,
        fastifyErr.message ?? "Request rejected.",
      );
    }

    request.log.error(error, "Unhandled API error");
    return sendError(
      reply,
      500,
      "INTERNAL_SERVER_ERROR",
      config.NODE_ENV === "production"
        ? "An unexpected server error occurred."
        : fastifyErr.message ?? "Internal server error.",
    );
  });

  app.setNotFoundHandler((request, reply) => {
    return sendError(
      reply,
      404,
      "ROUTE_NOT_FOUND",
      `Route ${request.method} ${request.url} not found.`,
    );
  });

  // Health & Contract Metadata
  app.get("/health", async (_request, reply) => {
    const db = await checkDatabaseHealth();
    const healthy = !db.configured || db.connected;
    const database = {
      configured: db.configured,
      connected: db.connected,
      ...(db.latencyMs !== undefined ? { latencyMs: db.latencyMs } : {}),
    };
    return reply.code(healthy ? 200 : 503).send({
      status: healthy ? "ok" : "degraded",
      service: "aureon-api",
      version: "2.0.0",
      network: config.STELLAR_NETWORK,
      database,
      persistenceMode: db.connected ? "postgres" : db.configured ? "unavailable" : "local-store",
      evidenceStorageBackend: config.EVIDENCE_STORAGE_BACKEND,
      aiVerificationProvider: config.AI_VERIFICATION_PROVIDER,
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/api/health", async (_request, reply) => {
    const db = await checkDatabaseHealth();
    const healthy = !db.configured || db.connected;
    const database = {
      configured: db.configured,
      connected: db.connected,
      ...(db.latencyMs !== undefined ? { latencyMs: db.latencyMs } : {}),
    };
    if (!healthy) {
      return sendError(
        reply,
        503,
        "DATABASE_UNAVAILABLE",
        "PostgreSQL is configured but unavailable.",
        { database },
      );
    }
    return sendSuccess(reply, {
      status: healthy ? "ok" : "degraded",
      service: "aureon-api",
      network: config.STELLAR_NETWORK,
      contractId: config.STELLAR_CONTRACT_ID,
      database,
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/api/stellar/health", async (_request, reply) => {
    const health = await getStellarHealth();
    return sendSuccess(reply, health);
  });

  app.get("/api/contract", async (_request, reply) => {
    return sendSuccess(reply, {
      name: "AUREON Engine",
      contractId: config.STELLAR_CONTRACT_ID,
      usdcContractId: config.STELLAR_USDC_CONTRACT_ID,
      xlmContractId: config.STELLAR_XLM_CONTRACT_ID,
      assets: {
        USDC: config.STELLAR_USDC_CONTRACT_ID,
        XLM: config.STELLAR_XLM_CONTRACT_ID,
      },
      network: config.STELLAR_NETWORK,
      networkPassphrase: config.STELLAR_NETWORK_PASSPHRASE,
      rpcUrl: config.STELLAR_RPC_URL,
      horizonUrl: config.STELLAR_HORIZON_URL,
      explorerUrl: getContractExplorerUrl(),
      methods: [
        "create_parent",
        "create_child",
        "fund_parent",
        "submit_work",
        "accept_work",
        "reject_work",
        "raise_dispute",
        "resolve_dispute",
        "settle_child",
        "cancel_child",
        "refund_parent",
        "close_parent",
        "get_parent",
        "get_child",
      ],
    });
  });

  // Scheduler endpoint for serverless deployments (Vercel Cron, GitHub Actions, QStash,
  // cron-job.org). Requires CRON_SECRET and is idempotent, so repeated runs are safe.
  app.get("/api/cron/deadlines", {
    schema: {
      tags: ["Deadlines"],
      summary: "Run the idempotent deadline sweep using CRON_SECRET bearer auth (serverless scheduler)",
    },
  }, async (request, reply) => {
    const secret = config.CRON_SECRET;
    const header = request.headers.authorization;
    if (
      !secret ||
      typeof header !== "string" ||
      !header.startsWith("Bearer ") ||
      !secretsMatch(header.slice("Bearer ".length).trim(), secret)
    ) {
      return sendError(reply, 401, "UNAUTHORIZED", "Valid cron bearer token is required.");
    }
    const result = await processDueDeadlines();
    return sendSuccess(reply, result);
  });

  // Register domain routes
  await app.register(wellKnownRoutes);
  await app.register(orderRoutes, { prefix: "/api" });
  await app.register(agreementRoutes, { prefix: "/api" });
  await app.register(verificationRoutes, { prefix: "/api" });
  await app.register(deadlineRoutes, { prefix: "/api" });
  await app.register(reputationRoutes, { prefix: "/api" });
  await app.register(taskRoutes, { prefix: "/api" });
  await app.register(notificationRoutes, { prefix: "/api" });
  await app.register(disputeRoutes, { prefix: "/api" });
  await app.register(agentRoutes, { prefix: "/api" });
  await app.register(evidenceRoutes, { prefix: "/api" });
  await app.register(transactionRoutes, { prefix: "/api" });
  await app.register(authRoutes, { prefix: "/api" });
  await app.register(interopRoutes, { prefix: "/api" });

  return app;
}
