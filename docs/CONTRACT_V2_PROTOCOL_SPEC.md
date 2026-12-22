# AUREON Contract V2 Implementable Protocol Specification

**Status:** Protocol specification for implementation review  
**Contract target:** Separate Soroban SDK 29 contract and new contract ID  
**Preserved V1 contract:** `CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH`  
**Deployment status:** Not implemented and not deployed

This specification resolves the implementation blockers raised by `CONTRACT_V2_ARCHITECTURE_REVIEW.md`.

Unless an item is explicitly marked `HUMAN APPROVAL REQUIRED`, the recommendation is binding for implementation.

## 1. Protocol Constants

```text
PROTOCOL_NAME       = "AUREON"
PROTOCOL_VERSION    = 1
AGREEMENT_KIND      = 1
FOUNDER_KIND        = 2
AI_KIND             = 3
DISPUTE_KIND        = 4
SETTLEMENT_KIND     = 5
```

Constants use fixed 32-bit unsigned integers encoded in network byte order.

Domain prefixes:

```text
AGREEMENT_DOMAIN =
  "AUREON" || 0x00 || u32(1) || 0x00 || "AGREEMENT" || 0x00

ATTESTATION_DOMAIN =
  "AUREON" || 0x00 || u32(1) || 0x00 || "ATTESTATION" || 0x00

DISPUTE_DOMAIN =
  "AUREON" || 0x00 || u32(1) || 0x00 || "DISPUTE" || 0x00
```

Every signed or hashed envelope additionally binds:

- Stellar network identifier.
- Soroban contract address.
- Operation kind.
- Protocol version.

The network identifier is the UTF-8 Stellar network passphrase for testnet or mainnet.

The contract address is the 32-byte Soroban contract ID, not its G/C string representation.

## 2. Canonical Serialization

### 2.1 Rules

All protocol structures use a deterministic binary format:

1. Use network byte order for every integer.
2. Encode booleans as exactly one byte: `0` false, `1` true.
3. Encode enum values as `u32`.
4. Encode fixed hashes with exactly 32 bytes.
5. Encode Stellar account and contract addresses by their 32-byte `ScAddress` payload.
6. Encode variable strings as `u32(length) || UTF-8 bytes`.
7. Encode vectors as `u32(item_count) || item_1 || ... || item_n`.
8. Encode `Option<T>` as `u8(0)` or `u8(1) || T`.
9. Do not include JSON whitespace, field names or implementation-specific metadata in signed bytes.
10. No signed payload may include floating-point values.

The canonical byte function is:

```text
canonical_bytes(fields...) =
  length-delimited concatenation of fields in the specified order
```

All agreement and attestation hashes use:

```text
sha256(canonical_bytes)
```

Soroban SDK 29 implements SHA-256 at `env.crypto().sha256(&Bytes)`.

No externally supplied `BytesN<32>` is trusted as a cryptographic hash. It is compared to an internally computed `BytesN<32>` or a canonical hash bound to the same state.

## 3. Agreement Hash

The canonical agreement envelope is:

| Field | Type | Order |
|---|---|---:|
| Domain | fixed ASCII | 1 |
| Protocol version | u32 | 2 |
| Network identifier hash | Bytes32 | 3 |
| Contract address | Bytes32 | 4 |
| Operation kind | u32 | 5 |
| Parent ID | u64 | 6 |
| Child ID | u64 | 7 |
| Agreement ID | Bytes32 | 8 |
| Agreement version | u32 | 9 |
| Owner account address | 32-byte Ed25519 payload | 10 |
| Provider account address | 32-byte Ed25519 payload | 11 |
| Founder account address | 32-byte Ed25519 payload | 12 |
| Payment asset contract | 32-byte contract payload | 13 |
| Budget | i128 big-endian | 14 |
| Submission deadline | u64 Unix seconds | 15 |
| Review deadline | u64 Unix seconds | 16 |
| Revision window seconds | u64 | 17 |
| Revision allowance | u32 | 18 |
| Criteria root hash | Bytes32 | 19 |
| Deliverables root hash | Bytes32 | 20 |
| Verification policy hash | Bytes32 | 21 |
| Dispute policy hash | Bytes32 | 22 |
| Canonical title hash | Bytes32 | 23 |
| Canonical description hash | Bytes32 | 24 |

The agreement hash is:

```text
agreement_hash =
  SHA256(AGREEMENT_DOMAIN ||
         canonical agreement fields)
```

Agreement ID is derived as:

```text
agreement_id =
  SHA256("AUREON/AGREEMENT_ID/V1" ||
         contract_id ||
         parent_id ||
         child_id ||
         u32(version))
```

Child ID and parent ID are never reused in the same contract instance.

Criterion and deliverable roots are Merkle or canonical vector roots. V2 implementation must support a deterministic canonical vector root in both Rust and TypeScript.

This protocol does not store full agreement text on-chain.

## 4. Founder Authentication

### 4.1 Recommended mechanism

Founder authentication uses the wallet transaction itself. Every `submit_founder_verdict` Soroban invocation must call:

```rust
founder.require_auth();
```

The contract verifies that `founder == parent.founder`.

There is no arbitrary-message signing requirement for the founder.

The founder attestation is the authenticated contract invocation plus canonical attestation fields passed as arguments.

### 4.2 Founder envelope

Even though the founder signs the Stellar transaction rather than an arbitrary message, the contract constructs and stores a canonical founder attestation digest:

