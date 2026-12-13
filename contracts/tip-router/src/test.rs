extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, AuthorizedFunction, AuthorizedInvocation, Events},
    vec, IntoVal, Symbol, TryFromVal, Val,
};

struct Setup {
    env: Env,
    id: Address,
    token: Address,
    vault: Address,
    salapi: Address,
    tipper: Address,
    organizer: Address,
}

impl Setup {
    fn new() -> Self {
        let env = Env::default();
        let token = env
            .register_stellar_asset_contract_v2(Address::generate(&env))
            .address();
        let vault = Address::generate(&env);
        let salapi = Address::generate(&env);
        let tipper = Address::generate(&env);
        let organizer = Address::generate(&env);
        env.mock_all_auths();
        token::StellarAssetClient::new(&env, &token).mint(&tipper, &1_000_000_000);
        let id = env.register(TipRouter, (token.clone(), vault.clone(), salapi.clone()));
        Self { env, id, token, vault, salapi, tipper, organizer }
    }
    fn client(&self) -> TipRouterClient<'_> {
        TipRouterClient::new(&self.env, &self.id)
    }
    fn balance(&self, who: &Address) -> i128 {
        token::Client::new(&self.env, &self.token).balance(who)
    }
}

#[test]
fn a_tip_pays_one_percent_to_the_vault_and_salapi_and_the_rest_to_the_organizer() {
    let s = Setup::new();
    // $5.00 in USDC units (7 decimals).
    let amount = 50_000_000;
    assert_eq!(s.client().tip(&s.tipper, &s.organizer, &amount), (49_000_000, 500_000, 500_000));
    assert_eq!(s.balance(&s.organizer), 49_000_000);
    assert_eq!(s.balance(&s.vault), 500_000);
    assert_eq!(s.balance(&s.salapi), 500_000);
    assert_eq!(s.balance(&s.tipper), 1_000_000_000 - amount);
    // The router never holds anything.
    assert_eq!(s.balance(&s.id), 0);
}

#[test]
fn fees_round_half_up_like_cause_v2_and_the_parts_always_sum_to_the_tip() {
    let s = Setup::new();
    for (amount, fee) in [(1i128, 0i128), (49, 0), (50, 1), (149, 1), (150, 2), (12_345_678, 123_457)] {
        let (organizer, vault, salapi) = s.client().tip(&s.tipper, &s.organizer, &amount);
        assert_eq!((vault, salapi), (fee, fee), "fee for {amount}");
        assert_eq!(organizer + vault + salapi, amount);
    }
}

#[test]
fn the_tipper_alone_authorizes_the_tip_and_its_three_transfers() {
    let s = Setup::new();
    s.client().tip(&s.tipper, &s.organizer, &10_000_000);
    let auths = s.env.auths();
    assert_eq!(auths.len(), 1);
    let (who, invocation) = &auths[0];
    assert_eq!(who, &s.tipper);
    assert_eq!(
        invocation.function,
        AuthorizedFunction::Contract((
            s.id.clone(),
            Symbol::new(&s.env, "tip"),
            vec![&s.env, s.tipper.into_val(&s.env), s.organizer.into_val(&s.env), 10_000_000i128.into_val(&s.env)],
        ))
    );
    let transfers: std::vec::Vec<(Address, i128)> = invocation
        .sub_invocations
        .iter()
        .map(|AuthorizedInvocation { function, .. }| match function {
            AuthorizedFunction::Contract((contract, name, args)) => {
                assert_eq!(contract, &s.token);
                assert_eq!(name, &Symbol::new(&s.env, "transfer"));
                let from = Address::try_from_val(&s.env, &args.get(0).unwrap()).unwrap();
                assert_eq!(from, s.tipper);
                (
                    Address::try_from_val(&s.env, &args.get(1).unwrap()).unwrap(),
                    i128::try_from_val(&s.env, &args.get(2).unwrap()).unwrap(),
                )
            }
            _ => panic!("unexpected auth"),
        })
        .collect();
    assert_eq!(
        transfers,
        std::vec![(s.vault.clone(), 100_000), (s.salapi.clone(), 100_000), (s.organizer.clone(), 9_800_000)]
    );
}

#[test]
fn a_tip_publishes_its_split() {
    let s = Setup::new();
    s.client().tip(&s.tipper, &s.organizer, &50_000_000);
    let event = s
        .env
        .events()
        .all()
        .iter()
        .find(|(contract, _, _)| contract == &s.id)
        .expect("tipped event");
    let topics: soroban_sdk::Vec<Val> = event.1;
    assert_eq!(Symbol::try_from_val(&s.env, &topics.get(0).unwrap()).unwrap(), symbol_short!("tipped"));
    assert_eq!(Address::try_from_val(&s.env, &topics.get(1).unwrap()).unwrap(), s.tipper);
    assert_eq!(Address::try_from_val(&s.env, &topics.get(2).unwrap()).unwrap(), s.organizer);
    let data = <(i128, i128, i128)>::try_from_val(&s.env, &event.2).unwrap();
    assert_eq!(data, (49_000_000, 500_000, 500_000));
}

