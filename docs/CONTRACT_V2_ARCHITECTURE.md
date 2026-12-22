# AUREON Contract V2 Architecture

**Status:** Design only  
**Deployment:** Not implemented and not deployed  
**Preserved V1 contract:** `CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH`

> The text is a deployment-ready specification, but this document does not authorize implementation or Testnet/Mainnet deployment. Contract V1 remains the existing deployed implementation.

## 1. Design Goals

Contract V2 moves the following rules from backend coordination into Soroban enforcement:

1. Owner and provider must confirm the same agreement version and hash.
2. Funding cannot occur before the agreement is confirmed.
3. Work cannot be submitted or reviewed unless the active agreement and funding state are valid.
4. Settlement requires valid, unexpired founder and verification-authority attestations.
5. AI output is not a signing authority.
6. Conflicting or inconclusive verdicts block settlement.
7. Matching rejection does not confiscate provider funds.
8. Dispute resolution requires an independently configured resolver.
9. Financial transitions are replay-protected and atomically validated.
10. Historical V1 data remains readable and is never overwritten.

V2 may coexist with V1. It must use a new contract ID and must not change or redeploy V1.

## 2. V1 Operation Inventory

| V1 function | Required authorization | V1 on-chain rule | V2 disposition |
|---|---|---|---|
| `create_parent` | Owner | Positive budget | Owner creates a pending/active project with a configured approver and optional verifier policy |
| `create_child` | Owner | Budget limit | Owner creates child only while parent and agreement preconditions permit it |
| `fund_parent` | Owner | Exact parent budget, not already funded | Requires confirmed agreement coverage and allowed token |
| `submit_work` | Provider | Child Created/Rejected, parent funded | Requires active agreement and valid submission deadline |
| `accept_work` | Approver | Child Submitted | Replaced: approver founder verdict is authenticated by attestation |
| `reject_work` | Approver | Child Submitted | Replaced: founder verdict with revision/dispute semantics |
| `raise_dispute` | Provider | Child Rejected | Requires provider authorization and a valid dispute-raise deadline/state |
| `resolve_dispute` | Owner | Child Disputed | Replaced: independent resolver authorization |
| `settle_child` | Permissionless after accept | Child Accepted | Requires eligible verification state and attestation replay protection |
| `cancel_child` | Owner | Created/Rejected only | Requires owner authorization and exact state policy |
| `refund_parent` | Owner | No open children | Requires all unsettled obligations accounted and no open dispute |
| `close_parent` | Owner | No open children and fully accounted funds | Requires complete accounting invariant |
| `get_parent` | None | Read | Preserve read compatibility |
| `get_child` | None | Read | Preserve read compatibility |

V1 `accept_work` and `settle_child` are the direct bypass path described in the security audit. V2 must remove settlement eligibility from a standalone approver action.

## 3. Proposed V2 State Machine

### 3.1 Parent state

```text
Created
  -> FundingRequired
  -> Funded
     -> Active
        -> Closing
           -> Closed
```

Rules:

- `Created`: parent exists, no guaranteed funding.
- `FundingRequired`: at least one child agreement requires funding.
- `Funded`: escrow is deposited and exact accounting is established.
- `Active`: at least one active child obligation.
- `Closing`: no open children or disputes and no pending allocation.
- `Closed`: settled plus refunded plus any canceled allocation equals funded amount.

### 3.2 Child state

```text
Created
  -> AgreementProposed
  -> AgreementConfirmed
  -> AgreementActive
  -> Submitted
     -> VerificationPending
        -> MatchingApproved
           -> SettlementEligible
              -> Settled
        -> MatchingRejected
           -> RevisionRequested
              -> Submitted
           -> Disputed
              -> ResolvedRelease
                 -> SettlementEligible
                 -> Settled
              -> ResolvedUphold
                 -> RejectedFinal
              -> ResolvedPartial
                 -> PartiallySettled
        -> ConflictingVerdict
           -> Disputed
        -> Inconclusive
           -> HumanReview
              -> MatchingApproved
              -> MatchingRejected
              -> Disputed
  -> Cancelled
```

The state machine must be explicit on-chain. It must not infer settlement eligibility only from database status.

### 3.3 Agreement state

```text
Draft
  -> Proposed
     -> ModificationRequested
        -> Proposed
     -> OwnerConfirmed
        -> ProviderConfirmed
           -> Confirmed
              -> Funded
                 -> Active
     -> ProviderConfirmed
        -> OwnerConfirmed
           -> Confirmed
              -> Funded
                 -> Active
  -> AmendmentProposed
     -> AmendmentConfirmed
        -> Active
     -> AmendmentRejected
        -> ActivePreviousVersion
  -> Cancelled
```

