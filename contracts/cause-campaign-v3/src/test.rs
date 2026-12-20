#![cfg(test)]
use super::*;
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{Address as _, Events, Ledger},
    vec, TryFromVal,
};

/// The data of this contract's first event with the given topic in the last invocation.
fn event_data(s: &Setup, topic: &str) -> soroban_sdk::Val {
    s.env
        .events()
        .all()
        .iter()
        .find(|event| {
            event.0 == s.id
                && soroban_sdk::Symbol::try_from_val(&s.env, &event.1.get(0).unwrap()).ok()
                    == Some(soroban_sdk::Symbol::new(&s.env, topic))
        })
        .unwrap_or_else(|| panic!("missing event: {topic}"))
        .2
}

struct Setup {
    env: Env,
    id: Address,
    cfg: Config,
    vault: Address,
    salapi: Address,
    donors: Vec<Address>,
    signing_key: SigningKey,
}

impl Setup {
    fn new() -> Self {
        let env = Env::new_with_config(soroban_sdk::testutils::EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.mock_all_auths();
        env.ledger().with_mut(|ledger| {
            ledger.timestamp = 1_000;
            ledger.sequence_number = 100;
            ledger.network_id = TESTNET_NETWORK_ID;
        });
        let token_id = env
            .register_stellar_asset_contract_v2(Address::generate(&env))
            .address();
        let vault = Address::generate(&env);
        let salapi = Address::generate(&env);
        let signing_key = SigningKey::from_bytes(&[42; 32]);
        let attestor = BytesN::from_array(&env, &signing_key.verifying_key().to_bytes());
        let cfg = Config {
            creator: Address::generate(&env),
            beneficiary: Address::generate(&env),
            token: token_id.clone(),
            organizer_fee_bps: 500,
            funding_deadline: 87_400,
            recurring: false,
        };
        let mut donors = Vec::new(&env);
        for _ in 0..8 {
            donors.push_back(Address::generate(&env));
        }
        let asset = token::StellarAssetClient::new(&env, &token_id);
        for donor in donors.iter() {
            asset.mint(&donor, &1_000_000);
        }
        let id = env.register(
            CauseCampaignV3,
            (token_id, vault.clone(), salapi.clone(), attestor),
        );
        Self {
            env,
            id,
            cfg,
            vault,
            salapi,
            donors,
            signing_key,
        }
    }

    fn client(&self) -> CauseCampaignV3Client<'_> {
        CauseCampaignV3Client::new(&self.env, &self.id)
    }
    fn one_time_terms(&self, amount: i128) -> Vec<StageTerms> {
        vec![
            &self.env,
            StageTerms {
                amount,
                due_date: 0,
                title: String::from_str(&self.env, "Delivery"),
            },
        ]
    }
    fn recurring_terms(&self, first: i128, second: i128) -> Vec<StageTerms> {
        vec![
            &self.env,
            StageTerms {
                amount: first,
                due_date: 100_000,
                title: String::from_str(&self.env, "First delivery"),
            },
            StageTerms {
                amount: second,
                due_date: 200_000,
                title: String::from_str(&self.env, "Final delivery"),
            },
        ]
    }
    fn metadata(&self) -> (String, BytesN<32>, u32) {
        (
            String::from_str(&self.env, "ipfs://bafy-cause-metadata"),
            BytesN::from_array(&self.env, &[7; 32]),
            3,
        )
    }
    fn create(&self, config: &Config, terms: &Vec<StageTerms>) -> u64 {
        let (uri, hash, photos) = self.metadata();
        self.client().create(
            config,
            &String::from_str(&self.env, "Community water point"),
            &String::from_str(&self.env, "Community"),
            &String::from_str(
                &self.env,
                "Clean water for a village with a safe shared source.",
            ),
            &uri,
            &hash,
            &photos,
            terms,
        )
    }
    fn time(&self, timestamp: u64) {
        self.env
            .ledger()
            .with_mut(|ledger| ledger.timestamp = timestamp);
    }
    fn proof(&self, byte: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[byte; 32])
    }
    fn balance(&self, address: &Address) -> i128 {
        token::Client::new(&self.env, &self.cfg.token).balance(address)
    }
    fn donate(&self, id: u64, donor_index: u32, amount: i128) {
        self.client()
            .donate(&id, &self.donors.get(donor_index).unwrap(), &amount);
    }
    fn proof_and_three_ratings(&self, id: u64, stage: u32, proof_byte: u8, donor_indexes: &[u32]) {
        let proof = self.proof(proof_byte);
        let uri = String::from_str(&self.env, "ipfs://bafy-proof");
        self.client().submit_proof(&id, &proof, &uri);
        for (index, donor) in donor_indexes.iter().enumerate() {
            self.client().rate(
                &id,
                &self.donors.get(*donor).unwrap(),
                &((index as u32 % 5) + 1),
                &None,
            );
        }
        assert_eq!(self.client().campaign(&id).current_stage, stage);
    }

    fn payout_attestation(
        &self,
        id: u64,
        stage_index: u32,
        payout_wallet: Address,
        nonce_byte: u8,
    ) -> PayoutAttestation {
        let now = self.env.ledger().timestamp();
        PayoutAttestation {
            domain: String::from_str(&self.env, PAYOUT_ATTESTATION_DOMAIN),
            network_id: self.env.ledger().network_id(),
            contract_id: self.id.clone(),
            campaign_id: id,
            stage_index,
            payout_wallet,
            issued_at: now,
            expires_at: now + MAX_ATTESTATION_AGE_SECONDS,
            nonce: BytesN::from_array(&self.env, &[nonce_byte; 32]),
        }
    }

    fn kyc_attestation(
        &self,
        payout_wallet: Address,
        verified_at: u64,
        nonce_byte: u8,
    ) -> KycAttestation {
        let now = self.env.ledger().timestamp();
        KycAttestation {
            domain: String::from_str(&self.env, KYC_ATTESTATION_DOMAIN),
            network_id: self.env.ledger().network_id(),
            contract_id: self.id.clone(),
            payout_wallet,
            verified_at,
            issued_at: now,
            expires_at: now + MAX_ATTESTATION_AGE_SECONDS,
            nonce: BytesN::from_array(&self.env, &[nonce_byte; 32]),
        }
    }

    fn attest_kyc_pass(&self, payout_wallet: Address, verified_at: u64, nonce_byte: u8) {
        let attestation = self.kyc_attestation(payout_wallet, verified_at, nonce_byte);
        let message = self.client().kyc_attestation_message(&attestation);
        let signature = self
            .signing_key
            .sign(message.to_buffer::<512>().as_slice())
            .to_bytes();
        self.client()
            .attest_kyc_pass(&attestation, &BytesN::from_array(&self.env, &signature));
    }

    fn testnet_waiver_attestation(
        &self,
        id: u64,
        stage_index: u32,
        payout_wallet: Address,
        nonce_byte: u8,
    ) -> TestnetKycWaiverAttestation {
        let now = self.env.ledger().timestamp();
        TestnetKycWaiverAttestation {
            domain: String::from_str(&self.env, TESTNET_KYC_WAIVER_DOMAIN),
            network_id: self.env.ledger().network_id(),
            contract_id: self.id.clone(),
            campaign_id: id,
            stage_index,
            payout_wallet,
            issued_at: now,
            expires_at: now + MAX_ATTESTATION_AGE_SECONDS,
            nonce: BytesN::from_array(&self.env, &[nonce_byte; 32]),
        }
    }

    fn attest_testnet_waiver(&self, id: u64, stage_index: u32, nonce_byte: u8) {
        let attestation = self.testnet_waiver_attestation(
            id,
            stage_index,
            self.cfg.beneficiary.clone(),
            nonce_byte,
        );
        let message = self.client().testnet_waiver_message(&attestation);
        let signature = self
            .signing_key
            .sign(message.to_buffer::<512>().as_slice())
            .to_bytes();
        self.client()
            .attest_testnet_kyc_waiver(&attestation, &BytesN::from_array(&self.env, &signature));
    }

    fn signed_release_inputs(
        &self,
        id: u64,
        stage_index: u32,
        nonce_byte: u8,
    ) -> (PayoutAttestation, BytesN<64>) {
        let campaign = self.client().campaign(&id);
        let attestation =
            self.payout_attestation(id, stage_index, campaign.config.beneficiary, nonce_byte);
        let message = self.client().payout_attestation_message(&attestation);
        let signature = self
            .signing_key
            .sign(message.to_buffer::<512>().as_slice())
            .to_bytes();
        (attestation, BytesN::from_array(&self.env, &signature))
    }

    fn release(&self, id: u64, nonce_byte: u8) {
        let stage_index = self.client().campaign(&id).current_stage;
        let (attestation, signature) = self.signed_release_inputs(id, stage_index, nonce_byte);
        self.client().release(&id, &attestation, &signature);
    }
}

