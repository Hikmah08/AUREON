# AUREON — System Architecture

## Source of Truth
- **Authoritative financial state:** Deployed Soroban smart contract `CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH` on Stellar Testnet.
- **Off-chain index & metadata:** PostgreSQL 16 (migration-managed under `apps/api/src/db/migrations/`). Never treated as financial authority.
- **Off-chain evidence:** Stored outside the chain under `EVIDENCE_STORAGE_DIR` (replaceable with S3/R2 object storage), fingerprinted with SHA-256.

## Components

### 1. Smart Contract (`contracts/aureon_engine`)
- Rust / Soroban SDK 29, `#![no_std]`.
- Persistent storage keys: `DataKey::Parent(u64)`, `DataKey::Child(u64)`.
- Instance storage counters: `DataKey::ParentCounter`, `DataKey::ChildCounter`.
- Authorization enforced on-chain via `require_auth()` for every privileged transition; `settle_child` is permissionless once `Accepted`.

### 2. Backend API (`apps/api`)
- **Framework:** Fastify v5 + TypeScript strict mode (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`).
- **Blockchain layer (`src/blockchain/`):**
  - Uses `@stellar/stellar-sdk` v17 `rpc.Server` (`queryContract`, `getContractInstance`, `simulateTransaction`, `assembleTransaction`, `sendTransaction`, `pollTransaction`, `getTransaction`).
  - Unwraps `RustResult` (`Ok`/`Err`), converts Soroban spec enum objects (`{ tag: "Closed" }`) into strings, serializes `bigint` as strings, and encodes 32-byte `BytesN<32>` hashes as 64-char lowercase hex.
  - Maps `ContractError` codes `1..15` directly to HTTP status codes (`404`, `400`, `409`).
  - Builds **unsigned XDR** transactions for wallet signing; relay endpoint verifies the submitted XDR exclusively targets the configured AUREON contract.
- **Security middleware:** `@fastify/helmet`, strict CORS allowlist, `@fastify/rate-limit`, Zod v4 request validation, multipart size/MIME validation, path traversal checks, log redaction of auth headers/signatures/XDR, ed25519 challenge-response auth (`Keypair.fromPublicKey().verify()`).
- **Interoperability:** MCP JSON-RPC 2.0 (`/api/mcp`, `/api/mcp/tools`) and A2A Agent Card (`/.well-known/agent.json`, `/api/a2a/tasks`).
- **API Docs:** OpenAPI 3.1 Swagger UI at `/docs`.

### 3. Frontend (`apps/web`)
- Next.js 16 (App Router) + React 19 + Tailwind CSS v4 + `lucide-react` + `@stellar/freighter-api`.
- Dedicated routes: `/`, `/orders`, `/orders/[id]`, `/children`, `/agents`, `/evidence`, `/disputes`, `/transactions`, `/interoperability`, `/settings`.
- All mutations pass through `WalletProvider` transaction review modal before requesting a Freighter signature.
