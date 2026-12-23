import { dbQuery } from "../db/pool.js";

// Rate-limit counters use the shared API PostgreSQL pool (via dbQuery), so the
// same DATABASE_SSL / DATABASE_CA_CERT TLS configuration applies here.
interface RateLimitState {
  current: number;
  ttl: number;
}

type RateLimitCallback = (error: Error | null, result?: RateLimitState) => void;

interface PgRateLimitRow {
  current: string | number;
  ttl: string | number;
}

interface RateLimitRouteInfo {
  routeInfo?: {
    method?: string | undefined;
    url?: string | undefined;
  };
}

function toNumber(value: string | number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeError(error: unknown): Error {
  return error instanceof Error ? error : new Error("PostgreSQL rate-limit store failed.");
}

/**
 * Shared PostgreSQL-backed rate-limit store used in production when Upstash Redis
 * is not configured. Counters are updated in one atomic UPSERT so all serverless
 * instances share a single limit. Database failures are returned to
 * @fastify/rate-limit, which fails closed instead of skipping the limiter.
 */
export class PostgresRateLimitStore {
  private readonly prefix: string;

  constructor(_options?: unknown, prefix = "aureon-rate-limit:") {
    this.prefix = prefix;
  }

  private bucketKey(key: string): string {
    return `${this.prefix}${key}`;
  }

  private async increment(key: string, timeWindow: number): Promise<RateLimitState> {
    const res = await dbQuery<PgRateLimitRow>(
      `INSERT INTO rate_limit_buckets (bucket_key, hit_count, expires_at)
       VALUES ($1, 1, NOW() + ($2::double precision * INTERVAL '1 millisecond'))
       ON CONFLICT (bucket_key) DO UPDATE SET
         hit_count = CASE
           WHEN rate_limit_buckets.expires_at <= NOW() THEN 1
           ELSE rate_limit_buckets.hit_count + 1
         END,
         expires_at = CASE
           WHEN rate_limit_buckets.expires_at <= NOW() THEN EXCLUDED.expires_at
           ELSE rate_limit_buckets.expires_at
         END,
         updated_at = NOW()
       RETURNING hit_count AS current,
         GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (expires_at - NOW())) * 1000))::bigint AS ttl`,
      [this.bucketKey(key), timeWindow],
    );
    const row = res.rows[0];
    if (!row) {
      throw new Error("PostgreSQL rate-limit store returned no counter state.");
    }

    // Best-effort cleanup of expired buckets; the request's own counter already succeeded.
    if (Math.random() < 0.01) {
      await dbQuery(
        "DELETE FROM rate_limit_buckets WHERE expires_at < NOW() - INTERVAL '5 minutes'",
      ).catch(() => undefined);
    }

    return { current: toNumber(row.current), ttl: toNumber(row.ttl) };
  }

  private async readState(key: string): Promise<RateLimitState> {
    const res = await dbQuery<PgRateLimitRow>(
      `SELECT hit_count AS current,
         GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (expires_at - NOW())) * 1000))::bigint AS ttl
       FROM rate_limit_buckets
       WHERE bucket_key = $1 AND expires_at > NOW()`,
      [this.bucketKey(key)],
    );
    const row = res.rows[0];
    return row
      ? { current: toNumber(row.current), ttl: toNumber(row.ttl) }
      : { current: 0, ttl: 0 };
  }

  private async decrement(key: string): Promise<RateLimitState> {
    const res = await dbQuery<PgRateLimitRow>(
      `UPDATE rate_limit_buckets
       SET hit_count = GREATEST(hit_count - 1, 0), updated_at = NOW()
       WHERE bucket_key = $1 AND expires_at > NOW()
       RETURNING hit_count AS current,
         GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (expires_at - NOW())) * 1000))::bigint AS ttl`,
      [this.bucketKey(key)],
    );
    const row = res.rows[0];
    return row
      ? { current: toNumber(row.current), ttl: toNumber(row.ttl) }
      : { current: 0, ttl: 0 };
  }

  private run(operation: Promise<RateLimitState>, callback: RateLimitCallback): void {
    void operation.then(
      (result) => callback(null, result),
      (error: unknown) => callback(normalizeError(error)),
    );
  }

  incr(key: string, callback: RateLimitCallback, timeWindow: number, _max: number): void {
    this.run(this.increment(key, timeWindow), callback);
  }

  read(key: string, callback: RateLimitCallback, _timeWindow: number, _max: number): void {
    this.run(this.readState(key), callback);
  }

  decr(key: string, callback: RateLimitCallback, _timeWindow: number, _max: number): void {
    this.run(this.decrement(key), callback);
  }

  child(routeOptions: object): PostgresRateLimitStore {
    const info = (routeOptions as RateLimitRouteInfo).routeInfo;
    const method = info?.method ?? "";
    const url = info?.url ?? "";
    const routeScope = method || url ? `${method}${url}-` : "";
    return new PostgresRateLimitStore(undefined, `${this.prefix}${routeScope}`);
  }
}