| Field | Type |
|---|---|
| Domain | fixed ASCII |
| Protocol version | u32 |
| Network identifier hash | Bytes32 |
| Contract address | Bytes32 |
| Operation kind | u32 |
| Parent ID | u64 |
| Child ID | u64 |
| Agreement ID | Bytes32 |
| Agreement version | u32 |
| Agreement hash | Bytes32 |
| Submission ID | Bytes32 |
| Submission version | u32 |
| Evidence hash | Bytes32 |
| Verdict | u32 |
| Founder account | Bytes32 |
| Evaluation digest | Bytes32 |
| Issued-at | u64 |
| Expires-at | u64 |
| Key epoch | u32 |
| Nonce | Bytes32 |

Verdict values:

```text
FOUNDER_APPROVED = 1
FOUNDER_REJECTED = 2
```

Founder envelope digest:

```text
founder_attestation_hash =
  SHA256(ATTESTATION_DOMAIN ||
         canonical founder fields)
```

The contract stores this hash and issue/expiry timestamps.

The Stellar transaction signature proves the founder authorized the exact contract invocation. The contract also verifies every field against the current child and agreement.

### 4.3 Founder reassessment

A reassessment is allowed only if the agreement policy permits it.

Recommended default:

- Maximum reassessments: 2 per submission version.
- Reassessment requires a new nonce.
- Reassessment requires `supersedes_attestation_id`.
- Previous attestations remain immutable and auditable.
- Reassessment cannot change agreement hash or submission ID.

**HUMAN APPROVAL REQUIRED:** Final reassessment allowance may differ from 2.

## 5. AI Attestation Envelope

### 5.1 What an attestor certifies

The attestor certifies a canonical AI evaluation result, not raw AI text.

The attestor envelope contains:

| Field | Type |
|---|---|
| Domain | fixed ASCII |
| Protocol version | u32 |
| Network identifier hash | Bytes32 |
| Contract address | Bytes32 |
| Operation kind | u32 |
| Parent ID | u64 |
| Child ID | u64 |
| Agreement ID | Bytes32 |
| Agreement version | u32 |
| Agreement hash | Bytes32 |
| Submission ID | Bytes32 |
| Submission version | u32 |
| Evidence hash | Bytes32 |
| Criteria root hash | Bytes32 |
| Evaluation digest | Bytes32 |
| AI provider ID | fixed Bytes32 |
| AI model ID | fixed Bytes32 |
| AI run ID | Bytes32 |
| Verdict | u32 |
| Confidence basis points | u32 |
| Inconclusive reason code | u32 |
| Policy/evaluator version | u32 |
| Issued-at | u64 |
| Expires-at | u64 |
| Key epoch | u32 |
| Attestor nonce | Bytes32 |
| Attestor role | u32 |

AI verdict values:

```text
AI_APPROVED       = 1
AI_REJECTED       = 2
AI_INCONCLUSIVE   = 3
```

Confidence is 0 through 10,000. For `AI_INCONCLUSIVE`, confidence must be zero.

No approval verdict may be represented with inconclusive reason code zero.

### 5.2 Canonical AI hash

```text
ai_attestation_hash =
  SHA256(ATTESTATION_DOMAIN ||
         canonical AI envelope)
```

The contract does not verify the AI provider natural-language result. It verifies threshold signatures over `ai_attestation_hash`.

### 5.3 Ed25519 representation

AI attestor public keys are stored as `BytesN<32>`.

AI attestor signatures are stored as `BytesN<64>`.

Soroban SDK 29 verification is:

```rust
env.crypto().ed25519_verify(
    &attestor_public_key,
    &Bytes::from_array(&env, &ai_attestation_hash),
    &signature,
);
```

This API takes the message bytes directly. The implementation signs the 32-byte `ai_attestation_hash`, not a Stellar transaction envelope.

TypeScript must derive the Ed25519 public key from 32 raw public-key bytes. Stellar G-address conversion is not an attestor public key format itself.

Attestor signing infrastructure must not sign arbitrary contract financial operations.

## 6. AI Attestor Policy

### 6.1 Recommended threshold

Recommended default:

- 3 attestor keys.
- 2 valid signatures required.
- Exactly 1 key per independent organisation.
- Maximum 16 keys.
- Threshold must be at least 2.
- Threshold must not exceed active key count.
- At least 2 active organisations must be available for production quorum.

**HUMAN APPROVAL REQUIRED:** Final threshold, organisation identities and independent-organisation minimum.

### 6.2 Policy structures

```rust
pub struct AttestorPolicy {
    policy_version: u32,
    active_epoch: u32,
    threshold: u32,
    grace_seconds: u64,
    keys: Vec<AttestorKey>,
}

pub struct AttestorKey {
    public_key: BytesN<32>,
    organisation_id: Bytes32,
    role: AttestorRole,
    status: KeyStatus,
    epoch: u32,
    activated_at: u64,
    expires_at: Option<u64>,
}

pub enum AttestorRole {
    AiEvaluation,
    EmergencySuspension,
}

pub enum KeyStatus {
    Active,
    Rotating,
    Suspended,
    Revoked,
}
```

The AI attestation role is `AI_EVALUATION`. The emergency role cannot attest AI verdicts.

### 6.3 Rotation

Rotation sequence:

1. Add a new key in `Rotating` state.
2. Require governance/quorum authorization.
3. Increment epoch only after threshold policy is satisfied.
4. Active old epoch remains valid only during `grace_seconds`.
5. Revoke old key after grace expiry.
6. Increment `policy_version` whenever threshold or key membership changes.

Old attestations with a revoked key epoch are rejected immediately.

Old attestations with a `Rotating` old epoch are accepted only within the grace period.

### 6.4 Revocation

