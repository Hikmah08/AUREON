#![cfg(test)]
extern crate std;
use std::vec::Vec as RustVec;

use crate::*;
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::Address as _,
    xdr::{Limited, Limits, ScVal, WriteXdr},
    Address, BytesN, Env, TryFromVal, TryIntoVal, Vec,
};

fn fixed_key(seed: u8) -> SigningKey {
    SigningKey::from_bytes(&[seed; 32])
}

fn fixed_bytes(env: &Env, seed: u8) -> BytesN<32> {
    BytesN::from_array(env, &[seed; 32])
}

fn ai_payload(env: &Env, verdict: u32, nonce: u8, epoch: u32) -> AiAttestation {
    AiAttestation {
        domain_kind: 3,
        protocol_version: PROTOCOL_VERSION,
        network_hash: BytesN::from_array(env, &[7u8; 32]),
        contract_id: BytesN::from_array(env, &[8u8; 32]),
        operation_kind: 3,
        parent_id: 42,
        child_id: 100,
        agreement_id: BytesN::from_array(env, &[9u8; 32]),
        agreement_version: 2,
        agreement_hash: BytesN::from_array(env, &[10u8; 32]),
        submission_id: BytesN::from_array(env, &[11u8; 32]),
        submission_version: 3,
        evidence_hash: BytesN::from_array(env, &[12u8; 32]),
        criteria_root: BytesN::from_array(env, &[13u8; 32]),
        evaluation_digest: BytesN::from_array(env, &[14u8; 32]),
        provider_id: BytesN::from_array(env, &[15u8; 32]),
        model_id: BytesN::from_array(env, &[16u8; 32]),
        ai_run_id: BytesN::from_array(env, &[17u8; 32]),
        verdict,
        confidence_basis_points: if verdict == AI_INCONCLUSIVE { 0 } else { 9900 },
        inconclusive_reason: if verdict == AI_INCONCLUSIVE { 1 } else { 0 },
        evaluator_version: 1,
        issued_at: env.ledger().timestamp(),
        expires_at: env.ledger().timestamp() + 3600,
        key_epoch: epoch,
        nonce: BytesN::from_array(env, &[nonce; 32]),
    }
}

fn setup(
    threshold: u32,
    key_count: u32,
) -> (
    Env,
    Address,
    Address,
    Address,
    Vec<AttestorKey>,
    RustVec<SigningKey>,
) {
    let env = Env::default();
    env.mock_all_auths();

    let governor = Address::generate(&env);
    let founder = Address::generate(&env);
    let contract_id = env.register(V2CryptoPrototype, ());
    let client = V2CryptoPrototypeClient::new(&env, &contract_id);

    let mut signing_keys = RustVec::new();
    let mut attestor_keys = Vec::new(&env);
    for i in 0..key_count {
        let seed = (i as u8) + 1;
        let signing = fixed_key(seed);
        let public_key = signing.verifying_key().to_bytes();
        let key = AttestorKey {
            public_key: BytesN::from_array(&env, &public_key),
            organisation_id: BytesN::from_array(&env, &[(i as u8) + 21; 32]),
            status: KeyStatus::Active,
            epoch: 1,
        };
        signing_keys.push(signing);
        attestor_keys.push_back(key);
    }

    client.initialize(
        &BytesN::from_array(&env, &[7u8; 32]),
        &BytesN::from_array(&env, &[8u8; 32]),
        &founder,
        &fixed_bytes(&env, 18),
        &governor,
        &attestor_keys,
        &threshold,
    );

    (env, contract_id, founder, governor, attestor_keys, signing_keys)
}

