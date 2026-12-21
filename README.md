# AUREON — Agent Transaction Assurance Infrastructure

AUREON is the transaction assurance layer for the autonomous economy on **Stellar Soroban**. It connects delegated agent work to programmable financial accountability — covering commercial obligations, escrow-backed funding, evidence hashing, approval/rejection workflows, dispute resolution, automated settlement, refunds, and auditability.

## Architecture

- **`contracts/aureon_engine`** — Deployed Rust / Soroban SDK 29 smart contract (38 regression tests).
  - **Contract ID (Testnet):** `CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH`
  - **USDC Asset (Testnet):** `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`
- **`apps/api`** — Fastify + TypeScript REST API, `@stellar/stellar-sdk` v17 Soroban integration, PostgreSQL migration-based indexing, ed25519 wallet challenge auth, SHA-256 off-chain evidence storage, MCP JSON-RPC 2.0 endpoint, A2A Agent Card, OpenAPI 3.1 docs (`/docs`).
- **`apps/web`** — Next.js 16 + React 19 + Tailwind CSS v4 command centre with Freighter wallet connectivity and client-side transaction signing.

## Security Principle

The backend **never holds or uses unrestricted private keys**. All state-changing financial operations return unsigned, simulated Soroban XDR transactions that are signed directly in the user's wallet (e.g., Freighter) matching the smart contract's required authorization role (`owner`, `approver`, `provider`, or permissionless `settle_child`).

## Quick Start

### 1. Prerequisites
- Node.js >= 22.12 (tested with v24)
- Rust >= 1.84 + `wasm32v1-none` target (for contract tests/builds)
- Docker (optional, for local PostgreSQL 16)

### 2. Environment Setup
```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

### 3. Optional PostgreSQL Indexer
```bash
docker compose up -d postgres redis
npm --prefix apps/api run db:migrate
```
Production requires PostgreSQL and Redis. PostgreSQL is optional only for explicitly local development. Redis provides distributed API rate limiting when configured.

### 4. Run Development Servers
```bash
# Terminal 1 — API (http://localhost:4000, docs at /docs)
npm --prefix apps/api run dev

# Terminal 2 — Web Dashboard (http://localhost:3000)
npm --prefix apps/web run dev
```

## Testing & Verification

```bash
# Soroban smart contract regression suite (38 tests)
cargo test

# Backend unit & API tests
npm --prefix apps/api test

# Live read-only Stellar Testnet verification (Parent 2, Child 3, Child 4)
npm --prefix apps/api run test:live

# Production builds
npm --prefix apps/api run build
npm --prefix apps/web run lint
npm --prefix apps/web run build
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
