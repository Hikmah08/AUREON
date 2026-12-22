# AUREON Contract V2 Architecture and Security Review

**Status:** Independent design review  
**Scope:** Contract V2 architecture, security model and migration plan  
**Implementation status:** Not approved for implementation until implementation-blocking findings are resolved

## Review Method

The review examined the three V2 documents against:

- The existing AUREON V1 contract
- Soroban SDK 29 APIs available in this workspace
- The existing backend attestation and dispute architecture
- Migration and PostgreSQL reconciliation requirements
- Stellar account and contract authorization boundaries

No contract code was modified and no deployment or transaction was performed.

## Executive Summary

The V2 direction is correct: settlement must become an on-chain state transition rather than an approver or database decision. However, the current documents do not yet define a cryptographically implementable attestation format.

The largest blockers are:

1. The exact canonical serialization is undefined.
2. The signature payload and public-key derivation are undefined.
3. Attestation nonce and key-lifecycle semantics are incomplete.
4. AI attestor compromise and key revocation are not fully specified.
5. Resolver selection and timeout behavior remain ambiguous.
6. Agreement and child state-machine transitions are not complete.
7. Transaction and PostgreSQL recovery behavior needs explicit reconciliation state.
8. The migration plan does not specify V1/V2 XDR routing safely.

The architecture is not yet ready for Rust implementation.

---

## Findings

## V2-AUD-001

**Severity:** Critical  
**Affected component:** Cryptographic authentication  
**Blocks implementation:** Yes

### Finding

The architecture requires Ed25519 but does not define:

- The exact bytes signed.
- The canonical envelope encoding.
- The Ed25519 public-key representation.
- Whether the signer is a Stellar account or a contract-controlled account.
- Whether `ed25519_verify` signs a raw payload or a hash of a canonical payload.
- Whether signatures use Stellar's standard transaction signing convention or arbitrary-message signing.

The documents mention canonical JSON and XDR-compatible encoding but allow both as alternatives. That is not deterministic until one format is fixed.

### Exploit or failure scenario

Two backend implementations may generate different bytes for the same agreement or verdict, resulting in valid-looking attestations that always fail verification, or a future implementation that accidentally authorizes a different payload.

### Recommended correction

Define a protocol-level binary envelope using fixed-width fields or deterministic XDR serialization.

The envelope should include:

```text
domain_separator
protocol_version
network_passphrase_hash or network identifier
contract_id
parent_id
child_id
agreement_id
agreement_version
agreement_hash
submission_id
submission_version
evidence_hash
action/type
verdict
evaluation_digest
issued_at
expires_at
nonce
attestor_role
```

Rules:

- Publish one canonical serializer.
- Publish exact integer widths and endianness.
- Hash the canonical envelope with Soroban `env.crypto().sha256(...)`.
- Sign the resulting 32-byte digest for Ed25519.
- Store the public key as `BytesN<32>`.
- Store account and contract signers explicitly; do not treat a contract address as an Ed25519 public key.
- Use one fixed test vector suite shared by Rust and TypeScript.

---

## V2-AUD-002

**Severity:** Critical  
**Affected component:** Verdict replay protection  
**Blocks implementation:** Yes

### Finding

The attestation envelope omits some required bindings:

- Parent ID is not included in the verdict payload.
- A separate submission ID is not defined.
- Nonce is optional in description rather than universally required.
- Key epoch and key generation are not included.
- The replay key also does not include attestor role or attestation type.

The same signature could potentially be presented again in a context that differs only by parent, attestor role or protocol policy unless all fields are enforced.

### Exploit or failure scenario

A valid signature for Child A can be confused with another record if backend and contract validation fail to bind every context field. A reassessment or key rotation could also validate an old verdict if key epoch is not encoded.

### Recommended correction

Make the following fields mandatory and uniquely bound:

- Contract ID
- Network identifier
- Protocol version
- Parent ID
- Child ID
- Agreement ID or derived agreement key
- Agreement version
- Agreement hash
- Submission ID
- Submission version
- Evidence hash
- Verdict
- Evaluation digest
- Issued-at
- Expires-at
- Key epoch
- Attestation nonce

Use a deterministic replay key:

```text
SHA256(
  domain ||
  protocol_version ||
  contract_id ||
  parent_id ||
  child_id ||
  submission_id ||
  submission_version ||
  agreement_hash ||
  evidence_hash ||
  nonce
)
```

