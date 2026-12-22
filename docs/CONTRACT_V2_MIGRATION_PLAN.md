# AUREON Contract V2 Migration Plan

**Status:** Design only  
**Deployment:** No action authorized by this document

## 1. Migration Principle

Contract V1 remains deployed and historical. Contract V2 is deployed alongside V1 under a new contract ID.

Do not:

- Upgrade or overwrite V1.
- Reuse V1 instance keys in incompatible storage layouts.
- Transfer V1 escrow automatically.
- Spend existing V1 funds during migration.
- Treat backend PostgreSQL records as cryptographic authority.

## 2. Target Routing Model

Add a backend contract registry with:

```text
network
contract_version
contract_id
status
historical_only
read_enabled
write_enabled
introduced_at
```

The registry must route by parent/child `contract_version`, not by a global switch alone.

## 3. Database Migration Requirements

Add columns to workflow and index tables:

- `contract_version`
- `contract_id`
- `agreement_version`
- `agreement_hash`
- `submission_version`
- `evidence_hash`
- `verification_state`
- `founder_attestation_id`
- `ai_attestation_id`
- `dispute_resolver_id`
- `settlement_replay_key`

No existing V1 row should be rewritten to claim V2 verification.

Add constraints only after verifying existing values.

## 4. Historical V1 Preservation

Maintain V1 for:

- Live read of existing parents
- Live read of existing children
- Evidence/audit history
- Existing settlement and dispute records
- Financial accounting of Parent #2 and existing demonstrations

V1 reads continue to use:

`CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH`

No V1 state is automatically copied into V2. A V2 migration is a new workflow with explicit authorization.

## 5. Migration Phases

### Phase 0: Design freeze

- Finalize canonical agreement encoding.
- Finalize attestation encoding.
- Finalize storage structures.
- Complete threat model and independent review.
- Add no contract code before approval.

Exit criteria:

- Architecture review signed off.
- Contract V2 function and state design approved.
- Test matrix approved.

### Phase 1: Contract implementation

Implement V2 in a separate contract crate or isolated workspace member.

Preserve V1 source unchanged.

Exit criteria:

- Host tests pass.
- No direct-settlement bypass exists.
- No private key storage exists.
- Independent security review completes.

### Phase 2: Testnet deployment

Deploy V2 only after:

- Independently audited code
- Controlled Testnet funds
- Explicit test identities
- Verified attestor threshold keys
- Verified resolver allowlist

Record the new contract ID and do not overwrite the V1 ID.

### Phase 3: Backend integration

Add V2 support behind an explicit contract version field:

- Agreement proposal
- Party confirmation
- On-chain anchor
- Founder attestation
- AI attestation
- Settlement eligibility
- Resolver routing

Keep V1 routes for historical and existing operations.

### Phase 4: Frontend integration

Add:

- Contract version labels
- V1 read-only historical badges
- V2 active workflow controls
- On-chain state confirmation
- Proposal/confirmation UI
- Attestation status
- Resolver status

No existing V1 workflow UI should silently invoke V2 or switch contract IDs.

### Phase 5: Controlled Testnet demonstration

Run a complete V2 lifecycle using controlled wallet identities:

1. Create V2 parent.
2. Create V2 child.
3. Propose agreement.
4. Confirm owner.
5. Confirm provider.
6. Anchor and fund.
7. Submit evidence.
8. Submit founder verdict.
9. Submit AI attestation.
10. Evaluate matching approval.
11. Attempt settlement.
12. Verify accounting.

Also test:

- Inconclusive AI
- Matching rejection
- Conflict
- Dispute
- Independent resolver
- Partial settlement
- Cancellation
- Refund
- Closure
- Replay attempts

### Phase 6: Production decision

Mainnet deployment requires:

- Third-party audit
- Fuzz/property testing
- Key ceremony
- Monitoring
- Incident response
- Migration rollback
- Operator runbooks
- Independent resolver operational review

## 6. V1 to V2 Data Mapping

### V1 parent to V2 parent

V1 parent state may be read, but cannot be moved to V2 escrow unless a new V2 parent is created and funded.