Revocation requires a separate governance authority or a quorum policy explicitly approved at deployment.

The contract stores:

- Suspended/revoked public key.
- Epoch.
- Ledger timestamp.
- Policy version.

Revocation takes effect in the same contract invocation and requires no backend state.

### 6.5 One organisation controlling multiple keys

The contract stores organisation IDs and rejects policy configuration containing duplicate organisations for an active quorum.

One organisation may not count more than once toward the threshold.

The contract rejects:

- Duplicate public keys.
- Duplicate organisation IDs.
- Threshold greater than active organisation count.
- Threshold below 2.

**HUMAN APPROVAL REQUIRED:** Governance authority for policy updates and emergency revocation.

## 7. Core Storage Structures

```rust
pub enum DataKeyV2 {
    ParentCounter,
    ChildCounter,
    SubmissionCounter,
    Parent(u64),
    Child(u64),
    Agreement(u64),
    Submission(u64),
    AttestationPolicy,
    AttestorKeyEpoch(u32),
    FounderAttestation(Bytes32),
    AiAttestation(Bytes32),
    ResolutionAttestation(Bytes32),
    ReplayKey(Bytes32),
    Dispute(u64),
    ResolverPolicy(u64),
}

pub struct ParentOrderV2 {
    id: u64,
    owner: Address,
    founder: Address,
    token: Address,
    total_budget: i128,
    funded_amount: i128,
    allocated_budget: i128,
    settled_amount: i128,
    partial_settlement_amount: i128,
    refunded_amount: i128,
    cancelled_amount: i128,
    open_child_count: u32,
    open_dispute_count: u32,
    status: ParentStatusV2,
}

pub struct AgreementV2 {
    agreement_id: Bytes32,
    parent_id: u64,
    child_id: u64,
    owner: Address,
    provider: Address,
    founder: Address,
    payment_asset: Address,
    proposed_version: u32,
    active_version: Option<u32>,
    proposed_hash: Bytes32,
    active_hash: Option<Bytes32>,
    owner_confirmed: Option<ConfirmationRecord>,
    provider_confirmed: Option<ConfirmationRecord>,
    budget: i128,
    submission_deadline: u64,
    review_deadline_seconds: u64,
    revision_allowance: u32,
    revision_window_seconds: u64,
    criteria_root_hash: Bytes32,
    status: AgreementStatusV2,
}

pub struct ChildOrderV2 {
    id: u64,
    parent_id: u64,
    provider: Address,
    budget: i128,
    settled_amount: i128,
    partial_settlement_amount: i128,
    remaining_budget: i128,
    status: ChildStatusV2,
    agreement_id: Option<Bytes32>,
    agreement_version: Option<u32>,
    active_agreement_hash: Option<Bytes32>,
    current_submission_id: Option<Bytes32>,
    submission_count: u32,
    evidence_hash: Option<Bytes32>,
    dispute_id: Option<Bytes32>,
}

pub struct SubmissionV2 {
    submission_id: Bytes32,
    parent_id: u64,
    child_id: u64,
    agreement_id: Bytes32,
    agreement_version: u32,
    agreement_hash: Bytes32,
    evidence_hash: Bytes32,
    submission_version: u32,
    submitted_at: u64,
    status: SubmissionStatusV2,
}
```

Full agreement text, AI explanations and evidence files remain off-chain.

## 8. Parent State Machine

```text
ParentCreated
  -> ParentFundingRequired
  -> ParentFunded
  -> ParentActive
  -> ParentClosing
  -> ParentClosed
```

Allowed transitions:

| Current | Function | Caller | Result | Conditions |
|---|---|---|---|---|
| None | `create_parent_v2` | Owner | `ParentFundingRequired` | Positive budget, valid founder, valid token |
| FundingRequired | `fund_parent_v2` | Owner | `ParentFunded` | At least one confirmed agreement or exact child allocation coverage |
| Funded | `activate_parent_v2` | Owner | `ParentActive` | Funding exact and no inconsistent child allocation |
| Active | `begin_parent_close_v2` | Owner | `ParentClosing` | No open children, no open disputes |
| FundingRequired/Funded/Active | `refund_parent_v2` | Owner | FundingRequired/Funded/Active | Remaining escrow positive and no protected obligations |
| Closing | `close_parent_v2` | Owner | `ParentClosed` | Full accounting invariant |

A parent can only be closed after all child obligations are terminal and all disputes are resolved.

## 9. Agreement State Machine

```text
AgreementDraft
  -> AgreementProposed
  -> AgreementOwnerConfirmed
  -> AgreementProviderConfirmed
  -> AgreementConfirmed
  -> AgreementFunded
  -> AgreementActive
  -> AgreementAmendmentProposed
  -> AgreementAmendmentConfirmed
  -> AgreementAmendmentRejected
  -> AgreementCancelled
```

Allowed transitions:

| Current | Function | Caller | Result | Conditions |
|---|---|---|---|---|
| Draft | `propose_agreement_v2` | Owner or provider | Proposed | Canonical hash, valid version, valid child |
| Proposed/OwnerConfirmed/ProviderConfirmed | `confirm_agreement_v2` | Owner or provider | Confirmed role state | Matching version/hash, role only once |
| Proposed | `reject_agreement_v2` | Owner or provider | Cancelled or returned proposed state | Policy-provided action |
| Confirmed | `fund_parent_v2` | Owner | Funded | Agreement active and exact funding |
| Funded | `activate_agreement_v2` | Owner or provider | Active | Funding confirmed and active version present |
| Active | `propose_amendment_v2` | Owner or provider | AmendmentProposed | New version and hash, previous version preserved |
| AmendmentProposed | `confirm_amendment_v2` | Counterparty | AmendmentConfirmed | Previous active hash remains until both parties confirm |
| AmendmentProposed | `reject_amendment_v2` | Owner or provider | AmendmentRejected, previous active remains | No settlement context changed |
| AmendmentConfirmed | `activate_amendment_v2` | Owner or provider | Active | New active version/hash |
| Any pre-active | `cancel_agreement_v2` | Owner or provider | Cancelled | No protected submitted work |