Store consumed nonce/replay keys. A terminal child state alone is insufficient for a reusable attestation.

---

## V2-AUD-003

**Severity:** Critical  
**Affected component:** AI attestor trust and key lifecycle  
**Blocks implementation:** Yes

### Finding

The AI attestor design defines threshold signatures but omits:

- Attestor identities and independence requirements.
- Key epochs.
- Revocation.
- Suspension.
- Key rotation.
- Quorum change procedure.
- Minimum threshold governance.
- Which organisation controls each key.

The migration plan also omits an emergency key-disable mechanism.

### Exploit or failure scenario

One compromised or malicious organisation could control enough threshold keys. Revoking a key leaves a signed attestation ambiguous or an old key remains trusted indefinitely. A quorum can be changed to weaken security without an auditable transition.

### Recommended correction

Add a three-part attestor policy:

```rust
pub struct AttestorPolicy {
    active_epoch: u32,
    keys: Vec<AttestorKey>,
    threshold: u32,
    previous_epoch_grace: u32,
    policy_version: u32,
}
```

For each key:

```rust
pub struct AttestorKey {
    public_key: BytesN<32>,
    role: AttestorRole,
    organisation_id: Symbol,
    status: KeyStatus,
    activated_at: u64,
    expires_at: Option<u64>,
}
```

Require:

- Unique organisation IDs for every threshold participant.
- Threshold keys from at least two independent organisations.
- A quorum-change policy signed/authorized by a separate governance role.
- Key epochs in attestations.
- A `Suspended` state that rejects old attestations immediately.
- Time-limited grace periods for rotation.
- A monotonic policy version.

Do not permit an administrator to silently replace the threshold with a value chosen after compromise.

---

## V2-AUD-004

**Severity:** High  
**Affected component:** AI attestation semantics  
**Blocks implementation:** Yes

### Finding

The documents do not define whether the attestor certifies:

- Raw model output.
- A canonical evaluation against acceptance criteria.
- Provider/model identity.
- Evidence completeness.
- Confidence.
- The evidence and criteria digests.
- A human-verified result.
- A final policy decision.

They also do not define whether the attestor verifies that the evidence digest belongs to the submitted evidence or only signs a backend-provided digest.

### Exploit or failure scenario

An attestor could sign the label `Approved` for an evaluation that was not over the original acceptance criteria or evidence. The AI verdict would look cryptographically valid while remaining semantically wrong.

### Recommended correction

Define an explicit AI attestation payload:

```text
attestation_type = AI_EVALUATION_V1
provider_id
model_id
provider_run_id
criteria_root_hash
evidence_root_hash
evaluated_evidence_hash
criteria_result_digest
verdict
confidence
inconclusive_reason_code
policy_version
```

The attestor must certify a canonical evaluation, not merely sign a text response.

The contract should verify:

- `evaluated_evidence_hash == child.evidence_hash`
- `criteria_root_hash == agreement.acceptance_criteria_hash`
- `verdict` is one of the approved enum values.
- Inconclusive cannot be expressed with approval confidence.
- The attestor's policy version is active.

---

## V2-AUD-005

**Severity:** High  
**Affected component:** 2-of-N threshold design  
**Blocks implementation:** Until human governance is resolved

### Finding

A 2-of-N policy is proposed as preferred but no minimum N, organisation separation or compromised-key response is defined.

If a single organisation controls several key names, 2-of-N provides little real independence.

### Exploit or failure scenario

Two colluding or compromised keys controlled by one organisation could approve false AI verdicts. If N is two, one key compromise plus owner-supplied threshold policy changes could be enough.

### Recommended correction

Require a governance decision specifying:

- Minimum N.
- Minimum independent organisations.
- Maximum keys per organisation.
- Minimum threshold.
- Whether organisational diversity is part of verification.
- Quorum-change governance.
- Emergency suspension process.

Recommended starting point:

- Three independent organisations.
- 2-of-3 threshold.
- No organisation more than one key.
- Third-party key ceremony.
- Independent monitoring for duplicate results.

This is a policy decision, not merely a code choice.

---

## V2-AUD-006

**Severity:** Critical  
**Affected component:** Founder signature binding  
**Blocks implementation:** Yes

### Finding

The founder attestation may be an `Address` signature or a configured founder-specified multisig, but it is not defined whether the founder key is an Ed25519 account or contract account.

