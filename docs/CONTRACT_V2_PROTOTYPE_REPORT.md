# AUREON Contract V2 Cryptographic and Resource Prototype Report

**Status:** Isolated prototype validated  
**SDK:** Soroban SDK 29.0.1  
**Deployment:** None  
**V1 modification:** None

## 1. Prototype Location

The isolated prototype is in:

- [contracts/v2_crypto_prototype/](/C:/Users/HP/OneDrive/Desktop/AUREON/contracts/v2_crypto_prototype)

It is a separate workspace contract member. It does not modify or replace:

- [aureon_engine/lib.rs](/C:/Users/HP/OneDrive/Desktop/AUREON/contracts/aureon_engine/src/lib.rs)
- Existing backend workflows
- Existing V1 deployment

## 2. Components Implemented

The prototype validates:

1. Fixed-width canonical agreement serialization.
2. Fixed-width canonical AI and founder attestation serialization.
3. SHA-256 domain-separated hashing.
4. Founder `require_auth`.
5. Ed25519 AI-attestor signature verification.
6. 1-of-1, 2-of-3 and 3-of-5 threshold verification.
7. Replay nonce protection.
8. Attestor epochs.
9. Rotation and revocation.
10. Submission/agreement/evidence binding.
11. Expiry checks.
12. Network and contract ID binding.

## 3. Test Results

Full prototype suite:

```text
7 passed
0 failed
0 skipped
```

The following scenarios passed:

| Scenario | Result |
|---|---|
| Valid AI signatures | Accepted |
| Invalid AI signature | Rejected |
| Altered payload | Rejected |
| Wrong network hash | Rejected |
| Wrong contract ID | Rejected |
| Wrong agreement version | Rejected |
| Wrong submission ID | Rejected |
| Expired attestation | Rejected |
| Replay | Rejected |
| Revoked key | Rejected |
| Insufficient quorum | Rejected |
| Founder valid authorization | Accepted |
| Forged founder metadata | Rejected |
| Wrong founder address | Rejected |
| 1-of-1 quorum | Accepted |
| 2-of-3 quorum | Accepted |
| 3-of-5 quorum | Accepted |

## 4. Cryptographic Viability

### 4.1 Canonical serialization

SDK 29 successfully serialized fixed-width agreement, AI and submission structures through `contracttype`.

The prototype uses:

- `u32` and `u64` big-endian integers.
- `i128` 16-byte big-endian integer.
- 32-byte fixed hashes and keys.
- 64-byte Ed25519 signatures.
- Fixed protocol and domain prefixes.

The implementation does not use JSON for signed values.

### 4.2 Domain separation

The prototype binds:

- Protocol version.
- Network hash.
- Contract ID.
- Operation kind.
- Parent ID.
- Child ID.
- Agreement ID and version.
- Agreement hash.
- Submission ID and version.
- Evidence hash.
- Key epoch.
- Attestation nonce.
- Expiry.

Wrong network and contract values were rejected by the prototype.

### 4.3 Founder authentication

Founder authentication is implemented with wallet transaction authorization:

```rust
founder.require_auth();
```

The contract also verifies:

- Founder address equals configured founder.
- Founder key equals configured founder key.
- Submission binding matches.
- Agreement and evidence fields match.
- Attestation nonce is unused.

This does not require arbitrary message signing in Freighter or another Stellar wallet.

This is viable.

### 4.4 AI Ed25519 verification

Soroban SDK 29 provides:

```rust
env.crypto().ed25519_verify(
    &public_key,
    &message,
    &signature,
);
```

The prototype verified:

- 32-byte public keys.
- 64-byte signatures.
- SHA-256 32-byte messages.
- Threshold counting.
- Duplicate signature prevention.

Invalid signatures caused contract invocation failure/rejection as expected.

This is viable.

### 4.5 Key lifecycle

The prototype supports:

- Epoch numbers.
- Active, rotating, suspended and revoked states.
- Governance-authorized revocation.
- Governance-authorized key rotation.
- Duplicate organisation rejection.
- Threshold validation.

The active epoch and old epoch behavior are supported by the contract state model.

The prototype does not implement governance multisig; it uses one configured governor address for isolated validation.

The production governance mechanism remains a human/architecture approval item.

## 5. Cross-Language Vector Deliverables

Vector files and generators:

- [test_vectors.json](/C:/Users/HP/OneDrive/Desktop/AUREON/contracts/v2_crypto_prototype/test_vectors.json)
- [generate_cross_language_vectors.mjs](/C:/Users/HP/OneDrive/Desktop/AUREON/contracts/v2_crypto_prototype/generate_cross_language_vectors.mjs)

The Node generator emits canonical agreement and AI attestation bytes and SHA-256 digests.

Rust SDK 29 measured vectors:

```text
Agreement digest:
e6317ee1aaed766ad69cc71c0362cfd544d46aa3f31476305e6ea03de92f3d8c

AI attestation digest:
46684f0df914018b3bd2dd2d0b09b9c8123a470f0b0a8de5bda3ca9a1526ee6f
```

The vectors are fixed and reproducible at the prototype level.

## 6. Benchmark Results

### 6.1 CPU, memory and storage estimates

SDK host test measurements:

| Threshold | Instructions | Memory bytes | Write entries | Write bytes | Estimated fee |
|---|---:|---:|---:|---:|---:|
| 1-of-1 | 633953 | 27632 | 1 | 132 | 12376 stroops |
| 2-of-3 | 1082585 | 31846 | 1 | 132 | 12690 stroops |
| 3-of-5 | 1533309 | 36068 | 1 | 132 | 13006 stroops |

The measurements are from the SDK host test environment.

They do not include VM/WASM instantiation costs for a deployed contract. They are useful as relative verification results but not as final production fees.

### 6.2 XDR argument sizes

Measured Soroban `ScVal` XDR argument sizes:

| Value | XDR bytes |
|---|---:|
| AI attestation | 1200 |
| Two-signature vector | 340 |
| Submission binding | 396 |

These are arguments only.

The complete transaction XDR size depends on:

- Account source.
- Sequence number.
- Host-function invocation.
- Signature and transaction envelope.
- Ledger and resource fee fields.

It was not possible to obtain final network XDR size in this offline prototype without a live source account and transaction simulation.

No Soroban limitation prevents a fixed-size 1200-byte AI attestation.

### 6.3 WASM size

Prototype optimized WASM size:

```text
17913 bytes
```

This is small enough for the existing contract-size class.

### 6.4 Storage footprint

One replay entry write measured:

```text
write bytes: 132
```

The replay entry bump reported:

```text
persistent rent ledger bytes: 540540
```

Using 5-second ledger intervals, the cost-estimator bump corresponds to approximately:

```text
540540 ledgers * 5 seconds / 86400
= approximately 31.3 days
```

This is an SDK snapshot estimate, not a production rent quote.

The prototype does not measure:

- Complete attestor policy entry size.
- Complete resolver policy entry size.
- Complete agreement/submission structure size.
- TTL footprint under repeated 5-day and 180-day operations.

These require implementation and Testnet cost measurement.

## 7. SDK 29 Limitations

No SDK limitation prevented:

- Ed25519 verification.
- Fixed `BytesN<32>` and `BytesN<64>` values.
- Threshold loops.
- Replay storage.
- Key epochs.
- Founder `require_auth`.
- Agreement/submission binding.

Limitations found:

1. Invalid Ed25519 verification panics/reverts rather than returning a normal boolean.
   - The contract must treat any invocation containing invalid signatures as a revert.
2. Native test cost estimates underestimate WASM VM costs.
3. Final transaction size and ledger fees require a simulated or live transaction.
4. Persistent rent and TTL require network/resource measurement.
5. The SDK test does not prove production key governance.

## 8. Resource Recommendations

Recommended protocol limits:

| Item | Recommended limit |
|---|---:|
| AI attestors | 5 |
| AI threshold | 2 or 3 |
| Resolver keys | 5 |
| Evidence references | 8 |
| Reassessment count | 2, pending final policy approval |
| Dispute evidence extensions | 1 |

The measured 3-of-5 cost is approximately 1.53 million instructions and remains far below SDK 29's 400-million-instruction mainnet invocation limit.

## 9. Security Result

The proposed cryptographic design is viable.

It can prevent:

- Direct founder metadata forgery.
- Altered attestation payload use.
- Wrong network use.
- Wrong contract use.
- Wrong agreement version use.
- Wrong submission use.
- Replay.
- Revoked-key use.
- Insufficient quorum use.
- Expired attestation use.

The following remain product/governance decisions:

- Final attestor count and threshold.
- Independent organisation identities.
- Governance authority for rotation/revocation.
- Reassessment count.
- Attestation duration.
- Dispute durations.
- Final partial settlement policy.

## 10. Remaining Validation Requirements

Before Rust implementation:

1. Add test vectors for the exact final agreement envelope.
2. Add independent TypeScript canonical encoding and digest assertions.
3. Add Ed25519 signature vectors with fixed public/private test keys.
4. Measure full WASM transaction size through a Stellar SDK transaction simulation.
5. Measure persistent storage and TTL under realistic 2-of-3 and 3-of-5 policies.
6. Add a governance multisig/quorum mechanism.
7. Run fuzz/property tests after implementation.

## 11. Final Recommendation

**Viable:** The proposed V2 cryptographic design is viable for implementation.

Proceed to V2 implementation only after:

- Governance decisions are recorded.
- Cross-language signature vectors are finalized.
- A full implementation host test suite is added.
- Independent transaction and resource measurements are repeated with the complete contract.
- The existing V1 contract remains unchanged.
