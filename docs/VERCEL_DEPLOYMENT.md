# AUREON — Cloud Deployment (Vercel frontend + Vercel API, Supabase, Upstash)

> This document describes the production topology, configuration, and deployment/update procedures for `apps/web` and `apps/api` as separate Vercel projects. The deployed frontend is [https://useaureon.vercel.app](https://useaureon.vercel.app) and the deployed API is [https://aureon-api-jet.vercel.app](https://aureon-api-jet.vercel.app). The Supabase project (`monjbojzsetyhpveahsq`) is provisioned with migrations `001`–`008` and the private evidence bucket (see `docs/SUPABASE_SETUP.md` §0). Upstash Redis is optional (preferred); without it the API uses a shared PostgreSQL rate-limit store.

## 1. Target architecture (no Docker in production)

| Component | Hosted by | Purpose |
|---|---|---|
| Next.js 16 frontend (`apps/web`) | **Vercel project `aureon-web`** (Root Directory `apps/web`) | Static/SSR pages; wallet + API calls happen in the browser |
| Fastify v5 API (`apps/api`) | **Vercel project `aureon-api`** (Root Directory `.`) | One Vercel Function running the whole Fastify app (`src/server.ts`, Fastify detection) |
| PostgreSQL | **Supabase** (managed PostgreSQL) | Workflow metadata, agreements, verification, disputes, evidence metadata, transaction index |
| Evidence object storage | **Supabase Storage** (S3-compatible endpoint) or Cloudflare R2 / AWS S3 | Uploaded evidence files (Vercel's filesystem is ephemeral) |
| Redis (preferred) | **Upstash Redis** (`rediss://…`) | Distributed API rate limiting via `@fastify/rate-limit` |
| PostgreSQL rate-limit fallback | **Supabase PostgreSQL** (`rate_limit_buckets`, migration 004) | Shared, fail-closed rate limiting when `REDIS_URL` is not configured |
| Deadline sweep | **Vercel Cron** or any external scheduler (QStash, cron-job.org, GitHub Actions) calling `GET /api/cron/deadlines` with `Authorization: Bearer $CRON_SECRET` | Serverless-safe replacement for the long-running interval sweep |
| Stellar / Soroban RPC + Contract V1 | Public Stellar infrastructure (existing Testnet deployment, unchanged) | Authoritative financial state |

Docker Compose remains the recommended **local development** setup only (`docker compose up -d postgres redis`).

## 2. Backend deployment (`apps/api` as a Vercel project)

The Fastify app was split so Vercel can detect it:

- `apps/api/src/application.ts` exports `buildApp()` and registers every route/plugin (no `listen`).
- `apps/api/src/server.ts` is the detected entry point: it calls `fastify.listen({ port: config.PORT, host: config.HOST })`. Vercel intercepts `listen()` and serves the app as a Fluid-compute Vercel Function.
- Local behaviour is unchanged: `node --import dotenv/config dist/server.js` (or `npm run dev`) still runs a normal long-lived server with the optional interval deadline sweep (`DEADLINE_SWEEP_INTERVAL_MS`). On Vercel (`VERCEL=1`) the interval is disabled and the scheduler endpoint is used instead.

### 2.1 Vercel project settings

| Setting | Value |
|---|---|
| Framework Preset | **Fastify** (or auto-detected) |
| Root Directory | **`.`** |
| Install Command | `npm ci` (or default) |
| Build Command | Default / none required (Vercel compiles `src/server.ts` and its imports) |
| Output Directory | Default |
| Node.js Version | **22.x** |
| Production Branch | `main` |

No `vercel.json` is required. The API's TypeScript build (`npm --prefix apps/api run build`) is only needed for local Node runs and tests.

**Dependency compatibility note:** `@fastify/swagger-ui` pulls in `@fastify/static@10.1.x`, which is CommonJS and calls `require('content-disposition')`, while `content-disposition@^3` is ESM-only (causing `ERR_REQUIRE_ESM` on Vercel). `apps/api/package.json` overrides `@fastify/static`'s `content-disposition` to the latest CommonJS release (`2.0.1`, same `create()` API) so the plugin loads reliably in Vercel's runtime. Keep this override until upstream publishes a compatible pairing.

### 2.2 Production environment variables (`apps/api` → Vercel project #2)

All of these are validated at startup by `apps/api/src/config/env.ts`. Invalid production configuration fails fast.

| Variable | Example / value | Notes |
|---|---|---|
| `NODE_ENV` | `production` | Enables strict production validation |
| `STELLAR_NETWORK` | `testnet` | Preserved V1 deployment network |
| `STELLAR_NETWORK_PASSPHRASE` | `Test SDF Network ; September 2015` | Must match the frontend value |
| `STELLAR_RPC_URL` | `https://soroban-testnet.stellar.org` | HTTPS required in production |
| `STELLAR_HORIZON_URL` | `https://horizon-testnet.stellar.org` | HTTPS required in production |
| `STELLAR_CONTRACT_ID` | `CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH` | Preserved V1 contract — do not change |
| `STELLAR_USDC_CONTRACT_ID` | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` | Testnet USDC asset contract |
| `STELLAR_XLM_CONTRACT_ID` | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | Testnet native XLM Stellar Asset Contract |
| `PUBLIC_API_URL` | `https://<api-project>.vercel.app` | Used in A2A Agent Card and OpenAPI server URL |
| `CORS_ORIGINS` | `https://<web-project>.vercel.app` | Exact origins only, comma-separated; wildcards are rejected |
| `AUTH_TOKEN_SECRET` | random string ≥ 32 chars | HMAC key for bearer session tokens (not a Stellar key) |
| `DATABASE_URL` | Supabase **transaction pooler** URI (port `6543`) | See `docs/SUPABASE_SETUP.md` |
| `DATABASE_SSL` | `true` | Supabase requires TLS |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | `true` | Keep certificate verification on; required when `DATABASE_CA_CERT` is set |
| `DATABASE_CA_CERT` | Supabase `prod-ca-2021.crt` PEM | Required for Supabase's private CA; multiline PEM or literal `\n` escapes both work. `sslmode`/`ssl` query params in `DATABASE_URL` are ignored so this CA is always applied. |
| `DATABASE_POOL_MAX` | `5` | Keep small for serverless + Supabase pooler |
| `REDIS_URL` | `rediss://default:<password>@<upstash-host>:6379` | Optional/preferred. When set, Upstash Redis stores rate-limit counters and startup fails fast if Redis is unreachable. When omitted, production uses the shared PostgreSQL `rate_limit_buckets` store (fail closed on DB errors). |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_MS` | `120` / `60000` | Per-IP limits backed by Redis or the PostgreSQL fallback |
| `EVIDENCE_STORAGE_BACKEND` | `s3` | **Required on Vercel** — startup fails if set to `local` on Vercel |
| `EVIDENCE_REQUIRE_AUTH` | `true` | Required in production |
| `EVIDENCE_MAX_FILE_BYTES` | `4194304` (4 MB) | Vercel Functions cap request bodies at ~4.5 MB |
| `S3_ENDPOINT` | `https://<project-ref>.supabase.co/storage/v1/s3` | Or R2/S3 HTTPS endpoint; path prefixes are preserved |
| `S3_REGION` | `auto` (R2) or `us-east-1` (Supabase Storage) | |
| `S3_BUCKET` | `aureon-evidence` | |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | Supabase Storage S3 access keys | Server-side secrets only |
| `S3_FORCE_PATH_STYLE` | `true` | Matches Supabase Storage S3 |
| `AI_VERIFICATION_PROVIDER` | `none` (honest `INCONCLUSIVE`) or `openai`/`anthropic`/`gemini`/`custom` | If configured, the key stays server-side. For OpenAI, also set `AI_VERIFICATION_API_KEY` and optionally `AI_VERIFICATION_MODEL` (default `gpt-6-luna`, Chat Completions with strict JSON Schema structured outputs). |
| `CRON_SECRET` | random string ≥ 16 chars | Shared secret for `GET /api/cron/deadlines` |
| `TRANSACTION_RECONCILER_ADDRESSES` | comma-separated `G…` allowlist | Optional operator wallets allowed to call `POST /api/transactions/reconcile` |
| `DISPUTE_RESOLVER_ADDRESSES` / `REQUIRE_INDEPENDENT_RESOLVER` | allowlist / `false` | Dispute policy |
| `DEADLINE_SWEEP_INTERVAL_MS` | `0` | Ignored on Vercel; set `0` for clarity |

### 2.3 Scheduled deadline processing (serverless)

`DEADLINE_SWEEP_INTERVAL_MS` does not run on Vercel. Instead the API exposes:

```http
GET /api/cron/deadlines
Authorization: Bearer <CRON_SECRET>
```

It runs the same idempotent `processDueDeadlines()` sweep used by `POST /api/deadlines/sweep`. Schedule it with any of:

1. **Vercel Cron** — add to `apps/api/vercel.json` (or the project's Cron settings):
   ```json
   { "crons": [{ "path": "/api/cron/deadlines", "schedule": "0 * * * *" }] }
   ```
   Vercel sends `Authorization: Bearer $CRON_SECRET` automatically when `CRON_SECRET` is configured. On Hobby plans only daily schedules are allowed; use an external scheduler for higher frequency.
2. **Upstash QStash**, **cron-job.org**, or **GitHub Actions** sending `GET` with the same bearer header every few minutes.

### 2.4 Vercel Function constraints that affect the API

- **Request body limit ~4.5 MB** on Vercel Functions. Evidence files uploaded through `POST /api/evidence` must be smaller than that when the API is hosted on Vercel; the API enforces `EVIDENCE_MAX_FILE_BYTES`. Keep `EVIDENCE_MAX_FILE_BYTES` at or below `4194304` in production.
- **Ephemeral filesystem** — local evidence storage and the legacy local workflow snapshot file are not used; PostgreSQL + S3-compatible object storage are required.
- **Cold starts** — the first request after idle opens PostgreSQL (and Redis when `REDIS_URL` is configured); `GET /api/health` and `GET /health` report database connectivity.
- **Long-running timers** are not available; use the cron endpoint above.

## 3. Frontend deployment (`apps/web` as a Vercel project)

| Setting | Value |
|---|---|
| Framework Preset | **Next.js** |
| Root Directory | **`apps/web`** |
| Install Command | `npm ci` (or default) |
| Build Command | `npm run build` |
| Output Directory | default (`.next`) |
| Node.js Version | **22.x** |

No `vercel.json` is required; do not add `output: "export"`.

### 3.1 Frontend environment variables (build-time, public)

| Variable | Example | Required |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `https://<api-project>.vercel.app/api` | Yes — must include `/api` |
| `NEXT_PUBLIC_STELLAR_NETWORK` | `testnet` | Yes |
| `NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE` | `Test SDF Network ; September 2015` | Yes |
| `NEXT_PUBLIC_STELLAR_CONTRACT_ID` | `CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH` | Yes |
| `NEXT_PUBLIC_STELLAR_USDC_CONTRACT_ID` | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` | Yes |
| `NEXT_PUBLIC_STELLAR_XLM_CONTRACT_ID` | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | Yes |
| `NEXT_PUBLIC_STELLAR_EXPLORER_URL` | `https://stellar.expert/explorer/testnet` | Recommended |

`NEXT_PUBLIC_*` values are inlined at build time; changing them requires a redeploy.

### 3.2 CORS and preview deployments

The browser calls the API **cross-origin** directly (`NEXT_PUBLIC_API_URL`). Set the API's `CORS_ORIGINS` to the exact frontend origins:

- Production: `https://<web-project>.vercel.app` (plus any custom domain).
- Preview deployments receive generated `*.vercel.app` hostnames. `CORS_ORIGINS` rejects wildcards in production, so either add the specific preview origin, assign a stable preview alias, or use a staging API project with the preview origin added.

The API allows `GET, POST, PATCH, DELETE, OPTIONS` with `Content-Type`, `Authorization`, `X-Request-Id` headers and exposes `Content-Disposition` and `X-Content-SHA256` for evidence downloads.

## 4. Multi-wallet support

The frontend uses `@creit.tech/stellar-wallets-kit` (v2.8.0) with these modules:

- **Freighter / Varial** (`varial` module, backed by `@stellar/freighter-api` 6.0.0)
- **LOBSTR** (`lobstr`)
- **xBull** (`xbull`)
- **Albedo** (`albedo`)
- **Rabet** (`rabet`)
- **Hana Wallet** (`hana`)
- **Bitget Wallet**, **OneKey**, **Klever**, **Cactus Link**, **Scopuly**

Users pick a wallet from the picker (`Connect Wallet` → wallet dialog), can open it again from the header (`Switch wallet`) or Settings, and can disconnect. Switching wallets clears the previous wallet's API session token and requires re-authentication for the new address.

Authentication supports:

1. **SEP-53 message signing** (Freighter/Varial, LOBSTR, xBull, Hana) — the wallet signs the SHA-256 hash of `"Stellar Signed Message:\n"` + the challenge message; the API verifies SEP-53 signatures plus legacy raw UTF-8 and unhashed-prefixed signatures.
2. **Signed challenge transaction fallback** — wallets that cannot sign arbitrary messages (Albedo, Rabet) sign a zero-value Stellar transaction containing the nonce and expiry instead; the API verifies the transaction structure and signature.

All wallets are browser-side only; no seed phrases or keys ever reach AUREON servers.

## 5. Runtime assumptions and tokens

- `window.localStorage` stores `aureon.auth.token`, `aureon.auth.expiresAt`, `aureon.wallet.address` and `aureon.wallet.provider`. No secrets or private keys are stored.
- Evidence uploads are `multipart/form-data` sent directly to `POST /api/evidence` with a bearer token; downloads expose `Content-Disposition` and `X-Content-SHA256`.
- All API data is fetched client-side (`cache: "no-store"`).

## 6. Deployment checklist

1. Supabase project **done** — project `monjbojzsetyhpveahsq` exists with migrations `001`–`008` applied and private bucket `aureon-evidence` created (see `docs/SUPABASE_SETUP.md` §0). Confirm that the production API environment has the required database connection and Storage credentials configured.
2. (Optional, preferred) Create an Upstash Redis database (TLS) and copy the `rediss://` URL. If omitted, the API automatically uses the shared PostgreSQL `rate_limit_buckets` fallback (migration `004_rate_limit_buckets`).
3. Deploy `aureon-api` from repository root `.` with the env vars in §2.2. Note its production URL.
4. Set `PUBLIC_API_URL` to that API URL and redeploy if needed.
5. Deploy `aureon-web` from `apps/web` as a second Vercel project with `NEXT_PUBLIC_API_URL=https://<api-url>/api` and the other env vars in §3.1.
6. Set the API's `CORS_ORIGINS` to the frontend production origin (and any preview/alias origins) and redeploy the API.
7. Configure the deadline scheduler (§2.3) with `CRON_SECRET`.
8. Verify:
   - `GET https://<api-url>/api/health` → `200`, `database.connected: true`, `persistenceMode: "postgres"` (from `/health`).
   - `GET https://<api-url>/api/stellar/health` → `connected: true`.
   - `https://<web-url>/` renders the live snapshot (requires the API to be up).
   - Wallet connect + sign-in works with a supported wallet on Testnet.
   - Evidence upload/download works through Supabase Storage (respecting the ~4.5 MB Vercel body limit).
   - Protected routes return `401`/`403` appropriately.

## 7. Known limitations

- **Contract V1** does not cryptographically enforce mutual agreement confirmation or dual verification; those remain backend coordination safeguards. Direct contract calls by authorised keys can bypass them (`docs/SECURITY_AUDIT.md`). V1 is unmodified.
- Without an AI provider configured, AI verification returns `INCONCLUSIVE`, which never enables settlement.
- Real Testnet transactions require funded Testnet accounts and real wallet signatures; automated tests mock wallets/API and spend no Testnet funds.
- Vercel Functions cap request bodies at ~4.5 MB; uploads larger than that must not be sent through the Vercel-hosted API without a direct-to-storage upload flow (not implemented).
- The frontend and API are deployed at `https://useaureon.vercel.app` and `https://aureon-api-jet.vercel.app`. Follow-up production verification confirmed migrations `001`–`008` were recorded, including migration 007/008 expected columns; RLS was enabled on all checked public tables and broad grants to `PUBLIC`, `anon`, and `authenticated` were revoked. The production API subsequently reported `database.connected: true`. These checks do not independently verify every application workflow or policies on unchecked tables. Local PostgreSQL/Redis integration was tested with Docker.
- When `REDIS_URL` is not configured, production rate limiting depends on Supabase PostgreSQL availability (`rate_limit_buckets`); DB errors fail closed rather than skipping the limiter.
- `@creit.tech/stellar-wallets-kit` 2.8.0 bundles its modules lazily; the picker reports browser extensions that are not installed as "Not detected" with an install link.

## 8. Verified build facts (local)

| Check | Command | Result |
|---|---|---|
| Frontend typecheck | `npx tsc --noEmit` (`apps/web`) | Passes |
| Frontend lint | `npm run lint` (`apps/web`) | Passes |
| Frontend unit tests | `npm test` (`apps/web`) | 7 passed, 0 failed, 0 skipped |
| Frontend production build | `npm run build` (`apps/web`) | Passes, 18 routes |
| Playwright E2E (mocked API + wallets) | `npx playwright test` (`apps/web`) | 38 passed, 0 failed, 0 skipped |
| API build / lint | `npm --prefix apps/api run build && npm --prefix apps/api run lint` | Passes |
| API tests | `npm --prefix apps/api test` | See final verification report |

## 9. Credentials for Vercel configuration and redeployment

The frontend and API Vercel deployments already exist at the URLs listed above. To configure or redeploy them from this repository, use the existing Vercel projects and their respective root directories:

1. **Vercel** — a Vercel account access token (`VERCEL_TOKEN`) or run `npx vercel login` interactively, plus the Vercel team/scope if not personal. Configure the existing `aureon-api` project with root `.` and the existing `aureon-web` project with root `apps/web`.
2. **Supabase** — project `monjbojzsetyhpveahsq` (`https://monjbojzsetyhpveahsq.supabase.co`) exists with migrations `001`–`008` applied and the `aureon-evidence` bucket created. When configuring or updating the API environment, use the **database password** / transaction-pooler `DATABASE_URL` (dashboard → Connect) and **Storage S3 access key ID + secret** (dashboard → Project Settings → Storage → S3 access keys). A `SUPABASE_ACCESS_TOKEN` is optional (only for API-driven project management; no new project is needed).
3. **Upstash Redis (optional, preferred)** — the `rediss://` connection URL (or an Upstash API key to create a database). Without it, the API uses the shared PostgreSQL `rate_limit_buckets` fallback, so deployment can proceed without Upstash.
4. **Scheduler** — either use Vercel Cron with `CRON_SECRET` (works automatically) or supply an external scheduler URL/token.
5. **OpenAI (optional AI verification)** — an OpenAI API key stored only as the Vercel backend env `AI_VERIFICATION_API_KEY`, with `AI_VERIFICATION_PROVIDER=openai` and optional `AI_VERIFICATION_MODEL` (defaults to `gpt-6-luna`, strict JSON Schema structured outputs). Also a dedicated `DISPUTE_RESOLVER_ADDRESSES` / `TRANSACTION_RECONCILER_ADDRESSES` operator wallet allowlist if needed.
