# AUREON Local Backend Setup

> Docker is used **only** for local PostgreSQL and Redis. For the production cloud topology (Vercel frontend + Vercel API + Supabase PostgreSQL/Storage + Upstash Redis + scheduler) see [`VERCEL_DEPLOYMENT.md`](VERCEL_DEPLOYMENT.md) and [`SUPABASE_SETUP.md`](SUPABASE_SETUP.md).

## Prerequisites

- Node.js 22.12 or newer
- npm
- Docker Desktop or Docker Engine
- Rust 1.84 or newer only for contract testing

## 1. Configure Environment

```bash
cd C:\Users\HP\OneDrive\Desktop\AUREON
copy apps\api\.env.example apps\api\.env
```

Never commit `apps/api/.env`.

Minimum local configuration:

```dotenv
NODE_ENV=development
PORT=4000
STELLAR_NETWORK=testnet
DATABASE_URL=postgresql://aureon:aureon_dev_password@localhost:5432/aureon
REDIS_URL=redis://localhost:6379
AUTH_TOKEN_SECRET=replace-with-a-local-random-secret-of-at-least-32-chars
EVIDENCE_STORAGE_BACKEND=local
EVIDENCE_STORAGE_DIR=./storage/evidence
AI_VERIFICATION_PROVIDER=none
TRANSACTION_RECONCILER_ADDRESSES=
```

## 2. Start PostgreSQL and Redis

```bash
docker compose up -d postgres redis
docker ps
```

Redis is optional for single-instance local development, but production requires it.

## 3. Apply Migrations

```bash
npm --prefix apps/api run db:migrate
npm --prefix apps/api run db:status
```

Do not run rollback unless intentionally reverting a migration.

## 4. Start API

```bash
npm --prefix apps/api run dev
```

API:

- `http://localhost:4000`
- Health: `http://localhost:4000/api/health`
- OpenAPI UI: `http://localhost:4000/docs`

## 5. Verify Wallet Authentication

Request a challenge:

```bash
curl -X POST http://localhost:4000/api/auth/challenge \
  -H "Content-Type: application/json" \
  -d "{\"walletAddress\":\"G...\"}"
```

Verify with a wallet signature and then use the returned bearer token.

## 6. Run Tests

```bash
npm --prefix apps/api run build
npm --prefix apps/api run lint
npm --prefix apps/api test
npm --prefix apps/api run test:live
cargo test
npm --prefix apps/web run build
```

The live Stellar command is read-only and does not spend Testnet funds.

## 7. Data and Storage

- PostgreSQL stores workflow metadata, audit records and transaction indexes.
- Soroban is authoritative for on-chain financial state.
- Local evidence is stored under `apps/api/storage/evidence`.
- S3/R2 evidence storage is supported through environment variables.

## 8. Production Checks

Production startup requires:

- `DATABASE_URL`
- `REDIS_URL`
- Strong `AUTH_TOKEN_SECRET`
- HTTPS Stellar RPC
- Explicit CORS origins
- HTTPS custom AI/S3 endpoints
- `EVIDENCE_REQUIRE_AUTH=true` for private evidence access
- Configure `TRANSACTION_RECONCILER_ADDRESSES` with dedicated operator wallets before using the manual reconciliation route.