Soroban SDK 29 provides `env.crypto().ed25519_verify(...)`, but it verifies raw Ed25519 public keys. Contract accounts require the custom account auth model instead.

### Exploit or failure scenario

Implementation of founder authorization may accept a contract address as a key, skip signature verification, or fail to map a Stellar G-address to a raw Ed25519 public key.

### Recommended correction

For V2, define one founder signature type:

- A Stellar Ed25519 account address.
- Raw Ed25519 public key derived from it.
- Canonical verdict digest.
- Ed25519 signature 64 bytes.

If multisig is required:

- Use a Stellar/Soroban custom-account or on-chain multisig contract explicitly.
- Do not present it as a raw Ed25519 account.
- Add the multisig contract address and policy version to the attestation.

Do not mix address types in the attestor storage model.

---

## V2-AUD-007

**Severity:** High  
**Affected component:** Signature replay and nonce lifetime  
**Blocks implementation:** Yes

### Finding

The documents describe nonce storage and attestation expiry but do not define:

- Whether nonce is random or deterministic.
- Whether nonce is consumed at verification or settlement.
- Whether expired signatures remain stored.
- Whether a signature can be submitted before child submission and later replayed.
- Whether an attestor signature can be submitted for a stale reassessment.

### Exploit or failure scenario

A signature is submitted early or reused under a changed state. If nonce consumption happens at attestation submission, one of two competing signatures could be replayed. If it happens only at settlement, stale attestations can accumulate and consume storage.

### Recommended correction

Define separate lifecycle states:

- Signature nonce pending.
- Signature nonce consumed for exact submission.
- Signature nonce expired.
- Signature nonce revoked.

Consume an attestation into a submission-specific record only after:

- Current key epoch is active.
- Payload bindings match.
- Signature is valid.
- Timestamp and expiry are valid.

Terminal settlement and a separate settlement replay key should prevent duplicate use.

Expired signatures must be rejected and remain non-authoritative. The backend should regenerate and resubmit.

---

## V2-AUD-008

**Severity:** Critical  
**Affected component:** State-machine completeness  
**Blocks implementation:** Yes

### Finding

The state diagrams are incomplete:

- Parent `FundingRequired`, `Funded`, `Active` transitions are not authorized function-by-function.
- The child diagram jumps directly from `AgreementActive` to `VerificationPending`.
- The agreement amendment diagram has no parent/child/dependency rules.
- `ResolvedRelease` is both a dispute terminal state and a transition to settlement eligible.
- `RejectedFinal` and `RevisionRequested` do not have explicit on-chain resubmission invariants.
- `Cancelled` is reachable from multiple states without a transition table.
- `HumanReview` has no exact state entry and exit conditions.
- `EvidenceWindow` and `ResolverReview` have no stored deadline transitions.
- The state diagrams include no parent and child accounting fields.

### Exploit or failure scenario

Implementation of the diagrams may introduce combinations that allow settlement without valid dual verification, or cancellation/refund after submitted work.

### Recommended correction

Before implementation, define a single explicit transition table containing:

- Current state
- Function
- Required role
- Required attestation
- Required agreement/submission version
- Required deadline condition
- Storage updates
- Next state
- Allowed replay

The parent, agreement, child and dispute states should be separate state enums but one state-transition transaction must update only internally consistent combinations.

---

## V2-AUD-009

**Severity:** Critical  
**Affected component:** Settlement eligibility  
**Blocks implementation:** Yes

### Finding

The documents say settlement is only for matching approval and valid state, but no exact function establishes `SettlementEligible`.

Direct caller combinations could set:

- Founder approved.
- AI approved.
- Child submitted.
- Agreement active.
- Dispute open.

If `SettlementEligible` is mutable by an external role or a database-synchronized function, direct calls could bypass the intended gate.

### Exploit or failure scenario

An approver or backend with an unauthorized setter role can mark a child eligible. Even if founder and AI storage are present, a direct state mutation bypasses the verification matrix.

### Recommended correction

There must be no public function that accepts an arbitrary `SettlementEligible` boolean.

The contract should derive eligibility atomically after valid:

- Founder attestation
- AI attestation threshold
- Submission/evidence/agreement bindings
- No open dispute

Only a private internal transition helper should set settlement eligibility.

Settlement itself must revalidate all attestations and state.

No function named `accept_work_v2` should make settlement eligible.

---

## V2-AUD-010

