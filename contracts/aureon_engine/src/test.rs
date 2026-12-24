#![cfg(test)]

use crate::*;

use soroban_sdk::{
    testutils::Address as _,
    token::{Client as TokenClient, StellarAssetClient},
    Address, BytesN, Env, String,
};

const TOTAL: i128 = 1_000_000_000;
const CHILD_BUDGET: i128 = 300_000_000;

fn setup_funded_child() -> (
    Env, Address, u64, u64, Address, Address, Address, Address,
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
    token_admin.mint(&owner, &TOTAL);

    let contract_id = env.register(AureonEngine, ());
    let client = AureonEngineClient::new(&env, &contract_id);

    let parent_id = client.create_parent(&owner, &approver, &TOTAL);
    let child_id = client.create_child(&parent_id, &provider, &CHILD_BUDGET);

    client.fund_parent(&parent_id, &token_id, &TOTAL);

    (
        env, contract_id, parent_id, child_id,
        provider, approver, owner, token_id,
    )
}

fn prepare_submitted(env: &Env, id: &Address, child: u64) {
    let client = AureonEngineClient::new(env, id);
    let evidence = BytesN::<32>::from_array(env, &[21u8; 32]);
    client.submit_work(&child, &evidence);
}

fn prepare_accepted(env: &Env, id: &Address, child: u64) {
    prepare_submitted(env, id, child);
    AureonEngineClient::new(env, id).accept_work(&child);
}

fn prepare_rejected(env: &Env, id: &Address, child: u64) {
    prepare_submitted(env, id, child);
    let reason = String::from_str(env, "Insufficient research");
    AureonEngineClient::new(env, id).reject_work(&child, &reason);
}

fn prepare_dispute(env: &Env, id: &Address, child: u64) {
    prepare_rejected(env, id, child);
    let reason = String::from_str(env, "Evidence was overlooked");
    AureonEngineClient::new(env, id).raise_dispute(&child, &reason);
}

// ============================================================
// STAGE 1 — PARENT AND CHILD CREATION
// ============================================================

#[test]
fn creates_parent_order() {
    let (env, id, parent, _, _, _, owner, _) = setup_funded_child();
    let result = AureonEngineClient::new(&env, &id).get_parent(&parent);

    assert_eq!(result.owner, owner);
    assert_eq!(result.total_budget, TOTAL);
    assert_eq!(result.funded_amount, TOTAL);
    assert_eq!(result.status, ParentStatus::Active);
}

#[test]
fn rejects_zero_parent_budget() {
    let env = Env::default();
    env.mock_all_auths();

    let owner = Address::generate(&env);
    let approver = Address::generate(&env);
    let id = env.register(AureonEngine, ());
    let client = AureonEngineClient::new(&env, &id);

    assert!(matches!(
        client.try_create_parent(&owner, &approver, &0),
        Err(Ok(_))
    ));
}

#[test]
fn creates_child_orders_within_budget() {
    let (env, id, parent, child, provider, _, _, _) = setup_funded_child();
    let client = AureonEngineClient::new(&env, &id);

    let result = client.get_child(&child);
    let parent_result = client.get_parent(&parent);

    assert_eq!(result.provider, provider);
    assert_eq!(result.budget, CHILD_BUDGET);
    assert_eq!(result.status, ChildStatus::Created);
    assert_eq!(parent_result.allocated_budget, CHILD_BUDGET);
    assert_eq!(parent_result.open_child_count, 1);
}

#[test]
fn rejects_child_allocation_above_parent_budget() {
    let (env, id, parent, _, _, _, _, _) = setup_funded_child();
    let client = AureonEngineClient::new(&env, &id);
    let provider = Address::generate(&env);

    assert!(matches!(
        client.try_create_child(&parent, &provider, &TOTAL),
        Err(Ok(_))
    ));
}

#[test]
fn child_allocations_cannot_exceed_parent_budget() {
    let (env, id, parent, _, _, _, _, _) = setup_funded_child();
    let client = AureonEngineClient::new(&env, &id);
    let provider = Address::generate(&env);

    assert!(matches!(
        client.try_create_child(&parent, &provider, &(TOTAL - CHILD_BUDGET + 1)),
        Err(Ok(_))
    ));

    assert_eq!(
        client.get_parent(&parent).allocated_budget,
        CHILD_BUDGET
    );
}

