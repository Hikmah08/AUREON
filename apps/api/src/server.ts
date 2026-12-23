import "dotenv/config";
import type { FastifyInstance } from "fastify";
import { buildApp, getActiveRedisClient } from "./application.js";
import { getConfig } from "./config/env.js";
import { closePool } from "./db/pool.js";
import { loadLocalSnapshotIfNeeded } from "./db/workflowStore.js";
import { processDueDeadlines } from "./services/deadlines.js";

// This file is the Fastify server entry point. Vercel's Fastify integration
// detects `app.listen()` here and runs the app as a Vercel Function. Locally it
// behaves as a regular long-lived Node.js server.
const config = getConfig();
const isServerless = Boolean(process.env.VERCEL);

if (!isServerless) {
  await loadLocalSnapshotIfNeeded();
}

const fastify: FastifyInstance = await buildApp();

let sweepTimer: NodeJS.Timeout | null = null;
if (config.DEADLINE_SWEEP_INTERVAL_MS > 0 && !isServerless) {
  sweepTimer = setInterval(() => {
    void processDueDeadlines().catch((err) => {
      fastify.log.error(err, "Deadline sweep failed");
    });
  }, config.DEADLINE_SWEEP_INTERVAL_MS);
  sweepTimer.unref();
}

const shutdown = async () => {
  fastify.log.info("Shutting down AUREON API...");
  if (sweepTimer) clearInterval(sweepTimer);
  await fastify.close();
  await closePool();
  const redis = getActiveRedisClient();
  if (redis) {
    await redis.quit().catch(() => redis.disconnect());
  }
  process.exit(0);
};

if (!isServerless) {
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

const listenPromise = fastify.listen({ port: config.PORT, host: config.HOST });

if (isServerless) {
  // Vercel's Node runtime captures fastify.server by stubbing
  // http.Server#listen while importing this entrypoint. The stub returns
  // without binding a port or emitting "listening", so Fastify's listen()
  // promise never settles. Keeping the call unawaited lets module evaluation
  // finish so Vercel can export the captured server as the function handler.
  listenPromise.catch((error) => {
    fastify.log.error(error, "Fastify startup failed");
  });
} else {
  try {
    await listenPromise;
    fastify.log.info(
      `AUREON API listening on http://${config.HOST}:${config.PORT} (Docs: /docs)`,
    );
  } catch (error) {
    fastify.log.error(error);
    process.exit(1);
  }
}