**Severity:** Critical  
**Affected component:** Partial settlement accounting  
**Blocks implementation:** Yes

### Finding

The architecture allows partial settlement but does not define:

- Maximum partial amount.
- Sum of all partial settlements.
- Whether partial settlement terminally consumes the child.
- Whether remaining escrow can be refunded or resettled.
- Whether partial release requires a specific attestation or resolver threshold.
- Whether matching rejection can coexist with partial settlement.

### Exploit or failure scenario

Repeated partial settlements could transfer more than the child budget or use stale resolution attestations to exceed remaining escrow.

### Recommended correction

Add the following invariants:

```text
0 < partial_amount <= child.remaining_budget
sum(settled_amount + partial_amount) == child.settled_amount
child.settled_amount <= child.budget
parent.settled_amount + partial_settlement <= funded_amount
resolved_partial_attestation_nonce is consumed once
```

Define a terminal state:

- `PartiallySettled` should be terminal unless a separate policy explicitly permits additional partial payments.
- If multiple partial payments are permitted, define a maximum and monotonic remaining amount.

Reject partial settlement unless the resolver outcome is explicitly authorized and the child dispute state permits it.

---

## V2-AUD-011

**Severity:** High  
**Affected component:** Cancellation and refunds  
**Blocks implementation:** Yes

### Finding

The cancellation and refund rules are too broad:

- “Policy explicitly permits” is undefined.
- It is unclear whether cancellation is allowed after evidence submission.
- Refund checks `no open disputes/children` but an already rejected, revision-only or pending settlement child might not be represented as open.
- There is no explicit unallocated/cancelled accounting field.
- The owner could cancel and refund between a matching rejection and a provider dispute if the grace window is not enforced.

### Exploit or failure scenario

The owner could prevent provider reassessment or dispute by cancelling/refunding unprotected child obligations.

### Recommended correction

Define mutually exclusive child terminal states:

- `RevisionRequested`
- `DisputeOpen`
- `DisputedEvidenceWindow`
- `ResolvedUphold`
- `ResolvedRelease`
- `CancelledPreSubmission`
- `CancelledProtectedPolicy`

Cancellation must:

- Be blocked after work submission unless an explicit cancellation policy was agreed.
- Preserve provider revision and dispute rights.
- Refund only the unused allocation.
- Update allocated, cancelled and open-child counters in the same Soroban invocation.
- Reject cancellation while any dispute deadline or evidence/review deadline is pending.

Refund must require an exact invariant and no state with provider entitlement.

---

## V2-AUD-012

**Severity:** High  
**Affected component:** Resolver selection and authority  
**Blocks implementation:** Yes

### Finding

The security model says resolvers are allowlisted and independent, but:

- It does not define where resolver policy is configured.
- It does not require owner/provider/founder exclusion.
- It permits `requireIndependentResolver=false`.
- It does not define resolver key epoch or threshold.
- Founder could be a resolver under a permissive policy.
- Resolver outcome can request evidence indefinitely.
- A quorum mechanism is mentioned but not defined.

### Exploit or failure scenario

An owner or founder may resolve their own dispute if the independent-resolver requirement is disabled or if allowlist governance is ambiguous.

### Recommended correction

Set independent resolution as the default and require an explicit compatibility exception.

Resolver policy must bind:

- Resolver contract addresses or ed25519 public keys.
- Threshold.
- Organisation separation.
- Owner exclusion.
- Provider exclusion.
- Founder exclusion unless separately approved.
- Evidence deadline.
- Maximum resolution deadline.
- Maximum evidence extensions.
- Allowed outcomes.
- Policy version.
- Key epoch.

No resolver outcome may alter the agreement hash or acceptance criteria.

---

## V2-AUD-013

**Severity:** High  
**Affected component:** Dispute timeout and liveness  
**Blocks implementation:** Yes

### Finding

The documents define open, evidence and resolver deadlines but do not define a terminal fallback if a resolver does not act.

An open dispute can remain indefinitely if no resolution call occurs or only “request evidence” is called repeatedly.

### Exploit or failure scenario

The provider can have escrow locked indefinitely. The owner can similarly create disputes that block refund/closure.

### Recommended correction

Define a finite timeline:

- Evidence window maximum.
- Resolver decision window maximum.
- Maximum evidence extension count.
- Timeout outcome.
- Automatic escalation to a backup resolver set.
- Final worker-protective timeout policy.

Worker-protective default:

- Timeout never automatically confiscates.
- Timeout never automatically approves provider work.
- It moves into `HumanReviewRequired` or `PendingBackupResolver`.
- If no legal final outcome exists, escrow remains locked and refund/closure remain blocked.

Use on-chain ledger timestamps and no repeated evidence-extension bypass.

---

## V2-AUD-014

**Severity:** High  
**Affected component:** Backend offline and attestation recovery  
**Blocks implementation:** Until reconciliation is specified

### Finding

The migration and architecture state that the backend prepares XDR and attests, but do not define:

- Attestation submission after backend downtime.
- Pending attestation persistence.
- Expiry extension or resubmission.
- Which party can submit an already-issued attestation.
- Recovery if Stellar succeeds but PostgreSQL fails.
- Reconciliation of settlement and dispute records.

### Exploit or failure scenario

A successful transaction has no matching workflow record, or a failed transaction appears settled/reconciled. Old pending attestations can be retried against a changed submission state.

### Recommended correction

Add explicit reconciliation states:

```text
XDR_PREPARED
XDR_SIGNED
SUBMITTED_PENDING
CONFIRMED_SUCCESS
CONFIRMED_FAILED
RECONCILIATION_REQUIRED
RECONCILED
```

Store:

- Transaction hash
- Contract ID
- Operation
- Parent/child ID
- Submission/attestation nonce
- Submitted-at
- Ledger
- On-chain status
- Reconciliation attempts

On startup or poll:

- Read transaction status from Stellar.
- Read on-chain contract state.
- Upsert PostgreSQL only from confirmed on-chain state.
- Never insert a dispute or settlement before confirmed success.
- Mark mismatch records for operator review.

Pending attestations must be revalidated against current submission/evidence/hash state before submission.

---

## V2-AUD-015

**Severity:** High  
**Affected component:** Soroban storage and transaction constraints  
**Blocks implementation:** Yes

### Finding

The design stores vectors of attestations and resolvers but does not specify storage structure or resource limits.

Potential issues include:

- Growing per-child attestation and nonce records.
- Large agreement state.
- Large resolver lists.
- Multi-attestor signature verification in one invocation.
- Transaction CPU and storage footprint.
- Repeated state reads and writes.
- Persistent storage TTL.

Soroban SDK 29 provides `Vec`, `Map`, `Bytes`, `BytesN`, `env.crypto()` and persistent storage, but no vector design is specified.

### Exploit or failure scenario

A valid workflow exceeds transaction resources or storage TTLs, a nonce set grows unbounded, or old records become inaccessible.

### Recommended correction

Define bounded storage structures:

- Separate policy instance data from submission-specific persistent records.
- Store one compact attestation status per submission.
- Store consumed replay keys in dedicated persistent keys.
- Limit resolver and attestor vectors by a protocol maximum.
- Use TTL extension for active parents, agreements and disputes.
- Avoid storing full text or AI explanations on-chain.
- Use fixed-size enums and bounded numeric fields.
- Benchmark and fuzz maximum signature threshold and state sizes.

The contract implementation should include a storage model and resource estimate before code review.

---

## V2-AUD-016

**Severity:** High  
**Affected component:** Settlement accounting atomicity  
**Blocks implementation:** Yes

### Finding

The document states all transitions are atomic but does not provide exact checked accounting.

Soroban invocations are atomic at the contract level, but the contract must implement all invariants in one invocation.

### Exploit or failure scenario

Settlement, partial settlement or cancellation could update child state without updating the parent allocation or vice versa.

### Recommended correction

Define and test these invariants:

```text
allocated_budget ==
settled_budget + partial_budget + refunded_budget +
cancelled_budget + open_child_budget

settled_budget + partial_budget <= funded_amount

parent.refunded_amount <= funded_amount -
parent.settled_amount -
parent.partial_settlement_amount

child.settled_amount + child.partial_settlement_amount <= child.budget

child.status == Settled/PartiallySettled only if parent is updated
```

Use checked arithmetic for every addition, subtraction and budget comparison.

---

## V2-AUD-017

**Severity:** Medium  
**Affected component:** Migration contract routing  
**Blocks implementation:** Yes, before backend integration

### Finding

The migration plan specifies contract-version routing but does not update the existing transaction submit layer.

The current submit validation allows only the configured contract ID and may reject V2 if not addressed. Operation and child arguments were not previously verified by the migration design.