#[test]
fn rejects_child_creation_after_parent_is_closed() {
    let (env, id, parent, child, _, _, _, _) = setup_funded_child();
    let client = AureonEngineClient::new(&env, &id);

    client.cancel_child(&child);
    client.refund_parent(&parent);
    client.close_parent(&parent);

    let provider = Address::generate(&env);

    assert!(matches!(
        client.try_create_child(&parent, &provider, &100),
        Err(Ok(_))
    ));
}

// ============================================================
// STAGE 2 — ESCROW FUNDING
// ============================================================

#[test]
fn successfully_funds_parent_escrow() {
    let (env, id, parent, _, _, _, _, token_id) = setup_funded_child();

    let client = AureonEngineClient::new(&env, &id);
    let token = TokenClient::new(&env, &token_id);
    let result = client.get_parent(&parent);

    assert_eq!(result.funded_amount, TOTAL);
    assert_eq!(token.balance(&id), TOTAL);
}

#[test]
fn rejects_incorrect_funding_amount() {
    let env = Env::default();
    env.mock_all_auths();

    let owner = Address::generate(&env);
    let approver = Address::generate(&env);
    let token_id = env.register_stellar_asset_contract_v2(owner.clone()).address();

    let admin = StellarAssetClient::new(&env, &token_id);
    admin.mint(&owner, &TOTAL);

    let id = env.register(AureonEngine, ());
    let client = AureonEngineClient::new(&env, &id);
    let parent = client.create_parent(&owner, &approver, &TOTAL);

    assert!(matches!(
        client.try_fund_parent(&parent, &token_id, &500_000_000),
        Err(Ok(_))
    ));
}

#[test]
fn prevents_double_funding() {
    let (env, id, parent, _, _, _, _, token_id) = setup_funded_child();
    let client = AureonEngineClient::new(&env, &id);

    assert!(matches!(
        client.try_fund_parent(&parent, &token_id, &TOTAL),
        Err(Ok(_))
    ));
}

// ============================================================
// STAGE 3 — WORK SUBMISSION AND REVIEW
// ============================================================

#[test]
fn provider_can_submit_work() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    prepare_submitted(&env, &id, child);

    let result = AureonEngineClient::new(&env, &id).get_child(&child);

    assert_eq!(result.status, ChildStatus::Submitted);
    assert_eq!(result.submission_count, 1);
    assert!(result.evidence_hash.is_some());
}

#[test]
fn rejects_empty_evidence_hash() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();
    let client = AureonEngineClient::new(&env, &id);
    let empty = BytesN::<32>::from_array(&env, &[0u8; 32]);

    assert!(matches!(
        client.try_submit_work(&child, &empty),
        Err(Ok(_))
    ));
}

#[test]
fn prevents_duplicate_work_submission() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();
    let client = AureonEngineClient::new(&env, &id);

    prepare_submitted(&env, &id, child);

    let evidence = BytesN::<32>::from_array(&env, &[22u8; 32]);

    assert!(matches!(
        client.try_submit_work(&child, &evidence),
        Err(Ok(_))
    ));
}

#[test]
fn approver_can_accept_work() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    prepare_submitted(&env, &id, child);
    AureonEngineClient::new(&env, &id).accept_work(&child);

    assert_eq!(
        AureonEngineClient::new(&env, &id).get_child(&child).status,
        ChildStatus::Accepted
    );
}

#[test]
fn approver_can_reject_work() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    prepare_submitted(&env, &id, child);

    let reason = String::from_str(&env, "Incomplete report");
    AureonEngineClient::new(&env, &id).reject_work(&child, &reason);

    let result = AureonEngineClient::new(&env, &id).get_child(&child);

    assert_eq!(result.status, ChildStatus::Rejected);
    assert_eq!(result.rejection_reason, Some(reason));
}

#[test]
fn rejected_work_can_be_resubmitted() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    prepare_rejected(&env, &id, child);

    let client = AureonEngineClient::new(&env, &id);
    let evidence = BytesN::<32>::from_array(&env, &[23u8; 32]);

    client.submit_work(&child, &evidence);

    let result = client.get_child(&child);

    assert_eq!(result.status, ChildStatus::Submitted);
    assert_eq!(result.submission_count, 2);
    assert_eq!(result.rejection_reason, None);
}