#[test]
fn create_pins_terms_metadata_and_supports_both_one_time_and_staged_causes() {
    let s = Setup::new();
    let id = s.create(&s.cfg, &s.one_time_terms(9_000));
    let c = s.client().campaign(&id);
    assert_eq!(s.client().version(), 3);
    assert_eq!(c.config, s.cfg);
    assert_eq!(c.goal, 9_000);
    assert_eq!(c.donor_count, 0);
    assert_eq!(c.photo_count, 3);
    assert_eq!(c.category, String::from_str(&s.env, "Community"));
    assert_eq!(c.metadata_hash, BytesN::from_array(&s.env, &[7; 32]));
    assert_eq!(s.client().campaigns(&0, &20).len(), 1);
    assert_eq!(
        s.client().try_campaigns(&0, &21),
        Err(Ok(Error::InvalidTerms))
    );

    let mut recurring = s.cfg.clone();
    recurring.recurring = true;
    recurring.funding_deadline = 87_400;
    let staged = s.create(&recurring, &s.recurring_terms(6_000, 12_000));
    let c = s.client().campaign(&staged);
    assert_eq!(c.goal, 18_000);
    assert_eq!(c.stages.len(), 2);
    assert_eq!(
        c.stages.get(1).unwrap().title,
        String::from_str(&s.env, "Final delivery")
    );
}

#[test]
fn rejects_bad_campaign_metadata_stage_terms_and_expired_funding_deadline() {
    let s = Setup::new();
    let mut config = s.cfg.clone();
    config.funding_deadline = 1_000;
    assert_eq!(
        s.client().try_create(
            &config,
            &String::from_str(&s.env, "Title"),
            &String::from_str(&s.env, "Community"),
            &String::from_str(&s.env, ""),
            &s.metadata().0,
            &s.metadata().1,
            &3,
            &s.one_time_terms(1_000)
        ),
        Err(Ok(Error::InvalidDeadline))
    );
    config = s.cfg.clone();
    config.organizer_fee_bps = 425;
    assert_eq!(
        s.client().try_create(
            &config,
            &String::from_str(&s.env, "Title"),
            &String::from_str(&s.env, "Community"),
            &String::from_str(&s.env, ""),
            &s.metadata().0,
            &s.metadata().1,
            &3,
            &s.one_time_terms(1_000)
        ),
        Err(Ok(Error::InvalidTerms))
    );
    let (uri, hash, _) = s.metadata();
    assert_eq!(
        s.client().try_create(
            &s.cfg,
            &String::from_str(&s.env, "Title"),
            &String::from_str(&s.env, "Community"),
            &String::from_str(
                &s.env,
                "Clean water for a village with a safe shared source."
            ),
            &uri,
            &hash,
            &2,
            &s.one_time_terms(1_000)
        ),
        Err(Ok(Error::InvalidMetadata))
    );
    assert_eq!(
        s.client().try_create(
            &s.cfg,
            &String::from_str(&s.env, "Title"),
            &String::from_str(&s.env, "Community"),
            &String::from_str(
                &s.env,
                "Clean water for a village with a safe shared source."
            ),
            &uri,
            &hash,
            &3,
            &Vec::new(&s.env)
        ),
        Err(Ok(Error::InvalidStages))
    );
    let mut recurring = s.cfg.clone();
    recurring.recurring = true;
    let mut bad = s.recurring_terms(6_000, 12_000);
    bad.set(
        1,
        StageTerms {
            amount: 12_000,
            due_date: 99_999,
            title: String::from_str(&s.env, "Same date"),
        },
    );
    assert_eq!(
        s.client().try_create(
            &recurring,
            &String::from_str(&s.env, "Title"),
            &String::from_str(&s.env, "Community"),
            &String::from_str(
                &s.env,
                "Clean water for a village with a safe shared source."
            ),
            &uri,
            &hash,
            &3,
            &bad
        ),
        Err(Ok(Error::InvalidStages))
    );
}

