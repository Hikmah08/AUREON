# AUREON — Contract v2 Technical Review & Recommendation

**Current Deployed Contract (v1 — Preserved Untouched):**
`CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH` (Stellar Testnet)

> No Contract v2 code has been modified or deployed in Phase 3.

---

## Feature-by-Feature Evaluation

| Proposed Feature | Why Needed | Safe Off-Chain? | Needs On-Chain? | Storage / Gas Impact | Backward Compatibility | Recommendation |
|---|---|---|---|---|---|---|
| **Agreement Hash Anchoring** | Proves immutable terms existed prior to work start without revealing private text on-chain. | Partially (DB hash can be rewritten by operator). | **Yes** | +32 bytes (`BytesN<32>`) per child order; minimal rent & CPU. | Additive (`DataKey::Agreement(u64)`); zero change to v1 keys. | **INCLUDE in v2 (Priority 1)** |
| **Mutual Agreement Confirmation** | Prevents owner or provider from unilaterally activating work under disputed terms. | Partially (compromised backend could skip confirmation). | **Yes** | +2 bools (`owner_confirmed`, `provider_confirmed`) + version `u32`. | New functions `propose_agreement`, `confirm_agreement`. | **INCLUDE in v2 (Priority 1)** |
| **Independent Resolver Authorisation** | Stops `parent.owner` from unilaterally resolving disputes against a provider. | **No** (v1 `resolve_dispute` checks `parent.owner.require_auth()`). | **Yes** | +1 `Option<Address>` (`resolver`) per parent/child. | Falls back to `parent.owner` only when `resolver` is `None`. | **INCLUDE in v2 (Priority 1)** |
| **Settlement Tied to Verification Outcomes** | Eliminates direct v1 bypass where `approver` skips dual verification & calls `accept_work` -> `settle_child`. | **No** | **Yes** | +attestation verifier address or M-of-N signer set (e.g. `approver` + `ai_attestor` / `oracle`). | Major state-machine change; requires new contract ID. | **INCLUDE in v2 (Priority 2 — use ed25519 attestation or multisig)** |
| **Partial Settlement** | Allows fair split outcomes during dispute arbitration (e.g. 60% delivered work). | **No** (token transfers must occur atomically inside escrow). | **Yes** | Low storage; extra token transfer & refund accounting invariant checks. | New `DisputeResolution::ReleasePartial(i128)` variant. | **INCLUDE in v2 (Priority 2)** |
| **On-Chain Deadline Enforcement** | Enables trustless timeout escalation using `env.ledger().timestamp()`. | Partially (server UTC sweep works when backend is honest). | **Optional / Yes** | +2 `u64` timestamps (`submission_deadline`, `review_period_secs`) + `Option<u64>`. | Additive fields on `DataKey::Agreement(u64)`. | **INCLUDE basic timestamps in v2 (Priority 2)** |
| **Versioned Agreement Amendments** | Records renegotiated terms without erasing original commitments. | **Yes** (off-chain preserves full JSON diff). | **Hash only** | Storing full versions on-chain is expensive; anchor latest hash + emit events only. | Cheap & scalable. | **HYBRID (full versions off-chain, hash + event on-chain)** |

---

## Upgrade & Migration Strategy

1. **Never overwrite v1:** Keep `CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH` active and readable for historical records (Parent #2, Child #3, Child #4).
2. **Deploy v2 alongside v1:** Introduce a `CONTRACT_VERSION` column on `parent_orders` / `agreements` and route Soroban reads/writes via a registry in `apps/api/src/blockchain/`.
3. **Separate `DataKey` namespace:** Use `DataKey::Agreement(u64)` and `DataKey::VerificationAttestation(u64)` rather than altering `ParentOrder`/`ChildOrder` serialization layouts.
4. **No autonomous AI keys:** For dual verification on-chain, the contract should accept an attested signature from a **designated verification quorum / multisig**—never an unrestricted hot LLM key.
5. **Audit Gate:** Do **not** deploy Contract v2 to Stellar Mainnet without an independent third-party Soroban security audit and full fuzz/property-based invariant testing.
