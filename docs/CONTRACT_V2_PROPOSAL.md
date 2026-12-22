# AUREON Contract v2 Proposal (Non-Breaking Roadmap)

The currently deployed Stellar Testnet contract `CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH` is **preserved untouched**. This document records the exact gaps between v1 and full on-chain enforcement of the Phase 2 protocol.

## Existing v1 Capabilities (Preserved)
- `create_parent`, `create_child`, `fund_parent`, `submit_work`, `accept_work`, `reject_work`, `raise_dispute`, `resolve_dispute`, `settle_child`, `cancel_child`, `refund_parent`, `close_parent`, `get_parent`, `get_child`.
- 38/38 regression tests passing.

## Proposed v2 On-Chain Enhancements (Separate Future Deployment)
1. **Agreement Hash Anchoring & Mutual Confirmation:**
   - Add `agreement_hash: Option<BytesN<32>>`, `agreement_version: u32`, `owner_confirmed: bool`, `provider_confirmed: bool` to `ChildOrder` (or new `DataKey::Agreement(u64)` entry to preserve storage layout).
   - Emit events on `propose_agreement`, `confirm_agreement`, and `activate_agreement`.
2. **Independent Dispute Resolver Role:**
   - Add `resolver: Option<Address>` on `ParentOrder` or `ChildOrder` so `resolve_dispute` does not rely solely on `parent.owner` when independent resolution is required.
3. **Partial Settlement Support:**
   - Allow `resolve_dispute` to specify `ReleasePartial(i128)` while enforcing `payout <= child.budget` and refunding the remainder to the parent escrow pool.
4. **On-Chain Deadline Timestamps:**
   - Store `submission_deadline: u64`, `review_period_secs: u64`, and `submitted_at: Option<u64>` checked against `env.ledger().timestamp()`.
5. **Migration & Compatibility:**
   - Never overwrite v1's deployed contract ID. Deploy v2 to a new Testnet contract ID and expose contract-version routing in `apps/api/src/blockchain/`.
   - Do NOT deploy to Stellar Mainnet without an independent smart contract security audit.
