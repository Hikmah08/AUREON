// ============================================================
// STAGE 2E — DISPUTE RESOLUTION
// ============================================================

#[test]
fn provider_can_raise_dispute_after_rejection() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();
    let client = AureonEngineClient::new(&env, &id);

    let evidence = BytesN::<32>::from_array(&env, &[21u8; 32]);
    let rejection = String::from_str(&env, "Insufficient research");
    let dispute = String::from_str(&env, "Evidence was overlooked");

    client.submit_work(&child, &evidence);
    client.reject_work(&child, &rejection);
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

    let client = AureonEngineClient::new(&env, &id);
    let token = TokenClient::new(&env, &token_id);

    let evidence = BytesN::<32>::from_array(&env, &[22u8; 32]);
    let rejection = String::from_str(&env, "Incomplete work");
    let dispute = String::from_str(&env, "Work was completed");

    client.submit_work(&child, &evidence);
    client.reject_work(&child, &rejection);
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
}

#[test]
fn owner_can_uphold_rejection() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();
    let client = AureonEngineClient::new(&env, &id);

    let evidence = BytesN::<32>::from_array(&env, &[23u8; 32]);
    let rejection = String::from_str(&env, "Incorrect deliverable");
    let dispute = String::from_str(&env, "I disagree");

    client.submit_work(&child, &evidence);
    client.reject_work(&child, &rejection);
    client.raise_dispute(&child, &dispute);

    client.resolve_dispute(
        &child,
        &DisputeResolution::UpholdRejection,
    );

    assert_eq!(
        client.get_child(&child).status,
        ChildStatus::Rejected
    );

    assert_eq!(
        client.get_child(&child).dispute_resolution,
        Some(DisputeResolution::UpholdRejection)
    );
}

#[test]
fn unauthorized_account_cannot_raise_dispute() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();
    let client = AureonEngineClient::new(&env, &id);

    let evidence = BytesN::<32>::from_array(&env, &[24u8; 32]);
    let rejection = String::from_str(&env, "Incomplete");
    let dispute = String::from_str(&env, "Incorrect assessment");

    client.submit_work(&child, &evidence);
    client.reject_work(&child, &rejection);

    env.set_auths(&[]);

    assert!(client.try_raise_dispute(&child, &dispute).is_err());

    assert_eq!(
        client.get_child(&child).status,
        ChildStatus::Rejected
    );
}

#[test]
fn unauthorized_account_cannot_resolve_dispute() {
    let (env, id, _, child, _, _, _, _) = setup_funded_child();
    let client = AureonEngineClient::new(&env, &id);

    let evidence = BytesN::<32>::from_array(&env, &[25u8; 32]);
    let rejection = String::from_str(&env, "Incomplete");
    let dispute = String::from_str(&env, "Incorrect assessment");

    client.submit_work(&child, &evidence);
    client.reject_work(&child, &rejection);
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

    let client = AureonEngineClient::new(&env, &id);

    let evidence = BytesN::<32>::from_array(&env, &[26u8; 32]);
    let rejection = String::from_str(&env, "Incomplete");
    let dispute = String::from_str(&env, "Incorrect assessment");

    client.submit_work(&child, &evidence);
    client.reject_work(&child, &rejection);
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