#[test]
fn donation_crossing_net_goal_closes_funding_and_releases_nearest_stroop_fees() {
    let s = Setup::new();
    let id = s.create(&s.cfg, &s.one_time_terms(27_000));
    let donor = s.donors.get(0).unwrap();
    let before = s.balance(&donor);
    s.donate(id, 0, 10_000);
    s.donate(id, 1, 10_000);
    let c = s.client().campaign(&id);
    assert_eq!(c.state, State::Funding);
    assert_eq!(c.total, 20_000);
    assert_eq!(c.net_total, 18_600);
    assert_eq!(c.donor_count, 2);
    s.donate(id, 2, 10_000);
    let c = s.client().campaign(&id);
    assert_eq!(c.state, State::AwaitingProof);
    assert_eq!(c.total, 30_000);
    assert_eq!(c.net_total, 27_900);
    assert_eq!(c.donor_count, 3);
    assert_eq!(c.escrow, 30_000);
    assert_eq!(c.stages.get(0).unwrap().funded, 27_900);
    assert_eq!(c.stages.get(0).unwrap().funded + 300 + 300 + 1_500, c.total);
    assert_eq!(s.balance(&s.vault), 0);
    assert_eq!(s.balance(&s.salapi), 0);
    assert_eq!(s.balance(&donor), before - 10_000);
    assert_eq!(
        s.client().try_donate(&id, &s.donors.get(1).unwrap(), &1),
        Err(Ok(Error::FundingClosed))
    );

    s.proof_and_three_ratings(id, 0, 11, &[0, 1, 2]);
    assert_eq!(s.client().campaign(&id).state, State::Approved);
    s.release(id, 11);
    let released = <(i128, i128, i128, i128)>::try_from_val(&s.env, &event_data(&s, "released")).unwrap();
    assert_eq!(released, (27_900, 300, 300, 0));
    assert_eq!(s.balance(&s.vault), 300);
    assert_eq!(s.balance(&s.salapi), 300);
    assert_eq!(s.balance(&s.cfg.creator), 0);
    assert_eq!(s.balance(&s.cfg.beneficiary), 27_900);
    assert_eq!(s.balance(&s.id), 1_500);
    assert_eq!(s.client().campaign(&id).state, State::Released);
    assert_eq!(s.client().campaign(&id).escrow, 0);
    assert_eq!(s.client().fee_claims(&id), vec![&s.env, None]);

    let claimed_at = s.env.ledger().timestamp();
    s.client().claim_fee(&id, &0);
    assert_eq!(i128::try_from_val(&s.env, &event_data(&s, "feeclaim")).unwrap(), 1_500);
    assert_eq!(s.balance(&s.cfg.creator), 1_500);
    assert_eq!(s.balance(&s.id), 0);
    assert_eq!(s.balance(&s.vault) + s.balance(&s.salapi) + s.balance(&s.cfg.creator)
        + s.balance(&s.cfg.beneficiary), c.total);
    assert_eq!(s.client().fee_claims(&id), vec![&s.env, Some(claimed_at)]);
    assert_eq!(s.client().try_claim_fee(&id, &0), Err(Ok(Error::FeeAlreadyClaimed)));
}

#[test]
fn three_unique_donors_approve_any_average_and_one_donor_cannot_rate_twice() {
    let s = Setup::new();
    let mut config = s.cfg.clone();
    config.organizer_fee_bps = 0;
    let id = s.create(&config, &s.one_time_terms(20_000));
    s.donate(id, 0, 10_000);
    s.donate(id, 1, 10_000);
    s.donate(id, 2, 10_000);
    let proof = s.proof(12);
    s.client()
        .submit_proof(&id, &proof, &String::from_str(&s.env, "ipfs://proof"));
    let donor = s.donors.get(0).unwrap();
    s.client().rate(&id, &donor, &1, &None);
    assert_eq!(s.client().campaign(&id).state, State::InReview);
    assert_eq!(
        s.client().try_rate(&id, &donor, &5, &None),
        Err(Ok(Error::AlreadyRated))
    );
    s.client().rate(&id, &s.donors.get(1).unwrap(), &1, &None);
    assert_eq!(s.client().campaign(&id).ratings_count, 2);
    s.client().rate(&id, &s.donors.get(2).unwrap(), &1, &None);
    assert_eq!(s.client().campaign(&id).state, State::Approved);
    assert_eq!(s.client().campaign(&id).ratings_sum, 3);
    assert_eq!(
        s.client()
            .try_rate(&id, &s.donors.get(3).unwrap(), &5, &None),
        Err(Ok(Error::ReviewClosed))
    );
}

