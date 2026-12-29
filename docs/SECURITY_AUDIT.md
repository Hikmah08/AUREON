# AUREON — Phase 3 Security Audit Report

**Scope:** `contracts/aureon_engine`, `apps/api`, `apps/web`, PostgreSQL migrations `001` & `002`, AI verification layer, evidence storage.
**Date:** 2026-12-20
**Status:** Active audit (fixes applied where noted; Contract v1 direct-bypass risk explicitly documented).

---

## Enforcement Boundary Matrix (CRITICAL DISTINCTION)

| Security Rule | Enforced On-Chain (Soroban v1) | Enforced in Backend API | Enforced by AI / Human |
|---|---|---|---|
| `owner` required to create/fund parent, create/cancel child, refund/close parent | **Yes** (`require_auth()`) | Yes (pre-flight check) | N/A |
| `provider` required to submit work & raise dispute | **Yes** (`require_auth()`) | Yes | N/A |
| `approver` required to accept/reject work | **Yes** (`require_auth()`) | Yes | N/A |
| Budget cannot exceed `parent.total_budget` | **Yes** (overflow-checked) | Yes | N/A |
| Duplicate settlement / settlement before `Accepted` blocked | **Yes** | Yes | N/A |
| Disputed child cannot be settled or cancelled | **Yes** | Yes | N/A |
| Mutual Agreement confirmation before activation | **No** (Contract v1) | **Yes** (`agreements.ts`) | Owner + Provider |
| AI + Founder dual verification gate before settlement | **No** (Contract v1) | **Yes** (`verification.ts`) | Founder + AI |
| Independent dispute resolver (owner cannot self-resolve) | **No** (`owner.require_auth()`) | **Yes** (`DISPUTE_RESOLVER_ADDRESSES`) | Authorized resolver |
| On-chain submission / review deadlines | **No** (Contract v1) | **Yes** (server UTC sweep) | Deadline engine |
| Partial dispute settlement | **No** (Contract v1) | Schema/record only | Resolver |

> **IMPORTANT:** Backend API enforcement is a coordination safeguard—it is **NOT** equivalent to smart-contract enforcement. Until Contract v2 is deployed, holders of `parent.approver` or `parent.owner` signing keys can invoke the deployed v1 Soroban contract directly via Stellar RPC.

---

## Findings

### Critical Findings

#### C-1: Direct Soroban Contract v1 Bypass of Dual Verification & Agreement Gates
- **Status:** **Open / Architectural Risk (Expected under preserved v1 contract)**
- **Description:** Because `CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH` is preserved unmodified, a malicious or compromised `parent.approver` can submit `accept_work(child_id)` directly on Stellar Testnet, allowing any account to call `settle_child(child_id)` without completing AUREON's mutual agreement confirmation or dual-verification checks. Similarly, `parent.owner` can call `resolve_dispute` directly, bypassing `DISPUTE_RESOLVER_ADDRESSES`.
- **Mitigation / Fix:** Documented in [CONTRACT_V2_RECOMMENDATION.md](CONTRACT_V2_RECOMMENDATION.md). In v1, operators should use a multisig or escrow-coordinator account as `approver` and clearly label dual-verification gating as coordination-layer enforcement.

#### C-2: Refunded Parent Could Drain Other Parents' Escrow
- **Status:** **Fixed in source; the deployed Testnet contract remains vulnerable until redeployed**
- **Risk:** After `refund_parent`, a parent stayed `Active` with a non-zero `funded_amount`. Its owner could create, accept and settle a new child, and `settle_child` paid it from the contract's pooled token balance, which belongs to other parents.
- **Fix:** `create_child` rejects parents that have been refunded, and `settle_child` rejects any payout above the parent's own `funded - settled - refunded` balance. Both return `InsufficientEscrow` (#16). Regression tests cover both guards.
- **Remaining action:** Deploy the fixed contract, update the configured contract ID, and stop funding orders on the old contract.

---

### High Findings