Amendment rules:

- New version number is exactly `active_version + 1`.
- Previous active hash remains active until both parties confirm.
- New proposed hash cannot alter child budget or payment asset while work is in progress.
- Both parties must confirm the exact same version and hash.
- Existing submissions remain bound to their original submission and agreement hash.

## 10. Child State Machine

```text
ChildCreated
  -> AgreementPending
  -> AgreementConfirmed
  -> AgreementActive
  -> Submitted
  -> VerificationPending
  -> MatchingApproved
  -> SettlementEligible
  -> Settled

VerificationPending
  -> MatchingRejected
  -> RevisionRequested
  -> Submitted

VerificationPending
  -> ConflictEscalated
  -> DisputeOpen

VerificationPending
  -> HumanReviewRequired

DisputeOpen
  -> EvidenceWindow
  -> ResolverReview
  -> ReleaseEligible
  -> Settled

DisputeOpen
  -> UpholdRejected

DisputeOpen
  -> PartialSettlementEligible
  -> PartiallySettled

ChildCreated/AgreementActive
  -> CancelledPreSubmission
```

Allowed transitions:

| Current | Function | Caller | Result | Conditions |
|---|---|---|---|---|
| Parent Active | `create_child_v2` | Owner | AgreementPending | Confirmed provider, budget available |
| AgreementPending | `activate_agreement_v2` | Owner/provider | AgreementActive | Both confirmed and funding verified |
| AgreementActive/RevisionRequested | `submit_work_v2` | Provider | Submitted | Deadline valid or explicit late-policy |
| Submitted | `submit_founder_verdict_v2` | Founder | VerificationPending/MatchingRejected/MatchingApproved/ConflictEscalated | Valid founder auth and submission bindings |
| Submitted/Founder submitted | `submit_ai_attestation_v2` | AI attestors | Verification state | Valid threshold, current key epoch |
| MatchingApproved | internal transition | Contract | SettlementEligible | Both verdict attestations valid |
| SettlementEligible | `settle_child_v2` | Any, or relayer | Settled | Full verification and accounting |
| MatchingRejected | `request_revision_v2` | Founder/provider | RevisionRequested | Revision allowance remaining |
| MatchingRejected/Conflict | `raise_dispute_v2` | Provider | DisputeOpen | Deadline and policy valid |
| RevisionRequested | `submit_work_v2` | Provider | Submitted | New submission version |
| DisputeOpen | `submit_resolver_attestation_v2` | Resolver threshold | ReleaseEligible/UpholdRejected/PartialEligible | Independent resolver policy |
| ReleaseEligible | `settle_child_v2` | Any, or relayer | Settled | Dispute resolution replay valid |
| PartialEligible | `settle_partial_v2` | Any, or relayer | PartiallySettled | Partial amount valid |
| Cancelable pre-submission states | `cancel_child_v2` | Owner | CancelledPreSubmission | No submitted work/dispute |

No direct call to any child function may make a matching rejection eligible for settlement.

## 11. Submission State Machine

```text
SubmissionPending
  -> Submitted
  -> FounderApproved/FounderRejected
  -> AiApproved/AiRejected/AiInconclusive
  -> MatchingApproved
  -> MatchingRejected
  -> Conflict
  -> HumanReview
  -> RevisionRequested
  -> Resubmitted
  -> Disputed
  -> Resolved
  -> Settled
```

Submission rules:

- Submission version increments exactly once from 1.
- Submission ID is derived from parent, child, agreement hash and submission version.
- Rejected old submissions cannot be replaced in the same submission version.
- Every reassessment creates a new submission version or explicitly remains an append-only reassessment record.
- Evidence hash is immutable for a submission.

## 12. Dispute State Machine

```text
DisputeNone
  -> DisputeOpen
  -> EvidenceWindow
  -> ResolverReview
  -> ReleaseEligible
  -> Settled

ResolverReview
  -> UpholdRejected

ResolverReview
  -> PartialSettlementEligible
  -> PartiallySettled

EvidenceWindow/ResolverReview
  -> EscalatedBackupResolver
  -> ResolverReview
```

The dispute cannot return to no-dispute state after resolution. The resolution is terminal.

No evidence extension may preserve an open dispute beyond a finite maximum.

## 13. Dual-Verification Rules

Dual verification is computed only by contract state and the two bound attestation types.

### 13.1 Matrix

| Founder | AI | Contract result |
|---|---|---|
| Approved | Approved | `SettlementEligible` |
| Approved | Rejected | `ConflictEscalated` + dispute |
| Approved | Inconclusive | `HumanReviewRequired` |
| Rejected | Approved | `ConflictEscalated` + dispute |
| Rejected | Rejected | `MatchingRejected` |
| Rejected | Inconclusive | `HumanReviewRequired` |
| Inconclusive/none | Approved | `HumanReviewRequired` |
| Inconclusive/none | Rejected | `HumanReviewRequired` |
| Inconclusive/none | Inconclusive/none | `HumanReviewRequired` |

