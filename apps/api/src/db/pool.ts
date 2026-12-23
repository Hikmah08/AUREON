import pg from "pg";
import { getConfig, type AppConfig } from "../config/env.js";
import { ServiceUnavailableError } from "../utils/errors.js";

const { Pool } = pg;

let pool: pg.Pool | null = null;

/**
 * node-postgres applies SSL-related query parameters from `connectionString`
 * over explicit Pool options. Strip them so the explicit TLS configuration
 * (including DATABASE_CA_CERT and rejectUnauthorized) always wins.
 */
function stripDatabaseUrlSslParams(connectionString: string): string {
  if (!/^postgres(?:ql)?:\/\//i.test(connectionString)) return connectionString;

  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    return connectionString;
  }

  const sslParamKeys = Array.from(new Set(url.searchParams.keys())).filter(
    (key) => key.toLowerCase().startsWith("ssl") || key.toLowerCase() === "uselibpqcompat",
  );
  if (sslParamKeys.length === 0) return connectionString;

  for (const key of sslParamKeys) {
    url.searchParams.delete(key);
  }
  return url.toString();
}

export function buildDatabasePoolConfig(config: AppConfig): pg.PoolConfig {
  if (!config.DATABASE_URL || !config.DATABASE_URL.trim()) {
    throw new ServiceUnavailableError(
      "PostgreSQL database is not configured (DATABASE_URL is unset).",
      "DATABASE_NOT_CONFIGURED",
    );
  }

  return {
    connectionString: stripDatabaseUrlSslParams(config.DATABASE_URL),
    max: config.DATABASE_POOL_MAX,
    ssl: config.DATABASE_SSL
      ? {
          rejectUnauthorized: config.DATABASE_SSL_REJECT_UNAUTHORIZED,
          ...(config.databaseCaCert ? { ca: config.databaseCaCert } : {}),
        }
      : false,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
  };
}

export function isDatabaseConfigured(): boolean {
  const url = getConfig().DATABASE_URL;
  return Boolean(url && url.trim().length > 0);
}

export function getPool(): pg.Pool {
  if (!isDatabaseConfigured()) {
    throw new ServiceUnavailableError(
      "PostgreSQL database is not configured (DATABASE_URL is unset).",
      "DATABASE_NOT_CONFIGURED",
    );
  }

  if (!pool) {
    pool = new Pool(buildDatabasePoolConfig(getConfig()));
  }

  return pool;
}

export async function checkDatabaseHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  latencyMs?: number;
  error?: string;
}> {
  if (!isDatabaseConfigured()) {
    return {
      configured: false,
      connected: false,
      error: "DATABASE_URL is not configured.",
    };
  }

  const startedAt = Date.now();
  try {
    await getPool().query("SELECT 1");
    return {
      configured: true,
      connected: true,
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      configured: true,
      connected: false,
      error: error instanceof Error ? error.message : "Database connection failed",
    };
  }
}

export async function dbQuery<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params?: unknown[],
): Promise<pg.QueryResult<T>> {
  return getPool().query<T>(text, params);
}

export async function withTransaction<T>(
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
