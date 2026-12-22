# AUREON Backend Handoff

## Purpose

This document describes the completed backend handoff for an independent frontend developer.

## Repository Structure

- `apps/api/src/routes`: HTTP route handlers.
- `apps/api/src/services`: workflow, AI, evidence and deadline services.
- `apps/api/src/db`: PostgreSQL pool, migrations and repositories.
- `apps/api/src/blockchain`: Stellar RPC/Soroban integration.
- `apps/api/src/middleware`: authentication.
- `apps/api/src/__tests__`: backend tests.
- `apps/web`: existing frontend integration example.
- `contracts/aureon_engine`: preserved V1 Soroban contract.

## Implemented Backend Areas

- Wallet challenge authentication (SEP-53 message signatures and signed zero-value challenge transaction fallback for wallets without `signMessage`).
- HMAC session bearer tokens.
- Parent and child XDR preparation.
- Agreement lifecycle.
- Founder and AI verification.
- Dispute workflow.
- Deadline processing (interval sweep locally; `GET /api/cron/deadlines` with `CRON_SECRET` on serverless).
- Evidence storage (local filesystem for local development; S3-compatible object storage including Supabase Storage and Cloudflare R2).
- Reputation facts.
- Stellar transaction submission and reconciliation metadata.
- MCP and A2A interoperability.
- PostgreSQL migrations.
- Vercel Functions compatibility: `src/application.ts` builds the Fastify app, `src/server.ts` is the detected entry point; production on Vercel requires PostgreSQL (Supabase), S3 evidence storage and `CRON_SECRET`; Upstash Redis is preferred for rate limiting, with a shared PostgreSQL fallback when `REDIS_URL` is unset.

## Implemented APIs

See:

- [API_REFERENCE.md](API_REFERENCE.md)
- [API_AUTHENTICATION.md](API_AUTHENTICATION.md)
- [FRONTEND_INTEGRATION_GUIDE.md](FRONTEND_INTEGRATION_GUIDE.md)
- [LOCAL_BACKEND_SETUP.md](LOCAL_BACKEND_SETUP.md)

OpenAPI UI is available at `/docs`.

## Database Architecture

PostgreSQL stores:

- Workflow metadata.
- Agreements and versions.
- Founder/AI verdict history.
- Evidence metadata.
- Deadline events.
- Reputation facts.
- Disputes.
- Wallet challenges.
- Transaction index and reconciliation fields.
- Audit history.

Soroban remains authoritative for financial state.

## Authentication

The frontend requests a nonce challenge (`POST /api/auth/challenge`), signs the challenge message with the wallet (SEP-53) or, for wallets without message signing, signs the returned zero-value `transactionXdr`, exchanges the proof at `POST /api/auth/verify` for a bearer token and sends that token on protected routes.

Mutating workflow routes validate bearer identity against role-specific wallet fields. The frontend supports Freighter/Varial, LOBSTR, xBull, Albedo, Rabet, Hana Wallet, Bitget Wallet, OneKey, Klever, Cactus Link and Scopuly via `@creit.tech/stellar-wallets-kit`.

## Stellar Integration

The backend never stores private keys.

State-changing operations produce unsigned XDR and require wallet signing.

Submitted XDR is validated to target the configured contract and operation. Transaction status is read from Stellar RPC.

## AI Verification

Supported providers:

- `none`
- `openai`
- `anthropic`
- `gemini`
- `custom`

No provider is required for backend startup.

Missing credentials produce honest `INCONCLUSIVE` behavior where provider execution is triggered.

The AI provider has no signing key or direct fund movement.

## Evidence Storage

Supported:

- Local filesystem.
- S3/R2-compatible object storage.

Production requires authentication for evidence metadata and file reads; access is limited to the submitter, owner, approver or provider. The global evidence listing requires a child filter in protected mode.
Uploads require the authenticated wallet to be the provider assigned to the child order.

## Production Requirements

Production startup requires:

- `DATABASE_URL` (e.g. Supabase transaction pooler) with TLS (`DATABASE_SSL=true`, optional `DATABASE_CA_CERT`)
- `REDIS_URL` (optional/preferred; e.g. Upstash `rediss://…`; when omitted, production uses PostgreSQL `rate_limit_buckets`)
- Strong `AUTH_TOKEN_SECRET`
- HTTPS Stellar RPC
- Explicit CORS origins
- `EVIDENCE_REQUIRE_AUTH=true`
- `EVIDENCE_STORAGE_BACKEND=s3` with HTTPS S3 endpoint/bucket/credentials (required on Vercel)
- HTTPS AI/S3 endpoints
- `CRON_SECRET` when using the serverless scheduler endpoint `GET /api/cron/deadlines`
- Dedicated operator wallet addresses for manual transaction reconciliation (`TRANSACTION_RECONCILER_ADDRESSES`)

PostgreSQL is an operational dependency in production. Upstash Redis is preferred for distributed rate limiting; if `REDIS_URL` is not configured, the API automatically uses the shared PostgreSQL `rate_limit_buckets` store. Docker is only needed for local development. See `docs/VERCEL_DEPLOYMENT.md` and `docs/SUPABASE_SETUP.md`.

## Known Limitations

1. Contract V1 cannot cryptographically enforce backend agreement or dual-verification gates.
2. Contract V2 is documented and prototype-tested but not implemented or deployed.
3. PostgreSQL workflow writes are not fully transactional across every service.
4. Redis is supported for distributed rate limiting, with a PostgreSQL-backed fallback when `REDIS_URL` is not configured.
5. Live cross-contract settlement and real-wallet funds require manual Testnet procedures.

## Test Commands

```bash
npm --prefix apps/api run build
npm --prefix apps/api run lint
npm --prefix apps/api test
npm --prefix apps/api run db:migrate
npm --prefix apps/api run db:status
npm --prefix apps/api run test:live
cargo test
```

## Independent Frontend Developer Instructions

1. Fork the repository.
2. Run PostgreSQL and Redis from Docker Compose.
3. Copy `.env.example` to `.env`.
4. Apply migrations.
5. Start the API.
6. Use `/docs` and `docs/API_REFERENCE.md`.
7. Implement wallet challenge authentication first.
8. Use unsigned-XDR review and pending-state handling in every financial workflow.
9. Read on-chain/Soroban state as authoritative.
10. Treat V1 dual verification and agreement enforcement as backend coordination, not cryptographic guarantee.