#[test]
fn canonical_argument_xdr_sizes() {
    let (env, _, _, _, _, signing_keys) = setup(2, 3);
    let payload = ai_payload(&env, AI_APPROVED, 33, 1);
    let payload_val: soroban_sdk::Val = payload.clone().try_into_val(&env).unwrap();
    let payload_scval: ScVal = ScVal::try_from_val(&env, &payload_val).unwrap();
    let mut payload_xdr = std::vec::Vec::new();
    payload_scval
        .write_xdr(&mut Limited::new(&mut payload_xdr, Limits::none()))
        .unwrap();

    let binding = SubmissionBinding {
        parent_id: 42,
        child_id: 100,
        agreement_id: BytesN::from_array(&env, &[9u8; 32]),
        agreement_version: 2,
        agreement_hash: BytesN::from_array(&env, &[10u8; 32]),
        submission_id: BytesN::from_array(&env, &[11u8; 32]),
        submission_version: 3,
        evidence_hash: BytesN::from_array(&env, &[12u8; 32]),
    };
    let binding_val: soroban_sdk::Val = binding.clone().try_into_val(&env).unwrap();
    let binding_scval: ScVal = ScVal::try_from_val(&env, &binding_val).unwrap();
    let mut binding_xdr = std::vec::Vec::new();
    binding_scval
        .write_xdr(&mut Limited::new(&mut binding_xdr, Limits::none()))
        .unwrap();

    let digest = ai_digest(&env, &payload);
    let sigs = signatures(&env, &signing_keys, &digest, 2);
    let sigs_val: soroban_sdk::Val = sigs.clone().try_into_val(&env).unwrap();
    let sigs_scval: ScVal = ScVal::try_from_val(&env, &sigs_val).unwrap();
    let mut sigs_xdr = std::vec::Vec::new();
    sigs_scval
        .write_xdr(&mut Limited::new(&mut sigs_xdr, Limits::none()))
        .unwrap();

    std::println!(
        "V2_XDR_SIZE ai_attestation_bytes={} signatures_bytes={} binding_bytes={}",
        payload_xdr.len(),
        sigs_xdr.len(),
        binding_xdr.len(),
    );
}

#[test]
fn canonical_cross_language_hash_vectors() {
    let env = Env::default();
    let contract_id = env.register(V2CryptoPrototype, ());
    let client = V2CryptoPrototypeClient::new(&env, &contract_id);
    let agreement = AgreementEnvelope {
        domain_kind: 1,
        protocol_version: PROTOCOL_VERSION,
        network_hash: BytesN::from_array(&env, &[7u8; 32]),
        contract_id: BytesN::from_array(&env, &[8u8; 32]),
        parent_id: 42,
        child_id: 100,
        agreement_id: BytesN::from_array(&env, &[9u8; 32]),
        agreement_version: 2,
        owner_key: BytesN::from_array(&env, &[0u8; 32]),
        provider_key: BytesN::from_array(&env, &[0u8; 32]),
        founder_key: BytesN::from_array(&env, &[18u8; 32]),
        payment_asset: BytesN::from_array(&env, &[1u8; 32]),
        budget: 10_000_000,
        submission_deadline: 2_000_000_000,
        review_deadline: 2_000_003_600,
        revision_window: 259_200,
        revision_allowance: 2,
        criteria_root: BytesN::from_array(&env, &[13u8; 32]),
        deliverables_root: BytesN::from_array(&env, &[14u8; 32]),
        verification_policy_root: BytesN::from_array(&env, &[15u8; 32]),
        dispute_policy_root: BytesN::from_array(&env, &[16u8; 32]),
        title_root: BytesN::from_array(&env, &[17u8; 32]),
        description_root: BytesN::from_array(&env, &[34u8; 32]),
    };
    let agreement_hash = client.hash_agreement(&agreement);

    let mut agreement_bytes = Bytes::new(&env);
    agreement_bytes.append(&Bytes::from_slice(&env, b"AUREON\0"));
    append_u32(&mut agreement_bytes, 1);
    agreement_bytes.append(&Bytes::from_slice(&env, b"\0AGREEMENT\0"));
    append_u32(&mut agreement_bytes, agreement.protocol_version);
    append_fixed(&mut agreement_bytes, &agreement.network_hash);
    append_fixed(&mut agreement_bytes, &agreement.contract_id);
    append_u32(&mut agreement_bytes, agreement.domain_kind);
    append_u64(&mut agreement_bytes, agreement.parent_id);
    append_u64(&mut agreement_bytes, agreement.child_id);
    append_fixed(&mut agreement_bytes, &agreement.agreement_id);
    append_u32(&mut agreement_bytes, agreement.agreement_version);
    append_fixed(&mut agreement_bytes, &agreement.owner_key);
    append_fixed(&mut agreement_bytes, &agreement.provider_key);
    append_fixed(&mut agreement_bytes, &agreement.founder_key);
    append_fixed(&mut agreement_bytes, &agreement.payment_asset);
    append_i128(&mut agreement_bytes, agreement.budget);
    append_u64(&mut agreement_bytes, agreement.submission_deadline);
    append_u64(&mut agreement_bytes, agreement.review_deadline);
    append_u64(&mut agreement_bytes, agreement.revision_window);
    append_u32(&mut agreement_bytes, agreement.revision_allowance);
    append_fixed(&mut agreement_bytes, &agreement.criteria_root);
    append_fixed(&mut agreement_bytes, &agreement.deliverables_root);
    append_fixed(&mut agreement_bytes, &agreement.verification_policy_root);
    append_fixed(&mut agreement_bytes, &agreement.dispute_policy_root);
    append_fixed(&mut agreement_bytes, &agreement.title_root);
    append_fixed(&mut agreement_bytes, &agreement.description_root);

    let ai = AiAttestation {
        domain_kind: 3,
        protocol_version: PROTOCOL_VERSION,
        network_hash: BytesN::from_array(&env, &[7u8; 32]),
        contract_id: BytesN::from_array(&env, &[8u8; 32]),
        operation_kind: 3,
        parent_id: 42,
        child_id: 100,
        agreement_id: BytesN::from_array(&env, &[9u8; 32]),
        agreement_version: 2,
        agreement_hash: BytesN::from_array(&env, &[10u8; 32]),
        submission_id: BytesN::from_array(&env, &[11u8; 32]),
        submission_version: 3,
        evidence_hash: BytesN::from_array(&env, &[12u8; 32]),
        criteria_root: BytesN::from_array(&env, &[13u8; 32]),
        evaluation_digest: BytesN::from_array(&env, &[14u8; 32]),
        provider_id: BytesN::from_array(&env, &[15u8; 32]),
        model_id: BytesN::from_array(&env, &[16u8; 32]),
        ai_run_id: BytesN::from_array(&env, &[17u8; 32]),
        verdict: AI_APPROVED,
        confidence_basis_points: 9900,
        inconclusive_reason: 0,
        evaluator_version: 1,
        issued_at: 2_000_000_000,
        expires_at: 2_000_003_600,
        key_epoch: 1,
        nonce: BytesN::from_array(&env, &[32u8; 32]),
    };
    let ai_hash = client.hash_ai_attestation(&ai);
    let mut agreement_raw = RustVec::new();
    for i in 0..agreement_bytes.len() {
        agreement_raw.push(agreement_bytes.get(i).unwrap());
    }
    let manual_agreement_hash = env.crypto().sha256(&agreement_bytes).to_bytes();
    std::println!(
        "V2_CROSS_VECTOR agreement_canonical={} agreement_contract_digest={} manual_agreement_digest={} ai_digest={}",
        hex::encode(agreement_raw),
        hex::encode(agreement_hash.to_array()),
        hex::encode(manual_agreement_hash.to_array()),
        hex::encode(ai_hash.to_array()),
    );
}

