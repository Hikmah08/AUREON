#![cfg(test)]

use crate::*;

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

    let parent_id = client.create_parent(
        &owner,
        &approver,
        &1_000_000_000,
    );

    let child_id = client.create_child(
        &parent_id,
        &provider,
        &300_000_000,
    );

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

fn prepare_dispute(
    env: &Env,
    contract_id: &Address,
    child_id: u64,
) {
    let client = AureonEngineClient::new(env, contract_id);

    let evidence = BytesN::<32>::from_array(env, &[21u8; 32]);
    let rejection = String::from_str(env, "Insufficient research");

    client.submit_work(&child_id, &evidence);
    client.reject_work(&child_id, &rejection);
}

// ============================================================
// STAGE 2E — DISPUTE RESOLUTION
// ============================================================

#[test]
fn provider_can_raise_dispute_after_rejection() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    prepare_dispute(&env, &id, child);

    let client = AureonEngineClient::new(&env, &id);
    let dispute = String::from_str(&env, "Evidence was overlooked");

    client.raise_dispute(&child, &dispute);

    let result = client.get_child(&child);

    assert_eq!(result.status, ChildStatus::Disputed);
    assert_eq!(result.dispute_reason, Some(dispute));
    assert_eq!(result.dispute_resolution, None);
}

#[test]
fn owner_can_resolve_dispute_in_favour_of_provider() {
    let (env, id, _, child, provider, _, _, token_id) =
        setup_funded_child();

    prepare_dispute(&env, &id, child);

    let client = AureonEngineClient::new(&env, &id);
    let token = TokenClient::new(&env, &token_id);

    let dispute = String::from_str(&env, "Work was completed");

    client.raise_dispute(&child, &dispute);

    client.resolve_dispute(
        &child,
        &DisputeResolution::ReleasePayment,
    );

    assert_eq!(
        client.get_child(&child).status,
        ChildStatus::Accepted
    );

    client.settle_child(&child);

    assert_eq!(token.balance(&provider), 300_000_000);
    assert_eq!(
        client.get_child(&child).dispute_resolution,
        Some(true)
    );
}

#[test]
fn owner_can_uphold_rejection() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    prepare_dispute(&env, &id, child);

    let client = AureonEngineClient::new(&env, &id);
    let dispute = String::from_str(&env, "I disagree");

    client.raise_dispute(&child, &dispute);

    client.resolve_dispute(
        &child,
        &DisputeResolution::UpholdRejection,
    );

    let result = client.get_child(&child);

    assert_eq!(result.status, ChildStatus::Rejected);
    assert_eq!(result.dispute_resolution, Some(false));
}

#[test]
fn unauthorized_account_cannot_raise_dispute() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    prepare_dispute(&env, &id, child);

    let client = AureonEngineClient::new(&env, &id);
    let dispute = String::from_str(&env, "Incorrect assessment");

    env.set_auths(&[]);

    assert!(
        client.try_raise_dispute(&child, &dispute).is_err()
    );

    assert_eq!(
        client.get_child(&child).status,
        ChildStatus::Rejected
    );
}

#[test]
fn unauthorized_account_cannot_resolve_dispute() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    prepare_dispute(&env, &id, child);

    let client = AureonEngineClient::new(&env, &id);
    let dispute = String::from_str(&env, "Incorrect assessment");

    client.raise_dispute(&child, &dispute);

    env.set_auths(&[]);

    assert!(
        client.try_resolve_dispute(
            &child,
            &DisputeResolution::ReleasePayment,
        ).is_err()
    );

    assert_eq!(
        client.get_child(&child).status,
        ChildStatus::Disputed
    );
}

#[test]
fn disputed_work_cannot_be_settled_or_cancelled() {
    let (env, id, parent_id, child, _, _, _, _) =
        setup_funded_child();

    prepare_dispute(&env, &id, child);

    let client = AureonEngineClient::new(&env, &id);
    let dispute = String::from_str(&env, "Incorrect assessment");

    client.raise_dispute(&child, &dispute);

    assert!(client.try_settle_child(&child).is_err());
    assert!(client.try_cancel_child(&child).is_err());

    assert_eq!(
        client.get_child(&child).status,
        ChildStatus::Disputed
    );

    assert_eq!(
        client.get_parent(&parent_id).open_child_count,
        1
    );
}