#[test]
fn donors_can_refund_gross_unreleased_allocations_after_kyc_timeout_without_a_pass() {
    let s = Setup::new();
    let id = s.create(&s.cfg, &s.one_time_terms(20_000));
    for donor in 0..3 {
        s.donate(id, donor, 10_000);
    }
    s.proof_and_three_ratings(id, 0, 18, &[0, 1, 2]);

    let approved_at = s
        .client()
        .campaign(&id)
        .stages
        .get(0)
        .unwrap()
        .approved_at
        .unwrap();
    s.time(approved_at + KYC_RELEASE_WINDOW_SECONDS - 1);
    assert_eq!(s.client().campaign(&id).state, State::Approved);
    assert_eq!(
        s.client().try_refund(&id, &s.donors.get(0).unwrap()),
        Err(Ok(Error::RefundUnavailable))
    );

    s.time(approved_at + KYC_RELEASE_WINDOW_SECONDS);
    assert_eq!(s.client().campaign(&id).state, State::Refundable);
    let donor = s.donors.get(0).unwrap();
    let before = s.balance(&donor);
    let gross = s
        .client()
        .contribution(&id, &donor)
        .gross_stages
        .get(0)
        .unwrap();
    s.client().refund(&id, &donor);
    assert_eq!(s.balance(&donor), before + gross);

    // A delayed webhook cannot reopen payout after even one donor has refunded.
    s.attest_kyc_pass(s.cfg.beneficiary.clone(), approved_at + 1, 88);
    assert_eq!(s.client().campaign(&id).state, State::Refundable);
    let (attestation, signature) = s.signed_release_inputs(id, 0, 89);
    assert_eq!(
        s.client().try_release(&id, &attestation, &signature),
        Err(Ok(Error::BelowThreshold))
    );

    for donor_index in 1..3 {
        let donor = s.donors.get(donor_index).unwrap();
        let before = s.balance(&donor);
        let gross = s
            .client()
            .contribution(&id, &donor)
            .gross_stages
            .get(0)
            .unwrap();
        s.client().refund(&id, &donor);
        assert_eq!(s.balance(&donor), before + gross);
    }
    assert_eq!(s.client().campaign(&id).state, State::Closed);
    assert_eq!(s.client().campaign(&id).escrow, 0);
}

#[test]
fn a_kyc_pass_before_the_cutoff_keeps_claim_open_after_thirty_days() {
    let s = Setup::new();
    let id = s.create(&s.cfg, &s.one_time_terms(20_000));
    for donor in 0..3 {
        s.donate(id, donor, 10_000);
    }
    s.proof_and_three_ratings(id, 0, 19, &[0, 1, 2]);
    let approved_at = s
        .client()
        .campaign(&id)
        .stages
        .get(0)
        .unwrap()
        .approved_at
        .unwrap();

    s.time(approved_at + 1);
    s.attest_kyc_pass(s.cfg.beneficiary.clone(), approved_at + 1, 90);
    assert_eq!(
        s.client().kyc_passed(&s.cfg.beneficiary),
        Some(approved_at + 1)
    );

    s.time(approved_at + KYC_RELEASE_WINDOW_SECONDS);
    assert_eq!(s.client().campaign(&id).state, State::Approved);
    s.release(id, 91);
    assert_eq!(s.client().campaign(&id).state, State::Released);
    assert_eq!(s.client().campaign(&id).escrow, 0);
}

#[test]
fn explicit_testnet_waiver_is_separate_from_sumsub_and_allows_that_stage_claim() {
    let s = Setup::new();
    let id = s.create(&s.cfg, &s.one_time_terms(20_000));
    for donor in 0..3 {
        s.donate(id, donor, 10_000);
    }
    s.proof_and_three_ratings(id, 0, 20, &[0, 1, 2]);

    s.attest_testnet_waiver(id, 0, 92);
    assert_eq!(s.client().campaign(&id).state, State::TestnetWaived);
    assert_eq!(s.client().kyc_passed(&s.cfg.beneficiary), None);
    assert_eq!(
        s.client().testnet_kyc_waived(&id, &0, &s.cfg.beneficiary),
        Some(s.env.ledger().timestamp())
    );

    s.release(id, 93);
    assert_eq!(s.client().campaign(&id).state, State::Released);
}

#[test]
fn testnet_release_records_waiver_and_pays_the_approved_stage_without_attestor_input() {
    let s = Setup::new();
    let id = s.create(&s.cfg, &s.one_time_terms(20_000));
    for donor in 0..3 {
        s.donate(id, donor, 10_000);
    }
    s.proof_and_three_ratings(id, 0, 23, &[0, 1, 2]);
    let approved_at = s
        .client()
        .campaign(&id)
        .stages
        .get(0)
        .unwrap()
        .approved_at
        .unwrap();
    s.time(approved_at + KYC_RELEASE_WINDOW_SECONDS - 1);

    assert!(s.client().mock_auths(&[]).try_release_testnet(&id).is_err());
    assert_eq!(s.client().campaign(&id).escrow, 30_000);

    s.env.mock_all_auths();
    let released_at = s.env.ledger().timestamp();
    s.client().release_testnet(&id);
    for topic in ["testwaive", "released"] {
        assert!(s.env.events().all().iter().any(|event| {
            event.0 == s.id
                && soroban_sdk::Symbol::try_from_val(&s.env, &event.1.get(0).unwrap()).ok()
                    == Some(soroban_sdk::Symbol::new(&s.env, topic))
        }), "missing event: {topic}");
    }

    assert_eq!(s.balance(&s.vault), 300);
    assert_eq!(s.balance(&s.salapi), 300);
    assert_eq!(s.balance(&s.cfg.creator), 0);
    assert_eq!(s.balance(&s.cfg.beneficiary), 27_900);
    assert_eq!(s.balance(&s.id), 1_500);
    s.client().claim_fee(&id, &0);
    assert_eq!(s.balance(&s.cfg.creator), 1_500);
    assert_eq!(s.balance(&s.id), 0);
    for donor in 0..3 {
        assert_eq!(s.balance(&s.donors.get(donor).unwrap()), 990_000);
    }

    let campaign = s.client().campaign(&id);
    assert_eq!(campaign.escrow, 0);
    assert_eq!(campaign.current_stage, 1);
    assert_eq!(campaign.state, State::Released);
    assert!(campaign.stages.get(0).unwrap().released);
    assert_eq!(
        s.client().testnet_kyc_waived(&id, &0, &s.cfg.beneficiary),
        Some(released_at)
    );
    assert_eq!(s.client().kyc_passed(&s.cfg.beneficiary), None);
}