fn signatures(
    env: &Env,
    signing_keys: &RustVec<SigningKey>,
    digest: &BytesN<32>,
    count: usize,
) -> Vec<AttestorSignature> {
    let mut out = Vec::new(env);
    for i in 0..count {
        let signing = &signing_keys[i];
        let public_key = signing.verifying_key().to_bytes();
        let signature = signing.sign(&digest.to_array()).to_bytes();
        out.push_back(AttestorSignature {
            public_key: BytesN::from_array(env, &public_key),
            signature: BytesN::from_array(env, &signature),
        });
    }
    out
}

#[test]
fn valid_ai_attestation_and_thresholds() {
    for (threshold, key_count) in [(1u32, 1u32), (2, 3), (3, 5)] {
        let (env, contract_id, _, _, _, signing_keys) = setup(threshold, key_count);
        let client = V2CryptoPrototypeClient::new(&env, &contract_id);
        let binding = SubmissionBinding {
            parent_id: 42,
            child_id: 100,
            agreement_id: BytesN::from_array(&env, &[9u8; 32]),
            agreement_version: 2,
            agreement_hash: BytesN::from_array(&env, &[10u8; 32]),
            submission_id: BytesN::from_array(&env, &[11u8; 32]),
            submission_version: 3,
            evidence_hash: BytesN::from_array(&env, &[12u8; 32]),
        };
        client.bind_submission(&binding);

        let payload = ai_payload(&env, AI_APPROVED, 1, 1);
        let digest = client.hash_ai_attestation(&payload);
        env.cost_estimate().budget().reset_tracker();
        let result = client.verify_ai_attestation(
            &payload,
            &signatures(&env, &signing_keys, &digest, threshold as usize),
        );
        assert_eq!(result, digest);

        let resources = env.cost_estimate().resources();
        std::println!(
            "V2_BENCHMARK threshold={}-of-{} instructions={} mem_bytes={} disk_read_entries={} disk_read_bytes={} write_entries={} write_bytes={} events={} persistent_rent_ledgers={} fee={:?}",
            threshold,
            key_count,
            resources.instructions,
            resources.mem_bytes,
            resources.disk_read_entries,
            resources.disk_read_bytes,
            resources.write_entries,
            resources.write_bytes,
            resources.contract_events_size_bytes,
            resources.persistent_rent_ledger_bytes,
            env.cost_estimate().fee(),
        );
    }
}

