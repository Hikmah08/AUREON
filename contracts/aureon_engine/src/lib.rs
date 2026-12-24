#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype,
    token::Client as TokenClient,
    Address, BytesN, Env, String,
};

#[contract]
pub struct AureonEngine;

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum ContractError {
    ParentNotFound = 1,
    ChildNotFound = 2,
    InvalidAmount = 3,
    ParentNotActive = 4,
    ParentNotFunded = 5,
    BudgetExceeded = 6,
    InvalidChildState = 7,
    InvalidEvidence = 8,
    InvalidRejectionReason = 9,
    CounterOverflow = 10,
    OpenChildrenRemain = 11,
    FundsNotFullyAccounted = 12,
    NothingToRefund = 13,
    InvalidDisputeReason = 14,
    DisputeAlreadyResolved = 15,
    InsufficientEscrow = 16,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ParentStatus {
    Active,
    Closed,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ChildStatus {
    Created,
    Submitted,
    Accepted,
    Rejected,
    Disputed,
    Settled,
    Cancelled,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum DisputeResolution {
    ReleasePayment,
    UpholdRejection,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ParentOrder {
    pub owner: Address,
    pub approver: Address,
    pub total_budget: i128,
    pub funded_amount: i128,
    pub allocated_budget: i128,
    pub settled_amount: i128,
    pub refunded_amount: i128,
    pub open_child_count: u32,
    pub status: ParentStatus,
    pub token_address: Option<Address>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ChildOrder {
    pub parent_id: u64,
    pub provider: Address,
    pub budget: i128,
    pub status: ChildStatus,
    pub evidence_hash: Option<BytesN<32>>,
    pub submission_count: u32,
    pub rejection_reason: Option<String>,
    pub settled_amount: i128,
    pub dispute_reason: Option<String>,
    // true = payment released; false = rejection upheld.
    // A bool is used here for reliable Soroban host serialization.
    pub dispute_resolution: Option<bool>,
}

#[contracttype]
pub enum DataKey {
    ParentCounter,
    ChildCounter,
    Parent(u64),
    Child(u64),
}

#[contractimpl]
impl AureonEngine {
    pub fn create_parent(
        env: Env,
        owner: Address,
        approver: Address,
        total_budget: i128,
    ) -> Result<u64, ContractError> {
        owner.require_auth();
        if total_budget <= 0 {
            return Err(ContractError::InvalidAmount);
        }

        let id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::ParentCounter)
            .unwrap_or(1);
        let next = id.checked_add(1).ok_or(ContractError::CounterOverflow)?;

        let parent = ParentOrder {
            owner,
            approver,
            total_budget,
            funded_amount: 0,
            allocated_budget: 0,
            settled_amount: 0,
            refunded_amount: 0,
            open_child_count: 0,
            status: ParentStatus::Active,
            token_address: None,
        };

        env.storage().persistent().set(&DataKey::Parent(id), &parent);
        env.storage().instance().set(&DataKey::ParentCounter, &next);
        Ok(id)
    }

    pub fn create_child(
        env: Env,
        parent_id: u64,
        provider: Address,
        budget: i128,
    ) -> Result<u64, ContractError> {
        let mut parent: ParentOrder = Self::read_parent(&env, parent_id)?;
        parent.owner.require_auth();

        if parent.status != ParentStatus::Active {
            return Err(ContractError::ParentNotActive);
        }
        if budget <= 0 {
            return Err(ContractError::InvalidAmount);
        }
        // A refund returns all remaining escrow, so nothing is left to back new work.
        if parent.refunded_amount != 0 {
            return Err(ContractError::InsufficientEscrow);
        }

        let new_allocation = parent
            .allocated_budget
            .checked_add(budget)
            .ok_or(ContractError::BudgetExceeded)?;

        if new_allocation > parent.total_budget {
            return Err(ContractError::BudgetExceeded);
        }

        let child_id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::ChildCounter)
            .unwrap_or(1);
        let next = child_id
            .checked_add(1)
            .ok_or(ContractError::CounterOverflow)?;

        let child = ChildOrder {
            parent_id,
            provider,
            budget,
            status: ChildStatus::Created,
            evidence_hash: None,
            submission_count: 0,
            rejection_reason: None,
            settled_amount: 0,
            dispute_reason: None,
            dispute_resolution: None,
        };

        parent.allocated_budget = new_allocation;
        parent.open_child_count = parent
            .open_child_count
            .checked_add(1)
            .ok_or(ContractError::CounterOverflow)?;

        env.storage().persistent().set(&DataKey::Parent(parent_id), &parent);
        env.storage().persistent().set(&DataKey::Child(child_id), &child);
        env.storage().instance().set(&DataKey::ChildCounter, &next);
        Ok(child_id)
    }

    pub fn fund_parent(
        env: Env,
        parent_id: u64,
        token_address: Address,
        amount: i128,
    ) -> Result<(), ContractError> {
        let mut parent: ParentOrder = Self::read_parent(&env, parent_id)?;
        parent.owner.require_auth();

        if parent.status != ParentStatus::Active {
            return Err(ContractError::ParentNotActive);
        }
        if amount <= 0 || amount != parent.total_budget {
            return Err(ContractError::InvalidAmount);
        }
        if parent.funded_amount != 0 {
            return Err(ContractError::ParentNotFunded);
        }

        let token = TokenClient::new(&env, &token_address);
        token.transfer(
            &parent.owner,
            &env.current_contract_address(),
            &amount,
        );

        parent.funded_amount = amount;
        parent.token_address = Some(token_address);
        env.storage().persistent().set(&DataKey::Parent(parent_id), &parent);
        Ok(())
    }

    pub fn submit_work(
        env: Env,
        child_id: u64,
        evidence_hash: BytesN<32>,
    ) -> Result<(), ContractError> {
        let mut child: ChildOrder = Self::read_child(&env, child_id)?;
        child.provider.require_auth();

        let parent: ParentOrder = Self::read_parent(&env, child.parent_id)?;
        if parent.status != ParentStatus::Active {
            return Err(ContractError::ParentNotActive);
        }
        if parent.funded_amount <= 0 {
            return Err(ContractError::ParentNotFunded);
        }
        if child.status != ChildStatus::Created && child.status != ChildStatus::Rejected {
            return Err(ContractError::InvalidChildState);
        }
        if evidence_hash == BytesN::from_array(&env, &[0u8; 32]) {
            return Err(ContractError::InvalidEvidence);
        }

        child.submission_count = child
            .submission_count
            .checked_add(1)
            .ok_or(ContractError::CounterOverflow)?;
        child.evidence_hash = Some(evidence_hash);
        child.status = ChildStatus::Submitted;
        child.rejection_reason = None;
        child.dispute_reason = None;
        child.dispute_resolution = None;
        env.storage().persistent().set(&DataKey::Child(child_id), &child);
        Ok(())
    }

    pub fn accept_work(env: Env, child_id: u64) -> Result<(), ContractError> {
        let mut child: ChildOrder = Self::read_child(&env, child_id)?;
        let parent: ParentOrder = Self::read_parent(&env, child.parent_id)?;
        parent.approver.require_auth();

        if parent.status != ParentStatus::Active {
            return Err(ContractError::ParentNotActive);
        }
        if child.status != ChildStatus::Submitted {
            return Err(ContractError::InvalidChildState);
        }

        child.status = ChildStatus::Accepted;
        env.storage().persistent().set(&DataKey::Child(child_id), &child);
        Ok(())
    }

    pub fn reject_work(
        env: Env,
        child_id: u64,
        reason: String,
    ) -> Result<(), ContractError> {
        let mut child: ChildOrder = Self::read_child(&env, child_id)?;
        let parent: ParentOrder = Self::read_parent(&env, child.parent_id)?;
        parent.approver.require_auth();

        if parent.status != ParentStatus::Active {
            return Err(ContractError::ParentNotActive);
        }
        if child.status != ChildStatus::Submitted {
            return Err(ContractError::InvalidChildState);
        }
        if reason.is_empty() {
            return Err(ContractError::InvalidRejectionReason);
        }

        child.status = ChildStatus::Rejected;
        child.rejection_reason = Some(reason);
        env.storage().persistent().set(&DataKey::Child(child_id), &child);
        Ok(())
    }

    pub fn raise_dispute(
        env: Env,
        child_id: u64,
        reason: String,
    ) -> Result<(), ContractError> {
        let mut child: ChildOrder = Self::read_child(&env, child_id)?;
        child.provider.require_auth();

        let parent: ParentOrder = Self::read_parent(&env, child.parent_id)?;
        if parent.status != ParentStatus::Active {
            return Err(ContractError::ParentNotActive);
        }
        if child.status != ChildStatus::Rejected {
            return Err(ContractError::InvalidChildState);
        }
        if reason.is_empty() {
            return Err(ContractError::InvalidDisputeReason);
        }

        child.status = ChildStatus::Disputed;
        child.dispute_reason = Some(reason);
        child.dispute_resolution = None;
        env.storage().persistent().set(&DataKey::Child(child_id), &child);
        Ok(())
    }

    pub fn resolve_dispute(
        env: Env,
        child_id: u64,
        resolution: DisputeResolution,
    ) -> Result<(), ContractError> {
        let mut child: ChildOrder = Self::read_child(&env, child_id)?;
        let parent: ParentOrder = Self::read_parent(&env, child.parent_id)?;
        parent.owner.require_auth();

        if parent.status != ParentStatus::Active {
            return Err(ContractError::ParentNotActive);
        }
        if child.status != ChildStatus::Disputed {
            return Err(ContractError::InvalidChildState);
        }
        if child.dispute_resolution.is_some() {
            return Err(ContractError::DisputeAlreadyResolved);
        }

        let release = resolution == DisputeResolution::ReleasePayment;
        child.status = if release {
            ChildStatus::Accepted
        } else {
            ChildStatus::Rejected
        };
        child.dispute_resolution = Some(release);
        env.storage().persistent().set(&DataKey::Child(child_id), &child);
        Ok(())
    }

    // Anyone may trigger settlement after the authorized approver/owner accepts.
    // Funds can only go to the provider recorded in the child order.
    pub fn settle_child(env: Env, child_id: u64) -> Result<i128, ContractError> {
        let mut child: ChildOrder = Self::read_child(&env, child_id)?;
        let mut parent: ParentOrder = Self::read_parent(&env, child.parent_id)?;

        if parent.status != ParentStatus::Active {
            return Err(ContractError::ParentNotActive);
        }
        if parent.funded_amount <= 0 {
            return Err(ContractError::ParentNotFunded);
        }
        if child.status != ChildStatus::Accepted {
            return Err(ContractError::InvalidChildState);
        }

        let token_address = parent.token_address.clone().ok_or(ContractError::ParentNotFunded)?;
        let token = TokenClient::new(&env, &token_address);
        let amount = child.budget;

        // The contract pools every parent's tokens in one balance, so a payout must
        // never exceed what this parent itself still holds in escrow.
        if amount > Self::remaining_escrow(&parent)? {
            return Err(ContractError::InsufficientEscrow);
        }

        token.transfer(
            &env.current_contract_address(),
            &child.provider,
            &amount,
        );

        child.status = ChildStatus::Settled;
        child.settled_amount = amount;
        parent.settled_amount = parent
            .settled_amount
            .checked_add(amount)
            .ok_or(ContractError::InvalidAmount)?;
        parent.open_child_count = parent
            .open_child_count
            .checked_sub(1)
            .ok_or(ContractError::InvalidChildState)?;

        env.storage().persistent().set(&DataKey::Child(child_id), &child);
        env.storage().persistent().set(&DataKey::Parent(child.parent_id), &parent);
        Ok(amount)
    }

    pub fn cancel_child(env: Env, child_id: u64) -> Result<i128, ContractError> {
        let mut child: ChildOrder = Self::read_child(&env, child_id)?;
        let mut parent: ParentOrder = Self::read_parent(&env, child.parent_id)?;
        parent.owner.require_auth();

        if parent.status != ParentStatus::Active {
            return Err(ContractError::ParentNotActive);
        }
        if child.status != ChildStatus::Created && child.status != ChildStatus::Rejected {
            return Err(ContractError::InvalidChildState);
        }

        parent.allocated_budget = parent
            .allocated_budget
            .checked_sub(child.budget)
            .ok_or(ContractError::InvalidAmount)?;
        parent.open_child_count = parent
            .open_child_count
            .checked_sub(1)
            .ok_or(ContractError::InvalidChildState)?;

        child.status = ChildStatus::Cancelled;
        env.storage().persistent().set(&DataKey::Child(child_id), &child);
        env.storage().persistent().set(&DataKey::Parent(child.parent_id), &parent);
        Ok(child.budget)
    }

    pub fn refund_parent(env: Env, parent_id: u64) -> Result<i128, ContractError> {
        let mut parent: ParentOrder = Self::read_parent(&env, parent_id)?;
        parent.owner.require_auth();

        if parent.status != ParentStatus::Active {
            return Err(ContractError::ParentNotActive);
        }
        if parent.open_child_count != 0 {
            return Err(ContractError::OpenChildrenRemain);
        }

        let remaining = Self::remaining_escrow(&parent)?;

        if remaining <= 0 {
            return Err(ContractError::NothingToRefund);
        }

        let token_address = parent.token_address.clone().ok_or(ContractError::ParentNotFunded)?;
        let token = TokenClient::new(&env, &token_address);
        token.transfer(
            &env.current_contract_address(),
            &parent.owner,
            &remaining,
        );

        parent.refunded_amount = parent
            .refunded_amount
            .checked_add(remaining)
            .ok_or(ContractError::InvalidAmount)?;
        env.storage().persistent().set(&DataKey::Parent(parent_id), &parent);
        Ok(remaining)
    }

    pub fn close_parent(env: Env, parent_id: u64) -> Result<(), ContractError> {
        let mut parent: ParentOrder = Self::read_parent(&env, parent_id)?;
        parent.owner.require_auth();

        if parent.status != ParentStatus::Active {
            return Err(ContractError::ParentNotActive);
        }
        if parent.open_child_count != 0 {
            return Err(ContractError::OpenChildrenRemain);
        }
        if parent
            .settled_amount
            .checked_add(parent.refunded_amount)
            != Some(parent.funded_amount)
        {
            return Err(ContractError::FundsNotFullyAccounted);
        }

        parent.status = ParentStatus::Closed;
        env.storage().persistent().set(&DataKey::Parent(parent_id), &parent);
        Ok(())
    }

    pub fn get_parent(env: Env, parent_id: u64) -> Result<ParentOrder, ContractError> {
        Self::read_parent(&env, parent_id)
    }

    pub fn get_child(env: Env, child_id: u64) -> Result<ChildOrder, ContractError> {
        Self::read_child(&env, child_id)
    }

    fn remaining_escrow(parent: &ParentOrder) -> Result<i128, ContractError> {
        parent
            .funded_amount
            .checked_sub(parent.settled_amount)
            .and_then(|v| v.checked_sub(parent.refunded_amount))
            .ok_or(ContractError::InvalidAmount)
    }

    fn read_parent(env: &Env, parent_id: u64) -> Result<ParentOrder, ContractError> {
        env.storage()
            .persistent()
            .get(&DataKey::Parent(parent_id))
            .ok_or(ContractError::ParentNotFound)
    }

    fn read_child(env: &Env, child_id: u64) -> Result<ChildOrder, ContractError> {
        env.storage()
            .persistent()
            .get(&DataKey::Child(child_id))
            .ok_or(ContractError::ChildNotFound)
    }
}

#[cfg(test)]
mod test;