import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { rootCertificates } from "node:tls";
import { Keypair } from "@stellar/stellar-sdk";
import pg from "pg";
import { buildApp } from "../application.js";
import { resetConfigCache } from "../config/env.js";
import { buildDatabasePoolConfig } from "../db/pool.js";
import { signSessionToken } from "../services/auth.js";
import { isDatabaseConnectionError } from "../utils/errors.js";

const app = await buildApp({ logger: false });

after(async () => {
  await app.close();
});

describe("REST API surface & security checks", () => {
  it("returns healthy response from /health", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    const body = res.json();
    const healthy = !body.database.configured || body.database.connected;
    assert.equal(res.statusCode, healthy ? 200 : 503);
    assert.equal(body.status, healthy ? "ok" : "degraded");
    assert.equal(body.service, "aureon-api");
  });

  it("exposes deployed contract metadata at /api/contract", async () => {
    const res = await app.inject({ method: "GET", url: "/api/contract" });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.success, true);
    assert.equal(
      body.data.contractId,
      "CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH",
    );
    assert.equal(body.data.methods.length, 14);
  });

  it("validates invalid parent/child IDs with 400", async () => {
    const { token } = signSessionToken(Keypair.random().publicKey());
    const headers = { authorization: `Bearer ${token}` };
    const pRes = await app.inject({
      method: "GET",
      url: "/api/parents/not-a-number",
      headers,
    });
    assert.equal(pRes.statusCode, 400);
    assert.equal(pRes.json().success, false);
    assert.equal(pRes.json().error.code, "VALIDATION_ERROR");

    const cRes = await app.inject({
      method: "GET",
      url: "/api/children/-5",
      headers,
    });
    assert.equal(cRes.statusCode, 400);
  });

  it("requires authentication on mutating agent registration route", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/agents",
      payload: {
        name: "Unauthorized Agent",
        walletAddress: "GCQLIV2IRXOYH63BFJ4PPPWH4HDNS446WXL7RVDQ5JBE6XYDEV33G5YQ",
        role: "provider",
      },
    });
    assert.equal(res.statusCode, 401);
  });

  it("serves MCP tools list and A2A agent card", async () => {
    const mcpRes = await app.inject({ method: "GET", url: "/api/mcp/tools" });
    assert.equal(mcpRes.statusCode, 200);
    const tools = mcpRes.json().data.tools as Array<{ name: string }>;
    assert.ok(tools.some((t) => t.name === "get_order"));
    assert.ok(tools.some((t) => t.name === "check_budget"));

    const a2aRes = await app.inject({ method: "GET", url: "/.well-known/agent.json" });
    assert.equal(a2aRes.statusCode, 200);
    assert.equal(a2aRes.json().network.contractId, "CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH");
  });

  it("returns 404 envelope on unknown routes", async () => {
    const res = await app.inject({ method: "GET", url: "/api/does-not-exist" });
    assert.equal(res.statusCode, 404);
    assert.equal(res.json().success, false);
    assert.equal(res.json().error.code, "ROUTE_NOT_FOUND");
  });

  it("exposes evidence verification only at POST /api/evidence/:id/verify", () => {
    assert.equal(
      app.hasRoute({ method: "POST", url: "/api/evidence/:id/verify" }),
      true,
    );
    assert.equal(
      app.hasRoute({ method: "POST", url: "/api/evidence/verify/:id" }),
      false,
    );
  });

  it("returns 403 before field validation when a caller claims another owner on agreement creation", async () => {
    const caller = Keypair.random().publicKey();
    const claimedOwner = Keypair.random().publicKey();
    const { token } = signSessionToken(caller);

    const res = await app.inject({
      method: "POST",
      url: "/api/agreements",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        parentOnchainId: 2,
        ownerAddress: claimedOwner,
        providerAddress: caller,
        approverAddress: caller,
        // Deliberately invalid fields: authorization must take precedence.
        title: "x",
        description: "short",
        deliverables: ["d"],
        acceptanceCriteria: [
          { criterionKey: "c1", title: "C1", description: "x", required: true },
        ],
        budgetUsdc: "1",
        submissionDeadline: new Date(Date.now() + 86_400_000).toISOString(),
      },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().error.code, "FORBIDDEN");
  });

  it("still validates malformed agreement payloads for authorized callers", async () => {
    const caller = Keypair.random().publicKey();
    const { token } = signSessionToken(caller);

    const res = await app.inject({
      method: "POST",
      url: "/api/agreements",
      headers: { authorization: `Bearer ${token}` },
      payload: { title: "x" },
    });
    assert.equal(res.statusCode, 400);
    assert.equal(res.json().error.code, "VALIDATION_ERROR");
  });

  it("classifies PostgreSQL connection failures separately from SQL constraint errors", () => {
    const terminated = Object.assign(
      new Error("Connection terminated due to connection timeout"),
      { code: "ETIMEDOUT" },
    );
    const sqlState = Object.assign(new Error("terminating connection"), {
      code: "08006",
    });
    const refused = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), {
      code: "ECONNREFUSED",
    });
    const uniqueViolation = Object.assign(new Error("duplicate key value"), {
      code: "23505",
    });
    const deadlock = Object.assign(new Error("deadlock detected"), { code: "40P01" });

    assert.equal(isDatabaseConnectionError(terminated), true);
    assert.equal(isDatabaseConnectionError(sqlState), true);
    assert.equal(isDatabaseConnectionError(refused), true);
    assert.equal(isDatabaseConnectionError(uniqueViolation), false);
    assert.equal(isDatabaseConnectionError(deadlock), false);
    assert.equal(isDatabaseConnectionError(new Error("generic internal failure")), false);
  });

  it("protects the serverless cron deadline endpoint with CRON_SECRET", async () => {
    const res = await app.inject({ method: "GET", url: "/api/cron/deadlines" });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json().error.code, "UNAUTHORIZED");

    const wrong = await app.inject({
      method: "GET",
      url: "/api/cron/deadlines",
      headers: { authorization: "Bearer wrong-secret-value" },
    });
    assert.equal(wrong.statusCode, 401);
  });

  it("accepts challenge transaction XDR on /api/auth/verify only alongside a valid proof", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/verify",
      payload: {
        walletAddress: "GCQLIV2IRXOYH63BFJ4PPPWH4HDNS446WXL7RVDQ5JBE6XYDEV33G5YQ",
        nonce: "a".repeat(32),
      },
    });
    assert.equal(res.statusCode, 400);
    assert.equal(res.json().error.code, "VALIDATION_ERROR");
  });

  it("falls back to in-memory rate limiting when Redis is unreachable in non-production", async () => {
    const prevRedis = process.env.REDIS_URL;
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "test";
    process.env.REDIS_URL = "redis://127.0.0.1:6399";
    resetConfigCache();
    try {
      const degraded = await buildApp({ logger: false });
      try {
        const res = await degraded.inject({ method: "GET", url: "/api/contract" });
        assert.equal(res.statusCode, 200);
      } finally {
        await degraded.close();
      }
    } finally {
      if (prevRedis === undefined) delete process.env.REDIS_URL;
      else process.env.REDIS_URL = prevRedis;
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      resetConfigCache();
    }
  });

  it("fails fast when Redis is configured but unreachable in production", async () => {
    const prev = {
      NODE_ENV: process.env.NODE_ENV,
      REDIS_URL: process.env.REDIS_URL,
      DATABASE_URL: process.env.DATABASE_URL,
      AUTH_TOKEN_SECRET: process.env.AUTH_TOKEN_SECRET,
      CORS_ORIGINS: process.env.CORS_ORIGINS,
      EVIDENCE_REQUIRE_AUTH: process.env.EVIDENCE_REQUIRE_AUTH,
      STELLAR_RPC_URL: process.env.STELLAR_RPC_URL,
    };
    process.env.NODE_ENV = "production";
    process.env.REDIS_URL = "redis://127.0.0.1:6399";
    process.env.DATABASE_URL = "postgres://aureon:aureon@127.0.0.1:5432/aureon";
    process.env.AUTH_TOKEN_SECRET = "x".repeat(40);
    process.env.CORS_ORIGINS = "https://app.aureon.example";
    process.env.EVIDENCE_REQUIRE_AUTH = "true";
    process.env.STELLAR_RPC_URL = "https://soroban-testnet.stellar.org";
    resetConfigCache();
    try {
      await assert.rejects(
        () => buildApp({ logger: false }),
        /REDIS_URL is configured but Redis is unavailable/,
      );
    } finally {
      for (const [key, value] of Object.entries(prev)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      resetConfigCache();
    }
  });

  it("requires cloud object storage on Vercel production deployments", async () => {
    const { loadConfig } = await import("../config/env.js");
    const base = {
      NODE_ENV: "production",
      AUTH_TOKEN_SECRET: "x".repeat(40),
      CORS_ORIGINS: "https://app.aureon.example",
      DATABASE_URL: "postgresql://user:pass@db.example.com:6543/postgres",
      REDIS_URL: "rediss://default:pass@redis.example.com:6379",
      EVIDENCE_REQUIRE_AUTH: "true",
      VERCEL: "1",
    };

    assert.throws(
      () => loadConfig({ ...base, EVIDENCE_STORAGE_BACKEND: "local" }),
      /EVIDENCE_STORAGE_BACKEND=s3 is required on Vercel/,
    );

    const validCa = (rootCertificates[0] ?? "").trim();
    assert.ok(validCa.startsWith("-----BEGIN CERTIFICATE-----"));

    const parsed = loadConfig({
      ...base,
      EVIDENCE_STORAGE_BACKEND: "s3",
      S3_ENDPOINT: "https://project.supabase.co/storage/v1/s3",
      S3_BUCKET: "aureon-evidence",
      S3_ACCESS_KEY_ID: "key",
      S3_SECRET_ACCESS_KEY: "secret",
      CRON_SECRET: "cron-secret-value-123456",
      DATABASE_SSL: "true",
      DATABASE_CA_CERT: validCa.replace(/\n/g, "\\n"),
    });
    assert.equal(parsed.EVIDENCE_STORAGE_BACKEND, "s3");
    assert.equal(parsed.CRON_SECRET, "cron-secret-value-123456");
    assert.equal(parsed.databaseCaCert, `${validCa}\n`);
  });

  it("normalizes DATABASE_CA_CERT from multiline, escaped, quoted and BOM env values", async () => {
    const { loadConfig } = await import("../config/env.js");
    const ca = (rootCertificates[0] ?? "").trim();
    assert.ok(ca.startsWith("-----BEGIN CERTIFICATE-----"));
    const base = {
      NODE_ENV: "production",
      AUTH_TOKEN_SECRET: "x".repeat(40),
      CORS_ORIGINS: "https://app.aureon.example",
      DATABASE_URL: "postgresql://user:pass@db.example.com:6543/postgres",
      DATABASE_SSL: "true",
      DATABASE_SSL_REJECT_UNAUTHORIZED: "true",
      EVIDENCE_REQUIRE_AUTH: "true",
    };

    assert.equal(
      loadConfig({ ...base, DATABASE_CA_CERT: `"${ca.replace(/\n/g, "\\n")}"` })
        .databaseCaCert,
      `${ca}\n`,
    );
    assert.equal(
      loadConfig({ ...base, DATABASE_CA_CERT: ca.replace(/\n/g, "\r\n") })
        .databaseCaCert,
      `${ca}\n`,
    );
    assert.equal(
      loadConfig({ ...base, DATABASE_CA_CERT: `\uFEFF${ca}\n` }).databaseCaCert,
      `${ca}\n`,
    );
  });

  it("rejects invalid DATABASE_CA_CERT and TLS settings that ignore it", async () => {
    const { loadConfig } = await import("../config/env.js");
    const ca = (rootCertificates[0] ?? "").trim();
    assert.ok(ca.startsWith("-----BEGIN CERTIFICATE-----"));
    const base = {
      NODE_ENV: "production",
      AUTH_TOKEN_SECRET: "x".repeat(40),
      CORS_ORIGINS: "https://app.aureon.example",
      DATABASE_URL: "postgresql://user:pass@db.example.com:6543/postgres",
      DATABASE_SSL: "true",
      DATABASE_SSL_REJECT_UNAUTHORIZED: "true",
      EVIDENCE_REQUIRE_AUTH: "true",
    };

    assert.throws(
      () => loadConfig({ ...base, DATABASE_CA_CERT: "not-a-certificate" }),
      /DATABASE_CA_CERT must contain/,
    );
    assert.throws(
      () =>
        loadConfig({
          ...base,
          DATABASE_CA_CERT:
            "-----BEGIN CERTIFICATE-----\ninvalid\n-----END CERTIFICATE-----",
        }),
      /DATABASE_CA_CERT contains an invalid X\.509 certificate/,
    );
    assert.throws(
      () =>
        loadConfig({
          ...base,
          DATABASE_SSL: "false",
          DATABASE_CA_CERT: ca,
        }),
      /DATABASE_CA_CERT requires DATABASE_SSL=true/,
    );
    assert.throws(
      () =>
        loadConfig({
          ...base,
          DATABASE_SSL_REJECT_UNAUTHORIZED: "false",
          DATABASE_CA_CERT: ca,
        }),
      /DATABASE_CA_CERT requires DATABASE_SSL_REJECT_UNAUTHORIZED=true/,
    );
  });

  it("applies the CA and strict TLS to pg even when DATABASE_URL contains sslmode/ssl params", async () => {
    const { loadConfig } = await import("../config/env.js");
    const ca = (rootCertificates[0] ?? "").trim();
    assert.ok(ca.startsWith("-----BEGIN CERTIFICATE-----"));
    const parsed = loadConfig({
      NODE_ENV: "production",
      AUTH_TOKEN_SECRET: "x".repeat(40),
      CORS_ORIGINS: "https://app.aureon.example",
      DATABASE_URL:
        "postgresql://user:pass@db.example.com:6543/postgres?sslmode=require&ssl=true&application_name=aureon",
      DATABASE_SSL: "true",
      DATABASE_SSL_REJECT_UNAUTHORIZED: "true",
      DATABASE_CA_CERT: ca.replace(/\n/g, "\\n"),
      EVIDENCE_REQUIRE_AUTH: "true",
    });

    const poolConfig = buildDatabasePoolConfig(parsed);
    const url = new URL(String(poolConfig.connectionString));
    assert.equal(url.searchParams.has("sslmode"), false);
    assert.equal(url.searchParams.has("ssl"), false);
    assert.equal(url.searchParams.get("application_name"), "aureon");

    const poolSsl = poolConfig.ssl as
      | { rejectUnauthorized?: boolean; ca?: string }
      | undefined;
    assert.equal(poolSsl?.rejectUnauthorized, true);
    assert.equal(poolSsl?.ca, `${ca}\n`);

    const client = new pg.Client(poolConfig);
    const connectionParameters = (
      client as unknown as {
        connectionParameters: {
          ssl?: { rejectUnauthorized?: boolean; ca?: string } | false;
        };
      }
    ).connectionParameters;
    const resolvedSsl = connectionParameters.ssl;
    assert.ok(resolvedSsl && typeof resolvedSsl === "object");
    assert.equal(resolvedSsl.rejectUnauthorized, true);
    assert.equal(resolvedSsl.ca, `${ca}\n`);
  });
});