#[test]
fn invalid_signature_altered_payload_expiry_network_and_contract() {
    let (env, contract_id, _, _, _, signing_keys) = setup(2, 3);
    let client = V2CryptoPrototypeClient::new(&env, &contract_id);
    let binding = SubmissionBinding {
        parent_id: 42,
        child_id: 100,
        agreement_id: BytesN::from_array(&env, &[9u8; 32]),
        agreement_version: 2,
        agreement_hash: BytesN::from_array(&env, &[10u8; 32]),
        submission_id: BytesN::from_array(&env, &[11u8; 32]),
        submission_version: 3,
        evidence_hash: BytesN::from_array(&env, &[12u8; 32]),
    };
    client.bind_submission(&binding);

    let payload = ai_payload(&env, AI_APPROVED, 2, 1);
    let digest = client.hash_ai_attestation(&payload);
    let mut bad = signatures(&env, &signing_keys, &digest, 2);
    bad.set(
        1,
        AttestorSignature {
            public_key: BytesN::from_array(
                &env,
                &signing_keys[1].verifying_key().to_bytes(),
            ),
            signature: BytesN::from_array(&env, &[0u8; 64]),
        },
    );
    assert!(client.try_verify_ai_attestation(&payload, &bad).is_err());

    let mut altered = payload.clone();
    altered.evidence_hash = BytesN::from_array(&env, &[99u8; 32]);
    let altered_digest = client.hash_ai_attestation(&altered);
    assert!(client.try_verify_ai_attestation(
        &altered,
        &signatures(&env, &signing_keys, &altered_digest, 2),
    ).is_err());

    let mut wrong_network = payload.clone();
    wrong_network.network_hash = BytesN::from_array(&env, &[77u8; 32]);
    assert!(client.try_verify_ai_attestation(
        &wrong_network,
        &signatures(&env, &signing_keys, &digest, 2),
    ).is_err());

    let mut wrong_contract = payload.clone();
    wrong_contract.contract_id = BytesN::from_array(&env, &[78u8; 32]);
    assert!(client.try_verify_ai_attestation(
        &wrong_contract,
        &signatures(&env, &signing_keys, &digest, 2),
    ).is_err());

    let mut expired = payload.clone();
    expired.expires_at = env.ledger().timestamp();
    assert!(client.try_verify_ai_attestation(
        &expired,
        &signatures(&env, &signing_keys, &digest, 2),
    ).is_err());
}

#[test]
fn wrong_version_submission_and_replay_are_rejected() {
    let (env, contract_id, _, _, _, signing_keys) = setup(2, 3);
    let client = V2CryptoPrototypeClient::new(&env, &contract_id);
    let binding = SubmissionBinding {
        parent_id: 42,
        child_id: 100,
        agreement_id: BytesN::from_array(&env, &[9u8; 32]),
        agreement_version: 2,
        agreement_hash: BytesN::from_array(&env, &[10u8; 32]),
        submission_id: BytesN::from_array(&env, &[11u8; 32]),
        submission_version: 3,
        evidence_hash: BytesN::from_array(&env, &[12u8; 32]),
    };
    client.bind_submission(&binding);

    let mut wrong_version = ai_payload(&env, AI_APPROVED, 3, 1);
    wrong_version.agreement_version = 99;
    let digest = client.hash_ai_attestation(&wrong_version);
    assert!(client.try_verify_ai_attestation(
        &wrong_version,
        &signatures(&env, &signing_keys, &digest, 2),
    ).is_err());

    let mut wrong_submission = ai_payload(&env, AI_APPROVED, 4, 1);
    wrong_submission.submission_id = BytesN::from_array(&env, &[88u8; 32]);
    let digest = client.hash_ai_attestation(&wrong_submission);
    assert!(client.try_verify_ai_attestation(
        &wrong_submission,
        &signatures(&env, &signing_keys, &digest, 2),
    ).is_err());

    let payload = ai_payload(&env, AI_APPROVED, 5, 1);
    let digest = client.hash_ai_attestation(&payload);
    client.verify_ai_attestation(
        &payload,
        &signatures(&env, &signing_keys, &digest, 2),
    );
    assert!(client.try_verify_ai_attestation(
        &payload,
        &signatures(&env, &signing_keys, &digest, 2),
    ).is_err());
}