#[test]
fn refused_tips_move_nothing() {
    let s = Setup::new();
    let c = s.client();
    assert_eq!(c.try_tip(&s.tipper, &s.organizer, &0), Err(Ok(Error::InvalidAmount)));
    assert_eq!(c.try_tip(&s.tipper, &s.organizer, &-5), Err(Ok(Error::InvalidAmount)));
    assert_eq!(c.try_tip(&s.tipper, &s.tipper, &100), Err(Ok(Error::SameAddress)));
    assert_eq!(c.try_tip(&s.tipper, &s.vault, &100), Err(Ok(Error::FeeReceiver)));
    assert_eq!(c.try_tip(&s.tipper, &s.salapi, &100), Err(Ok(Error::FeeReceiver)));
    assert_eq!(c.try_tip(&s.vault, &s.organizer, &100), Err(Ok(Error::FeeReceiver)));
    assert_eq!(c.try_tip(&s.tipper, &s.id, &100), Err(Ok(Error::FeeReceiver)));
    assert_eq!(c.try_tip(&s.tipper, &s.token, &100), Err(Ok(Error::FeeReceiver)));
    assert_eq!(c.try_tip(&s.tipper, &s.organizer, &i128::MAX), Err(Ok(Error::Arithmetic)));
    assert_eq!(s.balance(&s.tipper), 1_000_000_000);
    assert_eq!(s.balance(&s.organizer), 0);
}

#[test]
fn a_tip_more_than_the_balance_fails_whole() {
    let s = Setup::new();
    assert!(s.client().try_tip(&s.tipper, &s.organizer, &2_000_000_000).is_err());
    assert_eq!(s.balance(&s.tipper), 1_000_000_000);
    assert_eq!((s.balance(&s.vault), s.balance(&s.salapi), s.balance(&s.organizer)), (0, 0, 0));
}

#[test]
fn a_tip_without_the_tippers_signature_fails() {
    let env = Env::default();
    let token = env.register_stellar_asset_contract_v2(Address::generate(&env)).address();
    let (vault, salapi, tipper, organizer) =
        (Address::generate(&env), Address::generate(&env), Address::generate(&env), Address::generate(&env));
    env.mock_all_auths();
    token::StellarAssetClient::new(&env, &token).mint(&tipper, &1_000);
    let id = env.register(TipRouter, (token.clone(), vault, salapi));
    env.set_auths(&[]);
    assert!(TipRouterClient::new(&env, &id).try_tip(&tipper, &organizer, &100).is_err());
    assert_eq!(token::Client::new(&env, &token).balance(&tipper), 1_000);
}

#[test]
fn a_signature_for_one_organizer_does_not_pay_another() {
    use soroban_sdk::testutils::{MockAuth, MockAuthInvoke};
    let s = Setup::new();
    let other = Address::generate(&s.env);
    // The exact tree the tipper signs for 100 units to s.organizer: the tip and its three transfers.
    let transfer = |to: &Address, amount: i128| MockAuthInvoke {
        contract: &s.token,
        fn_name: "transfer",
        args: (&s.tipper, to.clone(), amount).into_val(&s.env),
        sub_invokes: &[],
    };
    let subs = [transfer(&s.vault, 1), transfer(&s.salapi, 1), transfer(&s.organizer, 98)];
    let signed = MockAuthInvoke {
        contract: &s.id,
        fn_name: "tip",
        args: (&s.tipper, &s.organizer, 100i128).into_val(&s.env),
        sub_invokes: &subs,
    };
    let auth = [MockAuth { address: &s.tipper, invoke: &signed }];
    s.env.set_auths(&[]);
    assert!(s.client().mock_auths(&auth).try_tip(&s.tipper, &other, &100).is_err());
    assert_eq!(s.balance(&other), 0);
    // The same signature pays the organizer it names.
    assert_eq!(s.client().mock_auths(&auth).tip(&s.tipper, &s.organizer, &100), (98, 1, 1));
}

#[test]
fn config_reads_back_the_constructor_arguments() {
    let s = Setup::new();
    assert_eq!(s.client().config(), (s.token.clone(), s.vault.clone(), s.salapi.clone()));
    assert_eq!(s.client().version(), 1);
}

#[test]
#[should_panic(expected = "token, vault and salapi must differ")]
fn the_vault_and_salapi_cannot_be_one_address() {
    let env = Env::default();
    let token = env.register_stellar_asset_contract_v2(Address::generate(&env)).address();
    let same = Address::generate(&env);
    env.register(TipRouter, (token, same.clone(), same));
}
