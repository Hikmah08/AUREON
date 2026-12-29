# AUREON — Agent Transaction Assurance Infrastructure

AUREON is the transaction assurance layer for the autonomous economy on **Stellar Soroban**. It connects delegated agent work to programmable financial accountability — covering commercial obligations, escrow-backed funding, evidence hashing, approval/rejection workflows, dispute resolution, automated settlement, refunds, and auditability.

## Architecture

- **`contracts/aureon_engine`** — Deployed Rust / Soroban SDK 29 smart contract (41 host-side regression tests).
  - **Contract ID (Testnet):** `CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH`
  - **USDC Asset (Testnet):** `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`
  - **Native XLM SAC (Testnet):** `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
- **`apps/api`** — Fastify + TypeScript REST API, `@stellar/stellar-sdk` v17 Soroban integration, PostgreSQL migration-based indexing, SEP-53 Ed25519 wallet challenge auth (plus signed-challenge-transaction fallback), SHA-256 off-chain evidence storage (local filesystem or S3-compatible object storage), MCP JSON-RPC 2.0 endpoint, A2A Agent Card, OpenAPI 3.1 docs (`/docs`). Runs locally as a Node server or on Vercel Functions.
- **`apps/web`** — Next.js 16 + React 19 + Tailwind CSS v4 command centre with multi-wallet connectivity (Freighter/Varial, LOBSTR, xBull, Albedo, Rabet, Hana Wallet, Bitget Wallet, OneKey, Klever, Cactus Link, Scopuly via `@creit.tech/stellar-wallets-kit`) and client-side transaction signing.

## Security Principle

The backend **never holds or uses unrestricted private keys**. All state-changing financial operations return unsigned, simulated Soroban XDR transactions that are signed directly in the user's wallet matching the smart contract's required authorization role (`owner`, `approver`, `provider`, or permissionless `settle_child`).

## Cloud Architecture (no Docker in production)

| Component | Production hosting |
|---|---|
| Frontend (`apps/web`) | Vercel project (Root Directory `apps/web`) |
| API (`apps/api`) | Vercel project (Root Directory `apps/api`, Fastify entry `src/server.ts`) |
| PostgreSQL | Supabase (transaction pooler, TLS) |
| Evidence files | S3-compatible storage (Supabase Storage / Cloudflare R2 / AWS S3) |
| Rate limiting | Upstash Redis (`rediss://`, preferred) or Supabase PostgreSQL `rate_limit_buckets` fallback (fail closed) |
| Deadline sweep | Vercel Cron or external scheduler → `GET /api/cron/deadlines` with `CRON_SECRET` |

Docker Compose is only needed for local development. See [`docs/VERCEL_DEPLOYMENT.md`](docs/VERCEL_DEPLOYMENT.md) and [`docs/SUPABASE_SETUP.md`](docs/SUPABASE_SETUP.md).

**Cloud provisioning status:** the Supabase project `monjbojzsetyhpveahsq` (region `eu-west-3`) is provisioned with migrations `001`–`004` applied and the private `aureon-evidence` Storage bucket created (see [`docs/SUPABASE_SETUP.md`](docs/SUPABASE_SETUP.md) §0). Rate limiting uses Upstash Redis when `REDIS_URL` is configured and otherwise falls back to the shared PostgreSQL `rate_limit_buckets` store. The Vercel deployments are **not yet created/live**: they require a Vercel token plus the Supabase database password/pooler URL and Storage S3 access keys (OpenAI and Upstash are optional; see [`docs/VERCEL_DEPLOYMENT.md`](docs/VERCEL_DEPLOYMENT.md) §9).

## Quick Start

### 1. Prerequisites
- Node.js >= 22.12 (tested with v24)
- Rust >= 1.84 + `wasm32v1-none` target (for contract tests/builds)
- Docker Desktop or Docker Engine (local PostgreSQL 16 and Redis only; not used in production)

### 2. Environment Setup
```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

### 3. Local PostgreSQL and Redis
```bash
docker compose up -d postgres redis
npm --prefix apps/api run db:migrate
```
Production requires PostgreSQL (Supabase). PostgreSQL is optional only for explicitly local development. Upstash Redis provides distributed API rate limiting when configured; otherwise production uses the shared PostgreSQL `rate_limit_buckets` store (migration `004`).

### 4. Run Development Servers
```bash
# Terminal 1 — API (http://localhost:4000, docs at /docs)
npm --prefix apps/api run dev

# Terminal 2 — Web Dashboard (http://localhost:3000)
npm --prefix apps/web run dev
```

## Testing & Verification

```bash
# Soroban smart contract regression suite (41 tests)
cargo test

# Backend unit & API tests
npm --prefix apps/api test

# Live read-only Stellar Testnet verification (Parent 2, Child 3, Child 4)
npm --prefix apps/api run test:live

# Production builds
npm --prefix apps/api run build
npm --prefix apps/api run lint
npm --prefix apps/web run lint
npm --prefix apps/web run build

# Frontend unit tests and Playwright E2E (mocked API + wallets, no Testnet funds)
npm --prefix apps/web test
cd apps/web && npx playwright test
```

## Verified Live Testnet Demonstration (Parent #2)
- **Total funded:** `20.00 USDC`
- **Child #3 (settled):** `6.00 USDC`
- **Child #4 (rejected → disputed → resolved ReleasePayment → settled):** `8.00 USDC`
- **Refunded reserve:** `6.00 USDC`
- **Remaining escrow:** `0.00 USDC`
- **Status:** `Closed`

## Documentation
- [PRD](docs/PRD.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Decisions](docs/DECISIONS.md)
- [Security Audit](docs/SECURITY_AUDIT.md)
- [API Reference](docs/API_REFERENCE.md)
- [API Authentication](docs/API_AUTHENTICATION.md)
- [Frontend Integration Guide](docs/FRONTEND_INTEGRATION_GUIDE.md)
- [Local Backend Setup](docs/LOCAL_BACKEND_SETUP.md)
- [Backend Handoff](docs/BACKEND_HANDOFF.md)
- [Vercel + Supabase Cloud Deployment](docs/VERCEL_DEPLOYMENT.md)
- [Supabase PostgreSQL & Storage Setup](docs/SUPABASE_SETUP.md)