The founder verdict type has no inconclusive value in V2. Human review is entered when AI is inconclusive or evidence is not available.

### 13.2 Eligibility

The contract sets `SettlementEligible` only if:

1. Founder attestation is not expired.
2. Founder address equals the configured founder.
3. Founder nonce is unused.
4. AI threshold signatures are valid.
5. AI verdict is approved.
6. AI attestations are at active or in-grace key epochs.
7. All attestation evidence hashes match.
8. All agreement hashes match.
9. Submission version matches.
10. Child is in `VerificationPending` or `MatchingApproved`.
11. No open dispute.
12. Parent funded and active.
13. Accounting invariants hold.

No public setter may bypass this transition.

### 13.3 Matching rejection

Matching rejection:

- Does not transfer provider funds.
- Does not refund parent funds.
- Does not cancel child unless the agreed policy explicitly permits and no active dispute deadline remains.
- Allows revision or provider dispute.
- Preserves evidence and prior verdict history.

## 14. Dispute Resolver Model

### 14.1 Resolver policy

```rust
pub struct ResolverPolicyV2 {
    policy_version: u32,
    resolver_keys: Vec<ResolverKey>,
    threshold: u32,
    evidence_deadline_seconds: u64,
    resolution_deadline_seconds: u64,
    max_evidence_extensions: u32,
    allow_partial_settlement: bool,
    require_independent: bool,
}

pub struct ResolverKey {
    public_key: BytesN<32>,
    organisation_id: Bytes32,
    status: KeyStatus,
    epoch: u32,
}
```

Recommended default:

- 3 independent resolvers.
- 2-of-3 threshold.
- Evidence window: 72 hours.
- Resolution window: 168 hours after evidence window.
- Maximum evidence extensions: 1.
- Independent mode: always required.

**HUMAN APPROVAL REQUIRED:** Final dispute durations and resolver identities.

### 14.2 Resolver authorization

The owner, provider and founder are excluded from resolving a dispute where `require_independent=true`.

A resolver must:

- Be active in the resolver policy.
- Match the active key epoch.
- Be from a unique organisation.
- Sign a canonical dispute outcome envelope.
- Meet the configured threshold.
- Resolve before the on-chain deadline.
- Use an unused nonce.

No resolver may modify agreement terms or acceptance criteria.

### 14.3 Canonical resolver envelope

| Field | Type |
|---|---|
| Domain | fixed ASCII |
| Protocol version | u32 |
| Contract address | Bytes32 |
| Dispute ID | Bytes32 |
| Parent ID | u64 |
| Child ID | u64 |
| Submission ID | Bytes32 |
| Agreement hash | Bytes32 |
| Outcome | u32 |
| Partial amount | i128 |
| Evidence digest | Bytes32 |
| Resolution reason hash | Bytes32 |
| Issued-at | u64 |
| Expires-at | u64 |
| Key epoch | u32 |
| Nonce | Bytes32 |

Outcome values:

```text
RESOLVE_RELEASE  = 1
RESOLVE_UPHOLD   = 2
RESOLVE_PARTIAL  = 3
RESOLVE_REQUEST  = 4
```

### 14.4 Dispute fallback

At evidence deadline:

1. No evidence extension remains: escalate to backup resolver set.
2. Resolution deadline passes:
   - No automatic payment.
   - No automatic confiscation.
   - Child remains `HumanReviewRequired`.
   - Refund and parent closure remain blocked.
3. Backup resolver set may act until `fallback_deadline`.
4. If fallback expires, dispute remains terminally locked and requires governance/admin intervention.

An emergency governance recovery function may replace a resolver set but cannot change an existing dispute outcome or transfer funds.

## 15. Accounting Invariants

### 15.1 Parent invariants

All operations require:

```text
0 <= funded_amount
0 <= settled_amount
0 <= partial_settlement_amount
0 <= refunded_amount
0 <= cancelled_amount
0 <= allocated_budget

funded_amount == on-chain token balance owned by contract +
                    settled_amount +
                    partial_settlement_amount +
                    refunded_amount

allocated_budget ==
  sum(open_child_budget) +
  settled_budget +
  partial_settlement_budget +
  cancelled_budget

open_child_count == count(child status in open/in-progress states)
open_dispute_count == count(dispute status open/resolver/evidence)
```

The final invariant during normal operation is:

```text
funded_amount ==
settled_amount +
partial_settlement_amount +
refunded_amount +
cancelled_refundable_amount
```

The contract must use checked arithmetic for every addition, subtraction and comparison.

### 15.2 Settlement

For full settlement:

```text
0 < amount
amount == child.budget - child.settled_amount -
          child.partial_settlement_amount

child.remaining_budget == child.budget -
                          child.settled_amount -
                          child.partial_settlement_amount

parent.settled_amount + amount <= parent.funded_amount
parent.settled_amount + amount <=
  parent.funded_amount - parent.partial_settlement_amount -
  parent.refunded_amount
```

A full settlement transitions the child to `Settled` and consumes the replay key.

### 15.3 Partial settlement

Recommended default:

- One partial settlement per child.
- Partial amount must be less than or equal to child budget.
- Partial settlement terminally consumes the child.
- Any remaining amount is refunded or otherwise accounted through a separate cancellation/refund policy.

**HUMAN APPROVAL REQUIRED:** Final single-versus-multiple partial settlement policy.

Implementation formula for multiple partial settlements if approved:

```text
partial_amount > 0
child.partial_settlement_amount + partial_amount
  <= child.budget

parent.partial_settlement_amount + partial_amount
  <= parent.funded_amount -
     parent.settled_amount -
     parent.refunded_amount

child.remaining_budget =
  child.budget -
  child.settled_amount -
  child.partial_settlement_amount
```

