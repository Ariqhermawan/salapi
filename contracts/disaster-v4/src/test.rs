#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    vec,
};

struct Setup {
    env: Env,
    id: Address,
    signers: Vec<Address>,
    token: Address,
    donor: Address,
    first: Address,
    second: Address,
}

impl Setup {
    fn new() -> Self {
        let env = Env::new_with_config(soroban_sdk::testutils::EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.mock_all_auths();
        env.ledger().with_mut(|l| {
            l.sequence_number = 100;
            l.timestamp = 100_000;
        });
        let signers = vec![
            &env,
            Address::generate(&env),
            Address::generate(&env),
            Address::generate(&env),
        ];
        let token = env
            .register_stellar_asset_contract_v2(Address::generate(&env))
            .address();
        let donor = Address::generate(&env);
        let first = Address::generate(&env);
        let second = Address::generate(&env);
        token::StellarAssetClient::new(&env, &token).mint(&donor, &100_000);
        let id = env.register(
            DisasterVault,
            (signers.clone(), token.clone(), 2000u32, 20u32),
        );
        Self {
            env,
            id,
            signers,
            token,
            donor,
            first,
            second,
        }
    }
    fn v(&self) -> DisasterVaultClient<'_> {
        DisasterVaultClient::new(&self.env, &self.id)
    }
    fn a(&self) -> Address {
        self.signers.get(0).unwrap()
    }
    fn b(&self) -> Address {
        self.signers.get(1).unwrap()
    }
    fn c(&self) -> Address {
        self.signers.get(2).unwrap()
    }
    fn advance(&self, ledgers: u32) {
        self.env.ledger().with_mut(|l| l.sequence_number += ledgers);
    }
    fn contribute(&self, amount: i128) {
        self.v().contribute(&self.donor, &amount);
    }
    fn approve(&self, id: u64) {
        self.v().approve(&self.a(), &id);
        self.v().approve(&self.b(), &id);
    }
    fn control(&self, action: Action) -> u64 {
        let id = self.v().propose(&self.a(), &action);
        self.approve(id);
        self.v().execute(&self.c(), &id);
        id
    }
    fn assign(&self, release_id: &str, first: &Address, second: &Address) {
        let release_id = String::from_str(&self.env, release_id);
        let proposal = self.v().propose(
            &self.a(),
            &Action::AssignPartners(release_id, first.clone(), second.clone()),
        );
        self.approve(proposal);
        self.v().execute(&self.c(), &proposal);
    }
    fn accept_both(&self, release_id: &str, first: &Address, second: &Address) {
        let release_id = String::from_str(&self.env, release_id);
        self.v().accept_partner(first, &release_id);
        self.v().accept_partner(second, &release_id);
    }
    fn setup_release(&self, release_id: &str, first: &Address, second: &Address) {
        self.assign(release_id, first, second);
        self.accept_both(release_id, first, second);
    }
    fn propose_release(&self, release_id: &str) -> u64 {
        self.v()
            .propose_release(&self.a(), &String::from_str(&self.env, release_id))
    }
}

#[test]
fn v4_config_and_legacy_d3_is_a_separate_contract() {
    let s = Setup::new();
    assert_eq!(s.v().version(), 4);
    assert_eq!(s.v().config().signers, s.signers);
    assert_eq!(s.v().config().cap_bps, 2000);
    assert_eq!(s.v().config().timelock_ledgers, 20);
    assert!(s.v().status().paused);
    assert_eq!(s.v().total(), 0);
    assert_eq!(s.v().status().allowance, 0);
}

