# AUREON Contract V2 Security Model

**Status:** Design only  
**Scope:** On-chain authorization, attestation, dispute resolution and financial invariant design

## 1. Trust Boundaries

### 1.1 On-chain

Soroban enforces:

- Address authorization
- Agreement confirmation
- Agreement/version/hash consistency
- Funding and accounting
- Settlement eligibility
- Attestation validity
- Replay protection
- Independent resolver authorization
- Deadline and state transitions

### 1.2 Backend

The backend:

- Stores full agreement text and evidence metadata
- Runs AI evaluation
- Builds unsigned XDR
- Maintains an index and audit trail
- Reconciles on-chain state
- Hosts the verification attestor policy

The backend must never be the sole authority for financial release.

### 1.3 AI Provider

The AI provider:

- Evaluates original acceptance criteria
- Produces a structured verdict and explanation
- Cannot call contract financial functions
- Cannot hold a private attestor key
- Cannot independently approve settlement

### 1.4 Founder

The founder/approver:

- Signs a verdict as an independent human reviewer
- Must not be the sole financial approver
- Cannot bypass matching-verification rules
- Cannot be made irrelevant by an AI result

### 1.5 Resolver

A resolver:

- Must be independently allowlisted
- Cannot be owner or provider in a restricted dispute
- Cannot unilaterally alter agreement terms
- Must sign an outcome under replay protection

## 2. Direct-Call Threat

Contract V1 allows:

- Approver to call `accept_work`
- Approver to call `reject_work`
- Owner to call `resolve_dispute`
- Anyone to call `settle_child`

The direct-call bypass is not solved by hiding API buttons or adding backend checks.

Contract V2 requires all direct calls to satisfy on-chain state and attestation:

- `accept_work_v2` is not a standalone settlement function.
- Settlement does not rely on a mutable child status set by approver alone.
- Dispute resolution requires an authorized resolver quorum.
- Agreement activation requires both parties.

## 3. Authorization Matrix

| Actor | Create/fund | Agree | Submit | Founder verdict | AI attestation | Resolve dispute | Settlement |
|---|---:|---:|---:|---:|---:|---:|---:|
| Owner | Yes | One confirmation | No | No | No | Restricted | No direct bypass |
| Provider | No | One confirmation | Yes | No | No | No | No direct bypass |
| Founder/Approver | No | No | No | Yes | No | Maybe resolver policy | No direct bypass |
| AI provider | No | No | No | No | No private key | No | No |
| Verification attestor | No | No | No | No | Yes | No | No |
| Independent resolver | No | No | No | No | No | Yes | No direct bypass |
| Permissionless caller | No | No | No | No | No | No | Only if all on-chain gates pass |

## 4. Founder and AI Authentication

### 4.1 Recommended cryptographic mechanism

Use canonical byte encodings and ed25519 signatures for verdict attestations.

Alternative options:

- Soroban Ed25519 verify for individual signatures.
- Stellar multisig as a backend/contract administrative mechanism.
- A separate 2-of-N verification attestor set.

The AI provider must not receive attestor private keys.

### 4.2 Founder attestation

The founder envelope is signed by the configured founder address or a founder-specified multisig key.

The contract verifies:

- Signature validity
- Founder address/role
- Child ID
- Submission version
- Evidence hash
- Agreement hash
- Verdict
- Attestation expiry
- Unique nonce

### 4.3 AI attestation

The attestor service signs a digest that represents:

- AI provider identity
- AI model identity
- Canonical evaluation output
- Criteria digest
- Evidence digest
- Submission version
- Agreement hash
- Confidence
- Inconclusive status

The AI provider's raw natural-language response is not treated as cryptographic authorization.

The contract requires the configured threshold of attestor signatures:

- `1-of-N` is not recommended for production.
- `2-of-N` or `3-of-N` is preferred.
- Threshold keys must be independently managed and rotated.

The attestor keys may only attest verifier outcomes and should not possess owner, provider or treasury signing roles.

## 5. Agreement Security

### 5.1 Canonical agreement binding

The agreement hash must be the SHA-256 or Soroban BytesN<32> hash of canonical JSON or deterministic XDR-compatible encoding.

Each hash binds:

- Parent and child
- Version number
- Participants
- Budget and asset
- Dates and deadlines
- Acceptance criteria
- Dispute policy
- Verification configuration

### 5.2 Amendment protection

Before activation:

- Owner proposes and provider confirms or vice versa.
- One party's proposal is not unilateral activation.

After activation:

- Every amendment creates a new version.
- The previous active hash remains active until the amendment is confirmed.
- Settlement uses the active hash.
- The latest proposed hash cannot override the active hash without both confirmations.

### 5.3 Funding protection

`fund_parent_v2` must reject:

- No confirmed agreement
- Mismatched payment asset
- Budget mismatch
- Owner not configured
- Existing funding
- An unconfirmed amendment

## 6. Settlement Security

Settlement is the highest-risk function.

### 6.1 Required state

The contract requires:

- Child is in `SettlementEligible`
- Parent is funded and active
- Active agreement hash matches
- Submitted evidence hash matches
- Submission version matches
- Founder verdict is approved
- AI verdict is approved and threshold signatures are valid
- No unresolved conflict or dispute
- Replay key unused
- Accounting invariants hold

### 6.2 Forbidden settlement paths

The contract must reject:

- Approved founder + inconclusive AI
- Rejected founder + approved AI
- Matching rejection
- Expired attestations
- Evidence hash mismatch
- Agreement hash mismatch
- Submission version mismatch
- Expired or reused nonce
- Disputed child
- Already settled child