For the recommended default, all remaining child budget must be terminally accounted before closure.

### 15.4 Cancellation

Cancellation is only permitted before provider work is protected.

Default rules:

- Created, no evidence: cancellation permitted.
- Submitted or verification pending: cancellation forbidden.
- Matching rejection with revision deadline: cancellation forbidden.
- Matching rejection after revision window and no dispute: owner may cancel only if policy allows.
- Dispute open or evidence window: cancellation forbidden.
- Settlement eligible: cancellation forbidden.

Formula:

```text
remaining_allocated = child.budget

parent.cancelled_amount =
  parent.cancelled_amount + remaining_allocated

parent.allocated_budget =
  parent.allocated_budget - remaining_allocated

parent.open_child_count =
  parent.open_child_count - 1
```

Cancellation never confiscates submitted work.

### 15.5 Refund

Refund is permitted only when:

- No open children.
- No open disputes.
- No settlement eligible children.
- No revision pending children.
- No agreement amendments pending.
- Remaining balance is positive.

Formula:

```text
remaining =
  funded_amount -
  settled_amount -
  partial_settlement_amount -
  refunded_amount -
  cancelled_amount

remaining > 0

new_refunded = refunded_amount + remaining
new_refunded <= funded_amount
```

Then transfer `remaining` to the owner and update `refunded_amount`.

### 15.6 Close

The parent may close only when:

```text
open_child_count == 0
open_dispute_count == 0
funded_amount ==
  settled_amount +
  partial_settlement_amount +
  refunded_amount +
  cancelled_amount
```

No child may remain in `SettlementEligible`, `Submitted`, `VerificationPending`, `HumanReview`, `DisputeOpen`, `RevisionRequested` or `AgreementAmendmentPending`.

## 16. Replay and Idempotency

### 16.1 Replay keys

The replay key is:

```text
SHA256(
  "AUREON/REPLAY/V1" ||
  protocol_version ||
  contract_id ||
  operation_kind ||
  parent_id ||
  child_id ||
  agreement_id ||
  agreement_hash ||
  submission_id ||
  submission_version ||
  evidence_hash ||
  nonce
)
```

Operations that consume replay keys:

- Agreement confirmation.
- Agreement amendment confirmation.
- Founder verdict submission.
- AI attestation submission.
- Settlement.
- Partial settlement.
- Dispute resolution.
- Refund.
- Cancellation.

Duplicate replay is rejected with `ReplayAlreadyConsumed`.

### 16.2 Stellar transaction duplicate handling

The backend verifies the signed XDR before submission:

- Configured contract ID.
- Function name.
- Parent/child ID.
- Source account.
- Operation-specific argument bindings.

The RPC submit endpoint returns:

- `SUCCESS`
- `FAILED`
- `ERROR`
- `PENDING`

A workflow state is created or updated only after `SUCCESS`.

If Stellar returns `PENDING` or timeout, it remains reconcilable and does not create a workflow final state.

The transaction hash is an idempotency key for database indexing.

## 17. Backend/Stellar Reconciliation

### 17.1 Reconciliation states

```text
XdrPrepared
XdrSigned
SubmittedPending
ConfirmedSuccess
ConfirmedFailed
ReconciliationRequired
Reconciled
```

### 17.2 Required database fields

Add:

- `contract_version`
- `contract_id`
- `tx_hash`
- `operation`
- `source_address`
- `parent_onchain_id`
- `child_onchain_id`
- `agreement_id`
- `agreement_version`
- `agreement_hash`
- `submission_id`
- `submission_version`
- `evidence_hash`
- `attestation_nonce`
- `attestation_status`
- `reconciliation_status`
- `onchain_status`
- `confirmed_ledger`
- `confirmed_at`

### 17.3 Reconciliation rules

1. `XdrPrepared` creates no on-chain or workflow final state.
2. `XdrSigned` creates no dispute or settlement state.
3. `SubmittedPending` creates no final state.
4. `ConfirmedSuccess` is the only status allowed to create/advance a post-submission workflow record.
5. `ConfirmedFailed` creates no success state.
6. If transaction hash is known but ledger status is unavailable, state is `ReconciliationRequired`.
7. PostgreSQL updates must be derived from successful on-chain reads.
8. A database failure after on-chain success creates `ReconciliationRequired`, not memory fallback.
9. Startup reconciliation polls pending transaction hashes.
10. Manual reconciliation requires an on-chain read and immutable audit entry.

## 18. Soroban Storage and Resource Estimate

### 18.1 Storage model

Instance storage:

- Counters.
- Attestor policy.
- Resolver policy roots.
- Governance state.

Persistent storage:

- Parent.
- Child.
- Agreement.
- Submission.
- Dispute.
- Used replay key.
- Used attestation record.
- Current attestation status.

Every active workflow record should extend TTL on relevant mutations.

Recommended active TTL:

- 30 days for unresolved work.
- 180 days for completed dispute/audit records.
- 365 days for settled/refunded parent state.

**Prototype required:** Exact TTL rent, persistent size and resource cost require local and Testnet cost measurement.

### 18.2 Transaction bounds

Recommended implementation bounds:

- Maximum 16 attestor keys.
- Maximum 16 resolver keys.
- Maximum 2 attestor signatures in the threshold default.
- Maximum 3 resolver signatures in the threshold default.
- Maximum 1 active agreement amendment.
- Maximum 8 evidence references per dispute.
- Maximum 2 reassessments per submission unless policy changes.
- Maximum 1 evidence extension per dispute.