#[test]
fn distinct_ngos_accept_and_release_snapshots_exact_20_percent_and_odd_unit() {
    let s = Setup::new();
    s.contribute(1005);
    s.control(Action::Unpause);
    s.assign("bantayan-typhoon-2026", &s.first, &s.second);

    let release_id = String::from_str(&s.env, "bantayan-typhoon-2026");
    assert_eq!(
        s.v().try_propose_release(&s.a(), &release_id),
        Err(Ok(Error::PartnersNotAccepted))
    );
    assert_eq!(s.v().partner_assignment(&release_id).first_accepted, false);
    s.v().accept_partner(&s.first, &release_id);
    assert_eq!(
        s.v().try_accept_partner(&s.first, &release_id),
        Err(Ok(Error::AlreadyAccepted))
    );
    s.v().accept_partner(&s.second, &release_id);

    let proposal_id = s.propose_release("bantayan-typhoon-2026");
    let proposal = s.v().proposal(&proposal_id);
    assert!(
        proposal.approvals.is_empty(),
        "creation must not count as approval"
    );
    assert_eq!(
        proposal.action,
        Action::Release(
            release_id.clone(),
            s.first.clone(),
            100,
            s.second.clone(),
            101
        )
    );
    assert_eq!(s.v().status().balance, 1005);

    // The amount and destinations stay fixed while contributions continue.
    s.contribute(1000);
    assert_eq!(s.v().proposal(&proposal_id).action, proposal.action);
    assert_eq!(
        s.v().try_propose_release(&s.b(), &release_id),
        Err(Ok(Error::ReleaseLocked))
    );
    assert_eq!(
        s.v().try_propose(
            &s.a(),
            &Action::AssignPartners(release_id.clone(), s.c(), s.first.clone())
        ),
        Err(Ok(Error::ReleaseLocked))
    );

    s.v().approve(&s.a(), &proposal_id);
    assert_eq!(
        s.v().try_execute(&s.c(), &proposal_id),
        Err(Ok(Error::BelowThreshold))
    );
    s.v().approve(&s.b(), &proposal_id);
    assert_eq!(
        s.v().try_execute(&s.c(), &proposal_id),
        Err(Ok(Error::Timelocked))
    );
    s.advance(20);
    s.v().execute(&s.c(), &proposal_id);

    let token = token::Client::new(&s.env, &s.token);
    assert_eq!(token.balance(&s.first), 100);
    assert_eq!(token.balance(&s.second), 101);
    assert_eq!(s.v().status().spent_24h, 201);
    assert_eq!(s.v().total(), 1804);
    assert!(s.v().was_released(&release_id));
    assert_eq!(
        s.v().try_propose_release(&s.a(), &release_id),
        Err(Ok(Error::AlreadyReleased))
    );
}

#[test]
fn only_two_of_three_guardians_can_assign_and_all_partner_acceptances_are_address_bound() {
    let s = Setup::new();
    let release_id = String::from_str(&s.env, "leyte-flood-2026");
    let action = Action::AssignPartners(release_id.clone(), s.first.clone(), s.second.clone());
    assert_eq!(
        s.v().try_propose(&s.donor, &action),
        Err(Ok(Error::NotSigner))
    );
    let proposal = s.v().propose(&s.a(), &action);
    s.v().approve(&s.a(), &proposal);
    assert_eq!(
        s.v().try_execute(&s.c(), &proposal),
        Err(Ok(Error::BelowThreshold))
    );
    s.v().approve(&s.c(), &proposal);
    s.v().execute(&s.b(), &proposal);
    assert_eq!(
        s.v().try_accept_partner(&s.donor, &release_id),
        Err(Ok(Error::NotPartner))
    );
    s.v().accept_partner(&s.first, &release_id);
    s.v().accept_partner(&s.second, &release_id);
    assert!(s.v().partner_assignment(&release_id).first_accepted);
    assert!(s.v().partner_assignment(&release_id).second_accepted);
}

#[test]
fn combined_rolling_cap_is_checked_once_against_balance_before_both_transfers() {
    let s = Setup::new();
    s.contribute(1000);
    s.control(Action::Unpause);
    s.setup_release("disaster-one", &s.first, &s.second);
    let first_release = s.propose_release("disaster-one"); // 200 total

    let third = Address::generate(&s.env);
    let fourth = Address::generate(&s.env);
    s.setup_release("disaster-two", &third, &fourth);
    let second_release = s.propose_release("disaster-two"); // also snapshots 200
    s.approve(first_release);
    s.approve(second_release);
    s.advance(20);
    s.v().execute(&s.a(), &first_release);
    assert_eq!(s.v().status().balance, 800);
    assert_eq!(s.v().status().spent_24h, 200);
    assert_eq!(s.v().status().cap, 160);
    assert_eq!(
        s.v().try_execute(&s.b(), &second_release),
        Err(Ok(Error::OverCap))
    );
    assert!(!s.v().proposal(&second_release).executed);
    let token = token::Client::new(&s.env, &s.token);
    assert_eq!(token.balance(&third), 0);
    assert_eq!(token.balance(&fourth), 0);
}

#[test]
fn pause_and_missing_spend_history_still_block_atomic_release() {
    let s = Setup::new();
    s.contribute(1000);
    s.control(Action::Unpause);
    s.setup_release("storm", &s.first, &s.second);
    let proposal = s.propose_release("storm");
    s.approve(proposal);
    s.advance(20);
    s.control(Action::Pause);
    assert_eq!(s.v().try_execute(&s.c(), &proposal), Err(Ok(Error::Paused)));
    s.control(Action::Unpause);
    s.env.as_contract(&s.id, || {
        s.env.storage().persistent().remove(&DataKey::Spends)
    });
    assert_eq!(
        s.v().try_execute(&s.c(), &proposal),
        Err(Ok(Error::HistoryUnavailable))
    );
    assert_eq!(s.v().total(), 1000);
    assert_eq!(token::Client::new(&s.env, &s.token).balance(&s.first), 0);
    assert_eq!(token::Client::new(&s.env, &s.token).balance(&s.second), 0);
}