#[test]
fn revoked_key_rotation_and_insufficient_quorum() {
    let (env, contract_id, _, governor, attestor_keys, signing_keys) = setup(2, 3);
    let client = V2CryptoPrototypeClient::new(&env, &contract_id);
    let binding = SubmissionBinding {
        parent_id: 42,
        child_id: 100,
        agreement_id: BytesN::from_array(&env, &[9u8; 32]),
        agreement_version: 2,
        agreement_hash: BytesN::from_array(&env, &[10u8; 32]),
        submission_id: BytesN::from_array(&env, &[11u8; 32]),
        submission_version: 3,
        evidence_hash: BytesN::from_array(&env, &[12u8; 32]),
    };
    client.bind_submission(&binding);

    let payload = ai_payload(&env, AI_APPROVED, 6, 1);
    let digest = client.hash_ai_attestation(&payload);
    assert!(client.try_verify_ai_attestation(
        &payload,
        &signatures(&env, &signing_keys, &digest, 1),
    ).is_err());

    let revoked_key = attestor_keys.get(0).unwrap().public_key;
    client.revoke_attestor(&governor, &revoked_key);

    assert!(client.try_verify_ai_attestation(
        &payload,
        &signatures(&env, &signing_keys, &digest, 2),
    ).is_err());

    let mut new_keys = Vec::new(&env);
    for i in 0..3 {
        let seed = (i as u8) + 31;
        let signing = fixed_key(seed);
        new_keys.push_back(AttestorKey {
            public_key: BytesN::from_array(&env, &signing.verifying_key().to_bytes()),
            organisation_id: BytesN::from_array(&env, &[(i as u8) + 51; 32]),
            status: KeyStatus::Active,
            epoch: 2,
        });
    }
    client.rotate_attestors(&governor, &new_keys, &2, &2);

    let mut old_payload = ai_payload(&env, AI_APPROVED, 7, 1);
    let old_digest = client.hash_ai_attestation(&old_payload);
    assert!(client.try_verify_ai_attestation(
        &old_payload,
        &signatures(&env, &signing_keys, &old_digest, 2),
    ).is_err());

    old_payload.key_epoch = 2;
    let old_digest = client.hash_ai_attestation(&old_payload);
    let mut new_signing = RustVec::new();
    for i in 0..2 {
        let signing = fixed_key((i as u8) + 31);
        new_signing.push(signing);
    }
    assert_eq!(
        client.verify_ai_attestation(
            &old_payload,
            &signatures(&env, &new_signing, &old_digest, 2),
        ),
        old_digest,
    );
}

#[test]
fn founder_require_auth_is_enforced_and_forger_metadata_is_rejected() {
    let (env, contract_id, founder, _, _, _) = setup(2, 3);
    let client = V2CryptoPrototypeClient::new(&env, &contract_id);
    let binding = SubmissionBinding {
        parent_id: 42,
        child_id: 100,
        agreement_id: BytesN::from_array(&env, &[9u8; 32]),
        agreement_version: 2,
        agreement_hash: BytesN::from_array(&env, &[10u8; 32]),
        submission_id: BytesN::from_array(&env, &[11u8; 32]),
        submission_version: 3,
        evidence_hash: BytesN::from_array(&env, &[12u8; 32]),
    };
    client.bind_submission(&binding);

    let envelope = FounderAttestation {
        domain_kind: 2,
        protocol_version: PROTOCOL_VERSION,
        network_hash: BytesN::from_array(&env, &[7u8; 32]),
        contract_id: BytesN::from_array(&env, &[8u8; 32]),
        operation_kind: 2,
        parent_id: 42,
        child_id: 100,
        agreement_id: BytesN::from_array(&env, &[9u8; 32]),
        agreement_version: 2,
        agreement_hash: BytesN::from_array(&env, &[10u8; 32]),
        submission_id: BytesN::from_array(&env, &[11u8; 32]),
        submission_version: 3,
        evidence_hash: BytesN::from_array(&env, &[12u8; 32]),
        verdict: 1,
        founder_key: fixed_bytes(&env, 18),
        evaluation_digest: BytesN::from_array(&env, &[19u8; 32]),
        issued_at: env.ledger().timestamp(),
        expires_at: env.ledger().timestamp() + 3600,
        key_epoch: 1,
        nonce: BytesN::from_array(&env, &[20u8; 32]),
    };

    assert_eq!(
        client.submit_founder_verdict(&founder, &envelope),
        client.hash_founder_attestation(&envelope),
    );

    let other = Address::generate(&env);
    assert!(client.try_submit_founder_verdict(&other, &envelope).is_err());

    let mut forged = envelope.clone();
    forged.evidence_hash = BytesN::from_array(&env, &[99u8; 32]);
    assert!(client.try_submit_founder_verdict(&founder, &forged).is_err());
}