// ============================================================
// STAGE 4 — SETTLEMENT
// ============================================================

#[test]
fn accepted_work_can_be_settled() {
    let (env, id, parent, child, provider, _, _, token_id) =
        setup_funded_child();

    prepare_accepted(&env, &id, child);

    let client = AureonEngineClient::new(&env, &id);
    let token = TokenClient::new(&env, &token_id);

    let amount = client.settle_child(&child);

    assert_eq!(amount, CHILD_BUDGET);
    assert_eq!(token.balance(&provider), CHILD_BUDGET);
    assert_eq!(client.get_child(&child).status, ChildStatus::Settled);
    assert_eq!(client.get_parent(&parent).settled_amount, CHILD_BUDGET);
    assert_eq!(client.get_parent(&parent).open_child_count, 0);
}

#[test]
fn work_cannot_be_settled_before_acceptance() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    assert!(matches!(
        AureonEngineClient::new(&env, &id).try_settle_child(&child),
        Err(Ok(_))
    ));
}

#[test]
fn prevents_duplicate_settlement() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    prepare_accepted(&env, &id, child);

    let client = AureonEngineClient::new(&env, &id);

    client.settle_child(&child);

    assert!(matches!(
        client.try_settle_child(&child),
        Err(Ok(_))
    ));
}

// ============================================================
// STAGE 5 — CANCELLATION
// ============================================================

#[test]
fn owner_can_cancel_created_child() {
    let (env, id, parent, child, _, _, _, _) = setup_funded_child();

    let client = AureonEngineClient::new(&env, &id);
    let released = client.cancel_child(&child);

    assert_eq!(released, CHILD_BUDGET);
    assert_eq!(client.get_child(&child).status, ChildStatus::Cancelled);
    assert_eq!(client.get_parent(&parent).open_child_count, 0);
    assert_eq!(client.get_parent(&parent).allocated_budget, 0);
}

#[test]
fn submitted_child_cannot_be_cancelled() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    prepare_submitted(&env, &id, child);

    assert!(matches!(
        AureonEngineClient::new(&env, &id).try_cancel_child(&child),
        Err(Ok(_))
    ));
}

// ============================================================
// STAGE 6 — REFUNDS AND CLOSURE
// ============================================================

#[test]
fn owner_receives_remaining_escrow_refund() {
    let (env, id, parent, child, _, _, owner, token_id) =
        setup_funded_child();

    prepare_accepted(&env, &id, child);

    let client = AureonEngineClient::new(&env, &id);
    let token = TokenClient::new(&env, &token_id);

    client.settle_child(&child);

    let refund = client.refund_parent(&parent);

    assert_eq!(refund, TOTAL - CHILD_BUDGET);
    assert_eq!(token.balance(&owner), TOTAL - CHILD_BUDGET);
    assert_eq!(
        client.get_parent(&parent).refunded_amount,
        TOTAL - CHILD_BUDGET
    );
}

#[test]
fn refund_is_blocked_while_child_obligations_remain_open() {
    let (env, id, parent, _, _, _, _, _) = setup_funded_child();

    assert!(matches!(
        AureonEngineClient::new(&env, &id).try_refund_parent(&parent),
        Err(Ok(_))
    ));
}

#[test]
fn parent_cannot_close_with_open_child_obligations() {
    let (env, id, parent, _, _, _, _, _) = setup_funded_child();

    assert!(matches!(
        AureonEngineClient::new(&env, &id).try_close_parent(&parent),
        Err(Ok(_))
    ));
}

#[test]
fn prevents_closing_parent_with_outstanding_escrow() {
    let (env, id, parent, child, _, _, _, _) = setup_funded_child();

    prepare_accepted(&env, &id, child);

    let client = AureonEngineClient::new(&env, &id);
    client.settle_child(&child);

    assert!(matches!(
        client.try_close_parent(&parent),
        Err(Ok(_))
    ));
}

#[test]
fn closes_parent_order() {
    let (env, id, parent, child, _, _, _, _) = setup_funded_child();

    let client = AureonEngineClient::new(&env, &id);

    client.cancel_child(&child);
    client.refund_parent(&parent);
    client.close_parent(&parent);

    assert_eq!(
        client.get_parent(&parent).status,
        ParentStatus::Closed
    );
}