#[test]
fn testnet_release_rejects_missing_proof_approval_or_three_ratings() {
    let s = Setup::new();
    let id = s.create(&s.cfg, &s.one_time_terms(20_000));
    for donor in 0..3 {
        s.donate(id, donor, 10_000);
    }

    assert_eq!(
        s.client().try_release_testnet(&id),
        Err(Ok(Error::BelowThreshold))
    );
    let proof = s.proof(24);
    s.client()
        .submit_proof(&id, &proof, &String::from_str(&s.env, "ipfs://proof"));
    for donor_index in 0..2 {
        s.client()
            .rate(&id, &s.donors.get(donor_index).unwrap(), &5, &None);
    }
    let stage = s.client().campaign(&id).stages.get(0).unwrap();
    assert!(!stage.approved);
    assert_eq!(stage.ratings_count, 2);
    assert_eq!(
        s.client().try_release_testnet(&id),
        Err(Ok(Error::BelowThreshold))
    );
    assert_eq!(s.client().campaign(&id).escrow, 30_000);
    assert_eq!(
        s.client().testnet_kyc_waived(&id, &0, &s.cfg.beneficiary),
        None
    );
}

#[test]
fn testnet_release_rejects_mainnet_and_a_release_after_the_refund_deadline() {
    let s = Setup::new();
    let id = s.create(&s.cfg, &s.one_time_terms(20_000));
    for donor in 0..3 {
        s.donate(id, donor, 10_000);
    }
    s.proof_and_three_ratings(id, 0, 25, &[0, 1, 2]);
    let approved_at = s
        .client()
        .campaign(&id)
        .stages
        .get(0)
        .unwrap()
        .approved_at
        .unwrap();

    s.env.ledger().set_network_id([
        0x7a, 0xc3, 0x39, 0x97, 0x54, 0x4e, 0x31, 0x75, 0xd2, 0x66, 0xbd, 0x02, 0x24, 0x39, 0xb2,
        0x2c, 0xdb, 0x16, 0x50, 0x8c, 0x01, 0x16, 0x3f, 0x26, 0xe5, 0xcb, 0x2a, 0x3e, 0x10, 0x45,
        0xa9, 0x79,
    ]);
    assert_eq!(
        s.client().try_release_testnet(&id),
        Err(Ok(Error::InvalidAttestation))
    );
    assert_eq!(
        s.client().testnet_kyc_waived(&id, &0, &s.cfg.beneficiary),
        None
    );

    s.env.ledger().set_network_id(TESTNET_NETWORK_ID);
    s.time(approved_at + KYC_RELEASE_WINDOW_SECONDS + 1);
    assert_eq!(s.client().campaign(&id).state, State::Refundable);
    assert_eq!(
        s.client().try_release_testnet(&id),
        Err(Ok(Error::BelowThreshold))
    );
    assert_eq!(s.client().campaign(&id).escrow, 30_000);
    assert_eq!(
        s.client().testnet_kyc_waived(&id, &0, &s.cfg.beneficiary),
        None
    );
}

#[test]
fn testnet_waiver_attestation_is_rejected_when_ledger_is_not_testnet() {
    let s = Setup::new();
    let id = s.create(&s.cfg, &s.one_time_terms(20_000));
    for donor in 0..3 {
        s.donate(id, donor, 10_000);
    }
    s.proof_and_three_ratings(id, 0, 21, &[0, 1, 2]);
    s.env.ledger().set_network_id([
        0x7a, 0xc3, 0x39, 0x97, 0x54, 0x4e, 0x31, 0x75, 0xd2, 0x66, 0xbd, 0x02, 0x24, 0x39, 0xb2,
        0x2c, 0xdb, 0x16, 0x50, 0x8c, 0x01, 0x16, 0x3f, 0x26, 0xe5, 0xcb, 0x2a, 0x3e, 0x10, 0x45,
        0xa9, 0x79,
    ]);
    let attestation = s.testnet_waiver_attestation(id, 0, s.cfg.beneficiary.clone(), 94);
    let message = s.client().testnet_waiver_message(&attestation);
    let signature = s
        .signing_key
        .sign(message.to_buffer::<512>().as_slice())
        .to_bytes();
    assert_eq!(
        s.client()
            .try_attest_testnet_kyc_waiver(&attestation, &BytesN::from_array(&s.env, &signature)),
        Err(Ok(Error::InvalidAttestation))
    );
    assert_eq!(s.client().kyc_passed(&s.cfg.beneficiary), None);
    assert_eq!(
        s.client().testnet_kyc_waived(&id, &0, &s.cfg.beneficiary),
        None
    );
}

#[test]
fn a_testnet_waiver_after_the_thirty_day_cutoff_cannot_stop_refunds() {
    let s = Setup::new();
    let id = s.create(&s.cfg, &s.one_time_terms(20_000));
    for donor in 0..3 {
        s.donate(id, donor, 10_000);
    }
    s.proof_and_three_ratings(id, 0, 22, &[0, 1, 2]);
    let approved_at = s
        .client()
        .campaign(&id)
        .stages
        .get(0)
        .unwrap()
        .approved_at
        .unwrap();
    s.time(approved_at + KYC_RELEASE_WINDOW_SECONDS + 1);
    assert_eq!(s.client().campaign(&id).state, State::Refundable);
    let attestation = s.testnet_waiver_attestation(id, 0, s.cfg.beneficiary.clone(), 95);
    let message = s.client().testnet_waiver_message(&attestation);
    let signature = s
        .signing_key
        .sign(message.to_buffer::<512>().as_slice())
        .to_bytes();
    assert_eq!(
        s.client()
            .try_attest_testnet_kyc_waiver(&attestation, &BytesN::from_array(&s.env, &signature)),
        Err(Ok(Error::InvalidAttestation))
    );
    assert_eq!(s.client().campaign(&id).state, State::Refundable);
    let donor = s.donors.get(0).unwrap();
    s.client().refund(&id, &donor);
    assert_eq!(s.client().campaign(&id).state, State::Refundable);
    assert!(s.client().campaign(&id).refund_started);
}

