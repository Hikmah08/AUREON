# AUREON — Architecture & Engineering Decisions

## ADR-001: Preserve Deployed Soroban Contract
- **Decision:** Keep contract `CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH` untouched and unmodified.
- **Rationale:** It already passed 38 regression tests and processed the live Parent #2 lifecycle. Enumeration of orders is performed read-only by inspecting `ParentCounter` and `ChildCounter` in contract instance storage via `rpc.Server.getContractInstance()`.

## ADR-002: Non-Custodial Transaction Preparation
- **Decision:** The backend only prepares, simulates, and assembles **unsigned** Soroban transaction XDRs. Signing occurs exclusively client-side in Freighter (or an authorized external wallet).
- **Rationale:** Eliminates backend private key exposure and ensures on-chain `require_auth()` guarantees remain uncompromised. The `/api/transactions/submit` relay additionally restricts submitted transactions to invocations targeting the configured AUREON contract ID.

## ADR-003: `@stellar/stellar-sdk` v17 Read Decoding
- **Decision:** Keep `server.queryContract()` (supported in v17.5.0) wrapped with explicit `RustResult` unwrapping, enum `{ tag }` normalization, `bigint`-safe string serialization, and Zod schema validation.
- **Rationale:** Earlier code returned raw `Ok` wrapper objects and crashed the frontend on `{ tag: "Closed" }` enum objects. Verified live against Stellar Testnet Parent #2, Child #3, and Child #4.

## ADR-004: Wallet SDK Choice
- **Decision:** Integrate `@stellar/freighter-api` v6.0.2.
- **Note:** npm marks `@stellar/freighter-api` deprecated in favor of `@stellar/varial-sdk` for future features while bug fixes continue. Migration to `@stellar/varial-sdk` can be evaluated post-MVP.

## ADR-005: PostgreSQL as Indexer, Not Financial Authority
- **Decision:** Use migration-managed PostgreSQL (`001_initial_schema.sql` / `.down.sql`) for metadata, agent registry, evidence indexing, notifications, and audit logs. Graceful degradation keeps authoritative Soroban reads working when `DATABASE_URL` is unset.

## ADR-006: Scoped AI Interoperability
- **Decision:** MCP write tools return unsigned XDR only. AI agents may discover tasks, inspect budgets, and draft evidence submissions, but never hold signing authority.

## ADR-007: Phase 2 Dual Verification & Agreement Architecture
- **Decision:** Implement the Agreement Engine, Dual Verification Engine (Founder + AI), Decision Matrix, Deadline/Timeout Engine, Enhanced Disputes, and Reputation Facts in the backend coordination layer while preserving the deployed Soroban contract untouched.
- **Rationale:** Avoids breaking existing live Parent #2 state and 38 regression tests. Settlement preparation (`POST /api/children/:childId/settle`) enforces all dual-verification and dispute checks before emitting an unsigned XDR. See [CONTRACT_V2_PROPOSAL.md](CONTRACT_V2_PROPOSAL.md) for future on-chain v2 migration.

## ADR-008: Freighter SDK Migration Path
- **Note:** `@stellar/freighter-api` v6.0.2 is used and verified working in Next.js 16. npm logs a deprecation warning pointing to `@stellar/varial-sdk` for future features while bug fixes continue. Migration plan: encapsulate all wallet calls inside `apps/web/src/components/WalletProvider.tsx` (already isolated to a single file) so swapping to `@stellar/varial-sdk` requires no changes to page components.