These limits are protocol limits, not Rust slice assumptions.

No full AI explanation or evidence payload is stored on-chain.

### 18.3 Unsupported assumptions requiring prototype

Before implementation freeze, prototype:

- Ed25519 threshold verification cost.
- Agreement hash serialization cost.
- Persistent storage size for all structures.
- TTL footprint.
- Maximum state read and write cost.
- 2-of-N/3-of-N CPU cost.
- Partial settlement and token transfer transaction cost.
- Network XDR size.
- SDK 29 support for expected contracttype and vector layouts.

## 19. Protocol Functions

### 19.1 Parent and child functions

| Function | Authorization | Errors |
|---|---|---|
| `create_parent_v2` | Owner | InvalidAmount, InvalidConfig, Unauthorized |
| `activate_parent_v2` | Owner | InvalidState, InvalidFunding, AccountingMismatch |
| `fund_parent_v2` | Owner | AgreementNotConfirmed, InvalidAmount, AlreadyFunded, InvalidToken |
| `create_child_v2` | Owner | ParentNotActive, BudgetExceeded, InvalidAgreement, InvalidProvider |
| `activate_agreement_v2` | Owner or provider | NotBothConfirmed, FundingMissing, InvalidHash |
| `submit_work_v2` | Provider | DeadlineExpired, InvalidState, InvalidEvidence, Unauthorized |
| `cancel_child_v2` | Owner | InvalidState, ProtectedSubmission, DisputeOpen |
| `settle_child_v2` | Permissionless/relayer | VerificationMissing, Inconclusive, ExpiredAttestation, ReplayUsed, AccountingMismatch |
| `settle_partial_v2` | Permissionless/relayer | NoPartialAuthority, AmountExceedsRemaining, ReplayUsed |
| `refund_parent_v2` | Owner | OpenObligation, OpenDispute, NothingToRefund, Unauthorized |
| `close_parent_v2` | Owner | OpenObligation, OpenDispute, AccountingMismatch |

### 19.2 Agreement functions

| Function | Authorization | Errors |
|---|---|---|
| `propose_agreement_v2` | Owner/provider | InvalidVersion, InvalidHash, Unauthorized, AgreementTerminal |
| `confirm_agreement_v2` | Owner/provider | AlreadyConfirmed, HashMismatch, InvalidState |
| `reject_agreement_v2` | Owner/provider | InvalidState, Unauthorized |
| `propose_amendment_v2` | Owner/provider | InvalidVersion, BudgetMismatch, AgreementTerminal |
| `confirm_amendment_v2` | Counterparty | AlreadyConfirmed, HashMismatch, InvalidState |
| `reject_amendment_v2` | Owner/provider | InvalidState, Unauthorized |
| `activate_amendment_v2` | Owner/provider | AmendmentNotConfirmed, HashMismatch |
| `cancel_agreement_v2` | Owner/provider | ProtectedSubmission, InvalidState |

### 19.3 Verification functions

| Function | Authorization | Errors |
|---|---|---|
| `submit_founder_verdict_v2` | Founder | Unauthorized, InvalidSubmission, HashMismatch, ReplayUsed, Expired |
| `submit_ai_attestation_v2` | Any caller carrying threshold signatures | InvalidSignature, ThresholdNotMet, KeyRevoked, HashMismatch, ReplayUsed |
| `request_revision_v2` | Founder/provider policy | RevisionLimitReached, InvalidVerdict, InvalidState |
| `raise_dispute_v2` | Provider | InvalidState, DeadlineExpired, NoAllowedTrigger |

### 19.4 Dispute functions

| Function | Authorization | Errors |
|---|---|---|
| `submit_dispute_evidence_v2` | Provider | EvidenceDeadlineExpired, DisputeNotOpen |
| `submit_resolver_attestation_v2` | Resolver threshold | Unauthorized, ThresholdNotMet, KeyRevoked, ReplayUsed, DeadlineExpired |
| `escalate_dispute_v2` | Permissionless after deadline | NoEscalationDue, AlreadyEscalated |
| `replace_resolver_set_v2` | Governance authority | Unauthorized, InvalidPolicy, ActiveResolution |

### 19.5 Governance functions

| Function | Authorization | Errors |
|---|---|---|
| `update_attestor_policy_v2` | Governance authority | Unauthorized, InvalidThreshold, DuplicateOrganisation |
| `suspend_attestor_key_v2` | Governance emergency authority | Unauthorized, UnknownKey |
| `rotate_attestor_key_v2` | Governance authority | InvalidEpoch, InvalidThreshold |
| `update_resolver_policy_v2` | Governance authority | Unauthorized, InvalidThreshold, OwnerProviderConflict |

## 20. Security Test Matrix