#### H-1: Unauthenticated AI Verification Trigger (`POST /api/verifications/child/:childId/run-ai`)
- **Status:** **Fixed in Phase 3**
- **Risk:** Anonymous users could repeatedly invoke LLM evaluation endpoints, exhausting API quotas or triggering denial-of-service / billing spikes.
- **Fix:** Added `preHandler: [requireAuth]` to [verification.ts](file:///c:/Users/HP/OneDrive/Desktop/AUREON/apps/api/src/routes/verification.ts), updated [workflowApi.ts](file:///c:/Users/HP/OneDrive/Desktop/AUREON/apps/web/src/lib/workflowApi.ts) and [verification/page.tsx](file:///c:/Users/HP/OneDrive/Desktop/AUREON/apps/web/src/app/verification/page.tsx), and verified `401 UNAUTHORIZED` via automated test.

#### H-2: Evidence Upload Identity Spoofing & Missing Protected-Verify Gate
- **Status:** **Fixed in Phase 3**
- **Risk:** Multipart `submittedBy` field was accepted without verifying it matched the authenticated wallet session, and `POST /api/evidence/:id/verify` did not check `EVIDENCE_REQUIRE_AUTH`.
- **Fix:** Enforced `submittedBy === request.authUser.sub` when authenticated, enforced `EVIDENCE_REQUIRE_AUTH` on upload, download, and verify endpoints in [evidence.ts](file:///c:/Users/HP/OneDrive/Desktop/AUREON/apps/api/src/routes/evidence.ts), and added an automated `401` verification test.

#### H-3: Hardcoded Submission Version in Dispute Resolution Decision Recompute
- **Status:** **Fixed in Phase 3**
- **Risk:** `POST /api/disputes/:childId/resolve-decision` called `recomputeDecision({ submissionVersion: 1 })`, potentially desynchronizing dispute outcomes on resubmitted work (v2+).
- **Fix:** Updated [disputes.ts](file:///c:/Users/HP/OneDrive/Desktop/AUREON/apps/api/src/routes/disputes.ts) to resolve against `Math.max(1, latestChild?.submission_count ?? 1)`.

#### H-4: Evidence Upload by a Non-Provider Wallet
- **Status:** **Fixed during backend handoff**
- **Risk:** An authenticated wallet could submit evidence for another provider's child assignment by setting `submittedBy` to its own wallet.
- **Fix:** Upload now reads the child from Soroban and requires the authenticated wallet and `submittedBy` to match the child provider; a focused regression test covers identity mismatch.

#### H-5: Authenticated User Could Trigger Global Transaction Reconciliation
- **Status:** **Fixed during backend handoff**
- **Risk:** Any valid session could trigger RPC polling and mutations across all pending transaction records.
- **Fix:** The route requires membership in the `TRANSACTION_RECONCILER_ADDRESSES` operator allowlist. An empty list disables manual reconciliation, and malformed configured addresses fail startup configuration parsing.

#### H-6: Public Evidence Metadata and File Access in Production
- **Status:** **Fixed during backend handoff**
- **Risk:** The default local setting allowed unauthenticated access to evidence metadata and downloads if carried into production.
- **Fix:** Production configuration now requires `EVIDENCE_REQUIRE_AUTH=true`; evidence list, child list, metadata, download and integrity routes require authentication and participant authorization. Protected global listings require a child filter.

---

### Medium Findings

#### M-1: Enhanced Dispute Records Bypassed PostgreSQL on Reads
- **Status:** **Fixed in Phase 3**
- **Risk:** `listEnhancedDisputes()` read only `memoryStore.disputes` even when PostgreSQL was connected, risking lost dispute visibility across API restarts.
- **Fix:** Updated [workflowStore.ts](file:///c:/Users/HP/OneDrive/Desktop/AUREON/apps/api/src/db/workflowStore.ts) to read from PostgreSQL `disputes` table when available.

#### M-2: Pre-Signature Dispute Record Creation on `POST /api/disputes/:childId/raise`
- **Status:** **Fixed**
- **Fix:** `POST /api/disputes/:childId/raise` now prepares only the unsigned XDR and dispute metadata. The workflow dispute record and deadline events are persisted only after `/api/transactions/submit` confirms `raise_dispute` with `SUCCESS`.

#### M-3: In-Memory Rate Limiting & Challenge Store Under Multi-Replica Deployments
- **Status:** **Hardened for production / Redis support + PostgreSQL fallback added**
- **Fix:** `REDIS_URL` powers `@fastify/rate-limit` for distributed counters when configured, and production fails fast if a configured Redis endpoint is unreachable. If `REDIS_URL` is omitted in production, the API uses the shared PostgreSQL `rate_limit_buckets` table (migration `004`) with atomic upserts and fails closed if PostgreSQL is unavailable. Wallet challenges no longer fall back to memory when PostgreSQL is configured.
- **Remaining limitation:** Redis/PostgreSQL infrastructure must be independently secured and monitored. Single-instance local development may still use process-local rate limiting.

#### M-4: Header Injection Defense in `Content-Disposition`
- **Status:** **Fixed in Phase 3**
- **Fix:** Stripped `\r`, `\n`, and `"` from download filenames in [evidence.ts](file:///c:/Users/HP/OneDrive/Desktop/AUREON/apps/api/src/routes/evidence.ts).

---

### Low Findings

#### L-1: Insecure `http://` Endpoints Allowed for S3 / Custom AI Providers
- **Status:** **Fixed in Phase 3**
- **Fix:** Production config validation in [env.ts](file:///c:/Users/HP/OneDrive/Desktop/AUREON/apps/api/src/config/env.ts) now rejects non-HTTPS `S3_ENDPOINT` and `AI_VERIFICATION_BASE_URL` values, plus wildcard `CORS_ORIGINS`.

#### L-2: `@stellar/freighter-api` v6.0.2 Deprecation Notice
- **Status:** **Accepted / Tracked (ADR-008)**
- **Mitigation:** All wallet calls are isolated inside `WalletProvider.tsx` for clean future migration to `@stellar/varial-sdk`.

#### L-3: SQL Injection, Path Traversal, Secret Handling & AI Isolation Audit
- **SQL injection:** All PostgreSQL queries use parameterized `$1..$N` placeholders. **Pass.**
- **Path traversal:** Storage keys validated strictly against UUID+ext regex and resolved under `EVIDENCE_STORAGE_DIR` prefix check. **Pass.**
- **Secrets & logs:** Fastify redacts `authorization`, `x-api-key`, `x-goog-api-key`, `signature`, `signedXdr`, and `apiKey`. Zero private keys held in backend or database. **Pass.**
- **AI prompt isolation:** `buildStrategyUserPrompt()` structurally omits founder verdicts and secrets (verified by automated test). **Pass.**
- **Transaction XDR relay:** `/api/transactions/submit` rejects any transaction invoking a contract other than `STELLAR_CONTRACT_ID`. **Pass.**

---

## Final Implementation Pass — Remaining Trust Boundaries

- **Parent Order asset intent:** The API now requires an expiring wallet signature bound to the signed `create_parent` transaction hash, network, contract, asset code, and configured token address. Wallets without message signing use a signed, non-Soroban challenge transaction. This protects API-relayed creation; it does not add asset metadata to the deployed v1 contract.
- **Transaction submission:** The relay derives operation data from signed XDR and validates the authenticated signer, order participants, selected asset, and settlement eligibility before submission. This remains an API control and is not a substitute for contract enforcement.
- **Deliverables:** Marketplace submissions are linked to task, child order, evidence history, and founder feedback. Upload and retrieval authorization remain backend-enforced.
- **Database access:** Follow-up production verification on 2026-12-29 confirmed migrations 001–008 were recorded, migration 007/008 expected columns were present, RLS was enabled on all checked public tables, and broad grants to `PUBLIC`, `anon`, and `authenticated` were revoked. The production API subsequently reported `database.connected: true`. This verification is limited to the public tables checked and does not establish policy correctness for unchecked tables.
- **Unresolved critical risk:** Deployed contract v1 still permits a direct `settle_child` invocation after on-chain acceptance without founder-plus-AI approval. It blocks settlement while a child is disputed, but the API gate can be bypassed by direct Soroban invocation. The v2 crypto prototype is not integrated with settlement, and no attestor quorum/key bootstrap has been approved. Do not represent dual verification as trustlessly enforced on-chain or deploy a settlement change without the approved trust policy, a new contract ID, and an independent contract review.

**Final verdict: NOT READY for production deployment on preserved V1.** Follow-up production database verification confirmed migrations 001–008 and the checked-table RLS/grant lockdown. The direct settlement bypass and deployed refunded-parent pooled-escrow risk remain unresolved; the database verification does not mitigate those contract-level risks.

---

## Stellar Hacks Full Orbit Submission Readiness Pass

**Date:** 2026-12-29

### Deployment and configuration status
- Preserved deployed V1 contract: `CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH`.
- Testnet USDC SAC: `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`.
- Testnet native XLM SAC: `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`.
- The current XLM/USDC support is API and database metadata support on top of the preserved V1 contract. It is not a new or upgraded contract deployment.
- Follow-up production verification confirmed migrations 001–008 were recorded; migrations 007 and 008 were recorded and their expected columns verified. RLS was enabled on all checked public tables, broad grants to `PUBLIC`, `anon`, and `authenticated` were revoked, and the production API subsequently reported `database.connected: true`.

### Confirmed controls
- XDR submission uses the signed transaction as the source of truth for operation arguments and signer identity.
- Parent creation requires an expiring wallet-signed asset intent bound to transaction hash, network, contract ID and configured asset contract.
- Settlement preparation fails closed when no active agreement, no eligible decision, unresolved dispute, or mismatched participants exist.
- Evidence uploads require the authenticated assigned provider and evidence records are versioned.
- Marketplace listings remain public while account-scoped order and transaction routes require authentication.
- Production migrations 001–008 are recorded. Migration 008's lockdown was verified on the checked public tables; this does not establish policy correctness for tables that were not checked.

### Submission blocker
The deployment does not yet have a contract-level founder-plus-AI settlement gate. The API gate is coordination-layer protection only. A direct caller that controls the approver or uses `settle_child` after `accept_work` can bypass the backend dual-verification result on the preserved V1 contract. This is a disclosed architectural limitation, not an implementation defect that can be safely fixed without a new contract deployment.
