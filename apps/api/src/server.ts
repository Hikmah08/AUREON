import "dotenv/config";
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
import { checkDatabaseHealth, closePool } from "./db/pool.js";
import { loadLocalSnapshotIfNeeded } from "./db/workflowStore.js";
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
import { processDueDeadlines } from "./services/deadlines.js";
import { AppError } from "./utils/errors.js";
import { sendError, sendSuccess } from "./utils/response.js";

let redisClient: Redis | null = null;

export async function buildApp(options?: { logger?: boolean }) {
  const config = getConfig();
  const redis =
    config.REDIS_URL
      ? new Redis(config.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 3 })
      : null;
  redisClient = redis;

  if (redis) {
    await redis.connect();
  }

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
  });

  // Rate limiting
  await app.register(rateLimit, {
    max: config.RATE_LIMIT_MAX,
    timeWindow: config.RATE_LIMIT_WINDOW_MS,
    ...(redis ? { redis, nameSpace: "aureon-api:" } : {}),
  });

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
    if (fastifyErr.statusCode && fastifyErr.statusCode >= 400 && fastifyErr.statusCode < 500) {
      return sendError(
        reply,
        fastifyErr.statusCode,
        fastifyErr.code ?? "BAD_REQUEST",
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

  // Register domain routes
  await app.register(wellKnownRoutes);
  await app.register(orderRoutes, { prefix: "/api" });
  await app.register(agreementRoutes, { prefix: "/api" });
  await app.register(verificationRoutes, { prefix: "/api" });
  await app.register(deadlineRoutes, { prefix: "/api" });
  await app.register(reputationRoutes, { prefix: "/api" });
  await app.register(disputeRoutes, { prefix: "/api" });
  await app.register(agentRoutes, { prefix: "/api" });
  await app.register(evidenceRoutes, { prefix: "/api" });
  await app.register(transactionRoutes, { prefix: "/api" });
  await app.register(authRoutes, { prefix: "/api" });
  await app.register(interopRoutes, { prefix: "/api" });

  return app;
}

const isMainModule =
  typeof process.argv[1] === "string" &&
  (process.argv[1].endsWith("server.ts") || process.argv[1].endsWith("server.js"));

if (isMainModule) {
  const config = getConfig();
  await loadLocalSnapshotIfNeeded();
  const app = await buildApp();

  let sweepTimer: NodeJS.Timeout | null = null;
  if (config.DEADLINE_SWEEP_INTERVAL_MS > 0) {
    sweepTimer = setInterval(() => {
      void processDueDeadlines().catch((err) => {
        app.log.error(err, "Deadline sweep failed");
      });
    }, config.DEADLINE_SWEEP_INTERVAL_MS);
    sweepTimer.unref();
  }

  const shutdown = async () => {
    app.log.info("Shutting down AUREON API...");
    if (sweepTimer) clearInterval(sweepTimer);
    await app.close();
    await closePool();
    if (redisClient) {
      await redisClient.quit().catch(() => redisClient?.disconnect());
    }
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  try {
    await app.listen({ port: config.PORT, host: config.HOST });
    app.log.info(
      `AUREON API listening on http://${config.HOST}:${config.PORT} (Docs: /docs)`,
    );
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
}