#[test]
fn failed_one_time_review_returns_each_donor_the_full_gross_contribution() {
    let s = Setup::new();
    let id = s.create(&s.cfg, &s.one_time_terms(30_000));
    s.donate(id, 0, 10_000);
    s.donate(id, 1, 10_000);
    let donor = s.donors.get(0).unwrap();
    let before = s.balance(&donor);
    s.time(s.cfg.funding_deadline + REVIEW_WINDOW_SECONDS);
    assert_eq!(s.client().campaign(&id).state, State::Refundable);
    s.client().refund(&id, &donor);
    assert_eq!(s.balance(&donor), before + 10_000);
    assert_eq!(s.client().campaign(&id).escrow, 10_000);
    let other = s.donors.get(1).unwrap();
    s.client().refund(&id, &other);
    assert_eq!(s.client().campaign(&id).state, State::Closed);
    assert_eq!(s.client().campaign(&id).escrow, 0);
}

#[test]
fn staged_release_keeps_remaining_gross_refundable_for_the_original_stage_donors() {
    let s = Setup::new();
    let mut config = s.cfg.clone();
    config.recurring = true;
    let id = s.create(&config, &s.recurring_terms(6_000, 12_000));
    s.donate(id, 0, 3_000);
    s.donate(id, 1, 3_000);
    s.donate(id, 2, 3_000);
    s.time(100_000);
    s.proof_and_three_ratings(id, 0, 21, &[0, 1, 2]);
    s.release(id, 22);
    let c = s.client().campaign(&id);
    assert_eq!(c.current_stage, 1);
    assert!(c.escrow > 0);
    assert_eq!(c.state, State::Scheduled);
    let donor = s.donors.get(2).unwrap();
    let before = s.balance(&donor);
    s.time(200_000 + REVIEW_WINDOW_SECONDS);
    assert_eq!(s.client().campaign(&id).state, State::Refundable);
    let expected = s
        .client()
        .contribution(&id, &donor)
        .gross_stages
        .get(1)
        .unwrap();
    s.client().refund(&id, &donor);
    assert_eq!(s.balance(&donor), before + expected);
    assert_eq!(s.client().campaign(&id).escrow, 0);
    assert_eq!(s.client().campaign(&id).state, State::Closed);

    let first_fee = s.client().campaign(&id).stages.get(0).unwrap().organizer_fee;
    assert!(first_fee > 0);
    assert_eq!(s.balance(&s.id), first_fee);
    assert_eq!(s.client().try_claim_fee(&id, &1), Err(Ok(Error::InvalidState)));
    s.client().claim_fee(&id, &0);
    assert_eq!(s.balance(&s.cfg.creator), first_fee);
    assert_eq!(s.balance(&s.id), 0);
}

#[test]
fn metadata_edits_pause_unlist_and_end_follow_funding_state() {
    let s = Setup::new();
    let mut config = s.cfg.clone();
    config.funding_deadline = 200_000;
    let id = s.create(&config, &s.one_time_terms(9_000));
    let (uri, hash, photos) = s.metadata();
    s.client().set_paused(&id, &true);
    assert_eq!(s.client().campaign(&id).paused, true);
    assert_eq!(
        s.client()
            .try_donate(&id, &s.donors.get(0).unwrap(), &10_000),
        Err(Ok(Error::FundingClosed))
    );
    s.client().set_paused(&id, &false);
    s.client().edit_metadata(
        &id,
        &String::from_str(&s.env, "Updated title"),
        &String::from_str(&s.env, "Education"),
        &String::from_str(
            &s.env,
            "Updated summary for a safer community water project.",
        ),
        &uri,
        &hash,
        &photos,
    );
    assert_eq!(
        s.client().campaign(&id).title,
        String::from_str(&s.env, "Updated title")
    );
    s.time(20_000);
    s.client().edit_metadata(
        &id,
        &String::from_str(&s.env, "Late metadata update"),
        &String::from_str(&s.env, "Education"),
        &String::from_str(&s.env, "Late summary for the same community project."),
        &uri,
        &hash,
        &photos,
    );
    assert_eq!(
        s.client().campaign(&id).title,
        String::from_str(&s.env, "Late metadata update")
    );
    s.client().set_unlisted(&id, &true);
    s.client().end(&id);
    assert_eq!(s.client().campaign(&id).state, State::AwaitingProof);
    assert_eq!(
        s.client()
            .try_donate(&id, &s.donors.get(0).unwrap(), &10_000),
        Err(Ok(Error::FundingClosed))
    );
}

#[test]
fn one_time_goal_can_change_while_open_and_a_lowered_goal_closes_immediately() {
    let s = Setup::new();
    let id = s.create(&s.cfg, &s.one_time_terms(20_000));
    s.donate(id, 0, 10_000);
    assert_eq!(s.client().campaign(&id).net_total, 9_300);
    s.client().update_goal(&id, &8_000);
    let campaign = s.client().campaign(&id);
    assert_eq!(campaign.goal, 8_000);
    assert_eq!(campaign.state, State::AwaitingProof);
    assert_eq!(campaign.funding_closed_at, Some(1_000));
    assert_eq!(
        s.client()
            .try_donate(&id, &s.donors.get(1).unwrap(), &10_000),
        Err(Ok(Error::FundingClosed))
    );
    assert_eq!(
        s.client().try_update_goal(&id, &15_000),
        Err(Ok(Error::InvalidState))
    );

    let mut recurring = s.cfg.clone();
    recurring.recurring = true;
    let recurring_id = s.create(&recurring, &s.recurring_terms(6_000, 12_000));
    assert_eq!(
        s.client().try_update_goal(&recurring_id, &15_000),
        Err(Ok(Error::InvalidState))
    );
}

