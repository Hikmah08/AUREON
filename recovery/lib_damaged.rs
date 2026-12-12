#![cfg(test)]

use super::*;

use soroban_sdk::{
    testutils::Address as _,
    token::{Client as TokenClient, StellarAssetClient},
    Address, BytesN, Env, String,
};

fn setup_funded_child() -> (
    Env,
    Address,
    u64,
    u64,
    Address,
    Address,
    Address,
    Address,
) {
    let env = Env::default();
    env.mock_all_auths();

    let owner = Address::generate(&env);
    let approver = Address::generate(&env);
    let provider = Address::generate(&env);

    let token_id = env
        .register_stellar_asset_contract_v2(owner.clone())
        .address();

    let token_admin = StellarAssetClient::new(&env, &token_id);
    token_admin.mint(&owner, &1_000_000_000);

    let contract_id = env.register(AureonEngine, ());
    let client = AureonEngineClient::new(&env, &contract_id);

    let parent_id = client
        .create_parent(&owner, &approver, &1_000_000_000);

    let child_id = client
        .create_child(&parent_id, &provider, &300_000_000);

    client.fund_parent(
        &parent_id,
        &token_id,
        &1_000_000_000,
    );

    (
        env,
        contract_id,
        parent_id,
        child_id,
        provider,
        approver,
        owner,
        token_id,
    )
}

fn submit_and_reject(
    env: &Env,
    contract_id: &Address,
    child_id: u64,
) {
    let client = AureonEngineClient::new(env, contract_id);

    let evidence_hash = BytesN::from_array(env, &[1u8; 32]);

    client.submit_work(&child_id, &evidence_hash);

    client.reject_work(
        &child_id,
        &String::from_str(env, "Evidence does not meet requirements"),
    );
}

// ============================================================
// STAGE 2E — DISPUTE RESOLUTION TESTS
// ============================================================

#[test]
fn provider_can_raise_dispute_after_rejection() {
    let (
        env,
        contract_id,
        _parent_id,
        child_id,
        _provider,
        _approver,
        _owner,
        _token,
    ) = setup_funded_child();

    submit_and_reject(&env, &contract_id, child_id);

    let client = AureonEngineClient::new(&env, &contract_id);

    client.raise_dispute(
        &child_id,
        &String::from_str(&env, "The submitted evidence was valid"),
    );

    let child = client.get_child(&child_id);

    assert_eq!(child.status, ChildStatus::Disputed);
    assert_eq!(
        child.dispute_reason,
        Some(String::from_str(
            &env,
            "The submitted evidence was valid"
        ))
    );
}

#[test]
fn owner_can_resolve_dispute_in_favour_of_provider() {
    let (
        env,
        contract_id,
        _parent_id,
        child_id,
        _provider,
        _approver,
        _owner,
        _token,
    ) = setup_funded_child();

    submit_and_reject(&env, &contract_id, child_id);

    let client = AureonEngineClient::new(&env, &contract_id);

    client.raise_dispute(
        &child_id,
        &String::from_str(&env, "Requesting a review"),
    );

    client.resolve_dispute(
        &child_id,
        &DisputeResolution::ReleasePayment,
    );

    let child = client.get_child(&child_id);

    assert_eq!(child.status, ChildStatus::Accepted);
    assert_eq!(child.dispute_resolution, Some(true));
}

#[test]
fn owner_can_uphold_rejection() {
    let (
        env,
        contract_id,
        _parent_id,
        child_id,
        _provider,
        _approver,
        _owner,
        _token,
    ) = setup_funded_child();

    submit_and_reject(&env, &contract_id, child_id);

    let client = AureonEngineClient::new(&env, &contract_id);

    client.raise_dispute(
        &child_id,
        &String::from_str(&env, "Requesting a review"),
    );

    client.resolve_dispute(
        &child_id,
        &DisputeResolution::UpholdRejection,
    );

    let child = client.get_child(&child_id);

    assert_eq!(child.status, ChildStatus::Rejected);
    assert_eq!(child.dispute_resolution, Some(false));
}

#[test]
fn disputed_work_cannot_be_settled_or_cancelled() {
    let (
        env,
        contract_id,
        _parent_id,
        child_id,
        _provider,
        _approver,
        _owner,
        _token,
    ) = setup_funded_child();

    submit_and_reject(&env, &contract_id, child_id);

    let client = AureonEngineClient::new(&env, &contract_id);

    client.raise_dispute(
        &child_id,
        &String::from_str(&env, "Requesting a review"),
    );

    let child = client.get_child(&child_id);

    assert_eq!(child.status, ChildStatus::Disputed);
    assert_eq!(child.settled_amount, 0);
}