An amendment starts from an existing active version. Until both parties confirm the amendment:

- The previous active version remains active.
- The proposed version is not used for settlement.
- Its budget, deadline or acceptance criteria cannot affect the on-chain state.
- An owner or provider cannot silently change the previous version.

### 3.4 Dispute state

```text
None
  -> Open
     -> EvidenceWindow
        -> ResolverReview
           -> ResolvedRelease
           -> ResolvedUphold
           -> ResolvedPartial
     -> AutoEscalated
        -> ResolverReview
  -> Closed
```

## 4. Authorization Matrix

| Operation | Required authorization | Additional on-chain condition |
|---|---|---|
| `create_parent_v2` | Owner `require_auth()` | Valid budget and verifier/resolver configuration |
| `configure_verifiers` | Owner or contract administrator policy | Valid verifier set, threshold and expiry configuration |
| `propose_agreement` | Owner or assigned provider | Valid canonical hash and version |
| `confirm_agreement` | Current owner or current provider | Party has not already confirmed the same hash |
| `anchor_agreement` | Owner or provider | Both confirmations exist and hash matches |
| `fund_parent` | Owner | Agreement confirmations exist and funding amount matches state |
| `create_child_v2` | Owner | Available budget, confirmed agreement, provider address and valid child state |
| `submit_work` | Provider | Agreement active, child submitted/revision state, deadline valid |
| `submit_founder_verdict` | Founder/approver wallet | Signed attestation or authenticated attested verdict envelope |
| `submit_ai_verdict` | Verification authority service | AI result attested by a non-AI verifier key/quorum |
| `raise_dispute` | Provider | Matching rejection, conflict or authorized escalation state |
| `resolve_dispute` | Independent resolver allowlist | Dispute open and resolver policy permits exact outcome |
| `settle_child` | Permissionless, or optional designated settlement relayer | Eligible state plus valid attestation set |
| `cancel_child` | Owner | Only unsubmitted or policy-allowed state |
| `refund_parent` | Owner | No open disputes/children and remaining escrow is fully accounted |
| `close_parent` | Owner | Settled/refunded/cancelled totals equal funded amount |

## 5. Agreement Hash and Version Specification

The agreement hash anchors the human-readable agreement into the contract.

### 5.1 Canonical envelope

The contract should receive and verify a 32-byte hash over a canonical encoding containing:

- Domain separator: `AUREON/AGREEMENT/V2`
- Contract network identifier
- Parent ID
- Child ID
- Agreement version
- Owner address
- Provider address
- Approver/founder address
- Payment asset contract
- Budget stroops
- Submission deadline
- Review period
- Revision allowance and revision window
- Verification category
- Verification configuration
- Dispute policy
- Acceptance criterion list
- Deliverable list
- Canonical title and description

The exact off-chain serialization must be published and tested in the shared backend package.

### 5.2 On-chain storage

Store only the hash and policy summary on-chain:

```rust
pub struct AgreementV2 {
    parent_id: u64,
    child_id: u64,
    owner: Address,
    provider: Address,
    approver: Address,
    resolver_policy: ResolverPolicy,
    current_version: u32,
    active_version: Option<u32>,
    latest_hash: BytesN<32>,
    active_hash: Option<BytesN<32>>,
    owner_confirmed_version: Option<u32>,
    owner_confirmed_hash: Option<BytesN<32>>,
    provider_confirmed_version: Option<u32>,
    provider_confirmed_hash: Option<BytesN<32>>,
    status: AgreementStatus,
    submission_deadline: u64,
    review_deadline: Option<u64>,
    revision_deadline: Option<u64>,
}
```

Full text remains in PostgreSQL/evidence storage and must map one-to-one to the canonical hash.

### 5.3 Confirmation rules

- A party may confirm only the current version.
- A party may confirm only once per version.
- The hash in the confirmation must equal the active proposal hash.
- Confirmation is role-bound and address-bound.
- A confirmation cannot amend the version.
- Two matching confirmations activate the version.
- Adding or changing a field creates a new version.
- A party cannot replace the previous active version until the amendment is confirmed.

## 6. Verification Attestation Design

### 6.1 Canonical verification envelope

Every verdict attestation must cover:

- Domain separator: `AUREON/VERDICT/V2`
- Contract ID
- Chain/network identifier
- Child ID
- Submission version
- Evidence SHA-256
- Agreement hash
- Verdict: `Approved`, `Rejected`, `Inconclusive`
- Confidence or 0 for inconclusive
- Evaluation digest
- Deadline or sequence used
- Issued-at timestamp
- Expiry timestamp
- Attester role
- Unique nonce or attestation ID

### 6.2 Founder verdict

The founder/approver is a real Stellar signing address.

The founder:

1. Reviews the original acceptance criteria.
2. Signs or authorizes a canonical verdict envelope.
3. Calls `submit_founder_verdict`.
4. The contract verifies founder address, nonce, hash, submission version and expiry.

A founder verdict is independent of the AI verdict. The founder's signature does not grant settlement authority on its own.

### 6.3 AI verdict

The AI provider has no private Stellar key and no direct contract function.

Recommended mechanism:

1. AI provider evaluates the evidence and original criteria.
2. Backend receives an untrusted provider result.
3. Backend stores a canonical evaluation digest.
4. A designated verification attestor service validates provider metadata and result format.
5. The verification attestor signs a verdict envelope as `AI_VERIFICATION_AUTHORITY`.
6. The contract verifies the attestor key/quorum.

The AI provider can produce malicious or false output, but it cannot:

- Sign the attestation itself.
- Transfer funds.
- Reassign verdict authority.
- Approve settlement.
- Modify agreement terms.

If the attestor service is compromised, it can attest verdicts but cannot call arbitrary financial functions unless explicitly given a separate wallet role. Use 2-of-N verification keys for stronger assurance.

### 6.4 Verification policy

```rust
pub struct VerificationPolicy {
    founder_address: Address,
    ai_attestor_keys: Vec<Address>,
    ai_attestor_threshold: u32,
    require_inconclusive_human_review: bool,
    attestation_expiry_seconds: u64,
    max_submission_version: u32,
}
```

The contract stores only public verification keys, never private AI or attestor secrets.

## 7. Dual-Verification State Rules

The contract evaluates:

| Founder | AI | Result |
|---|---|---|
| Approved | Approved | Settlement eligible |
| Approved | Rejected | Conflict -> dispute |
| Approved | Inconclusive | Human review required |
| Rejected | Approved | Conflict -> dispute |
| Rejected | Rejected | Matching rejection -> revision or dispute |
| Rejected | Inconclusive | Human review required |
| Inconclusive | Approved | Human review required |
| Inconclusive | Rejected | Human review required |
| Inconclusive | Inconclusive | Human review required |

Matching approvals make settlement eligible.

Matching rejections:

- Do not refund or confiscate automatically.
- Place the child in `RevisionRequested` or allow provider dispute.
- Preserve provider escrow.
- Require a new submission version for reassessment.

Inconclusive AI results never independently approve settlement.

## 8. Dispute and Resolver Model

Dispute conditions include:

- Founder/AI conflict
- Founder or AI timeout escalation
- Provider challenge after rejection
- Evidence insufficiency requiring independent review

The parent or agreement stores a resolver policy:

```rust
pub struct ResolverPolicy {
    resolvers: Vec<Address>,
    threshold: u32,
    require_independent_from_owner_and_provider: bool,
    evidence_deadline: u64,
    resolution_deadline: u64,
    allow_partial: bool,
}
```

Rules:

- Owner cannot resolve when `require_independent...` is true.
- Provider cannot resolve.
- Approver/founder cannot necessarily resolve unless separately included in the resolver set.
- Resolver address must be in the configured allowlist.
- Threshold resolution must use replay-protected resolver attestations.
- A duplicate or stale resolution is rejected.
- Partial settlement is supported only if policy allows it.

## 9. Settlement Replay Protection

Before settlement, the contract verifies:

- Child in `SettlementEligible` or approved dispute resolution state.
- Agreement version is active and hash matches.
- Evidence hash matches submitted evidence.
- Submission version matches stored submission.
- Founder attestation is valid and unexpired.
- AI attestation threshold is met.
- AI is not inconclusive.
- Verdict combination is matching approval or valid resolver release.
- No open dispute.
- Parent is funded.
- Allocated and settled budgets reconcile.
- Child has not already been settled.
- The replay key is not consumed.

Replay key format:

```text
contract_id || child_id || submission_version || evidence_hash || active_agreement_hash
```

The contract stores a consumed/reconciliation record or uses terminal child state for single settlement. Both are required for auditability: terminal state prevents second settlement, while a used-attestation set prevents the same verdict payload being replayed with changed on-chain context.

## 10. Financial Function Specifications

### `fund_parent_v2`