#[test]
fn closes_unfunded_parent_order() {
    let env = Env::default();
    env.mock_all_auths();

    let owner = Address::generate(&env);
    let approver = Address::generate(&env);
    let id = env.register(AureonEngine, ());
    let client = AureonEngineClient::new(&env, &id);

    let parent = client.create_parent(&owner, &approver, &TOTAL);

    client.close_parent(&parent);

    assert_eq!(
        client.get_parent(&parent).status,
        ParentStatus::Closed
    );
}

// ============================================================
// STAGE 7 — AUTHORIZATION
// ============================================================

#[test]
fn unauthorized_provider_cannot_submit_work() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    let client = AureonEngineClient::new(&env, &id);
    let evidence = BytesN::<32>::from_array(&env, &[24u8; 32]);

    env.set_auths(&[]);

    assert!(client.try_submit_work(&child, &evidence).is_err());
}

#[test]
fn unauthorized_account_cannot_accept_work() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    prepare_submitted(&env, &id, child);
    env.set_auths(&[]);

    assert!(AureonEngineClient::new(&env, &id)
        .try_accept_work(&child).is_err());
}

#[test]
fn unauthorized_account_cannot_reject_work() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    prepare_submitted(&env, &id, child);

    let reason = String::from_str(&env, "Incomplete");
    env.set_auths(&[]);

    assert!(AureonEngineClient::new(&env, &id)
        .try_reject_work(&child, &reason).is_err());
}

#[test]
fn unauthorized_account_cannot_cancel_child() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    env.set_auths(&[]);

    assert!(AureonEngineClient::new(&env, &id)
        .try_cancel_child(&child).is_err());
}

#[test]
fn unauthorized_account_cannot_refund_parent() {
    let (env, id, parent, child, _, _, _, _) = setup_funded_child();

    AureonEngineClient::new(&env, &id).cancel_child(&child);

    env.set_auths(&[]);

    assert!(AureonEngineClient::new(&env, &id)
        .try_refund_parent(&parent).is_err());
}

#[test]
fn unauthorized_account_cannot_close_parent() {
    let (env, id, parent, child, _, _, _, _) = setup_funded_child();

    let client = AureonEngineClient::new(&env, &id);
    client.cancel_child(&child);
    client.refund_parent(&parent);

    env.set_auths(&[]);

    assert!(client.try_close_parent(&parent).is_err());
}

// ============================================================
// STAGE 8 — DISPUTE RESOLUTION
// ============================================================

#[test]
fn provider_can_raise_dispute_after_rejection() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    prepare_dispute(&env, &id, child);

    let result = AureonEngineClient::new(&env, &id).get_child(&child);

    assert_eq!(result.status, ChildStatus::Disputed);
    assert!(result.dispute_reason.is_some());
    assert_eq!(result.dispute_resolution, None);
}

#[test]
fn owner_can_resolve_dispute_in_favour_of_provider() {
    let (env, id, _, child, provider, _, _, token_id) =
        setup_funded_child();

    prepare_dispute(&env, &id, child);

    let client = AureonEngineClient::new(&env, &id);
    let token = TokenClient::new(&env, &token_id);

    client.resolve_dispute(&child, &DisputeResolution::ReleasePayment);

    assert_eq!(client.get_child(&child).status, ChildStatus::Accepted);

    client.settle_child(&child);

    assert_eq!(token.balance(&provider), CHILD_BUDGET);
    assert_eq!(client.get_child(&child).dispute_resolution, Some(true));
}

#[test]
fn owner_can_uphold_rejection() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    prepare_dispute(&env, &id, child);

    let client = AureonEngineClient::new(&env, &id);
    client.resolve_dispute(&child, &DisputeResolution::UpholdRejection);

    let result = client.get_child(&child);

    assert_eq!(result.status, ChildStatus::Rejected);
    assert_eq!(result.dispute_resolution, Some(false));
}