#[test]
fn staged_proof_and_rating_history_remains_queryable_after_each_release() {
    let s = Setup::new();
    let mut config = s.cfg.clone();
    config.recurring = true;
    let terms = vec![
        &s.env,
        StageTerms {
            amount: 30_000,
            due_date: 100_000,
            title: String::from_str(&s.env, "First stage"),
        },
        StageTerms {
            amount: 30_000,
            due_date: 200_000,
            title: String::from_str(&s.env, "Second stage"),
        },
    ];
    let id = s.create(&config, &terms);
    for donor in 0..6 {
        s.donate(id, donor, 10_000);
    }
    s.time(100_000);
    s.proof_and_three_ratings(id, 0, 31, &[0, 1, 2]);
    s.release(id, 31);

    s.time(200_000);
    s.proof_and_three_ratings(id, 1, 32, &[3, 4, 5]);
    s.release(id, 32);

    let campaign = s.client().campaign(&id);
    assert_eq!(campaign.state, State::Released);
    assert_eq!(campaign.current_stage, 2);
    let first = campaign.stages.get(0).unwrap();
    assert_eq!(first.proof_hash, Some(s.proof(31)));
    assert_eq!(
        first.proof_uri,
        String::from_str(&s.env, "ipfs://bafy-proof")
    );
    assert_eq!(first.ratings_count, 3);
    assert_eq!(first.ratings_sum, 6);
    assert!(first.approved && first.released);
    let second = campaign.stages.get(1).unwrap();
    assert_eq!(second.proof_hash, Some(s.proof(32)));
    assert_eq!(second.ratings_count, 3);
    assert_eq!(second.ratings_sum, 6);
    assert!(second.approved && second.released);
}

#[test]
fn creator_and_donor_auth_are_required_and_unattributed_transfers_are_not_escrow() {
    let s = Setup::new();
    let id = s.create(&s.cfg, &s.one_time_terms(90_000));
    let donor = s.donors.get(0).unwrap();
    assert!(s
        .client()
        .mock_auths(&[])
        .try_set_unlisted(&id, &true)
        .is_err());
    assert!(s
        .client()
        .mock_auths(&[])
        .try_donate(&id, &donor, &10_000)
        .is_err());
    s.env.mock_all_auths();
    let token = token::StellarAssetClient::new(&s.env, &s.cfg.token);
    token.mint(&s.id, &777);
    s.donate(id, 0, 10_000);
    s.donate(id, 0, 10_000);
    assert_eq!(s.client().campaign(&id).escrow, 20_000);
    assert_eq!(s.client().campaign(&id).donor_count, 1);
    assert_eq!(s.balance(&s.id), 20_777);
    let (attestation, signature) = s.signed_release_inputs(id, 0, 41);
    assert!(s
        .client()
        .try_release(&id, &attestation, &signature)
        .is_err());
    assert_eq!(s.client().contribution(&id, &donor).amount, 20_000);
}

#[test]
fn approved_payout_still_requires_the_organizer_authorization() {
    let s = Setup::new();
    let id = s.create(&s.cfg, &s.one_time_terms(90_000));
    for donor in 0..3 {
        s.donate(id, donor, 10_000);
    }
    s.client().end(&id);
    s.proof_and_three_ratings(id, 0, 41, &[0, 1, 2]);
    let escrow = s.client().campaign(&id).escrow;
    let (attestation, signature) = s.signed_release_inputs(id, 0, 51);

    assert!(s
        .client()
        .mock_auths(&[])
        .try_release(&id, &attestation, &signature)
        .is_err());
    assert_eq!(s.client().campaign(&id).escrow, escrow);

    s.env.mock_all_auths();
    s.client().release(&id, &attestation, &signature);
    assert_eq!(s.client().campaign(&id).state, State::Released);
}

#[test]
fn payout_attestation_rejects_wrong_domain_deployment_network_campaign_stage_wallet_and_time() {
    let s = Setup::new();
    let id = s.create(&s.cfg, &s.one_time_terms(30_000));
    for donor in 0..3 {
        s.donate(id, donor, 10_000);
    }
    s.client().end(&id);
    s.proof_and_three_ratings(id, 0, 61, &[0, 1, 2]);
    let (valid, signature) = s.signed_release_inputs(id, 0, 61);
    let invalid = |attestation: PayoutAttestation| {
        assert_eq!(
            s.client().try_release(&id, &attestation, &signature),
            Err(Ok(Error::InvalidAttestation))
        );
    };

    let mut attestation = valid.clone();
    attestation.domain = String::from_str(&s.env, "wrong-domain");
    invalid(attestation);
    let mut attestation = valid.clone();
    attestation.network_id = BytesN::from_array(&s.env, &[9; 32]);
    invalid(attestation);
    let mut attestation = valid.clone();
    attestation.contract_id = Address::generate(&s.env);
    invalid(attestation);
    let mut attestation = valid.clone();
    attestation.campaign_id += 1;
    invalid(attestation);
    let mut attestation = valid.clone();
    attestation.stage_index += 1;
    invalid(attestation);
    let mut attestation = valid.clone();
    attestation.payout_wallet = Address::generate(&s.env);
    invalid(attestation);
    let mut attestation = valid.clone();
    attestation.issued_at += 1;
    invalid(attestation);
    let mut attestation = valid.clone();
    attestation.expires_at = attestation.issued_at;
    invalid(attestation);
    let mut attestation = valid.clone();
    attestation.issued_at -= MAX_ATTESTATION_AGE_SECONDS + 1;
    invalid(attestation);
    let mut attestation = valid.clone();
    attestation.expires_at += 1;
    invalid(attestation);
    let mut attestation = valid;
    attestation.nonce = BytesN::from_array(&s.env, &[0; 32]);
    invalid(attestation);

    assert_eq!(s.client().campaign(&id).escrow, 30_000);
}