Authorization: owner.

Requirements:

- Agreement required and confirmed.
- Parent funding state is `FundingRequired`.
- Token is approved.
- Amount equals the exact funded amount.
- No child funding exceeds remaining confirmed allocation.

### `create_child_v2`

Authorization: owner.

Requirements:

- Parent active.
- Agreement proposal/confirmation complete.
- Budget does not exceed parent budget.
- Provider address is valid.
- Child ID has no collision.

### `submit_work_v2`

Authorization: provider.

Requirements:

- Child in `AgreementActive` or `RevisionRequested`.
- Evidence hash is nonzero.
- Active agreement deadline permits submission or policy allows late submission to remain flagged.
- Submission version increments exactly once.

### `submit_founder_verdict_v2`

Authorization: configured founder.

Requirements:

- Child submitted.
- Original agreement hash matches.
- Evidence hash matches.
- Submission version matches.
- Verdict envelope is valid and unexpired.
- Founder is not superseded by a newer reassessment policy.

### `submit_ai_verdict_v2`

Authorization: configured attestor quorum.

Requirements:

- The AI report digest is canonical.
- Evidence and agreement hashes match.
- Each attestor signature is valid.
- Threshold is met.
- No duplicate/nonces are reused.

### `settle_child_v2`

Authorization: permissionless or approved relayer.

Requirements:

- Settlement eligible.
- Valid dual-verification evidence.
- No dispute.
- Parent funded.
- Exact budget remaining.

### `cancel_child_v2`

Authorization: owner.

Requirements:

- Agreement policy permits cancellation.
- Child has no submitted evidence or only pre-submission state.
- Refund or allocation decrement happens atomically.
- Provider has no protected settlement entitlement.

### `resolve_dispute_v2`

Authorization: independent resolver quorum.

Requirements:

- Dispute open.
- Resolver configured and authorized.
- Outcome allowed.
- Evidence window/expiry valid.
- Replay key unused.

### `refund_parent_v2`

Authorization: owner.

Requirements:

- No open children.
- No open disputes.
- Remaining amount positive.
- Accounting invariant holds.

### `close_parent_v2`

Authorization: owner.

Requirements:

- No open children or disputes.
- `funded == settled + partial + refunded + cancelled`.
- No pending amendment.
- Parent not already closed.

## 11. Worker Protection Rules

V2 must preserve:

- Escrow is not owner-owned until close/refund.
- Matching rejection does not transfer provider funds.
- Rejection allows revision or dispute.
- Provider cannot be cancelled after evidence submission unless policy explicitly permits and protects reassessment rights.
- Deadline timeout never silently approves work.
- An inconclusive verdict cannot become approval through timeout.
- Matching approvals must remain eligible even if the frontend or backend is unavailable.
- Direct settlement must not bypass dispute, agreement or verification state.

## 12. Events

Emit events for every state transition:

- Parent created/funded/closed
- Agreement proposed/confirmed/amended/cancelled
- Child created/submitted/cancelled
- Founder verdict submitted
- AI verifier threshold met
- Conflict or inconclusive outcome
- Dispute opened/escalated/resolved
- Settlement or partial settlement
- Refund and closure

Each event includes:

- Domain/action
- Parent ID
- Child ID
- Agreement version/hash
- Submission version
- Actor type and address if applicable
- Ledger timestamp
- Replay or nonce identifier

## 13. Backend Integration

The backend will:

1. Prepare canonical agreement hashes.
2. Request owner/provider wallet confirmations.
3. Anchor confirmed versions with unsigned XDR.
4. Verify on-chain agreement state before starting review.
5. Submit founder verdict envelopes using user wallet signatures.
6. Run AI evaluation against original criteria.
7. Submit AI report digest to a designated attestor service.
8. Prepare settlement only from on-chain eligible state.
9. Reconcile XDR submission status to PostgreSQL.
10. Never treat PostgreSQL verdict state as stronger than on-chain state.

The backend remains responsible for full agreement text, evidence storage and AI execution. It is not responsible for trust in financial settlement.

## 14. Frontend Integration

The frontend must:

- Display active versus proposed agreement versions.
- Disable funding until both confirmations are visible on-chain.
- Disable settlement until contract eligibility is confirmed.
- Hide or invalidate stale transaction reviews.
- Show verdict origin and confidence.
- Show AI inconclusive and matching-rejection states distinctly.
- Display dispute ownership and resolver authorization.
- Reject state changes based solely on mocked or stale API data.

The frontend must never hold AI signing keys or resolver private keys.