| Test | Required result |
|---|---|
| Direct settle before agreement confirmation | Reject |
| Direct settle after one party confirms | Reject |
| Direct settle with matching rejection | Reject |
| Approved founder + inconclusive AI | Reject settlement |
| Approved founder + rejected AI | Conflict/dispute |
| Rejected founder + approved AI | Conflict/dispute |
| Matching rejection | No transfer, no refund |
| Matching approval | Settlement eligible |
| Expired founder attestation | Reject |
| Expired AI attestation | Reject |
| Replay founder attestation | Reject |
| Replay AI attestation | Reject |
| Evidence hash mismatch | Reject |
| Agreement hash mismatch | Reject |
| Submission version mismatch | Reject |
| Agreement amendment after submission | Old submission remains bound to old hash |
| Old key epoch after rotation | Reject or accept only in grace |
| Revoked attestor key | Reject |
| Suspended attestor key | Reject |
| Threshold below 2 | Reject policy |
| Duplicate organisation keys | Reject policy |
| Duplicate attestor signature | Count once |
| Duplicate settlement call | Reject |
| Partial settlement above budget | Reject |
| Partial settlement twice | Reject in single-part policy |
| Partial settlement then refund | Accounting invariant required |
| Cancel before submission | Allow unused allocation cancellation |
| Cancel after submission | Reject |
| Cancel during dispute | Reject |
| Refund with open child | Reject |
| Refund with open dispute | Reject |
| Refund above funded amount | Reject |
| Close with accounting mismatch | Reject |
| Owner resolves independent dispute | Reject |
| Provider resolves independent dispute | Reject |
| Founder resolves where excluded | Reject |
| Resolver below threshold | Reject |
| Resolver outside deadline | Reject |
| Resolver replay | Reject |
| Resolver exceeds partial amount | Reject |
| Dispute evidence deadline expires | Escalate |
| Resolver deadline expires | Worker-protective lock |
| Backend offline | Contract remains authoritative |
| Stellar success and PostgreSQL failure | Reconciliation required |
| Stellar failure and PostgreSQL success | No success workflow record |
| PENDING transaction | No final state |
| Duplicate transaction submission | Idempotency by tx hash |
| V1 direct call | Remains V1 behavior; V2 routing does not change V1 |
| V2 direct call without attestation | Reject |
| V2 direct call with stale agreement | Reject |

## 21. Protocol Decision Register

| Finding | Original issue | Resolution | Specification section | Remaining approval required | Implementation-blocking |
|---|---|---|---|---|---|
| V2-AUD-001 | Canonical signing format undefined | Fixed binary canonical serializer, SHA-256 payload, Ed25519 SHA-256 digest signing | Sections 2-3, 4-5 | None | No |
| V2-AUD-002 | Replay bindings incomplete | Mandatory contract/parent/child/agreement/submission/evidence/nonces/key epochs | Sections 3-5, 16 | None | No |
| V2-AUD-003 | Key lifecycle undefined | Key epoch, policy, rotation, suspension and revocation structures | Section 6 | Governance authority | No for implementation, yes for deployment |
| V2-AUD-004 | AI attestor semantics unclear | Attestor certifies canonical criteria/evidence/model evaluation envelope | Section 5 | None | No |
| V2-AUD-005 | 2-of-N independence unclear | Default 2-of-3, one key per organisation | Section 6 | Final threshold and organisations | No for implementation, yes for deployment |
| V2-AUD-006 | Founder signing format unclear | Founder calls contract with `require_auth`; no arbitrary message signing | Section 4 | None | No |
| V2-AUD-007 | Signature nonce and expiry incomplete | Exact nonce lifecycle and attestation consumption | Sections 4-5, 16 | None | No |
| V2-AUD-008 | State machines incomplete | Explicit parent, agreement, child and dispute transitions | Sections 8-12 | None | No |
| V2-AUD-009 | Settlement eligibility setter unspecified | Only internal dual-verification transition can set eligible | Sections 13, 19 | None | No |
| V2-AUD-010 | Partial settlement accounting incomplete | Exact formulas and single-part default | Section 15 | Single vs multiple partial payments | No for implementation, policy approval before deployment |
| V2-AUD-011 | Cancellation/refund protection incomplete | Explicit protected states and accounting formulas | Sections 15, 19 | Submitted-work cancellation exception, if any | No |
| V2-AUD-012 | Resolver authority incomplete | Independent resolver policy, threshold and exclusions | Section 14 | Final resolver identities | No for implementation, yes for deployment |
| V2-AUD-013 | Dispute timeout/liveness incomplete | Evidence/resolution deadlines, backup resolver and worker-protective lock | Section 14 | Final durations | No for implementation, yes for deployment |
| V2-AUD-014 | Backend recovery unspecified | Reconciliation states and Stellar-first reconciliation | Section 17 | None | No |
| V2-AUD-015 | Storage/resource constraints unspecified | Bounded vectors, TTL, storage model and prototype-required list | Section 18 | Prototype measurements | Yes until prototype validation |
| V2-AUD-016 | Settlement accounting incomplete | Exact parent/child accounting invariants | Section 15 | None | No |
| V2-AUD-017 | V1/V2 routing incomplete | Contract registry and operation/argument validation | Section 16-17 | None | No |
| V2-AUD-018 | Pause/rollback authority undefined | No free-form owner pause role; separate governed policy | Section 14, 17 | Pause/quorum governance | No for implementation, yes for deployment |

## 22. Human Approval Required

Human approval is required for these policy values:

1. Final AI attestor threshold and organisation identities.
2. AI attestor quorum-change and revocation authority.
3. Final founder reassessment count.
4. Single versus multiple partial settlement.
5. Final resolver identities and threshold.
6. Evidence, resolution and fallback deadlines.
7. Emergency pause authority.
8. Maximum evidence extensions.

Recommended defaults are specified above. They are binding for implementation unless changed by an approved governance record.

## 23. Implementation Blocker Closure

The cryptographic, state-machine, accounting, resolver and reconciliation implementation blockers are resolved at protocol level.

One implementation validation remains explicitly required:

- Soroban SDK 29 storage size, TTL, signature verification and transaction CPU must be measured with a prototype.

The remaining human approvals affect governance and deployment policy, not the core protocol encoding and state machine.

Therefore, the protocol specification is complete enough to proceed to implementation planning, subject to the storage/resource prototype and the explicitly listed human approvals.