#[test]
fn payout_attestation_requires_a_valid_ed25519_signature_and_expires_after_five_minutes() {
    let s = Setup::new();
    let id = s.create(&s.cfg, &s.one_time_terms(30_000));
    for donor in 0..3 {
        s.donate(id, donor, 10_000);
    }
    s.client().end(&id);
    s.proof_and_three_ratings(id, 0, 62, &[0, 1, 2]);
    let (attestation, signature) = s.signed_release_inputs(id, 0, 62);
    let invalid_signature = BytesN::from_array(&s.env, &[0; 64]);
    assert!(s
        .client()
        .try_release(&id, &attestation, &invalid_signature)
        .is_err());
    assert_eq!(s.client().campaign(&id).escrow, 30_000);

    s.time(attestation.expires_at);
    assert_eq!(
        s.client().try_release(&id, &attestation, &signature),
        Err(Ok(Error::InvalidAttestation))
    );
    assert_eq!(s.client().campaign(&id).escrow, 30_000);
}

#[test]
fn used_attestation_nonce_cannot_authorize_a_later_stage() {
    let s = Setup::new();
    let mut config = s.cfg.clone();
    config.recurring = true;
    let id = s.create(&config, &s.recurring_terms(6_000, 12_000));
    for donor in 0..5 {
        s.donate(id, donor, 3_000);
    }
    s.time(100_000);
    s.proof_and_three_ratings(id, 0, 63, &[0, 1, 2]);
    s.release(id, 63);

    s.time(200_000);
    s.proof_and_three_ratings(id, 1, 64, &[2, 3, 4]);
    let (replayed_nonce, signature) = s.signed_release_inputs(id, 1, 63);
    assert_eq!(
        s.client().try_release(&id, &replayed_nonce, &signature),
        Err(Ok(Error::AttestationAlreadyUsed))
    );
    assert!(s.client().campaign(&id).escrow > 0);
}

#[test]
fn organizer_fee_opens_only_after_the_stage_release_and_needs_the_creator() {
    let s = Setup::new();
    let id = s.create(&s.cfg, &s.one_time_terms(27_000));
    for donor in 0..3 {
        s.donate(id, donor, 10_000);
    }
    assert_eq!(s.client().try_claim_fee(&id, &0), Err(Ok(Error::InvalidState)));
    s.proof_and_three_ratings(id, 0, 71, &[0, 1, 2]);
    assert_eq!(s.client().campaign(&id).state, State::Approved);
    // Approved is not enough: the cause money must leave first.
    assert_eq!(s.client().try_claim_fee(&id, &0), Err(Ok(Error::InvalidState)));
    assert_eq!(s.client().try_claim_fee(&id, &1), Err(Ok(Error::InvalidStages)));
    s.release(id, 71);

    assert!(s.client().mock_auths(&[]).try_claim_fee(&id, &0).is_err());
    assert_eq!(s.balance(&s.id), 1_500);
    s.env.mock_all_auths();
    s.client().claim_fee(&id, &0);
    let auths = s.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, s.cfg.creator);
    event_data(&s, "feeclaim");
    assert_eq!(s.balance(&s.cfg.creator), 1_500);
}

#[test]
fn a_cause_without_an_organizer_fee_has_nothing_to_claim() {
    let s = Setup::new();
    let mut config = s.cfg.clone();
    config.organizer_fee_bps = 0;
    let id = s.create(&config, &s.one_time_terms(28_000));
    for donor in 0..3 {
        s.donate(id, donor, 10_000);
    }
    s.proof_and_three_ratings(id, 0, 72, &[0, 1, 2]);
    s.release(id, 72);
    assert_eq!(s.balance(&s.id), 0);
    assert_eq!(s.client().try_claim_fee(&id, &0), Err(Ok(Error::NothingToClaim)));
    assert_eq!(s.client().fee_claims(&id), vec![&s.env, None]);
}

#[test]
fn staged_fee_claims_stay_aligned_with_their_stages() {
    let s = Setup::new();
    let mut config = s.cfg.clone();
    config.recurring = true;
    let id = s.create(&config, &s.recurring_terms(6_000, 12_000));
    for donor in 0..6 {
        s.donate(id, donor, 3_000);
    }
    s.time(100_000);
    s.proof_and_three_ratings(id, 0, 73, &[0, 1, 2]);
    s.release(id, 73);
    let first = s.env.ledger().timestamp();
    s.client().claim_fee(&id, &0);
    assert_eq!(s.client().fee_claims(&id), vec![&s.env, Some(first), None]);
    assert_eq!(s.client().try_claim_fee(&id, &1), Err(Ok(Error::InvalidState)));

    s.time(200_000);
    s.proof_and_three_ratings(id, 1, 74, &[3, 4, 5]);
    s.release(id, 74);
    let second = s.env.ledger().timestamp();
    s.client().claim_fee(&id, &1);
    assert_eq!(s.client().fee_claims(&id), vec![&s.env, Some(first), Some(second)]);
    assert_eq!(s.balance(&s.id), 0);
}

#[test]
fn one_cause_refunds_never_reach_another_causes_held_organizer_fee() {
    let s = Setup::new();
    let paid = s.create(&s.cfg, &s.one_time_terms(27_000));
    let failing = s.create(&s.cfg, &s.one_time_terms(30_000));
    for donor in 0..3 {
        s.donate(paid, donor, 10_000);
    }
    s.donate(failing, 3, 10_000);
    s.donate(failing, 4, 10_000);
    s.proof_and_three_ratings(paid, 0, 75, &[0, 1, 2]);
    s.release(paid, 75);
    assert_eq!(s.balance(&s.id), 1_500 + 20_000);

    s.time(s.cfg.funding_deadline + REVIEW_WINDOW_SECONDS);
    assert_eq!(s.client().campaign(&failing).state, State::Refundable);
    s.client().refund(&failing, &s.donors.get(3).unwrap());
    s.client().refund(&failing, &s.donors.get(4).unwrap());
    assert_eq!(s.client().campaign(&failing).state, State::Closed);
    // Only the paid cause's organizer fee is left, and it still pays its creator.
    assert_eq!(s.balance(&s.id), 1_500);
    s.client().claim_fee(&paid, &0);
    assert_eq!(s.balance(&s.cfg.creator), 1_500);
    assert_eq!(s.balance(&s.id), 0);
}