Required mapping:

- Owner
- Approver/founder
- Token
- Budget
- Existing accounting as historical summary

Do not assume V1 parent #2 is a V2 parent.

### V1 child to V2 child

V1 child state may be retained as historical.

V2 requires a new:

- Agreement
- Agreement hash
- Active version
- Founder verifier policy
- AI attestor policy
- Submission state

No historical V1 acceptance may be converted into V2 dual-verification eligibility.

### V1 agreements

Existing backend-only agreement records remain backend/V1 coordination records.

They are not cryptographically active under V2 unless:

- Reanchored under V2.
- Both participants confirm.
- Funding is established under V2.
- A V2 child is created.

## 7. Backend Migration Changes

Add contract routing to:

- Parent creation
- Child creation
- Funding
- Evidence submission
- Founder review
- AI attestation
- Dispute preparation
- Settlement
- Cancellation
- Refund
- Closure

Keep separate:

- V1 historical readers
- V2 state machines
- V1/V2 transaction hashes
- Contract/version metadata

Do not replace V1 route behavior globally until V2 state is complete.

## 8. Frontend Migration Changes

Add:

- Contract version to order detail
- V1 historical mode
- V2 confirmation controls
- V2 attestation status
- V2 resolver status

Disable V1 settlement controls that lack V2 state only if the UI is migrated to V2.

V1 historical pages remain viewable.

## 9. Replay and Idempotency

The migration must preserve:

- Agreement version uniqueness
- Parent/child uniqueness per contract
- Unique attestation nonce
- Unique settlement replay key
- Unique dispute resolution key
- Unique AI job key
- Unique XDR submission hash

Database duplicate constraints must remain separate from on-chain replay protection.

## 10. Test Requirements

### Host unit tests

- Agreement proposal and confirmation
- Amendment version preservation
- Funding before confirmation rejection
- Founder/AI matrix
- Attestor threshold
- Attestation expiry
- Replay key reuse
- Resolver allowlist
- Matching rejection
- Inconclusive approval rejection
- Conflict dispute
- Partial settlement
- Cancellation accounting
- Refund accounting
- Close accounting
- Unauthorized owner/provider/approver/resolver calls

### Property tests

Properties to prove:

- Funded balance equals accounting state.
- Settlement increases settled amount exactly once.
- Refund cannot exceed remaining balance.
- Closed parent has no open obligations.
- Child has only one settled state.
- Agreement hash cannot change after both confirmations.
- Resolution cannot change twice.
- Replay keys cannot be reused.
- Matching rejection does not transfer funds.

### Integration tests

- V1 remains readable.
- V2 is routed by contract version.
- Backend can prepare all V2 XDR.
- Frontend reflects on-chain state.
- PostgreSQL reconciliation handles success/failure.
- Direct V2 calls are rejected as appropriate.
- No AI private key is in runtime or database.

### Testnet tests

- Complete happy path
- Owner/provider confirmation mismatch
- Direct approver bypass attempt
- Direct settle attempt
- Direct owner dispute override attempt
- AI inconclusive
- AI timeout
- Founder timeout
- Conflict
- Independent resolver release
- Independent resolver uphold
- Partial settlement
- Revision and reassessment
- Replay duplicate
- Refund and closure

## 11. Rollback

Before deployment, define:

- V2 contract disable mechanism
- Feature flag for V2 routing
- V1 read-only fallback
- Backend reconcile mode
- Emergency pause authority
- Resolver/attestor key rotation procedure
- Incident communication procedure

Rollback must not:

- Rescind settled funds.
- Delete historical records.
- Rewrite V1 state.
- Double-refund or double-settle.
- Move V2 balances back to V1.

## 12. Go/No-Go Criteria

Proceed only when:

- Contract V1 bypass is closed for V2.
- Independent audit is complete.
- All attestor and resolver identities are verified.
- On-chain invariants pass fuzz/property tests.
- Backend and frontend routing are complete.
- PostgreSQL reconciliation is deterministic.
- Worker refund and dispute protections pass.
- Historical V1 operations remain readable.
- Controlled Testnet funds and identities are available.
