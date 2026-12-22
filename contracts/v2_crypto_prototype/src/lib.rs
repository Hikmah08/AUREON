#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype,
    Address, Bytes, BytesN, Env, Vec,
};

pub const PROTOCOL_VERSION: u32 = 1;
pub const AI_APPROVED: u32 = 1;
pub const AI_REJECTED: u32 = 2;
pub const AI_INCONCLUSIVE: u32 = 3;

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum PrototypeError {
    NotInitialized = 1,
    Unauthorized = 2,
    InvalidNetwork = 3,
    InvalidContract = 4,
    InvalidVersion = 5,
    InvalidSubmission = 6,
    InvalidAgreement = 7,
    InvalidEvidence = 8,
    InvalidExpiry = 9,
    ReplayUsed = 10,
    InsufficientQuorum = 11,
    RevokedKey = 12,
    WrongEpoch = 13,
    InvalidThreshold = 14,
    InvalidBinding = 15,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgreementEnvelope {
    pub domain_kind: u32,
    pub protocol_version: u32,
    pub network_hash: BytesN<32>,
    pub contract_id: BytesN<32>,
    pub parent_id: u64,
    pub child_id: u64,
    pub agreement_id: BytesN<32>,
    pub agreement_version: u32,
    pub owner_key: BytesN<32>,
    pub provider_key: BytesN<32>,
    pub founder_key: BytesN<32>,
    pub payment_asset: BytesN<32>,
    pub budget: i128,
    pub submission_deadline: u64,
    pub review_deadline: u64,
    pub revision_window: u64,
    pub revision_allowance: u32,
    pub criteria_root: BytesN<32>,
    pub deliverables_root: BytesN<32>,
    pub verification_policy_root: BytesN<32>,
    pub dispute_policy_root: BytesN<32>,
    pub title_root: BytesN<32>,
    pub description_root: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AiAttestation {
    pub domain_kind: u32,
    pub protocol_version: u32,
    pub network_hash: BytesN<32>,
    pub contract_id: BytesN<32>,
    pub operation_kind: u32,
    pub parent_id: u64,
    pub child_id: u64,
    pub agreement_id: BytesN<32>,
    pub agreement_version: u32,
    pub agreement_hash: BytesN<32>,
    pub submission_id: BytesN<32>,
    pub submission_version: u32,
    pub evidence_hash: BytesN<32>,
    pub criteria_root: BytesN<32>,
    pub evaluation_digest: BytesN<32>,
    pub provider_id: BytesN<32>,
    pub model_id: BytesN<32>,
    pub ai_run_id: BytesN<32>,
    pub verdict: u32,
    pub confidence_basis_points: u32,
    pub inconclusive_reason: u32,
    pub evaluator_version: u32,
    pub issued_at: u64,
    pub expires_at: u64,
    pub key_epoch: u32,
    pub nonce: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FounderAttestation {
    pub domain_kind: u32,
    pub protocol_version: u32,
    pub network_hash: BytesN<32>,
    pub contract_id: BytesN<32>,
    pub operation_kind: u32,
    pub parent_id: u64,
    pub child_id: u64,
    pub agreement_id: BytesN<32>,
    pub agreement_version: u32,
    pub agreement_hash: BytesN<32>,
    pub submission_id: BytesN<32>,
    pub submission_version: u32,
    pub evidence_hash: BytesN<32>,
    pub verdict: u32,
    pub founder_key: BytesN<32>,
    pub evaluation_digest: BytesN<32>,
    pub issued_at: u64,
    pub expires_at: u64,
    pub key_epoch: u32,
    pub nonce: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum KeyStatus {
    Active,
    Rotating,
    Suspended,
    Revoked,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AttestorKey {
    pub public_key: BytesN<32>,
    pub organisation_id: BytesN<32>,
    pub status: KeyStatus,
    pub epoch: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AttestorPolicy {
    pub threshold: u32,
    pub active_epoch: u32,
    pub grace_seconds: u64,
    pub keys: Vec<AttestorKey>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AttestorSignature {
    pub public_key: BytesN<32>,
    pub signature: BytesN<64>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SubmissionBinding {
    pub parent_id: u64,
    pub child_id: u64,
    pub agreement_id: BytesN<32>,
    pub agreement_version: u32,
    pub agreement_hash: BytesN<32>,
    pub submission_id: BytesN<32>,
    pub submission_version: u32,
    pub evidence_hash: BytesN<32>,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Policy,
    Founder,
    FounderKey,
    Governor,
    NetworkHash,
    ContractId,
    Binding(u64, u32),
    Replay(BytesN<32>),
}

#[contract]
pub struct V2CryptoPrototype;

#[cfg(test)]
mod test;

fn append_u32(bytes: &mut soroban_sdk::Bytes, value: u32) {
    bytes.append(&Bytes::from_slice(&bytes.env(), &value.to_be_bytes()));
}

fn append_u64(bytes: &mut soroban_sdk::Bytes, value: u64) {
    bytes.append(&Bytes::from_slice(&bytes.env(), &value.to_be_bytes()));
}

fn append_i128(bytes: &mut soroban_sdk::Bytes, value: i128) {
    bytes.append(&Bytes::from_slice(&bytes.env(), &value.to_be_bytes()));
}

fn append_fixed(bytes: &mut soroban_sdk::Bytes, value: &BytesN<32>) {
    let raw = value.to_array();
    bytes.append(&Bytes::from_slice(&bytes.env(), &raw));
}

fn agreement_digest(env: &Env, envelope: &AgreementEnvelope) -> BytesN<32> {
    let mut bytes = Bytes::new(env);
    bytes.append(&Bytes::from_slice(env, b"AUREON\0"));
    append_u32(&mut bytes, 1);
    bytes.append(&Bytes::from_slice(env, b"\0AGREEMENT\0"));
    append_u32(&mut bytes, envelope.protocol_version);
    append_fixed(&mut bytes, &envelope.network_hash);
    append_fixed(&mut bytes, &envelope.contract_id);
    append_u32(&mut bytes, envelope.domain_kind);
    append_u64(&mut bytes, envelope.parent_id);
    append_u64(&mut bytes, envelope.child_id);
    append_fixed(&mut bytes, &envelope.agreement_id);
    append_u32(&mut bytes, envelope.agreement_version);
    append_fixed(&mut bytes, &envelope.owner_key);
    append_fixed(&mut bytes, &envelope.provider_key);
    append_fixed(&mut bytes, &envelope.founder_key);
    append_fixed(&mut bytes, &envelope.payment_asset);
    append_i128(&mut bytes, envelope.budget);
    append_u64(&mut bytes, envelope.submission_deadline);
    append_u64(&mut bytes, envelope.review_deadline);
    append_u64(&mut bytes, envelope.revision_window);
    append_u32(&mut bytes, envelope.revision_allowance);
    append_fixed(&mut bytes, &envelope.criteria_root);
    append_fixed(&mut bytes, &envelope.deliverables_root);
    append_fixed(&mut bytes, &envelope.verification_policy_root);
    append_fixed(&mut bytes, &envelope.dispute_policy_root);
    append_fixed(&mut bytes, &envelope.title_root);
    append_fixed(&mut bytes, &envelope.description_root);
    env.crypto().sha256(&bytes).to_bytes()
}

fn ai_digest(env: &Env, envelope: &AiAttestation) -> BytesN<32> {
    let mut bytes = Bytes::new(env);
    bytes.append(&Bytes::from_slice(env, b"AUREON\0"));
    append_u32(&mut bytes, 1);
    bytes.append(&Bytes::from_slice(env, b"\0ATTESTATION\0"));
    append_u32(&mut bytes, envelope.protocol_version);
    append_fixed(&mut bytes, &envelope.network_hash);
    append_fixed(&mut bytes, &envelope.contract_id);
    append_u32(&mut bytes, envelope.operation_kind);
    append_u32(&mut bytes, envelope.domain_kind);
    append_u64(&mut bytes, envelope.parent_id);
    append_u64(&mut bytes, envelope.child_id);
    append_fixed(&mut bytes, &envelope.agreement_id);
    append_u32(&mut bytes, envelope.agreement_version);
    append_fixed(&mut bytes, &envelope.agreement_hash);
    append_fixed(&mut bytes, &envelope.submission_id);
    append_u32(&mut bytes, envelope.submission_version);
    append_fixed(&mut bytes, &envelope.evidence_hash);
    append_fixed(&mut bytes, &envelope.criteria_root);
    append_fixed(&mut bytes, &envelope.evaluation_digest);
    append_fixed(&mut bytes, &envelope.provider_id);
    append_fixed(&mut bytes, &envelope.model_id);
    append_fixed(&mut bytes, &envelope.ai_run_id);
    append_u32(&mut bytes, envelope.verdict);
    append_u32(&mut bytes, envelope.confidence_basis_points);
    append_u32(&mut bytes, envelope.inconclusive_reason);
    append_u32(&mut bytes, envelope.evaluator_version);
    append_u64(&mut bytes, envelope.issued_at);
    append_u64(&mut bytes, envelope.expires_at);
    append_u32(&mut bytes, envelope.key_epoch);
    append_fixed(&mut bytes, &envelope.nonce);
    env.crypto().sha256(&bytes).to_bytes()
}

fn founder_digest(env: &Env, envelope: &FounderAttestation) -> BytesN<32> {
    let mut bytes = Bytes::new(env);
    bytes.append(&Bytes::from_slice(env, b"AUREON\0"));
    append_u32(&mut bytes, 1);
    bytes.append(&Bytes::from_slice(env, b"\0ATTESTATION\0"));
    append_u32(&mut bytes, envelope.protocol_version);
    append_fixed(&mut bytes, &envelope.network_hash);
    append_fixed(&mut bytes, &envelope.contract_id);
    append_u32(&mut bytes, envelope.operation_kind);
    append_u32(&mut bytes, envelope.domain_kind);
    append_u64(&mut bytes, envelope.parent_id);
    append_u64(&mut bytes, envelope.child_id);
    append_fixed(&mut bytes, &envelope.agreement_id);
    append_u32(&mut bytes, envelope.agreement_version);
    append_fixed(&mut bytes, &envelope.agreement_hash);
    append_fixed(&mut bytes, &envelope.submission_id);
    append_u32(&mut bytes, envelope.submission_version);
    append_fixed(&mut bytes, &envelope.evidence_hash);
    append_u32(&mut bytes, envelope.verdict);
    append_fixed(&mut bytes, &envelope.founder_key);
    append_fixed(&mut bytes, &envelope.evaluation_digest);
    append_u64(&mut bytes, envelope.issued_at);
    append_u64(&mut bytes, envelope.expires_at);
    append_u32(&mut bytes, envelope.key_epoch);
    append_fixed(&mut bytes, &envelope.nonce);
    env.crypto().sha256(&bytes).to_bytes()
}

#[contractimpl]
impl V2CryptoPrototype {
    pub fn initialize(
        env: Env,
        network_hash: BytesN<32>,
        contract_id: BytesN<32>,
        founder: Address,
        founder_key: BytesN<32>,
        governor: Address,
        attestor_keys: Vec<AttestorKey>,
        threshold: u32,
    ) -> Result<(), PrototypeError> {
        if attestor_keys.len() > 5 || threshold == 0 || threshold > attestor_keys.len() {
            return Err(PrototypeError::InvalidThreshold);
        }
        let mut organisations = Vec::new(&env);
        for key in attestor_keys.iter() {
            if organisations.contains(key.organisation_id.clone()) {
                return Err(PrototypeError::InvalidThreshold);
            }
            organisations.push_back(key.organisation_id);
        }
        let policy = AttestorPolicy {
            threshold,
            active_epoch: 1,
            grace_seconds: 86_400,
            keys: attestor_keys,
        };
        env.storage().instance().set(&DataKey::Policy, &policy);
        env.storage().instance().set(&DataKey::Founder, &founder);
        env.storage().instance().set(&DataKey::FounderKey, &founder_key);
        env.storage().instance().set(&DataKey::Governor, &governor);
        env.storage().instance().set(&DataKey::NetworkHash, &network_hash);
        env.storage().instance().set(&DataKey::ContractId, &contract_id);
        Ok(())
    }

    pub fn hash_agreement(env: Env, envelope: AgreementEnvelope) -> BytesN<32> {
        agreement_digest(&env, &envelope)
    }

    pub fn hash_ai_attestation(env: Env, envelope: AiAttestation) -> BytesN<32> {
        ai_digest(&env, &envelope)
    }

    pub fn hash_founder_attestation(env: Env, envelope: FounderAttestation) -> BytesN<32> {
        founder_digest(&env, &envelope)
    }

    pub fn bind_submission(
        env: Env,
        binding: SubmissionBinding,
    ) -> Result<(), PrototypeError> {
        if binding.submission_id == BytesN::from_array(&env, &[0u8; 32]) {
            return Err(PrototypeError::InvalidSubmission);
        }
        env.storage().persistent().set(
            &DataKey::Binding(binding.child_id, binding.submission_version),
            &binding,
        );
        Ok(())
    }

    pub fn submit_founder_verdict(
        env: Env,
        founder: Address,
        envelope: FounderAttestation,
    ) -> Result<BytesN<32>, PrototypeError> {
        founder.require_auth();
        let configured: Address = env.storage().instance()
            .get(&DataKey::Founder)
            .ok_or(PrototypeError::NotInitialized)?;
        let configured_key: BytesN<32> = env.storage().instance()
            .get(&DataKey::FounderKey)
            .ok_or(PrototypeError::NotInitialized)?;
        let network_hash: BytesN<32> = env.storage().instance()
            .get(&DataKey::NetworkHash)
            .ok_or(PrototypeError::NotInitialized)?;
        let contract_id: BytesN<32> = env.storage().instance()
            .get(&DataKey::ContractId)
            .ok_or(PrototypeError::NotInitialized)?;

        if founder != configured
            || envelope.founder_key != configured_key
        {
            return Err(PrototypeError::Unauthorized);
        }
        if envelope.protocol_version != PROTOCOL_VERSION {
            return Err(PrototypeError::InvalidVersion);
        }
        if envelope.network_hash != network_hash {
            return Err(PrototypeError::InvalidNetwork);
        }
        if envelope.contract_id != contract_id {
            return Err(PrototypeError::InvalidContract);
        }
        if envelope.expires_at < env.ledger().timestamp()
            || envelope.issued_at > envelope.expires_at
        {
            return Err(PrototypeError::InvalidExpiry);
        }

        let binding: SubmissionBinding = env.storage().persistent()
            .get(&DataKey::Binding(envelope.child_id, envelope.submission_version))
            .ok_or(PrototypeError::InvalidBinding)?;
        if binding.parent_id != envelope.parent_id
            || binding.submission_id != envelope.submission_id
            || binding.agreement_id != envelope.agreement_id
            || binding.agreement_version != envelope.agreement_version
            || binding.agreement_hash != envelope.agreement_hash
            || binding.evidence_hash != envelope.evidence_hash
        {
            return Err(PrototypeError::InvalidBinding);
        }

        let replay = founder_digest(&env, &envelope);
        if env.storage().persistent().has(&DataKey::Replay(replay.clone())) {
            return Err(PrototypeError::ReplayUsed);
        }
        env.storage().persistent().set(&DataKey::Replay(replay.clone()), &true);
        Ok(replay)
    }

    pub fn verify_ai_attestation(
        env: Env,
        envelope: AiAttestation,
        signatures: Vec<AttestorSignature>,
    ) -> Result<BytesN<32>, PrototypeError> {
        if envelope.protocol_version != PROTOCOL_VERSION {
            return Err(PrototypeError::InvalidVersion);
        }
        let network_hash: BytesN<32> = env.storage().instance()
            .get(&DataKey::NetworkHash)
            .ok_or(PrototypeError::NotInitialized)?;
        let contract_id: BytesN<32> = env.storage().instance()
            .get(&DataKey::ContractId)
            .ok_or(PrototypeError::NotInitialized)?;
        if envelope.network_hash != network_hash {
            return Err(PrototypeError::InvalidNetwork);
        }
        if envelope.contract_id != contract_id {
            return Err(PrototypeError::InvalidContract);
        }
        if envelope.expires_at < env.ledger().timestamp()
            || envelope.issued_at > envelope.expires_at
        {
            return Err(PrototypeError::InvalidExpiry);
        }
        if envelope.verdict == AI_INCONCLUSIVE
            && envelope.confidence_basis_points != 0
        {
            return Err(PrototypeError::InvalidBinding);
        }
        if envelope.verdict != AI_APPROVED
            && envelope.verdict != AI_REJECTED
            && envelope.verdict != AI_INCONCLUSIVE
        {
            return Err(PrototypeError::InvalidBinding);
        }

        let binding: SubmissionBinding = env.storage().persistent()
            .get(&DataKey::Binding(envelope.child_id, envelope.submission_version))
            .ok_or(PrototypeError::InvalidBinding)?;
        if binding.parent_id != envelope.parent_id
            || binding.submission_id != envelope.submission_id
            || binding.agreement_id != envelope.agreement_id
            || binding.agreement_version != envelope.agreement_version
            || binding.agreement_hash != envelope.agreement_hash
            || binding.evidence_hash != envelope.evidence_hash
        {
            return Err(PrototypeError::InvalidBinding);
        }

        let digest = ai_digest(&env, &envelope);
        if env.storage().persistent().has(&DataKey::Replay(digest.clone())) {
            return Err(PrototypeError::ReplayUsed);
        }

        let policy: AttestorPolicy = env.storage().instance()
            .get(&DataKey::Policy)
            .ok_or(PrototypeError::NotInitialized)?;
        if envelope.key_epoch != policy.active_epoch
            && envelope.key_epoch + 1 != policy.active_epoch
        {
            return Err(PrototypeError::WrongEpoch);
        }

        let mut valid = 0u32;
        let mut seen = Vec::new(&env);
        for item in signatures.iter() {
            if seen.contains(item.public_key.clone()) {
                continue;
            }
            seen.push_back(item.public_key.clone());

            let mut matched = false;
            for key in policy.keys.iter() {
                if key.public_key == item.public_key {
                    matched = true;
                    if key.status == KeyStatus::Revoked
                        || key.status == KeyStatus::Suspended
                    {
                        return Err(PrototypeError::RevokedKey);
                    }
                    if key.epoch != envelope.key_epoch
                        && !(key.status == KeyStatus::Rotating
                            && envelope.key_epoch + 1 == key.epoch)
                    {
                        return Err(PrototypeError::WrongEpoch);
                    }
                    env.crypto().ed25519_verify(
                        &item.public_key,
                        &Bytes::from_slice(&env, &digest.to_array()),
                        &item.signature,
                    );
                    valid += 1;
                    break;
                }
            }

            if !matched {
                continue;
            }
        }

        if valid < policy.threshold {
            return Err(PrototypeError::InsufficientQuorum);
        }

        env.storage().persistent().set(&DataKey::Replay(digest.clone()), &true);
        Ok(digest)
    }

    pub fn revoke_attestor(
        env: Env,
        governor: Address,
        public_key: BytesN<32>,
    ) -> Result<(), PrototypeError> {
        governor.require_auth();
        let configured: Address = env.storage().instance()
            .get(&DataKey::Governor)
            .ok_or(PrototypeError::NotInitialized)?;
        if governor != configured {
            return Err(PrototypeError::Unauthorized);
        }
        let mut policy: AttestorPolicy = env.storage().instance()
            .get(&DataKey::Policy)
            .ok_or(PrototypeError::NotInitialized)?;
        let mut found = false;
        let mut updated = Vec::new(&env);
        for mut key in policy.keys.iter() {
            if key.public_key == public_key {
                key.status = KeyStatus::Revoked;
                found = true;
            }
            updated.push_back(key);
        }
        if !found {
            return Err(PrototypeError::RevokedKey);
        }
        policy.keys = updated;
        env.storage().instance().set(&DataKey::Policy, &policy);
        Ok(())
    }

    pub fn rotate_attestors(
        env: Env,
        governor: Address,
        keys: Vec<AttestorKey>,
        threshold: u32,
        new_epoch: u32,
    ) -> Result<(), PrototypeError> {
        governor.require_auth();
        let configured: Address = env.storage().instance()
            .get(&DataKey::Governor)
            .ok_or(PrototypeError::NotInitialized)?;
        if governor != configured {
            return Err(PrototypeError::Unauthorized);
        }
        if keys.len() > 5 || threshold == 0 || threshold > keys.len() {
            return Err(PrototypeError::InvalidThreshold);
        }
        let mut organisations = Vec::new(&env);
        for key in keys.iter() {
            if organisations.contains(key.organisation_id.clone()) {
                return Err(PrototypeError::InvalidThreshold);
            }
            organisations.push_back(key.organisation_id);
        }
        let mut policy: AttestorPolicy = env.storage().instance()
            .get(&DataKey::Policy)
            .ok_or(PrototypeError::NotInitialized)?;
        if new_epoch <= policy.active_epoch {
            return Err(PrototypeError::WrongEpoch);
        }
        policy.active_epoch = new_epoch;
        policy.threshold = threshold;
        policy.keys = keys;
        env.storage().instance().set(&DataKey::Policy, &policy);
        Ok(())
    }
}