### Exploit or failure scenario

V1 and V2 operations could be routed to the wrong contract or V2 metadata could be stored against V1. A signed V2 XDR could be relabeled through backend metadata.

### Recommended correction

Add a contract registry lookup before XDR submission:

- Contract version
- Contract ID
- Network
- Allowed operation set
- Read/write state
- Historical-only flag

The submit endpoint must validate:

- Exact contract ID
- Exact operation
- Parent/child IDs
- Sender address
- Active contract version

Database migration must add constraints but must not rewrite V1 records.

---

## V2-AUD-018

**Severity:** Medium  
**Affected component:** Emergency pause and upgrade authority  
**Blocks implementation:** Not necessarily for first implementation

### Finding

The migration plan mentions pause/rollback but does not specify who holds pause authority or whether pause is possible.

The architecture should not add an unrestricted owner stop function that can seize or redirect funds.

### Exploit or failure scenario

An owner pause key could freeze provider settlement or a compromised pause key could indefinitely block financial transitions.

### Recommended correction

If pause is included:

- Use a separately governed pause authority.
- Pause only new submissions and settlement, not verified refunds or immutable accounting where legally/operationally safe.
- Store pause epoch.
- Require a separate unpause quorum.
- Exclude pause authority from financial transfer and dispute outcome roles.
- Publish an incident and recovery procedure.

Do not infer upgradeability. V2 should remain a separately deployed contract.

---

## A. Approved Architecture Decisions

The following decisions are sound and should be preserved:

1. Deploy V2 alongside V1 under a new contract ID.
2. Keep V1 historical and unchanged.
3. Move agreement confirmation and dual verification on-chain.
4. Never give the AI provider private signing keys.
5. Use canonical agreement hashes.
6. Preserve previous agreement versions.
7. Matching rejection must not confiscate funds.
8. Inconclusive AI results cannot independently settle.
9. Independent dispute resolution must be configurable.
10. Settlement replay must be prevented.
11. Deadline expiration must not imply approval.
12. Financial transitions should use checked arithmetic.
13. Full agreement text remains off-chain.
14. The backend remains an index and attestation coordinator, not the final trust authority.

## B. Decisions Requiring Human Approval

The following require explicit product, governance or security policy decisions before implementation:

1. Founder signature mechanism: raw Ed25519 or custom multisig.
2. Attestor threshold, number and independence.
3. Minimum organisations controlling attestor keys.
4. Key rotation grace period.
5. Quorum-change authority.
6. Attestor key compromise response.
7. Whether a resolver is always independent or a policy exception is allowed.
8. Resolver quorum and fallback set.
9. Maximum dispute evidence extensions.
10. Dispute timeout default.
11. Maximum partial settlement count.
12. Whether cancelled submitted work refunds allocation or preserves dispute rights.
13. Emergency pause scope and authority.
14. Canonical agreement serialization and canonical JSON/XDR library.
15. Attestation expiration windows.

## C. Outstanding Security Risks

The architecture still carries these risks until the corresponding findings are resolved:

1. Canonical signature payload ambiguity.
2. Public-key and account-type ambiguity.
3. Missing attestation key epoch and revocation.
4. Insufficient attestor independence policy.
5. AI attestor semantic certification ambiguity.
6. Founder signature replay or reassessment ambiguity.
7. Incomplete state-transition table.
8. Unspecified settlement eligibility setter.
9. Partial settlement accounting.
10. Cancellation/refund worker-protection edge cases.
11. Resolver timeout and inaction.
12. Backend/Stellar reconciliation gaps.
13. Storage growth and transaction resource limits.
14. V1/V2 contract routing ambiguity.
15. Emergency pause authority.

## D. Implementation Readiness

**Verdict: Not ready for Rust implementation yet.**

Implementation should begin only after findings marked as implementation blockers are resolved and the human approval decisions are recorded.

A safe implementation-ready package should add:

- A protocol specification.
- A fixed canonical binary/XDR envelope.
- A reference Rust and TypeScript serializer.
- A signature test vector.
- A complete state-transition table.
- A complete attestation lifecycle.
- A key-rotation and revocation model.
- An independent-resolver governance model.
- Storage and resource estimates.
- PostgreSQL reconciliation states.
- Fuzz/property test scenarios.
- A V1/V2 contract-routing registry.

No Soroban contract code or deployment should start until these documents are revised or formally frozen into an implementation specification.