#[test]
fn unauthorized_account_cannot_raise_dispute() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    prepare_rejected(&env, &id, child);
    env.set_auths(&[]);

    let reason = String::from_str(&env, "Incorrect assessment");

    assert!(AureonEngineClient::new(&env, &id)
        .try_raise_dispute(&child, &reason).is_err());
}

#[test]
fn unauthorized_account_cannot_resolve_dispute() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();

    prepare_dispute(&env, &id, child);
    env.set_auths(&[]);

    assert!(AureonEngineClient::new(&env, &id)
        .try_resolve_dispute(
            &child,
            &DisputeResolution::ReleasePayment,
        ).is_err());
}

#[test]
fn disputed_work_cannot_be_settled_or_cancelled() {
    let (env, id, parent, child, _, _, _, _) = setup_funded_child();

    prepare_dispute(&env, &id, child);

    let client = AureonEngineClient::new(&env, &id);

    assert!(matches!(client.try_settle_child(&child), Err(Ok(_))));
    assert!(matches!(client.try_cancel_child(&child), Err(Ok(_))));

    assert_eq!(client.get_child(&child).status, ChildStatus::Disputed);
    assert_eq!(client.get_parent(&parent).open_child_count, 1);
}

// ============================================================
// ESCROW ISOLATION — ONE PARENT CANNOT SPEND ANOTHER'S FUNDS
// ============================================================

// Funds a second parent in the same contract, then refunds it in full.
fn setup_refunded_second_parent(env: &Env, id: &Address, token_id: &Address) -> (u64, Address) {
    let client = AureonEngineClient::new(env, id);
    let attacker = Address::generate(env);
    StellarAssetClient::new(env, token_id).mint(&attacker, &TOTAL);

    let parent = client.create_parent(&attacker, &attacker, &TOTAL);
    client.fund_parent(&parent, token_id, &TOTAL);
    client.refund_parent(&parent);
    (parent, attacker)
}

#[test]
fn refunded_parent_cannot_create_child() {
    let (env, id, _, _, _, _, _, token_id) = setup_funded_child();
    let (parent, attacker) = setup_refunded_second_parent(&env, &id, &token_id);
    let client = AureonEngineClient::new(&env, &id);

    assert_eq!(
        client.try_create_child(&parent, &attacker, &TOTAL),
        Err(Ok(ContractError::InsufficientEscrow))
    );
    assert_eq!(TokenClient::new(&env, &token_id).balance(&id), TOTAL);

    // The refunded parent can still be closed normally.
    client.close_parent(&parent);
}

#[test]
fn partially_settled_then_refunded_parent_cannot_create_child() {
    let (env, id, parent, child, provider, _, _, _) = setup_funded_child();
    prepare_accepted(&env, &id, child);
    let client = AureonEngineClient::new(&env, &id);
    client.settle_child(&child);
    client.refund_parent(&parent);

    assert_eq!(
        client.try_create_child(&parent, &provider, &1),
        Err(Ok(ContractError::InsufficientEscrow))
    );
}

#[test]
fn settlement_cannot_exceed_parents_own_escrow() {
    let (env, id, victim_parent, victim_child, provider, _, _, token_id) = setup_funded_child();
    let (parent, attacker) = setup_refunded_second_parent(&env, &id, &token_id);
    let client = AureonEngineClient::new(&env, &id);
    let token = TokenClient::new(&env, &token_id);

    // Move an accepted child under the refunded parent directly in storage, to
    // exercise the settlement guard independently of the create_child guard.
    prepare_accepted(&env, &id, victim_child);
    let original = client.get_child(&victim_child);
    env.as_contract(&id, || {
        let mut forged = original.clone();
        forged.parent_id = parent;
        forged.provider = attacker.clone();
        env.storage().persistent().set(&DataKey::Child(victim_child), &forged);
    });

    assert_eq!(
        client.try_settle_child(&victim_child),
        Err(Ok(ContractError::InsufficientEscrow))
    );
    assert_eq!(token.balance(&id), TOTAL);

    // The honest parent can still settle from its own escrow.
    env.as_contract(&id, || {
        env.storage().persistent().set(&DataKey::Child(victim_child), &original);
    });
    client.settle_child(&victim_child);
    assert_eq!(token.balance(&provider), CHILD_BUDGET);
    assert_eq!(client.get_parent(&victim_parent).settled_amount, CHILD_BUDGET);
}