### 6.3 Replay protection

Use a replay key containing:

- Contract ID
- Chain/network identifier
- Child ID
- Submission version
- Evidence hash
- Agreement hash
- Attestation nonce

Store:

- Used attestation IDs
- Used settlement replay keys
- Terminal child state
- Ledger timestamp
- Settlement amount

## 7. Dispute Security

### 7.1 Automatic escalation

Automatic escalation is allowed for:

- Founder/AI conflict
- Timeout
- AI inconclusive without human resolution
- Open dispute deadline

Automatic escalation must never approve or reject settlement.

### 7.2 Independent resolution

The contract must verify:

- Resolver address is allowlisted.
- Threshold is met for multi-resolver policy.
- Resolver is not owner/provider when independence is required.
- Dispute is open.
- Outcome is permitted.
- Outcome deadline has not been exceeded or the policy permits late resolution.
- Resolution has not already been replayed.

### 7.3 Resolution outcomes

| Outcome | Contract effect |
|---|---|
| Release | Child becomes settlement eligible for the active budget |
| Uphold rejection | Child enters final rejection/revision state; no confiscation |
| Partial settlement | Only the policy-authorized amount can transfer |
| Request evidence | State remains open and evidence deadline can extend |

Matching rejections must not cause automatic provider loss.

## 8. Cancellation and Refund Security

### 8.1 Cancellation

V2 allows cancellation only where:

- The child has not submitted protected work.
- Any cancellation policy explicitly permits it.
- Agreement status permits it.
- Parent allocations and open-child count decrement atomically.
- No dispute or active settlement is pending.

After submission, owner cancellation must not bypass provider revision/dispute rights.

### 8.2 Refund

Refund is allowed only when:

- No open child obligations
- No open disputes
- All child settlements/cancellations are accounted
- Remaining balance is positive
- Owner is authorized
- Parent is not already closed

### 8.3 Closure

Closure requires:

```text
funded_amount ==
settled_amount +
partial_settlement_amount +
refunded_amount +
cancelled_allocations
```

No parent may close with any open dispute or open child.

## 9. Deadline Security

On-chain deadlines should use `env.ledger().timestamp()` for financial state.

Required checks:

- Submission deadline
- Review deadline
- Revision deadline
- Dispute evidence deadline
- Resolver decision deadline
- Attestation expiry

Rules:

- Deadline expiration must be deterministic.
- Timeout does not imply approval.
- Timeout does not transfer funds.
- Timeout moves state to protected escalation.
- Off-chain sweeps may request on-chain escalation but cannot mutate financial state alone.

## 10. Threat Scenarios

### 10.1 Approver accepts then calls settle directly

**Threat:** Approver bypasses founder/AI dual verification.

**V2 control:** No standalone approval makes settlement eligible. Settlement requires valid matching founder/AI attestation state.

### 10.2 Compromised AI provider

**Threat:** AI provider emits a fraudulent approval.

**V2 control:** AI provider has no signing key and no attestor privilege. A compromised provider can only produce raw output.

### 10.3 Compromised verification attestor

**Threat:** Attestor signs false approvals.

**V2 control:** Threshold policy and independent key management limit impact. Threshold attestors must be segregated. Monitoring and key rotation are required.

### 10.4 Compromised founder key

**Threat:** False founder approval.

**V2 control:** Founder approval still requires matching AI approval. AI inconclusive or rejected triggers human review/dispute.

### 10.5 Owner changes agreement after provider confirmation

**Threat:** Unilateral budget or acceptance-criteria change.

**V2 control:** Amendments create new versions and require both confirmations.

### 10.6 Replay of old approval

**Threat:** An old attestation approves a resubmission or changed agreement.

**V2 control:** Attestation binds child ID, submission version, evidence hash, agreement hash and nonce.

### 10.7 Owner self-resolves dispute

**Threat:** Owner forces payment release or rejection.

**V2 control:** Independent resolver allowlist and threshold.

### 10.8 Double settlement

**Threat:** Settlement is called twice.

**V2 control:** Terminal child state and replay key reject duplicate settlement.

### 10.9 Partial settlement accounting bug

**Threat:** Settlement plus refunds exceed funded escrow.

**V2 control:** Checked arithmetic and invariant validation on every financial transition.

### 10.10 Backend database divergence

**Threat:** Backend reports settlement eligible while on-chain state differs.

**V2 control:** Settlement eligibility is always read from/on-chain state and verified in contract.

### 10.11 Backend submits a mismatched XDR

**Threat:** Caller relabels or swaps signed operations.

**V2 control:** XDR relay verifies contract, operation, child ID and sender before submission.

## 11. Key Management

No private keys must be held in:

- PostgreSQL
- Browser local storage
- AI provider runtime
- Evidence storage
- Frontend environment variables
- Audit logs

Recommended separation:

- Owner key: owner-controlled wallet
- Provider key: provider-controlled wallet
- Founder key: independent approver wallet
- Resolver keys: independent resolver multisig
- AI attestor keys: offline or isolated threshold signing infrastructure
- Backend signing key: none, unless it only performs a specifically segregated attestation role

## 12. Security Assertions

Contract V2 must prove or test:

- No funded child can lack a confirmed active agreement.
- No settlement can occur with no valid dual-verification.
- No settlement can occur after agreement hash mismatch.
- No matching rejection can transfer provider funds.
- No owner can resolve an independent dispute.
- No provider or owner can replay a dispute resolution.
- No direct approver call can make settlement eligible.
- No AI key exists in contract or backend secret storage.
- No cancellation/refund/close operation can violate accounting.
- No partial settlement can exceed remaining budget.
