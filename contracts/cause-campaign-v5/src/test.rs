#![cfg(test)]
extern crate std;

use super::*;
use core::cell::Cell;
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{
        storage::Instance as _, storage::Persistent as _, storage::Temporary as _, Address as _,
        Events, Ledger, MockAuth, MockAuthInvoke,
    },
    TryFromVal,
};

const START: u64 = 1_000;
const DEADLINE: u64 = START + 30 * DAY;
const MAINNET_ID: [u8; 32] = [
    0x7a, 0xc3, 0x39, 0x97, 0x54, 0x4e, 0x31, 0x75, 0xd2, 0x66, 0xbd, 0x02, 0x24, 0x39, 0xb2, 0x2c,
    0xdb, 0x16, 0x50, 0x8c, 0x01, 0x16, 0x3f, 0x26, 0xe5, 0xcb, 0x2a, 0x3e, 0x10, 0x45, 0x97, 0x9e,
];

struct Setup {
    env: Env,
    id: Address,
    token: Address,
    cfg: Config,
    vault: Address,
    salapi: Address,
    admin: Address,
    donors: Vec<Address>,
    signing_key: SigningKey,
    nonce: Cell<u32>,
}

impl Setup {
    fn new() -> Self {
        let env = Env::new_with_config(soroban_sdk::testutils::EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.mock_all_auths();
        env.ledger().with_mut(|ledger| {
            ledger.timestamp = START;
            ledger.sequence_number = 100;
            ledger.network_id = TESTNET_NETWORK_ID;
            // Testnet's real limits (16 Dec 2026), not the testutils defaults.
            ledger.min_persistent_entry_ttl = 120_960;
            ledger.max_entry_ttl = 3_110_400;
        });
        let token = env
            .register_stellar_asset_contract_v2(Address::generate(&env))
            .address();
        let vault = Address::generate(&env);
        let salapi = Address::generate(&env);
        let admin = Address::generate(&env);
        let signing_key = SigningKey::from_bytes(&[42; 32]);
        let attestor = BytesN::from_array(&env, &signing_key.verifying_key().to_bytes());
        let cfg = Config {
            creator: Address::generate(&env),
            cause_wallet: Address::generate(&env),
            token: token.clone(),
            organizer_fee_bps: 500,
            goal: 10_000,
            deadline: DEADLINE,
        };
        let mut donors = Vec::new(&env);
        let asset = token::StellarAssetClient::new(&env, &token);
        for _ in 0..6 {
            let donor = Address::generate(&env);
            asset.mint(&donor, &1_000_000_000);
            donors.push_back(donor);
        }
        asset.mint(&cfg.creator, &1_000_000_000);
        let id = env.register(
            CauseCampaignV5,
            (
                token.clone(),
                vault.clone(),
                salapi.clone(),
                attestor,
                admin.clone(),
            ),
        );
        Self {
            env,
            id,
            token,
            cfg,
            vault,
            salapi,
            admin,
            donors,
            signing_key,
            nonce: Cell::new(1),
        }
    }

    fn client(&self) -> CauseCampaignV5Client<'_> {
        CauseCampaignV5Client::new(&self.env, &self.id)
    }
    fn donor(&self, index: u32) -> Address {
        self.donors.get(index).unwrap()
    }
    fn hash(&self, byte: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[byte; 32])
    }
    fn text(&self, value: &str) -> String {
        String::from_str(&self.env, value)
    }
    fn time(&self, timestamp: u64) {
        self.env
            .ledger()
            .with_mut(|ledger| ledger.timestamp = timestamp);
    }
    fn mint(&self, to: &Address, amount: i128) {
        token::StellarAssetClient::new(&self.env, &self.token).mint(to, &amount);
    }
    fn balance(&self, address: &Address) -> i128 {
        token::Client::new(&self.env, &self.token).balance(address)
    }

    fn attestation(&self, config: &Config, testnet_waiver: bool) -> CreateAttestation {
        let now = self.env.ledger().timestamp();
        let nonce = self.next_nonce();
        CreateAttestation {
            domain: self.text(CREATE_ATTESTATION_DOMAIN),
            network_id: self.env.ledger().network_id(),
            contract_id: self.id.clone(),
            creator: config.creator.clone(),
            cause_wallet: config.cause_wallet.clone(),
            metadata_hash: self.hash(7),
            testnet_waiver,
            issued_at: now,
            expires_at: now + MAX_ATTESTATION_AGE_SECONDS,
            nonce,
        }
    }
    fn sign(&self, attestation: &CreateAttestation) -> BytesN<64> {
        let message = self.client().create_attestation_message(attestation);
        let signature = self
            .signing_key
            .sign(message.to_buffer::<1024>().as_slice())
            .to_bytes();
        BytesN::from_array(&self.env, &signature)
    }
    fn try_create_signed(
        &self,
        config: &Config,
        attestation: &CreateAttestation,
        signature: &BytesN<64>,
    ) -> Result<Result<u64, soroban_sdk::Error>, Result<Error, soroban_sdk::InvokeError>> {
        self.client().try_create(
            config,
            &self.text("Hip surgery for Nek Ijah"),
            &self.text("Health"),
            &self.text("Nek Ijah in Garut needs hip surgery and a month of care."),
            &self.text("ipfs://bafy-cause-metadata"),
            &self.hash(7),
            &3,
            attestation,
            signature,
        )
    }
    fn create_with(&self, config: &Config, testnet_waiver: bool) -> u64 {
        let attestation = self.attestation(config, testnet_waiver);
        let signature = self.sign(&attestation);
        self.try_create_signed(config, &attestation, &signature)
            .unwrap()
            .unwrap()
    }
    fn create(&self) -> u64 {
        self.create_with(&self.cfg, false)
    }
    fn donate(&self, id: u64, donor: u32, amount: i128) {
        self.client().donate(&id, &self.donor(donor), &amount, &0);
    }
    /// Distinct and never zero, for runs of hundreds of take-outs.
    fn next_nonce(&self) -> BytesN<32> {
        let nonce = self.nonce.get();
        self.nonce.set(nonce + 1);
        let mut bytes = [0u8; 32];
        bytes[..4].copy_from_slice(&nonce.to_be_bytes());
        BytesN::from_array(&self.env, &bytes)
    }
    /// A new donor holding more than any gift a test makes.
    fn rich(&self) -> Address {
        let donor = Address::generate(&self.env);
        self.mint(&donor, i64::MAX as i128);
        donor
    }
    fn pool(&self, id: u64) -> i128 {
        let c = self.client().campaign(&id);
        c.donated - c.withdrawn - c.refunded - c.forfeited
    }
    /// What the server signs: SHA-256 of the note's UTF-8 bytes.
    fn note_digest(&self, note: &String) -> BytesN<32> {
        let mut bytes = std::vec![0u8; note.len() as usize];
        note.copy_into_slice(&mut bytes);
        self.env
            .crypto()
            .sha256(&Bytes::from_slice(&self.env, &bytes))
            .to_bytes()
    }
    fn withdraw_attestation(&self, id: u64, gross: i128, note: &String) -> WithdrawAttestation {
        let now = self.env.ledger().timestamp();
        WithdrawAttestation {
            domain: self.text(WITHDRAW_ATTESTATION_DOMAIN),
            network_id: self.env.ledger().network_id(),
            contract_id: self.id.clone(),
            campaign_id: id,
            gross,
            withdrawal_index: self.client().campaign(&id).withdrawal_count,
            note_hash: self.note_digest(note),
            issued_at: now,
            expires_at: now + MAX_ATTESTATION_AGE_SECONDS,
            nonce: self.next_nonce(),
        }
    }
    fn sign_withdraw(&self, attestation: &WithdrawAttestation) -> BytesN<64> {
        let message = self.client().withdraw_attestation_message(attestation);
        let signature = self
            .signing_key
            .sign(message.to_buffer::<1024>().as_slice())
            .to_bytes();
        BytesN::from_array(&self.env, &signature)
    }
    fn permit(&self, id: u64, gross: i128, note: &String) -> (WithdrawAttestation, BytesN<64>) {
        let attestation = self.withdraw_attestation(id, gross, note);
        let signature = self.sign_withdraw(&attestation);
        (attestation, signature)
    }
    /// A take-out with a fresh, valid server permission.
    fn try_withdraw(
        &self,
        id: u64,
        gross: i128,
        note: &str,
    ) -> Result<Result<(), soroban_sdk::ConversionError>, Result<Error, soroban_sdk::InvokeError>>
    {
        self.try_withdraw_raw(id, gross, &self.text(note))
    }
    fn try_withdraw_raw(
        &self,
        id: u64,
        gross: i128,
        note: &String,
    ) -> Result<Result<(), soroban_sdk::ConversionError>, Result<Error, soroban_sdk::InvokeError>>
    {
        let (attestation, signature) = self.permit(id, gross, note);
        self.client()
            .try_withdraw(&id, &gross, note, &attestation, &signature)
    }
    fn withdraw(&self, id: u64, gross: i128) {
        self.try_withdraw(id, gross, "Hospital deposit for the surgery")
            .unwrap()
            .unwrap();
    }
    /// Contract balance owed to this cause: never-taken-out money not yet
    /// refunded or swept, a freeze's income parts not yet taken, plus held
    /// and claimable income.
    fn owed(&self, id: u64) -> i128 {
        let c = self.client().campaign(&id);
        let remainder = if c.swept_at.is_some() {
            0
        } else {
            c.donated - c.withdrawn - c.refunded + c.frozen_income - c.frozen_income_refunded
        };
        remainder + c.income_held + c.income_claimable
    }
    /// (topics, data) of this contract's first event named `topic`.
    fn event(&self, topic: &str) -> (Vec<Val>, Val) {
        let event = self
            .env
            .events()
            .all()
            .iter()
            .find(|event| {
                event.0 == self.id
                    && soroban_sdk::Symbol::try_from_val(&self.env, &event.1.get(0).unwrap()).ok()
                        == Some(soroban_sdk::Symbol::new(&self.env, topic))
            })
            .unwrap_or_else(|| panic!("missing event: {topic}"));
        (event.1, event.2)
    }
    fn event_data(&self, topic: &str) -> Val {
        self.event(topic).1
    }
}

#[test]
fn create_pins_terms_needs_a_signed_attestation_and_records_the_waiver() {
    let s = Setup::new();
    assert_eq!(s.client().version(), 5);
    let (token, vault, salapi, attestor) = s.client().config();
    assert_eq!(
        (token, vault, salapi),
        (s.token.clone(), s.vault.clone(), s.salapi.clone())
    );
    assert_eq!(
        attestor.to_array(),
        s.signing_key.verifying_key().to_bytes()
    );
    assert_eq!(s.client().admin(), s.admin);

    let id = s.create();
    let auths = s.env.auths();
    assert_eq!(auths[0].0, s.cfg.creator);
    let c = s.client().campaign(&id);
    assert_eq!(id, 1);
    assert_eq!(c.config, s.cfg);
    assert_eq!(c.state, State::Open);
    assert!(!c.kyc_waived);
    assert_eq!(c.metadata_hash, s.hash(7));

    let waived = s.create_with(&s.cfg, true);
    assert!(s.client().campaign(&waived).kyc_waived);
    assert_eq!(s.client().campaigns(&0, &20).len(), 2);
    assert_eq!(
        s.client().try_campaigns(&0, &21),
        Err(Ok(Error::InvalidTerms))
    );

    // The creator's own address may be the cause wallet (documented, allowed).
    let mut same = s.cfg.clone();
    same.cause_wallet = same.creator.clone();
    s.create_with(&same, false);
}

#[test]
fn create_rejects_bad_terms_metadata_and_deadline() {
    let s = Setup::new();
    let check = |config: &Config, error: Error| {
        let attestation = s.attestation(config, false);
        let signature = s.sign(&attestation);
        assert_eq!(
            s.try_create_signed(config, &attestation, &signature),
            Err(Ok(error))
        );
    };
    let mut c = s.cfg.clone();
    c.organizer_fee_bps = 550;
    check(&c, Error::InvalidTerms);
    let mut c = s.cfg.clone();
    c.organizer_fee_bps = 125;
    check(&c, Error::InvalidTerms);
    let mut c = s.cfg.clone();
    c.token = Address::generate(&s.env);
    check(&c, Error::InvalidTerms);
    let mut c = s.cfg.clone();
    c.cause_wallet = s.id.clone();
    check(&c, Error::InvalidTerms);
    let mut c = s.cfg.clone();
    c.goal = 0;
    check(&c, Error::InvalidGoal);
    let mut c = s.cfg.clone();
    c.deadline = START + DAY - 1;
    check(&c, Error::InvalidDeadline);
    let mut c = s.cfg.clone();
    c.deadline = START + 365 * DAY + 1;
    check(&c, Error::InvalidDeadline);

    let attestation = s.attestation(&s.cfg, false);
    let signature = s.sign(&attestation);
    assert_eq!(
        s.client().try_create(
            &s.cfg,
            &s.text("Hi"),
            &s.text("Health"),
            &s.text("Nek Ijah in Garut needs hip surgery and a month of care."),
            &s.text("ipfs://x"),
            &s.hash(7),
            &3,
            &attestation,
            &signature,
        ),
        Err(Ok(Error::InvalidMetadata))
    );
    // No organizer fee is allowed.
    let mut c = s.cfg.clone();
    c.organizer_fee_bps = 0;
    s.create_with(&c, false);
}

#[test]
fn create_attestation_rejects_every_wrong_field_a_bad_signature_and_a_replay() {
    let s = Setup::new();
    let valid = s.attestation(&s.cfg, false);
    let signature = s.sign(&valid);
    let invalid = |attestation: CreateAttestation| {
        assert_eq!(
            s.try_create_signed(&s.cfg, &attestation, &signature),
            Err(Ok(Error::InvalidAttestation))
        );
    };
    let mut a = valid.clone();
    a.domain = s.text("salapi:cause:v2:kyc:1");
    invalid(a);
    let mut a = valid.clone();
    a.network_id = s.hash(9);
    invalid(a);
    let mut a = valid.clone();
    a.contract_id = Address::generate(&s.env);
    invalid(a);
    let mut a = valid.clone();
    a.creator = Address::generate(&s.env);
    invalid(a);
    let mut a = valid.clone();
    a.cause_wallet = Address::generate(&s.env);
    invalid(a);
    let mut a = valid.clone();
    a.metadata_hash = s.hash(8);
    invalid(a);
    let mut a = valid.clone();
    a.issued_at += 1;
    invalid(a);
    let mut a = valid.clone();
    a.expires_at = a.issued_at;
    invalid(a);
    let mut a = valid.clone();
    a.expires_at += 1;
    invalid(a);
    let mut a = valid.clone();
    a.nonce = s.hash(0);
    invalid(a);

    // A signature over different bytes fails in the host.
    let mut flipped = valid.clone();
    flipped.testnet_waiver = true;
    assert!(s.try_create_signed(&s.cfg, &flipped, &signature).is_err());
    assert!(s
        .try_create_signed(&s.cfg, &valid, &BytesN::from_array(&s.env, &[0; 64]))
        .is_err());

    // Expired after five minutes.
    s.time(valid.expires_at);
    invalid(valid.clone());
    s.time(START);

    assert_eq!(s.try_create_signed(&s.cfg, &valid, &signature), Ok(Ok(1)));
    assert_eq!(
        s.try_create_signed(&s.cfg, &valid, &signature),
        Err(Ok(Error::AttestationAlreadyUsed))
    );
}

#[test]
fn testnet_waiver_only_works_on_a_testnet_ledger() {
    let s = Setup::new();
    s.env.ledger().set_network_id(MAINNET_ID);
    let waiver = s.attestation(&s.cfg, true);
    let signature = s.sign(&waiver);
    assert_eq!(
        s.try_create_signed(&s.cfg, &waiver, &signature),
        Err(Ok(Error::InvalidAttestation))
    );
    // A real pass (no waiver) still works off Testnet.
    let id = s.create_with(&s.cfg, false);
    assert!(!s.client().campaign(&id).kyc_waived);
}

#[test]
fn donations_pass_the_goal_and_close_at_the_deadline_or_pause() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 8_000);
    s.donate(id, 1, 8_000);
    s.donate(id, 0, 14_000);
    let c = s.client().campaign(&id);
    assert_eq!(c.donated, 30_000);
    assert!(c.donated > c.config.goal);
    assert_eq!(c.donor_count, 2);
    assert_eq!(c.state, State::Open);
    assert_eq!(s.client().donor(&id, &s.donor(0)).total, 22_000);
    assert_eq!(s.balance(&s.id), 30_000);

    assert_eq!(
        s.client().try_donate(&id, &s.donor(2), &0, &0),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        s.client().try_donate(&id, &s.donor(2), &100, &-1),
        Err(Ok(Error::InvalidAmount))
    );

    s.client().set_paused(&id, &true);
    assert_eq!(s.client().campaign(&id).state, State::Paused);
    assert_eq!(
        s.client().try_donate(&id, &s.donor(2), &100, &0),
        Err(Ok(Error::FundingClosed))
    );
    s.client().set_paused(&id, &false);
    s.donate(id, 2, 100);

    s.time(DEADLINE);
    assert_eq!(s.client().campaign(&id).state, State::Ended);
    assert_eq!(
        s.client().try_donate(&id, &s.donor(2), &100, &0),
        Err(Ok(Error::FundingClosed))
    );
}

#[test]
fn the_creator_may_donate_but_never_rate() {
    let s = Setup::new();
    let id = s.create();
    s.client().donate(&id, &s.cfg.creator, &5_000, &0);
    assert_eq!(s.client().donor(&id, &s.cfg.creator).total, 5_000);
    // A loop through the cause wallet would inflate the totals.
    s.mint(&s.cfg.cause_wallet, 10_000);
    assert_eq!(
        s.client().try_donate(&id, &s.cfg.cause_wallet, &5_000, &0),
        Err(Ok(Error::InvalidAmount))
    );
    s.time(DEADLINE);
    assert_eq!(
        s.client().try_rate(&id, &s.cfg.creator, &5, &None),
        Err(Ok(Error::OrganizerCannotRate))
    );
    assert_eq!(
        s.client().try_rate(&id, &s.cfg.cause_wallet, &5, &None),
        Err(Ok(Error::OrganizerCannotRate))
    );
}

#[test]
fn a_tip_pays_one_percent_each_at_once_and_holds_the_rest_for_the_organizer() {
    let s = Setup::new();
    let id = s.create();
    s.client().donate(&id, &s.donor(0), &10_000, &1_999);
    let data: (i128, i128, i128, i128) =
        TryFromVal::try_from_val(&s.env, &s.event_data("donated")).unwrap();
    assert_eq!(data, (10_000, 1_999, 19, 19));
    // floor(1_999 * 1%) = 19 each; 1_961 held.
    assert_eq!(s.balance(&s.vault), 19);
    assert_eq!(s.balance(&s.salapi), 19);
    assert_eq!(s.balance(&s.id), 10_000 + 1_961);
    let c = s.client().campaign(&id);
    assert_eq!((c.donated, c.tips, c.income_held), (10_000, 1_999, 1_961));
    let d = s.client().donor(&id, &s.donor(0));
    assert_eq!((d.total, d.tips), (10_000, 1_999));
    assert_eq!(s.client().income(&id), (1_961, 0, 0));
    assert_eq!(s.owed(id), s.balance(&s.id));
}

#[test]
fn withdraw_splits_fees_rounding_down_and_sends_the_rest_to_the_cause_wallet() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 50_000);
    s.withdraw(id, 12_345);
    let (topics, data) = s.event("withdrawn");
    // Topics (name, cause, withdrawal index): the first take-out is index 0.
    let index: u32 = TryFromVal::try_from_val(&s.env, &topics.get(2).unwrap()).unwrap();
    assert_eq!((topics.len(), index), (3, 0));
    let data: (i128, i128, i128, i128, i128, String) =
        TryFromVal::try_from_val(&s.env, &data).unwrap();
    assert_eq!(
        data,
        (
            12_345,
            11_482,
            123,
            123,
            617,
            s.text("Hospital deposit for the surgery")
        )
    );
    let auths = s.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, s.cfg.creator);
    // 1% = 123 (floor of 123.45) twice, 5% = 617 (floor of 617.25) held, 11_482 to the cause.
    assert_eq!(s.balance(&s.vault), 123);
    assert_eq!(s.balance(&s.salapi), 123);
    assert_eq!(s.balance(&s.cfg.cause_wallet), 11_482);
    assert_eq!(s.balance(&s.cfg.creator), 1_000_000_000);
    let c = s.client().campaign(&id);
    assert_eq!(
        (c.withdrawn, c.withdrawal_count, c.income_held),
        (12_345, 1, 617)
    );
    assert_eq!(s.balance(&s.id), 50_000 - 12_345 + 617);
    assert_eq!(s.owed(id), s.balance(&s.id));

    // Below 100 stroops every fee rounds to 0 and the cause gets it all.
    s.withdraw(id, 19);
    let index: u32 =
        TryFromVal::try_from_val(&s.env, &s.event("withdrawn").0.get(2).unwrap()).unwrap();
    assert_eq!(index, 1);
    assert_eq!(s.balance(&s.cfg.cause_wallet), 11_482 + 19);

    // The rest, exactly; then nothing is left.
    let left = 50_000 - 12_345 - 19;
    s.withdraw(id, left);
    assert_eq!(
        s.try_withdraw(id, 1, "More"),
        Err(Ok(Error::InsufficientFunds))
    );
    assert_eq!(s.try_withdraw(id, 0, "Zero"), Err(Ok(Error::InvalidAmount)));
    assert_eq!(s.owed(id), s.balance(&s.id));
}

#[test]
fn withdraw_needs_a_note_of_one_to_140_characters() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 50_000);
    let bad = |note: &str| {
        assert_eq!(s.try_withdraw(id, 100, note), Err(Ok(Error::InvalidNote)));
    };
    bad("");
    bad("   ");
    bad(&"a".repeat(141));
    bad(&"ệ".repeat(141));
    // Characters, not bytes: 140 three-byte Vietnamese characters pass.
    s.try_withdraw(id, 100, &"ệ".repeat(140)).unwrap().unwrap();
    s.try_withdraw(id, 100, &"a".repeat(140)).unwrap().unwrap();
    // Invalid UTF-8 is not a note.
    let raw = String::from_bytes(&s.env, &[0xff, 0xfe, 0x41]);
    assert_eq!(
        s.try_withdraw_raw(id, 100, &raw),
        Err(Ok(Error::InvalidNote))
    );
    assert_eq!(s.client().campaign(&id).withdrawal_count, 2);
}

#[test]
fn withdraw_needs_a_fresh_server_permission_for_this_cause_amount_and_note() {
    let s = Setup::new();
    let id = s.create();
    let other = s.create();
    s.donate(id, 0, 50_000);
    s.donate(other, 1, 50_000);
    let note = s.text("abc");
    let valid = s.withdraw_attestation(id, 1_000, &note);
    // The server hashes the note as plain SHA-256 of its UTF-8 bytes.
    let sha256_abc: [u8; 32] = [
        0xba, 0x78, 0x16, 0xbf, 0x8f, 0x01, 0xcf, 0xea, 0x41, 0x41, 0x40, 0xde, 0x5d, 0xae, 0x22,
        0x23, 0xb0, 0x03, 0x61, 0xa3, 0x96, 0x17, 0x7a, 0x9c, 0xb4, 0x10, 0xff, 0x61, 0xf2, 0x00,
        0x15, 0xad,
    ];
    assert_eq!(valid.note_hash.to_array(), sha256_abc);
    assert_eq!(
        s.client().withdraw_attestation_message(&valid),
        valid.clone().to_xdr(&s.env)
    );
    let signature = s.sign_withdraw(&valid);
    let attempt = |gross: i128, note: &String, a: &WithdrawAttestation, sig: &BytesN<64>| {
        s.client().try_withdraw(&id, &gross, note, a, sig)
    };
    let invalid = |a: WithdrawAttestation| {
        assert_eq!(
            attempt(1_000, &note, &a, &signature),
            Err(Ok(Error::InvalidAttestation))
        );
    };

    // Every bound field.
    let mut a = valid.clone();
    a.domain = s.text(CREATE_ATTESTATION_DOMAIN);
    invalid(a);
    let mut a = valid.clone();
    a.network_id = s.hash(9);
    invalid(a);
    let mut a = valid.clone();
    a.contract_id = Address::generate(&s.env);
    invalid(a);
    let mut a = valid.clone();
    a.campaign_id = other;
    invalid(a);
    let mut a = valid.clone();
    a.gross = 999;
    invalid(a);
    let mut a = valid.clone();
    a.note_hash = s.note_digest(&s.text("abd"));
    invalid(a);
    let mut a = valid.clone();
    a.nonce = s.hash(0);
    invalid(a);
    // The window: not issued in the future, no expiry more than 5 minutes ahead.
    let mut a = valid.clone();
    a.issued_at += 1;
    invalid(a);
    let mut a = valid.clone();
    a.expires_at = a.issued_at;
    invalid(a);
    let mut a = valid.clone();
    a.expires_at += 1;
    invalid(a);

    // A permit for one take-out never covers another amount, note or cause.
    assert_eq!(
        attempt(2_000, &note, &valid, &signature),
        Err(Ok(Error::InvalidAttestation))
    );
    assert_eq!(
        attempt(1_000, &s.text("abd"), &valid, &signature),
        Err(Ok(Error::InvalidAttestation))
    );
    assert_eq!(
        s.client()
            .try_withdraw(&other, &1_000, &note, &valid, &signature),
        Err(Ok(Error::InvalidAttestation))
    );

    // No signature, another key's signature, or a signature over other bytes.
    assert!(attempt(1_000, &note, &valid, &BytesN::from_array(&s.env, &[0; 64])).is_err());
    let stranger = SigningKey::from_bytes(&[7; 32]);
    let message = s.client().withdraw_attestation_message(&valid);
    let forged = BytesN::from_array(
        &s.env,
        &stranger
            .sign(message.to_buffer::<1024>().as_slice())
            .to_bytes(),
    );
    assert!(attempt(1_000, &note, &valid, &forged).is_err());
    let mut changed = valid.clone();
    changed.expires_at -= 1;
    assert!(attempt(1_000, &note, &changed, &signature).is_err());

    // Expired at the five-minute mark.
    s.time(valid.expires_at);
    invalid(valid.clone());
    s.time(START);
    assert_eq!(s.client().campaign(&id).withdrawn, 0);

    // A permit for another withdrawal index (the cause has had none yet).
    let mut a = valid.clone();
    a.withdrawal_index = 1;
    invalid(a);

    // The real permit works once; a replay is refused and moves nothing.
    assert_eq!(attempt(1_000, &note, &valid, &signature), Ok(Ok(())));
    assert_eq!(
        attempt(1_000, &note, &valid, &signature),
        Err(Ok(Error::InvalidAttestation))
    );
    // Even re-signed for the next index, the used nonce is refused.
    let mut reused = valid.clone();
    reused.withdrawal_index = 1;
    let resigned = s.sign_withdraw(&reused);
    assert_eq!(
        attempt(1_000, &note, &reused, &resigned),
        Err(Ok(Error::AttestationAlreadyUsed))
    );
    let c = s.client().campaign(&id);
    assert_eq!((c.withdrawn, c.withdrawal_count), (1_000, 1));
    assert_eq!(s.balance(&s.cfg.cause_wallet), 1_000 - 10 - 10 - 50);
    // The used nonce is temporary and outlives the 5-minute window.
    let nonce_key = DataKey::UsedNonce(valid.nonce.clone());
    s.env.as_contract(&s.id, || {
        assert!(!s.env.storage().persistent().has(&nonce_key));
        assert_eq!(s.env.storage().temporary().get_ttl(&nonce_key), NONCE_TTL);
    });
}

#[test]
fn parallel_permits_apply_in_order_so_a_server_limit_holds() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 50_000);
    // Two permits signed while the cause had no take-out yet.
    let note = s.text("Hospital deposit for the surgery");
    let (first, first_sig) = s.permit(id, 10_000, &note);
    let (second, second_sig) = s.permit(id, 10_000, &note);
    assert_eq!((first.withdrawal_index, second.withdrawal_index), (0, 0));
    s.client().withdraw(&id, &10_000, &note, &first, &first_sig);
    assert_eq!(
        s.client()
            .try_withdraw(&id, &10_000, &note, &second, &second_sig),
        Err(Ok(Error::InvalidAttestation))
    );
    // The server signs the next take-out for index 1.
    s.withdraw(id, 10_000);
    assert_eq!(s.client().campaign(&id).withdrawal_count, 2);
}

#[test]
fn only_the_creator_can_withdraw_prove_claim_or_manage() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 50_000);
    s.withdraw(id, 10_000);
    s.client().post_proof(&id, &s.hash(1));
    assert_eq!(s.env.auths()[0].0, s.cfg.creator);
    s.withdraw(id, 10_000);
    // Every call below would succeed with the creator's signature.
    let none = || s.client().mock_auths(&[]);
    let rent = s.text("Rent");
    let (permit, signature) = s.permit(id, 100, &rent);
    assert!(none()
        .try_withdraw(&id, &100, &rent, &permit, &signature)
        .is_err());
    assert!(none().try_post_proof(&id, &s.hash(2)).is_err());
    assert!(none().try_claim_income(&id).is_err());
    assert!(none().try_set_paused(&id, &true).is_err());
    assert!(none().try_set_unlisted(&id, &true).is_err());
    assert!(none().try_update_goal(&id, &5_000).is_err());
    assert!(none().try_end(&id).is_err());
    assert!(none().try_donate(&id, &s.donor(1), &100, &0).is_err());
    s.env.mock_all_auths();
    let c = s.client().campaign(&id);
    assert_eq!(
        (
            c.withdrawn,
            c.proof_count,
            c.income_held,
            c.income_claimable
        ),
        (20_000, 1, 500, 500)
    );
    assert_eq!(
        (c.paused, c.unlisted, c.config.goal, c.state),
        (false, false, 10_000, State::Open)
    );
}

#[test]
fn refund_and_rate_need_the_donors_own_signature() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 10_000);
    s.time(DEADLINE + REFUND_DELAY_SECONDS);
    let none = || s.client().mock_auths(&[]);
    assert!(none().try_rate(&id, &s.donor(0), &5, &None).is_err());
    assert!(none().try_refund(&id, &s.donor(0)).is_err());
    s.env.mock_all_auths();
    assert_eq!(s.client().rating(&id, &s.donor(0)), None);
    assert_eq!(s.client().donor(&id, &s.donor(0)).refunded, 0);
    s.client().rate(&id, &s.donor(0), &5, &None);
    assert_eq!(s.env.auths()[0].0, s.donor(0));
    s.client().refund(&id, &s.donor(0));
    assert_eq!(s.env.auths()[0].0, s.donor(0));
}

#[test]
fn income_waits_for_a_proof_and_is_claimed_once_by_the_creator() {
    let s = Setup::new();
    let id = s.create();
    s.client().donate(&id, &s.donor(0), &40_000, &1_000);
    assert_eq!(
        s.client().try_claim_income(&id),
        Err(Ok(Error::NothingToClaim))
    );
    // A proof needs a take-out first.
    assert_eq!(
        s.client().try_post_proof(&id, &s.hash(1)),
        Err(Ok(Error::NoWithdrawal))
    );
    s.withdraw(id, 20_000); // organizer fee 1_000
    assert_eq!(s.client().income(&id), (980 + 1_000, 0, 0));
    assert_eq!(
        s.client().try_claim_income(&id),
        Err(Ok(Error::NothingToClaim))
    );
    assert_eq!(
        s.client().try_post_proof(&id, &s.hash(0)),
        Err(Ok(Error::InvalidProof))
    );

    s.client().post_proof(&id, &s.hash(1));
    assert_eq!(s.client().income(&id), (0, 1_980, 0));
    let c = s.client().campaign(&id);
    assert_eq!((c.proof_count, c.last_proof_at), (1, Some(START)));
    let proofs = s.client().proofs(&id, &0, &20);
    assert_eq!(proofs.len(), 1);
    assert_eq!(proofs.get(0).unwrap().hash, s.hash(1));

    // Fees accrued after the proof wait for the next proof.
    s.withdraw(id, 10_000); // 500 more held
    assert_eq!(s.client().income(&id), (500, 1_980, 0));

    assert_eq!(s.client().claim_income(&id), 1_980);
    let auths = s.env.auths();
    assert_eq!(auths[0].0, s.cfg.creator);
    assert_eq!(s.balance(&s.cfg.creator), 1_000_000_000 + 1_980);
    assert_eq!(
        s.client().try_claim_income(&id),
        Err(Ok(Error::NothingToClaim))
    );
    assert_eq!(s.client().income(&id), (500, 0, 1_980));

    s.time(START + DAY);
    s.client().post_proof(&id, &s.hash(2));
    assert_eq!(s.client().claim_income(&id), 500);
    assert_eq!(s.client().income(&id), (0, 0, 2_480));
    assert_eq!(
        s.client().proofs(&id, &1, &20).get(0).unwrap().posted_at,
        START + DAY
    );
    assert_eq!(s.owed(id), s.balance(&s.id));
}

#[test]
fn rating_opens_after_a_proof_or_the_deadline_for_donors_only_once() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 10_000);
    s.donate(id, 1, 10_000);
    assert_eq!(
        s.client().try_rate(&id, &s.donor(0), &4, &None),
        Err(Ok(Error::RatingClosed))
    );
    s.withdraw(id, 5_000);
    s.client().post_proof(&id, &s.hash(1));
    assert_eq!(
        s.client().try_rate(&id, &s.donor(0), &0, &None),
        Err(Ok(Error::InvalidRating))
    );
    assert_eq!(
        s.client().try_rate(&id, &s.donor(0), &6, &None),
        Err(Ok(Error::InvalidRating))
    );
    assert_eq!(
        s.client().try_rate(&id, &s.donor(3), &5, &None),
        Err(Ok(Error::NotDonor))
    );
    s.client().rate(&id, &s.donor(0), &4, &Some(s.hash(9)));
    assert_eq!(
        s.client().try_rate(&id, &s.donor(0), &1, &None),
        Err(Ok(Error::AlreadyRated))
    );
    s.client().rate(&id, &s.donor(1), &2, &None);
    let c = s.client().campaign(&id);
    assert_eq!((c.ratings_count, c.ratings_sum), (2, 6));
    assert_eq!(
        s.client().rating(&id, &s.donor(0)),
        Some(Rating {
            stars: 4,
            comment_hash: Some(s.hash(9))
        })
    );

    // A cause with no proof opens rating at its deadline.
    let quiet = s.create();
    s.donate(quiet, 2, 10_000);
    assert_eq!(
        s.client().try_rate(&quiet, &s.donor(2), &3, &None),
        Err(Ok(Error::RatingClosed))
    );
    s.time(DEADLINE);
    s.client().rate(&quiet, &s.donor(2), &3, &None);
}

#[test]
fn refunds_open_at_day_60_pro_rata_with_a_two_percent_cut_and_stop_withdrawals() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 100_000);
    s.donate(id, 1, 200_000);
    s.client().donate(&id, &s.donor(2), &300_000, &50_000); // the tip is outside the base
    s.withdraw(id, 250_000);
    // Take-outs continue after the deadline, until refunds open.
    s.time(DEADLINE + DAY);
    s.withdraw(id, 50_000);
    let remainder = 600_000 - 300_000;

    let open = DEADLINE + REFUND_DELAY_SECONDS;
    s.time(open - 1);
    assert_eq!(
        s.client().try_refund(&id, &s.donor(0)),
        Err(Ok(Error::TooEarly))
    );
    s.time(open);
    assert_eq!(s.client().campaign(&id).state, State::Refunding);
    assert_eq!(
        s.try_withdraw(id, 1, "Late"),
        Err(Ok(Error::WithdrawalsClosed))
    );

    // Donor 0: 300_000 * 100_000 / 600_000 = 50_000; cut 500 + 500; 49_000 back.
    let before = s.balance(&s.donor(0));
    let vault = s.balance(&s.vault);
    let salapi = s.balance(&s.salapi);
    let quote = s.client().refund_quote(&id, &s.donor(0));
    assert_eq!(
        quote,
        RefundQuote {
            share: 50_000,
            vault_fee: 500,
            salapi_fee: 500,
            income: 0,
            payout: 49_000
        }
    );
    assert_eq!(s.client().refund(&id, &s.donor(0)), quote);
    assert_eq!(s.balance(&s.donor(0)) - before, 49_000);
    assert_eq!(s.balance(&s.vault) - vault, 500);
    assert_eq!(s.balance(&s.salapi) - salapi, 500);
    assert_eq!(s.client().donor(&id, &s.donor(0)).refunded, 50_000);
    assert_eq!(s.client().refund_quote(&id, &s.donor(0)).share, 0);
    assert_eq!(
        s.client().try_refund(&id, &s.donor(0)),
        Err(Ok(Error::AlreadyRefunded))
    );
    assert_eq!(
        s.client().try_refund(&id, &s.donor(4)),
        Err(Ok(Error::NothingToRefund))
    );

    // Donor 2: 300_000 * 300_000 / 600_000 = 150_000, the tip not counted.
    assert_eq!(s.client().refund(&id, &s.donor(2)).payout, 147_000);
    let c = s.client().campaign(&id);
    assert_eq!(c.refunded, 200_000);
    assert_eq!(remainder - c.refunded, 100_000);
    // A refunded donor still donated, so may rate (the deadline has passed).
    s.client().rate(&id, &s.donor(0), &3, &None);
    assert_eq!(s.owed(id), s.balance(&s.id));
}

#[test]
fn refund_shares_round_down_and_never_exceed_the_remainder() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 1);
    s.donate(id, 1, 1);
    s.donate(id, 2, 1);
    s.withdraw(id, 1);
    s.time(DEADLINE + REFUND_DELAY_SECONDS);
    // 2 stroops left is under DUST: the epoch ended, so nothing to refund and
    // the 2 stroops are swept later.
    assert_eq!(s.client().campaign(&id).forfeited, 2);
    assert_eq!(
        s.client().try_refund(&id, &s.donor(0)),
        Err(Ok(Error::NothingToRefund))
    );

    let other = s.create_with(
        &Config {
            deadline: DEADLINE + REFUND_DELAY_SECONDS + 2 * DAY,
            ..s.cfg.clone()
        },
        false,
    );
    s.donate(other, 0, 333);
    s.donate(other, 1, 333);
    s.donate(other, 2, 334);
    s.withdraw(other, 1);
    s.time(DEADLINE + 2 * REFUND_DELAY_SECONDS + 2 * DAY);
    let mut paid = std::vec::Vec::new();
    for donor in 0..3 {
        paid.push(s.client().refund(&other, &s.donor(donor)).share);
    }
    // 999 * 333 / 1000 = 332; then 667 * 333 / 667 = 333; the last takes the
    // rest, 334. Each rounds down and the pool is paid out exactly.
    assert_eq!(paid, std::vec![332, 333, 334]);
    assert_eq!(s.client().campaign(&other).shares, 0);
    assert_eq!(s.owed(id) + s.owed(other), s.balance(&s.id));
}

#[test]
fn a_later_donor_never_pays_for_an_earlier_donors_refund() {
    let s = Setup::new();
    let (sock, honest) = (s.donor(0), s.donor(1));
    // The review's probe: a sock gives 10_000, one permit takes it all out, an
    // honest donor gives 10_000, the server stops signing and the creator ends.
    let id = s.create();
    s.donate(id, 0, 10_000);
    s.withdraw(id, 10_000);
    let c = s.client().campaign(&id);
    assert_eq!((c.shares, c.share_epoch, c.forfeited), (0, 1, 0));
    s.donate(id, 1, 10_000);
    s.client().end(&id);

    // Partial: 9_000 of the sock's 10_000 out, then the honest 10_000.
    let partial = s.create();
    s.donate(partial, 0, 10_000);
    s.withdraw(partial, 9_000);
    s.donate(partial, 1, 10_000);
    // Shares at 0.1 stroop each: 10_000 for the sock, 100_000 for the honest gift.
    assert_eq!(s.client().donor(&partial, &honest).shares, 100_000);
    s.client().end(&partial);

    // Dust: a take-out that leaves 99 ends the epoch; the 99 is forfeited.
    let dusty = s.create();
    s.donate(dusty, 2, 10_000);
    s.withdraw(dusty, 9_901);
    let c = s.client().campaign(&dusty);
    assert_eq!((c.shares, c.share_epoch, c.forfeited), (0, 1, 99));
    assert_eq!(
        s.try_withdraw(dusty, 1, "Rent"),
        Err(Ok(Error::InsufficientFunds))
    );
    assert_eq!(s.client().refund_quote(&dusty, &s.donor(2)).share, 0);
    s.client().end(&dusty);

    s.time(START + REFUND_DELAY_SECONDS);
    // The honest donor gets their full 10_000 less 2%; the sock gets nothing.
    assert_eq!(
        s.client().try_refund(&id, &sock),
        Err(Ok(Error::NothingToRefund))
    );
    let before = s.balance(&honest);
    assert_eq!(
        s.client().refund(&id, &honest),
        RefundQuote {
            share: 10_000,
            vault_fee: 100,
            salapi_fee: 100,
            income: 0,
            payout: 9_800
        }
    );
    assert_eq!(s.balance(&honest) - before, 9_800);
    // Partial: the honest gift is whole, the sock gets the 1_000 left of theirs.
    assert_eq!(s.client().refund(&partial, &honest).share, 10_000);
    assert_eq!(s.client().refund(&partial, &sock).share, 1_000);
    assert_eq!(
        s.client().try_refund(&dusty, &s.donor(2)),
        Err(Ok(Error::NothingToRefund))
    );
    assert_eq!(s.client().donor(&id, &honest).total, 10_000);
    assert_eq!(
        s.owed(id) + s.owed(partial) + s.owed(dusty),
        s.balance(&s.id)
    );

    // The forfeited dust reaches the Vault at the sweep.
    s.time(START + REFUND_DELAY_SECONDS + REFUND_WINDOW_SECONDS);
    assert_eq!(s.client().sweep(&dusty), 99 + 495);
}

#[test]
fn shares_halve_in_bulk_so_a_long_run_of_take_outs_never_refuses_a_gift() {
    let s = Setup::new();
    let id = s.create();
    let pool = || {
        let c = s.client().campaign(&id);
        c.donated - c.withdrawn - c.refunded - c.forfeited
    };
    let gift = || {
        let donor = Address::generate(&s.env);
        s.mint(&donor, 1_000_000_000);
        s.client().donate(&id, &donor, &1_000_000_000, &0);
        // Every 100 USDC gift would come back whole, within two stroops.
        let share = s.client().refund_quote(&id, &donor).share;
        assert!((999_999_998..=1_000_000_000).contains(&share), "{share}");
        donor
    };
    let mut donors = std::vec![gift()];
    // The review's probe: 100 rounds of a 90% take-out, then a 100 USDC gift.
    // Without the bulk halving, gifts were refused from about round 30.
    for _ in 0..100 {
        s.withdraw(id, pool() * 9 / 10);
        donors.push(gift());
    }
    // A near-total drain, down to 100 stroops, then one more gift.
    s.withdraw(id, pool() - 100);
    donors.push(gift());
    let c = s.client().campaign(&id);
    assert_eq!(c.share_epoch, 0);
    assert!(c.share_shift >= 40);
    assert!(c.shares <= 2 * MAX_SHARES_PER_STROOP * pool());

    s.client().end(&id);
    s.time(START + REFUND_DELAY_SECONDS);
    let left = pool();
    let last = s.client().refund(&id, donors.last().unwrap()).share;
    assert!((999_999_998..=1_000_000_000).contains(&last));
    let mut paid = last;
    for donor in donors.iter().rev().skip(1) {
        match s.client().try_refund(&id, donor) {
            Ok(Ok(quote)) => paid += quote.share,
            Err(Ok(Error::NothingToRefund)) => {}
            other => panic!("{other:?}"),
        }
    }
    // Floor rounding never pays out more than the pool; the dust is swept.
    assert!(paid <= left && left - paid < 1_000, "{paid} of {left}");
    assert_eq!(s.owed(id), s.balance(&s.id));
}

#[test]
fn after_one_year_anyone_sweeps_unclaimed_refunds_and_unproven_income_to_the_vault() {
    let s = Setup::new();
    let id = s.create();
    s.client().donate(&id, &s.donor(0), &100_000, &10_000); // 9_800 tip held
    s.donate(id, 1, 100_000);
    s.withdraw(id, 40_000); // 2_000 organizer fee held
    s.client().post_proof(&id, &s.hash(1)); // unlocks 11_800
    s.withdraw(id, 20_000); // 1_000 held, never proven

    let open = DEADLINE + REFUND_DELAY_SECONDS;
    let close = open + REFUND_WINDOW_SECONDS;
    s.time(open);
    s.client().refund(&id, &s.donor(0)); // 140_000 / 2 = 70_000
    s.time(close - 1);
    assert_eq!(s.client().try_sweep(&id), Err(Ok(Error::TooEarly)));
    s.time(close);
    assert_eq!(s.client().campaign(&id).state, State::Closed);
    assert_eq!(
        s.client().try_refund(&id, &s.donor(1)),
        Err(Ok(Error::RefundUnavailable))
    );
    assert_eq!(s.client().refund_quote(&id, &s.donor(1)).share, 0);
    // A late proof cannot pull the held income out of the sweep.
    assert_eq!(
        s.client().try_post_proof(&id, &s.hash(2)),
        Err(Ok(Error::ProofsClosed))
    );
    assert_eq!(s.client().income(&id), (1_000, 11_800, 0));

    let vault = s.balance(&s.vault);
    // Permissionless: no auth at all.
    let swept = s.client().mock_auths(&[]).sweep(&id);
    s.env.mock_all_auths();
    assert_eq!(swept, 70_000 + 1_000);
    assert_eq!(s.balance(&s.vault) - vault, 71_000);
    let c = s.client().campaign(&id);
    assert_eq!(
        (c.swept, c.swept_at, c.income_held),
        (71_000, Some(close), 0)
    );
    assert_eq!(s.client().try_sweep(&id), Err(Ok(Error::AlreadySwept)));
    assert_eq!(
        s.client().try_post_proof(&id, &s.hash(3)),
        Err(Ok(Error::ProofsClosed))
    );
    // Proven income stays the creator's after the sweep.
    assert_eq!(s.client().claim_income(&id), 11_800);
    assert_eq!(s.balance(&s.id), 0);
}

#[test]
fn manage_actions_follow_the_deadline_and_end_moves_refund_timing() {
    let s = Setup::new();
    let id = s.create();
    s.client().edit_metadata(
        &id,
        &s.text("Hip surgery and rehab for Nek Ijah"),
        &s.text("Health"),
        &s.text("Nek Ijah in Garut needs hip surgery and two months of care."),
        &s.text("ipfs://bafy-cause-metadata-2"),
        &s.hash(8),
        &4,
    );
    s.client().update_goal(&id, &25_000);
    assert_eq!(
        s.client().try_update_goal(&id, &0),
        Err(Ok(Error::InvalidGoal))
    );
    s.client().set_unlisted(&id, &true);
    let c = s.client().campaign(&id);
    assert_eq!(
        (c.config.goal, c.photo_count, c.unlisted),
        (25_000, 4, true)
    );

    s.donate(id, 0, 1_000);
    s.time(START + 5 * DAY);
    s.client().end(&id);
    let c = s.client().campaign(&id);
    assert_eq!(
        (c.config.deadline, c.state),
        (START + 5 * DAY, State::Ended)
    );
    assert_eq!(s.client().try_end(&id), Err(Ok(Error::InvalidState)));
    assert_eq!(
        s.client().try_update_goal(&id, &5),
        Err(Ok(Error::InvalidState))
    );
    assert_eq!(
        s.client().try_set_paused(&id, &true),
        Err(Ok(Error::InvalidState))
    );
    s.time(START + 5 * DAY + REFUND_DELAY_SECONDS);
    assert_eq!(s.client().refund(&id, &s.donor(0)).share, 1_000);
}

#[test]
fn one_causes_refunds_and_sweep_never_touch_another_causes_money() {
    let s = Setup::new();
    let short = s.create();
    let long = s.create_with(
        &Config {
            deadline: START + 365 * DAY,
            ..s.cfg.clone()
        },
        false,
    );
    s.client().donate(&short, &s.donor(0), &10_000, &1_000);
    s.client().donate(&long, &s.donor(1), &20_000, &2_000);
    s.withdraw(long, 5_000);
    s.time(DEADLINE + REFUND_DELAY_SECONDS + REFUND_WINDOW_SECONDS);
    s.client().sweep(&short);
    assert_eq!(s.client().campaign(&short).swept, 10_000 + 980);
    assert_eq!(s.owed(long), s.balance(&s.id));
    s.client().post_proof(&long, &s.hash(1));
    assert_eq!(s.client().claim_income(&long), 1_960 + 250);
    assert_eq!(s.owed(long), s.balance(&s.id));
}

#[test]
fn data_entries_outlive_the_testnet_minimum_and_no_user_call_extends_the_instance() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 10_000);
    s.withdraw(id, 1_000);
    s.client().post_proof(&id, &s.hash(1));
    s.client().rate(&id, &s.donor(0), &5, &None);
    let keys = [
        DataKey::Campaign(id),
        DataKey::Donor(id, s.donor(0)),
        DataKey::Rating(id, s.donor(0)),
        DataKey::Proof(id, 0),
    ];
    let ttls = || {
        s.env.as_contract(&s.id, || {
            let storage = s.env.storage();
            let data: std::vec::Vec<u32> = keys
                .iter()
                .map(|key| storage.persistent().get_ttl(key))
                .collect();
            (storage.instance().get_ttl(), data)
        })
    };
    // Born under Testnet's 120,960-ledger minimum, every entry is extended at
    // once; the instance (and code) carry the constructor's extension, the
    // network maximum, so a missed keeper day cannot archive them.
    let max = s.env.as_contract(&s.id, || s.env.storage().max_ttl());
    assert_eq!(max, 3_110_400 - 1);
    assert_eq!(ttls(), (max, std::vec![TTL_EXTEND; 4]));
    // Age everything below the threshold, in steps so the token's own
    // entries stay alive (each mint extends them).
    let step = (TTL_EXTEND - TTL_THRESHOLD) / 4 + 1;
    for _ in 0..4 {
        s.env
            .ledger()
            .with_mut(|ledger| ledger.sequence_number += step);
        s.mint(&s.donor(0), 1);
    }
    let aged = TTL_EXTEND - 4 * step;
    assert!(aged < TTL_THRESHOLD);
    let instance = max - 4 * step;
    assert_eq!(ttls(), (instance, std::vec![aged; 4]));
    // User writes and reads extend the data entries again...
    s.donate(id, 0, 1_000);
    s.withdraw(id, 500);
    s.client().rating(&id, &s.donor(0));
    s.client().proofs(&id, &0, &1);
    // ...but never the instance and code, whose rent the keeper pays: no user
    // transaction can be charged tens of XLM for it.
    assert_eq!(ttls(), (instance, std::vec![TTL_EXTEND; 4]));
}

/// A fixed-seed generator, so a failing run replays exactly.
struct Lcg(u64);
impl Lcg {
    fn below(&mut self, n: u64) -> u64 {
        self.0 = self
            .0
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (self.0 >> 11) % n
    }
}

/// Donors' shares, brought up to date, never sum past the cause's. Before
/// refunds, shares exist exactly when the pool is non-empty, at 1 or more per
/// stroop, and stay far from overflow.
fn check_shares(s: &Setup, id: u64, donors: &[Address], before_refunds: bool) {
    let c = s.client().campaign(&id);
    let mut sum = 0i128;
    for donor in donors {
        let mut record = s.client().donor(&id, donor);
        sync(&c, &mut record);
        sum += record.shares;
    }
    assert!(sum <= c.shares, "donor shares {sum} > total {}", c.shares);
    let pool = s.pool(id);
    assert!(pool >= 0);
    if !before_refunds {
        return;
    }
    if c.shares > 0 {
        assert!(
            c.shares >= pool && pool > 0,
            "shares {} pool {pool}",
            c.shares
        );
    } else {
        assert_eq!(pool, 0, "no shares but pool {pool}");
    }
    assert!(c.shares < 1 << 110, "shares {}", c.shares);
}

/// The review's randomized run: gifts from 1 stroop to 9 * 10^11 stroops,
/// re-donations and take-outs of every size (epoch-ending ones included), then
/// refunds in a random order. Each refund stays within a few stroops of the
/// donor's fair value, tracked in floating point.
#[test]
fn randomized_gifts_and_take_outs_keep_refunds_at_fair_value() {
    let mut worst_over = 0f64;
    let mut worst_under = 0f64;
    let mut worst_income = 0f64;
    for seed in 1..=16u64 {
        let s = Setup::new();
        let id = s.create();
        let mut rng = Lcg(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15));
        let donors: std::vec::Vec<Address> = (0..6).map(|_| s.rich()).collect();
        let mut value = std::vec![0f64; donors.len()];
        // Each organizer fee, split by pool share when it was charged.
        let mut fair_income = std::vec![0f64; donors.len()];
        let mut takes = 0f64;
        for _ in 0..260 {
            let pool = s.pool(id);
            if rng.below(10) < 5 || pool == 0 {
                let i = rng.below(donors.len() as u64) as usize;
                let amount = (1 + rng.below(9)) as i128 * 10i128.pow(rng.below(12) as u32);
                s.client().donate(&id, &donors[i], &amount, &0);
                value[i] += amount as f64;
            } else {
                let gross = match rng.below(10) {
                    0 => pool / 10,
                    1 => pool / 2,
                    2 => pool * 9 / 10,
                    3 => pool * 99 / 100,
                    4 => pool - pool / 10_000,
                    5 => pool - DUST,
                    6 => pool - (DUST - 1),
                    7 => 1,
                    8 => pool - pool / 1_000_000_000,
                    _ => pool,
                };
                if gross <= 0 || gross > pool {
                    continue;
                }
                let held = s.client().income(&id).0;
                s.withdraw(id, gross);
                let charged = (s.client().income(&id).0 - held) as f64;
                for (fair, v) in fair_income.iter_mut().zip(&value) {
                    *fair += charged * v / pool as f64;
                }
                takes += 1.0;
                let left = pool - gross;
                let kept = if left < DUST {
                    0.0
                } else {
                    left as f64 / pool as f64
                };
                value.iter_mut().for_each(|v| *v *= kept);
            }
            check_shares(&s, id, &donors, true);
        }
        // Every gift is counted once in the donors' totals.
        let totals: std::vec::Vec<i128> = donors
            .iter()
            .map(|d| s.client().donor(&id, d).total)
            .collect();
        assert_eq!(
            totals.iter().sum::<i128>(),
            s.client().campaign(&id).donated
        );
        // Even seeds end with a freeze: the pool and its shares stay as they
        // are (no cut), and each held organizer fee goes to the donors its
        // take-out took from. A large gift just before the freeze gets its
        // pool part back and none of the income.
        let frozen = seed % 2 == 0;
        let jit = s.rich();
        let jit_gift = (1 + rng.below(9)) as i128 * 10i128.pow(rng.below(13) as u32);
        if frozen {
            s.client().donate(&id, &jit, &jit_gift, &0);
        }
        let before = s.pool(id);
        if frozen {
            s.client().freeze(&id);
            let quote = s.client().refund(&id, &jit);
            assert_eq!(quote.income, 0, "seed {seed}: JIT income");
            assert!(
                quote.share <= jit_gift && jit_gift - quote.share <= 2,
                "seed {seed}: JIT got {} of {jit_gift}",
                quote.share
            );
        } else {
            s.client().end(&id);
            s.time(START + REFUND_DELAY_SECONDS);
        }
        let pool = s.pool(id);
        let c = s.client().campaign(&id);
        let jit_share = before - pool;
        assert!(jit_share == 0 || frozen);
        let mut order: std::vec::Vec<usize> = (0..donors.len()).collect();
        for k in (1..order.len()).rev() {
            order.swap(k, rng.below(k as u64 + 1) as usize);
        }
        // Every possible income claim, before any is paid, fits in what was
        // held, and each is its fair part to within a stroop per take-out
        // (each fee was rounded down by under a stroop, and the parts share
        // that rounding by the money taken).
        let incomes: std::vec::Vec<i128> = donors
            .iter()
            .map(|d| s.client().refund_quote(&id, d).income)
            .collect();
        let possible: i128 = incomes.iter().sum();
        assert!(
            possible <= c.frozen_income && c.frozen_income - possible < donors.len() as i128,
            "seed {seed}: claims {possible} of {}",
            c.frozen_income
        );
        for (income, fair) in incomes.iter().zip(&fair_income) {
            let fair = if frozen { *fair } else { 0.0 };
            assert!(
                (*income as f64 - fair).abs() <= 1.0 + takes + fair * 1e-9,
                "seed {seed}: income {income} vs fair {fair}"
            );
            worst_income = worst_income.max((*income as f64 - fair).abs());
        }
        let (mut paid, mut paid_income) = (jit_share, 0i128);
        for &i in &order {
            let quoted = s.client().refund_quote(&id, &donors[i]);
            let income = incomes[i];
            assert_eq!(quoted.income, income);
            assert!(!frozen || quoted.payout == quoted.share + income);
            let share = match s.client().try_refund(&id, &donors[i]) {
                Ok(Ok(quote)) => {
                    assert_eq!(quote, quoted);
                    quote.share
                }
                Err(Ok(Error::NothingToRefund)) => 0,
                other => panic!("seed {seed}: refund {other:?}"),
            };
            assert_eq!(quoted.share, share);
            let diff = share as f64 - value[i];
            let tolerance = value[i] * 1e-9;
            worst_over = worst_over.max(diff - tolerance);
            worst_under = worst_under.max(-diff - tolerance);
            paid += share;
            paid_income += income;
            check_shares(&s, id, &donors, false);
        }
        assert!(paid <= before, "seed {seed}: paid {paid} > pool {before}");
        assert_eq!(paid_income, possible);
        // The sweep takes everything left: pool dust, untaken income, and
        // (unfrozen) the held income. No proof was posted, so nothing stays.
        s.time(START + REFUND_DELAY_SECONDS + REFUND_WINDOW_SECONDS);
        s.client().sweep(&id);
        assert_eq!(s.balance(&s.id), 0, "seed {seed}");
    }
    assert!(
        worst_over <= 6.0,
        "a donor got {worst_over} stroops above fair"
    );
    assert!(worst_under <= 1_000.0, "a donor lost {worst_under} stroops");
    std::println!("fair-value run: worst income gap {worst_income} stroops");
}

#[test]
fn extreme_magnitudes_never_lock_donations() {
    let s = Setup::new();
    let id = s.create();
    let (a, b) = (s.rich(), s.rich());
    // Exactly 2^40 shares per stroop at 100 left: no halving (strict >), then
    // a gift of 2^62 stroops.
    let x = 100i128 << 40;
    s.client().donate(&id, &a, &x, &0);
    s.withdraw(id, x - 100);
    let c = s.client().campaign(&id);
    assert_eq!((c.share_shift, c.shares), (0, x));
    s.client().donate(&id, &b, &(1i128 << 62), &0);
    check_shares(&s, id, &[a.clone(), b.clone()], true);
    for _ in 0..60 {
        s.withdraw(id, s.pool(id) - 100);
        s.client().donate(&id, &a, &1, &0);
        s.client().donate(&id, &b, &12_345_678_901, &0);
        check_shares(&s, id, &[a.clone(), b.clone()], true);
    }
    s.client().end(&id);
    s.time(START + REFUND_DELAY_SECONDS);
    let pool = s.pool(id);
    let refunded = s.client().refund(&id, &b).share + s.client().refund(&id, &a).share;
    assert!(refunded <= pool);
}

#[test]
fn a_redonation_across_two_halvings_is_refunded_fairly() {
    let s = Setup::new();
    let id = s.create();
    let (a, b) = (s.rich(), s.rich());
    s.client().donate(&id, &a, &1_000_000_000_000_000, &0);
    s.client().donate(&id, &b, &3_000_000_000_000_000, &0);
    // 1e13 shares per stroop > 2^40: the first halving.
    s.withdraw(id, 4_000_000_000_000_000 - 400);
    let first = s.client().campaign(&id).share_shift;
    // a gives again between the halvings; b's record is never touched.
    s.client().donate(&id, &a, &10_000_000_000_000_000, &0);
    s.withdraw(id, s.pool(id) - 1_000);
    let second = s.client().campaign(&id).share_shift;
    assert!(second > first && first > 0);
    s.client().donate(&id, &a, &500, &0);
    s.client().donate(&id, &b, &500, &0);
    s.client().end(&id);
    s.time(START + REFUND_DELAY_SECONDS);
    let fair_a = (100f64 + 1e16) / (1e16 + 400.0) * 1000.0 + 500.0;
    let fair_b = 300f64 / (1e16 + 400.0) * 1000.0 + 500.0;
    let quote_a = s.client().refund_quote(&id, &a).share as f64;
    let quote_b = s.client().refund_quote(&id, &b).share as f64;
    assert!(
        quote_a <= fair_a + 1.0 && quote_a >= fair_a - 3.0,
        "{quote_a} vs {fair_a}"
    );
    assert!(
        quote_b <= fair_b + 1.0 && quote_b >= fair_b - 3.0,
        "{quote_b} vs {fair_b}"
    );
}

#[test]
fn only_the_admin_can_freeze_and_only_once() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 10_000);
    let invoke = MockAuthInvoke {
        contract: &s.id,
        fn_name: "freeze",
        args: (id,).into_val(&s.env),
        sub_invokes: &[],
    };
    let creator = [MockAuth {
        address: &s.cfg.creator,
        invoke: &invoke,
    }];
    assert!(s.client().mock_auths(&creator).try_freeze(&id).is_err());
    assert!(s.client().mock_auths(&[]).try_freeze(&id).is_err());
    s.env.mock_all_auths();
    assert_eq!(s.client().campaign(&id).state, State::Open);

    s.time(START + DAY);
    s.client().freeze(&id);
    let auths = s.env.auths();
    assert_eq!((auths.len(), auths[0].0.clone()), (1, s.admin.clone()));
    let c = s.client().campaign(&id);
    assert_eq!(
        (c.state, c.frozen_at, c.frozen_ledger),
        (State::Frozen, Some(START + DAY), Some(100))
    );
    // One way: no unfreeze, and a second freeze is an error.
    assert_eq!(s.client().try_freeze(&id), Err(Ok(Error::AlreadyFrozen)));
    assert_eq!(s.client().try_freeze(&99), Err(Ok(Error::Missing)));
}

#[test]
fn a_freeze_gives_held_income_to_the_gifts_it_accrued_to_with_no_cut_and_moves_no_money() {
    let s = Setup::new();
    let id = s.create();
    let other = s.create();
    s.client().donate(&id, &s.donor(0), &100_000, &20_000); // 19_600 held
    s.donate(id, 1, 300_000);
    s.withdraw(id, 100_000); // 5_000 held
    s.client().post_proof(&id, &s.hash(1)); // 24_600 claimable
    s.withdraw(id, 100_000); // 5_000 held
                             // Pool 200_000 on 400_000 shares: 200_000 buys 400_000 more.
    s.client().donate(&id, &s.donor(2), &200_000, &10_000); // 9_800 held
    s.donate(other, 3, 10_000);
    assert_eq!(s.client().income(&id), (14_800, 24_600, 0));
    assert_eq!(s.client().refund_quote(&id, &s.donor(0)).share, 50_000);

    let everyone = [
        s.id.clone(),
        s.admin.clone(),
        s.vault.clone(),
        s.salapi.clone(),
        s.cfg.creator.clone(),
        s.cfg.cause_wallet.clone(),
        s.donor(0),
        s.donor(1),
        s.donor(2),
    ];
    let balances = || {
        everyone
            .iter()
            .map(|a| s.balance(a))
            .collect::<std::vec::Vec<_>>()
    };
    let before = balances();
    s.client().freeze(&id);
    let moved: i128 = TryFromVal::try_from_val(&s.env, &s.event_data("frozen")).unwrap();
    assert_eq!(moved, 14_800);
    // The freeze itself moves no token at all.
    assert_eq!(balances(), before);
    let c = s.client().campaign(&id);
    assert_eq!(
        (c.frozen_income, c.income_held, c.income_claimable),
        (14_800, 0, 24_600)
    );
    // The pool and its shares are untouched.
    assert_eq!(s.pool(id), 400_000);

    // The admin's signature alone moves nothing: every payout needs its owner.
    let claim = MockAuthInvoke {
        contract: &s.id,
        fn_name: "claim_income",
        args: (id,).into_val(&s.env),
        sub_invokes: &[],
    };
    let refund = MockAuthInvoke {
        contract: &s.id,
        fn_name: "refund",
        args: (id, s.donor(0)).into_val(&s.env),
        sub_invokes: &[],
    };
    let as_admin = |invoke| {
        [MockAuth {
            address: &s.admin,
            invoke,
        }]
    };
    assert!(s
        .client()
        .mock_auths(&as_admin(&claim))
        .try_claim_income(&id)
        .is_err());
    assert!(s
        .client()
        .mock_auths(&as_admin(&refund))
        .try_refund(&id, &s.donor(0))
        .is_err());
    s.env.mock_all_auths();

    // The pool, 400_000 on shares 1 : 3 : 4, is paid whole. Of the 14_800
    // held, the 5_000 fee goes to the gifts in when it was charged, 100_000 :
    // 300_000 (1_250, 3_750), and the 9_800 tip back to donor 2, who gave it
    // (Ariq, 21 Dec 2026). Donor 0's 19_600 tip became claimable at the proof.
    let (vault, salapi) = (s.balance(&s.vault), s.balance(&s.salapi));
    for (donor, share, income) in [(0, 50_000, 1_250), (1, 150_000, 3_750), (2, 200_000, 9_800)] {
        let quote = RefundQuote {
            share,
            vault_fee: 0,
            salapi_fee: 0,
            income,
            payout: share + income,
        };
        assert_eq!(s.client().refund_quote(&id, &s.donor(donor)), quote);
        let balance = s.balance(&s.donor(donor));
        assert_eq!(s.client().refund(&id, &s.donor(donor)), quote);
        // Events first: any later call replaces them.
        let topics = s.event("refunded").0;
        assert_eq!(topics.len(), 3);
        let data: (i128, i128, i128, i128, i128) =
            TryFromVal::try_from_val(&s.env, &s.event_data("refunded")).unwrap();
        assert_eq!(data, (share, 0, 0, income, share + income));
        assert_eq!(s.balance(&s.donor(donor)) - balance, share + income);
        let record = s.client().donor(&id, &s.donor(donor));
        assert_eq!((record.refunded, record.income_refunded), (share, income));
    }
    assert_eq!((s.balance(&s.vault), s.balance(&s.salapi)), (vault, salapi));
    assert_eq!(s.client().campaign(&id).frozen_income_refunded, 14_800);
    // Income claimable (proven) before the freeze stays the creator's (Ariq,
    // 21 Dec 2026).
    assert_eq!(s.client().claim_income(&id), 24_600);

    // Another cause in the same contract keeps the normal 1% + 1% cut.
    s.client().end(&other);
    s.time(START + REFUND_DELAY_SECONDS);
    assert_eq!(
        s.client().refund(&other, &s.donor(3)),
        RefundQuote {
            share: 10_000,
            vault_fee: 100,
            salapi_fee: 100,
            income: 0,
            payout: 9_800
        }
    );
    assert_eq!(s.balance(&s.id), 0);
    assert_eq!(s.balance(&s.admin), 0);
}

#[test]
fn a_frozen_cause_takes_no_gifts_take_outs_proofs_or_edits_but_opens_rating() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 10_000);
    s.withdraw(id, 1_000); // 50 held
    s.client().freeze(&id);
    assert_eq!(
        s.client().try_donate(&id, &s.donor(1), &100, &0),
        Err(Ok(Error::FundingClosed))
    );
    assert_eq!(
        s.try_withdraw(id, 100, "Rent"),
        Err(Ok(Error::WithdrawalsClosed))
    );
    assert_eq!(
        s.client().try_post_proof(&id, &s.hash(1)),
        Err(Ok(Error::ProofsClosed))
    );
    assert_eq!(
        s.client().try_update_goal(&id, &5_000),
        Err(Ok(Error::InvalidState))
    );
    assert_eq!(
        s.client().try_set_paused(&id, &true),
        Err(Ok(Error::InvalidState))
    );
    assert_eq!(s.client().try_end(&id), Err(Ok(Error::InvalidState)));
    // Before the deadline and with no proof, the freeze opens rating.
    s.client().rate(&id, &s.donor(0), &1, &None);
    // Refunds open at once: the 9_000 left plus the 50 held, whole.
    assert_eq!(s.client().refund(&id, &s.donor(0)).payout, 9_050);
}

#[test]
fn a_frozen_cause_is_swept_one_year_after_the_freeze() {
    let s = Setup::new();
    let id = s.create();
    let other = s.create();
    s.client().donate(&id, &s.donor(0), &10_000, &1_000); // 980 held
    s.donate(id, 1, 10_000);
    s.withdraw(id, 2_000); // 100 held
    s.donate(other, 2, 10_000);
    let frozen_at = START + 10 * DAY;
    s.time(frozen_at);
    s.client().freeze(&id);
    // Half the 18_000 pool, the 980 tip donor 0's gift alone was in for, and
    // half the 100 fee.
    assert_eq!(s.client().refund(&id, &s.donor(0)).payout, 10_030);

    let close = frozen_at + REFUND_WINDOW_SECONDS;
    s.time(close - 1);
    assert_eq!(s.client().try_sweep(&id), Err(Ok(Error::TooEarly)));
    assert_eq!(s.client().campaign(&id).state, State::Frozen);
    s.time(close);
    assert_eq!(
        s.client().try_refund(&id, &s.donor(1)),
        Err(Ok(Error::RefundUnavailable))
    );
    assert_eq!(s.client().campaign(&id).state, State::Closed);
    let vault = s.balance(&s.vault);
    // Donor 1's 9_000 and 50 never claimed.
    assert_eq!(s.client().sweep(&id), 9_050);
    assert_eq!(s.balance(&s.vault) - vault, 9_050);
    assert_eq!(s.owed(id), 0);
    assert_eq!(s.client().try_freeze(&id), Err(Ok(Error::AlreadySwept)));

    // An unfrozen cause sweeps on its own clock, and a swept cause cannot be
    // frozen.
    s.time(DEADLINE + REFUND_DELAY_SECONDS + REFUND_WINDOW_SECONDS);
    assert_eq!(s.client().sweep(&other), 10_000);
    assert_eq!(s.client().try_freeze(&other), Err(Ok(Error::AlreadySwept)));
    assert_eq!(s.balance(&s.id), 0);
}

#[test]
fn a_freeze_inside_an_open_refund_window_restarts_it_and_pays_early_refunders_their_income_part() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 100_000);
    s.donate(id, 1, 100_000);
    s.withdraw(id, 100_000); // 5_000 held
    let open = DEADLINE + REFUND_DELAY_SECONDS;
    s.time(open);
    let before = s.balance(&s.donor(0));
    assert_eq!(s.client().refund(&id, &s.donor(0)).payout, 49_000);

    let frozen_at = open + 30 * DAY;
    s.time(frozen_at);
    s.client().freeze(&id);
    // The donor still in the pool gets the rest of it, whole, plus half the
    // held income: the gifts were equal.
    let quote = s.client().refund(&id, &s.donor(1));
    assert_eq!(
        (quote.share, quote.vault_fee, quote.income, quote.payout),
        (50_000, 0, 2_500, 52_500)
    );
    // The donor who refunded before the freeze keeps that refund, cut
    // included, and may come back once for the income part alone, uncut.
    let vault = s.balance(&s.vault);
    assert_eq!(
        s.client().refund_quote(&id, &s.donor(0)),
        RefundQuote {
            share: 0,
            vault_fee: 0,
            salapi_fee: 0,
            income: 2_500,
            payout: 2_500
        }
    );
    assert_eq!(s.client().refund(&id, &s.donor(0)).payout, 2_500);
    assert_eq!(s.balance(&s.vault), vault);
    assert_eq!(s.balance(&s.donor(0)) - before, 51_500);
    // Each part is paid once.
    for donor in [0, 1] {
        assert_eq!(s.client().refund_quote(&id, &s.donor(donor)).payout, 0);
        assert_eq!(
            s.client().try_refund(&id, &s.donor(donor)),
            Err(Ok(Error::AlreadyRefunded))
        );
    }
    // The refund year now runs from the freeze.
    s.time(open + REFUND_WINDOW_SECONDS);
    assert_eq!(s.client().try_sweep(&id), Err(Ok(Error::TooEarly)));
    s.time(frozen_at + REFUND_WINDOW_SECONDS);
    assert_eq!(s.client().sweep(&id), 0);
    assert_eq!(s.balance(&s.id), 0);
}

#[test]
fn a_freeze_after_two_halvings_gives_the_tipper_its_held_tip_back() {
    let s = Setup::new();
    let id = s.create_with(
        &Config {
            organizer_fee_bps: 0,
            ..s.cfg.clone()
        },
        false,
    );
    let (a, b, c) = (s.rich(), s.rich(), s.rich());
    s.client().donate(&id, &a, &1_000_000_000_000_000, &0);
    s.client().donate(&id, &b, &3_000_000_000_000_000, &0);
    s.withdraw(id, 4_000_000_000_000_000 - 400); // halving 1
    s.client().donate(&id, &a, &10_000_000_000_000_000, &0);
    s.withdraw(id, s.pool(id) - 1_000); // halving 2; b is synced lazily
    s.client()
        .donate(&id, &c, &1_000_000_000_000, &100_000_000_000);
    assert!(s.client().campaign(&id).share_shift > 0);
    let donors = [a, b, c];
    let quotes: std::vec::Vec<i128> = donors
        .iter()
        .map(|d| s.client().refund_quote(&id, d).share)
        .collect();
    let before = s.pool(id);
    s.client().freeze(&id);
    assert_eq!(s.pool(id), before);
    check_shares(&s, id, &donors, false);
    let campaign = s.client().campaign(&id);
    assert_eq!(campaign.frozen_income, 98_000_000_000);
    let mut paid = 0i128;
    // The only income is c's tip, held whole for c. b's 3e15 was almost all
    // taken out, so its pool part rounds to nothing and it has nothing to
    // claim. An earlier refund's rounding can lift a later pool part by 1.
    for ((donor, quote), income) in donors.iter().zip(quotes).zip([0, 0, 98_000_000_000]) {
        let refund = match s.client().try_refund(&id, donor) {
            Ok(Ok(refund)) => refund,
            Err(Ok(Error::NothingToRefund)) => s.client().refund_quote(&id, donor),
            other => panic!("{other:?}"),
        };
        assert!(refund.share >= quote && refund.share - quote <= 1);
        assert_eq!(refund.income, income);
        assert_eq!(refund.payout, refund.share + refund.income);
        paid += refund.share;
    }
    assert_eq!(
        s.client().donor(&id, &donors[2]).income_refunded,
        98_000_000_000
    );
    assert!(paid <= before && before - paid <= 16, "{paid} of {before}");
}

#[test]
fn an_emptied_cause_frozen_later_pays_its_held_income_by_donation_amount() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 100_000);
    s.donate(id, 1, 300_000);
    // The organizer takes out everything: the epoch ends and every share is
    // worth 0, but 20_000 of organizer fees are still held.
    s.withdraw(id, 400_000);
    assert_eq!(s.client().campaign(&id).share_epoch, 1);
    s.client().freeze(&id);
    for (donor, income) in [(0, 5_000), (1, 15_000)] {
        assert_eq!(
            s.client().refund(&id, &s.donor(donor)),
            RefundQuote {
                share: 0,
                vault_fee: 0,
                salapi_fee: 0,
                income,
                payout: income
            }
        );
        assert_eq!(
            s.client().try_refund(&id, &s.donor(donor)),
            Err(Ok(Error::AlreadyRefunded))
        );
    }
    // A stranger who never gave has nothing to claim.
    assert_eq!(
        s.client().try_refund(&id, &s.donor(2)),
        Err(Ok(Error::NothingToRefund))
    );
    assert_eq!(s.balance(&s.id), 0);
}

#[test]
fn a_freeze_after_several_epochs_pays_each_fee_to_the_money_it_took() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 100_000);
    s.donate(id, 1, 300_000);
    s.withdraw(id, 400_000); // epoch 1 ends, 20_000 held
    s.donate(id, 2, 200_000);
    s.withdraw(id, 200_000); // epoch 2 ends, 10_000 held
    s.donate(id, 0, 50_000); // epoch 3: donor 0 holds every share
    let c = s.client().campaign(&id);
    assert_eq!(
        (c.share_epoch, c.income_held, c.donated),
        (2, 30_000, 650_000)
    );
    let total: i128 = (0..3)
        .map(|i| s.client().donor(&id, &s.donor(i)).total)
        .sum();
    assert_eq!(total, c.donated);
    s.client().freeze(&id);
    // The 20_000 fee took 100_000 : 300_000 (5_000, 15_000), the 10_000 fee
    // took donor 2's money alone; donor 0's last 50_000 came after both and
    // gets none of them.
    for (donor, share, income) in [(0, 50_000, 5_000), (1, 0, 15_000), (2, 0, 10_000)] {
        let quote = s.client().refund(&id, &s.donor(donor));
        assert_eq!(
            (quote.share, quote.income, quote.payout),
            (share, income, share + income)
        );
    }
    assert_eq!(s.balance(&s.id), 0);
}

/// The review of 21 Dec 2026: anyone (the admin's own address or a fresh
/// one) could give a large gift just before a freeze and take nearly all the
/// held income at no cost. Income now belongs to the gifts that were in when
/// it accrued, so such a gift gets exactly itself back.
#[test]
fn a_gift_just_before_a_freeze_gets_itself_back_and_none_of_the_held_income() {
    let s = Setup::new();
    let id = s.create();
    s.client().donate(&id, &s.donor(0), &100_000, &10_000); // 9_800 held
    s.donate(id, 1, 100_000);
    s.withdraw(id, 150_000); // 7_500 held
    assert_eq!(s.client().income(&id).0, 17_300);
    let sybil = s.rich();
    let late = [s.admin.clone(), sybil];
    s.mint(&s.admin, 100_000_000);
    for (gift, who) in [100_000_000, 1_000_000_000].iter().zip(&late) {
        s.client().donate(&id, who, gift, &0);
    }
    s.client().freeze(&id);
    for (gift, who) in [100_000_000i128, 1_000_000_000].iter().zip(&late) {
        let before = s.balance(who);
        let quote = s.client().refund(&id, who);
        assert_eq!((quote.share, quote.income), (*gift, 0));
        assert_eq!(s.balance(who) - before, *gift);
    }
    // The 9_800 tip accrued to donor 0's gift alone, the 7_500 fee to both.
    assert_eq!(s.client().refund_quote(&id, &s.donor(0)).income, 13_550);
    assert_eq!(s.client().refund_quote(&id, &s.donor(1)).income, 3_750);
}

/// Ariq lets the creator give to their own cause, but rule (2) of 20 Dec
/// gives the organizer none of the held income: the creator's part of each
/// fee (the creator's own money it took) goes to the Vault at the sweep.
#[test]
fn the_creators_own_gifts_earn_no_part_of_the_held_income() {
    let s = Setup::new();
    let id = s.create();
    s.client().donate(&id, &s.cfg.creator, &100_000, &0);
    s.donate(id, 0, 100_000);
    s.withdraw(id, 200_000); // 10_000 held, half on each gift; the epoch ends
    s.client().freeze(&id);
    // The emptied pool left the creator's shares worth 0, and no income part.
    assert_eq!(s.client().refund_quote(&id, &s.cfg.creator).payout, 0);
    assert_eq!(
        s.client().try_refund(&id, &s.cfg.creator),
        Err(Ok(Error::NothingToRefund))
    );
    assert_eq!(s.client().refund(&id, &s.donor(0)).income, 5_000);
    let frozen_at = s.client().campaign(&id).frozen_at.unwrap();
    s.time(frozen_at + REFUND_WINDOW_SECONDS);
    assert_eq!(s.client().sweep(&id), 5_000);
    assert_eq!(s.balance(&s.id), 0);
}

/// The creator's own held tip never comes back to the creator, and the fee on
/// the creator's own taken money is nobody's: on a freeze no claim includes
/// them and the sweep sends them to the Vault.
#[test]
fn the_creators_own_tips_and_fees_nobody_was_owed_go_to_the_vault() {
    let s = Setup::new();
    let id = s.create();
    s.client().donate(&id, &s.cfg.creator, &100_000, &10_000); // 9_800, the creator's tip
    s.withdraw(id, 50_000); // 2_500, nobody's
    s.donate(id, 0, 100_000); // buys 200_000 shares at 0.5
    s.withdraw(id, 100_000); // 5_000: two thirds took donor 0's money
    s.client().freeze(&id);
    let c = s.client().campaign(&id);
    assert_eq!(c.frozen_income, 17_300);
    // 50_000 left on 300_000 shares.
    assert_eq!(
        s.client().refund(&id, &s.cfg.creator),
        RefundQuote {
            share: 16_666,
            vault_fee: 0,
            salapi_fee: 0,
            income: 0,
            payout: 16_666
        }
    );
    let quote = s.client().refund(&id, &s.donor(0));
    // 66_667 of the 150_000 taken: 3_333 of the 7_500 held fees.
    assert_eq!((quote.share, quote.income), (33_334, 3_333));
    s.time(c.frozen_at.unwrap() + REFUND_WINDOW_SECONDS);
    let vault = s.balance(&s.vault);
    assert_eq!(s.client().sweep(&id), 17_300 - 3_333);
    assert_eq!(s.balance(&s.vault) - vault, 17_300 - 3_333);
    assert_eq!(s.balance(&s.id), 0);
}

/// The review's case: a freeze after the normal refund window closed (before
/// any sweep) reopens refunds for a year, uncut; the cause cannot be unlisted
/// any more; proven income stays the creator's (Ariq, 21 Dec 2026).
#[test]
fn a_freeze_after_the_refund_window_closed_reopens_refunds_and_keeps_proven_income_the_creators() {
    let s = Setup::new();
    let id = s.create();
    s.client().donate(&id, &s.donor(0), &100_000, &10_000); // 9_800 held
    s.donate(id, 1, 100_000);
    s.withdraw(id, 40_000); // 2_000 held
    s.client().post_proof(&id, &s.hash(1)); // 11_800 claimable
    s.withdraw(id, 20_000); // 1_000 held, 500 per gift
    let open = DEADLINE + REFUND_DELAY_SECONDS;
    s.time(open);
    assert_eq!(s.client().refund(&id, &s.donor(0)).payout, 68_600); // 70_000 less 2%
    let frozen_at = open + REFUND_WINDOW_SECONDS + 10 * DAY;
    s.time(frozen_at);
    assert_eq!(s.client().campaign(&id).state, State::Closed);
    s.client().freeze(&id);
    let c = s.client().campaign(&id);
    assert_eq!((c.state, c.frozen_income), (State::Frozen, 1_000));
    assert_eq!(
        s.client().try_post_proof(&id, &s.hash(2)),
        Err(Ok(Error::ProofsClosed))
    );
    assert_eq!(
        s.client().try_set_unlisted(&id, &true),
        Err(Ok(Error::InvalidState))
    );
    let quote = s.client().refund(&id, &s.donor(1));
    assert_eq!(
        (quote.share, quote.vault_fee, quote.income),
        (70_000, 0, 500)
    );
    let quote = s.client().refund(&id, &s.donor(0));
    assert_eq!((quote.share, quote.income), (0, 500));
    assert_eq!(s.owed(id), s.balance(&s.id));
    s.time(frozen_at + REFUND_WINDOW_SECONDS - 1);
    assert_eq!(s.client().try_sweep(&id), Err(Ok(Error::TooEarly)));
    s.time(frozen_at + REFUND_WINDOW_SECONDS);
    assert_eq!(s.client().sweep(&id), 0);
    assert_eq!(s.client().claim_income(&id), 11_800);
    assert_eq!(s.balance(&s.id), 0);
}

/// A freeze while Ended, in the same ledger as a take-out: the take-out
/// before it counts, any after it is refused.
#[test]
fn a_freeze_in_the_same_ledger_as_a_take_out_stops_the_next_one() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 100_000);
    s.time(DEADLINE + DAY);
    assert_eq!(s.client().campaign(&id).state, State::Ended);
    s.withdraw(id, 10_000); // 500 held
    s.client().freeze(&id);
    assert_eq!(
        s.try_withdraw(id, 1_000, "after"),
        Err(Ok(Error::WithdrawalsClosed))
    );
    let quote = s.client().refund(&id, &s.donor(0));
    assert_eq!(
        (quote.share, quote.income, quote.payout),
        (90_000, 500, 90_500)
    );
    assert_eq!(s.balance(&s.id), 0);
}

/// A held tip less the 1% + 1% paid at once.
fn tip_held_of(tip: i128) -> i128 {
    tip - 2 * (tip / 100)
}

/// Credits an organizer fee to the gifts in, by size, the creator's
/// excluded; with no such gift it is nobody's (`orphan`).
/// The model's take-out: each holder's part of `fee` is its pool share before
/// it (the creator's to `orphan`), then every value shrinks with the pool, or
/// ends with the epoch.
fn credit_take(
    value: &mut [f64],
    pool: i128,
    gross: i128,
    fee: i128,
    creator: usize,
    model: &mut [f64],
    orphan: &mut f64,
) {
    let left = pool - gross;
    for (i, v) in value.iter_mut().enumerate() {
        let part = fee as f64 * *v / pool as f64;
        if i == creator {
            *orphan += part;
        } else {
            model[i] += part;
        }
        *v = if left < DUST {
            0.0
        } else {
            *v * left as f64 / pool as f64
        };
    }
}

/// The reviews' randomized run (21 Dec 2026): three causes, every entry point
/// in random order and time, freezes at random phases, the creator among the
/// donors, and an independent float model of the income rule (each held tip
/// to its tipper, each fee to the holders by pool share at its take-out, the
/// creator's to nobody, all reset by a proof). After every step the contract
/// holds exactly what it owes and only expected errors occur; no part is paid
/// twice. At a freeze every income part matches the model to within a stroop
/// per take-out since the proof, the creator's is 0, the claims fit in what
/// was held and a gift made just before it gets its pool part back and no
/// income. At the end everything is paid out but the creator's claimable
/// income.
#[test]
fn randomized_entry_points_and_freezes_match_the_income_model() {
    use std::collections::BTreeMap;
    let mut checked = 0u32;
    let mut worst = 0f64;
    for seed in 1..=12u64 {
        let s = Setup::new();
        let mut rng = Lcg(seed.wrapping_mul(0xA24B_AED4_963E_E407) ^ 0x1234);
        let causes: std::vec::Vec<u64> = (0..3)
            .map(|_| {
                let config = Config {
                    deadline: START + (1 + rng.below(60)) * DAY,
                    organizer_fee_bps: (rng.below(11) * 50) as u32,
                    ..s.cfg.clone()
                };
                s.create_with(&config, false)
            })
            .collect();
        let mut donors: std::vec::Vec<Address> = (0..5).map(|_| s.rich()).collect();
        donors.push(s.cfg.creator.clone());
        let creator = donors.len() - 1;
        let n = donors.len();
        s.mint(&s.cfg.creator, i64::MAX as i128 / 4);
        let mut value: BTreeMap<u64, std::vec::Vec<f64>> =
            causes.iter().map(|&c| (c, std::vec![0.0; n])).collect();
        let mut takes: BTreeMap<u64, f64> = causes.iter().map(|&c| (c, 0.0)).collect();
        let mut model: BTreeMap<u64, std::vec::Vec<f64>> =
            causes.iter().map(|&c| (c, std::vec![0.0; n])).collect();
        let mut orphan: BTreeMap<u64, f64> = causes.iter().map(|&c| (c, 0.0)).collect();
        let mut paid: BTreeMap<(u64, usize, bool), i128> = BTreeMap::new();
        for step in 0..700u32 {
            let id = causes[rng.below(3) as usize];
            let op = rng.below(100);
            if op < 30 {
                let d = rng.below(n as u64) as usize;
                let amount = (1 + rng.below(9)) as i128 * 10i128.pow(rng.below(10) as u32);
                let tip = if rng.below(3) == 0 {
                    0
                } else {
                    (1 + rng.below(9)) as i128 * 10i128.pow(rng.below(8) as u32)
                };
                match s.client().try_donate(&id, &donors[d], &amount, &tip) {
                    Ok(Ok(())) => {
                        value.get_mut(&id).unwrap()[d] += amount as f64;
                        if d == creator {
                            *orphan.get_mut(&id).unwrap() += tip_held_of(tip) as f64;
                        } else {
                            model.get_mut(&id).unwrap()[d] += tip_held_of(tip) as f64;
                        }
                    }
                    Err(Ok(Error::FundingClosed)) => {}
                    other => panic!("seed {seed}: donate {other:?}"),
                }
            } else if op < 50 {
                let pool = s.pool(id);
                let gross = match rng.below(5) {
                    0 => pool,
                    1 => pool / 2,
                    2 => pool - DUST,
                    3 => 1,
                    _ => pool * 9 / 10,
                };
                let held = s.client().income(&id).0;
                match s.try_withdraw(id, gross, "Rent") {
                    Ok(Ok(())) => {
                        let fee = s.client().income(&id).0 - held;
                        credit_take(
                            value.get_mut(&id).unwrap(),
                            pool,
                            gross,
                            fee,
                            creator,
                            model.get_mut(&id).unwrap(),
                            orphan.get_mut(&id).unwrap(),
                        );
                        *takes.get_mut(&id).unwrap() += 1.0;
                    }
                    Err(Ok(
                        Error::WithdrawalsClosed | Error::InsufficientFunds | Error::InvalidAmount,
                    )) => {}
                    other => panic!("seed {seed}: withdraw {other:?}"),
                }
            } else if op < 56 {
                match s.client().try_post_proof(&id, &s.hash(3)) {
                    Ok(Ok(())) => {
                        model.insert(id, std::vec![0.0; n]);
                        orphan.insert(id, 0.0);
                        takes.insert(id, 0.0);
                    }
                    Err(Ok(Error::NoWithdrawal | Error::ProofsClosed)) => {}
                    other => panic!("seed {seed}: proof {other:?}"),
                }
            } else if op < 60 {
                match s.client().try_claim_income(&id) {
                    Ok(Ok(_)) | Err(Ok(Error::NothingToClaim)) => {}
                    other => panic!("seed {seed}: claim {other:?}"),
                }
            } else if op < 64 {
                let open = s.client().campaign(&id).state == State::Open;
                let jit = s.rich();
                let gift = (1 + rng.below(9)) as i128 * 10i128.pow(rng.below(12) as u32);
                if open {
                    s.client().donate(&id, &jit, &gift, &0);
                }
                match s.client().try_freeze(&id) {
                    Ok(Ok(())) => {
                        let c = s.client().campaign(&id);
                        let mut sum = 0i128;
                        for (i, d) in donors.iter().enumerate() {
                            let q = s.client().refund_quote(&id, d).income;
                            sum += q;
                            if i == creator {
                                assert_eq!(q, 0, "seed {seed}: creator income");
                                continue;
                            }
                            let m = model[&id][i];
                            let tol = m * 1e-9 + 0.01 + takes[&id];
                            assert!(
                                q as f64 <= m + tol && q as f64 >= m - 1.0 - tol,
                                "seed {seed} step {step}: donor {i} income {q} vs model {m}"
                            );
                            worst = worst.max((q as f64 - m).abs());
                            checked += 1;
                        }
                        assert!(sum <= c.frozen_income, "seed {seed}: over-claim");
                        let dust = c.frozen_income as f64 - sum as f64 - orphan[&id];
                        let slack = 2.0 * takes[&id] + 0.01;
                        assert!(
                            dust > -slack && dust < n as f64 + slack,
                            "seed {seed}: dust {dust}"
                        );
                        if open {
                            let q = s.client().refund(&id, &jit);
                            assert_eq!(q.income, 0, "seed {seed}: JIT income");
                            assert!(q.share <= gift && gift - q.share <= 2, "seed {seed}: JIT");
                        }
                    }
                    Err(Ok(Error::AlreadyFrozen | Error::AlreadySwept)) => {}
                    other => panic!("seed {seed}: freeze {other:?}"),
                }
            } else if op < 84 {
                let d = rng.below(n as u64) as usize;
                match s.client().try_refund(&id, &donors[d]) {
                    Ok(Ok(q)) => {
                        assert_eq!(q.payout, q.share - q.vault_fee - q.salapi_fee + q.income);
                        if s.client().campaign(&id).frozen_at.is_some() {
                            assert_eq!(q.vault_fee + q.salapi_fee, 0);
                        } else {
                            assert_eq!(q.income, 0);
                        }
                        if q.share > 0 {
                            value.get_mut(&id).unwrap()[d] = 0.0;
                        }
                        for (part, amount) in [(false, q.share), (true, q.income)] {
                            if amount > 0 {
                                let twice = paid.insert((id, d, part), amount);
                                assert!(twice.is_none(), "seed {seed}: paid twice");
                            }
                        }
                    }
                    Err(Ok(
                        Error::TooEarly
                        | Error::RefundUnavailable
                        | Error::NothingToRefund
                        | Error::AlreadyRefunded,
                    )) => {}
                    other => panic!("seed {seed}: refund {other:?}"),
                }
            } else if op < 87 {
                match s.client().try_sweep(&id) {
                    Ok(Ok(_)) | Err(Ok(Error::TooEarly | Error::AlreadySwept)) => {}
                    other => panic!("seed {seed}: sweep {other:?}"),
                }
            } else if op < 89 {
                match s.client().try_end(&id) {
                    Ok(Ok(())) | Err(Ok(Error::InvalidState)) => {}
                    other => panic!("seed {seed}: end {other:?}"),
                }
            } else if op < 97 && step < 350 {
                // Early on, a no-op slot keeps time slow while causes are open.
            } else {
                let dt = if step < 350 {
                    rng.below(3 * DAY)
                } else {
                    let span = [DAY, 30 * DAY, 120 * DAY, 400 * DAY][rng.below(4) as usize];
                    rng.below(span)
                };
                s.time(s.env.ledger().timestamp() + dt);
            }
            let mut owed = 0;
            for &c in &causes {
                let camp = s.client().campaign(&c);
                assert!(camp.frozen_income_refunded <= camp.frozen_income);
                assert!(camp.frozen_at.is_none() || camp.income_held == 0);
                owed += s.owed(c);
            }
            assert_eq!(owed, s.balance(&s.id), "seed {seed} step {step}: owed");
        }
        // Drain: every refund, then past every window, sweep and claim.
        for &c in &causes {
            for d in &donors {
                let _ = s.client().try_refund(&c, d);
            }
        }
        s.time(s.env.ledger().timestamp() + 3 * 365 * DAY);
        for &c in &causes {
            let _ = s.client().try_sweep(&c);
            assert_eq!(
                s.owed(c),
                s.client().campaign(&c).income_claimable,
                "seed {seed}"
            );
            let _ = s.client().try_claim_income(&c);
        }
        assert_eq!(s.balance(&s.id), 0, "seed {seed}: stranded");
    }
    assert!(checked > 30, "only {checked} income parts checked");
    std::println!("income model: {checked} parts, worst gap {worst} stroops");
}

/// The second review's M1 (21 Dec 2026): an account the organizer controls
/// gives early, then honest donors tip. When tips fed the shared accumulator
/// that account took most of their tips on a freeze, at no cost. Now each
/// held tip goes back to its own tipper (Ariq, 21 Dec 2026).
#[test]
fn an_early_gift_from_a_second_account_collects_none_of_later_tips() {
    let s = Setup::new();
    let id = s.create();
    let second = s.rich();
    let start = s.balance(&second);
    s.client().donate(&id, &second, &900_000, &0);
    for i in 0..3u32 {
        s.client().donate(&id, &s.donor(i), &100_000, &50_000); // 49_000 held each
    }
    s.client().freeze(&id);
    let quote = s.client().refund(&id, &second);
    assert_eq!((quote.share, quote.income), (900_000, 0));
    assert_eq!(s.balance(&second), start);
    for i in 0..3u32 {
        let quote = s.client().refund(&id, &s.donor(i));
        assert_eq!((quote.share, quote.income), (100_000, 49_000));
    }
    assert_eq!(s.balance(&s.id), 0);
}

/// A tipper gets its whole held tip back on a freeze, and loses only the
/// 1% + 1% paid at once.
#[test]
fn a_tipper_gets_its_held_tip_back_on_a_freeze() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 1_000_000);
    let tipper = s.rich();
    let start = s.balance(&tipper);
    s.client().donate(&id, &tipper, &1_000_000, &1_000_000);
    s.client().freeze(&id);
    let quote = s.client().refund(&id, &tipper);
    assert_eq!((quote.share, quote.income), (1_000_000, 980_000));
    assert_eq!(s.balance(&tipper) - start, -20_000);
}

/// A gift before and after a proof: the proof turns held tips and fees into
/// the creator's income, so they never come back, and each donor's fee count
/// restarts from their pool value at the proof.
#[test]
fn a_proof_makes_earlier_tips_and_fees_the_creators_and_resets_each_donors_count() {
    let s = Setup::new();
    let id = s.create();
    let (a, b, c) = (s.donor(0), s.donor(1), s.donor(2));
    s.client().donate(&id, &a, &100_000, &0);
    s.client().donate(&id, &b, &100_000, &10_000); // 9_800, b's tip
    s.withdraw(id, 50_000); // 2_500; the pool is 150_000 on 200_000 shares
    s.client().donate(&id, &a, &60_000, &0); // 80_000 shares at 0.75
    let before = s.client().donor(&id, &a);
    assert_eq!((before.fee_taken, before.value_mark), (25_000, 135_000));
    s.client().post_proof(&id, &s.hash(1));
    assert_eq!(s.client().income(&id), (0, 12_300, 0));
    // Read lazily: the proof restarted a's count from its value then.
    let after = s.client().donor(&id, &a);
    assert_eq!(
        (after.proof_seen, after.fee_taken, after.value_mark),
        (1, 0, 135_000)
    );
    s.client().donate(&id, &a, &30_000, &0); // a 220_000 shares
    s.client().donate(&id, &c, &120_000, &20_000); // 160_000 shares; 19_600, c's tip
    s.client().donate(&id, &a, &15_000, &0); // a 240_000 shares; pool 375_000 on 500_000
    s.withdraw(id, 75_000); // 3_750: 20% of each value, a 36_000, b 15_000, c 24_000
    s.client().freeze(&id);
    let incomes: std::vec::Vec<i128> = [&a, &b, &c]
        .iter()
        .map(|d| s.client().refund_quote(&id, d).income)
        .collect();
    // b's 9_800 tip and the first 2_500 came before the proof: the creator's 12_300.
    assert_eq!(incomes, std::vec![1_800, 750, 1_200 + 19_600]);
    assert_eq!(s.client().campaign(&id).frozen_income, 19_600 + 3_750);
    assert_eq!(s.client().claim_income(&id), 12_300);
}

/// A donor last seen before two proofs is brought up to date lazily: only
/// the fee charged after the last proof counts, split by pool share then
/// (donor 2 bought its shares below 1 stroop each, so it owns more).
#[test]
fn a_donor_last_seen_before_two_proofs_only_shares_later_fees() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 100_000);
    s.client().donate(&id, &s.donor(1), &100_000, &10_000);
    s.withdraw(id, 10_000);
    s.client().post_proof(&id, &s.hash(1));
    s.client().donate(&id, &s.donor(2), &200_000, &30_000);
    s.withdraw(id, 20_000);
    s.client().post_proof(&id, &s.hash(2));
    s.withdraw(id, 40_000); // 2_000 over 400_000
    s.client().freeze(&id);
    let incomes: std::vec::Vec<i128> = (0..3)
        .map(|i| s.client().refund(&id, &s.donor(i)).income)
        .collect();
    assert_eq!(incomes, std::vec![487, 487, 1_025]);
}

/// Fees cannot be gamed by giving just before a take-out: the gift's pool
/// part loses more than its share of the fee brings.
#[test]
fn a_gift_just_before_a_take_out_loses_more_than_its_fee_share() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 1_000_000);
    let x = s.rich();
    let start = s.balance(&x);
    s.client().donate(&id, &x, &1_000_000, &0);
    s.withdraw(id, 1_000_000); // 50_000 fee, half to x
    s.client().freeze(&id);
    let quote = s.client().refund(&id, &x);
    assert_eq!((quote.share, quote.income), (500_000, 25_000));
    assert_eq!(s.balance(&x) - start, -475_000);
}

/// The second review's L2, closed by Ariq's rule (21 Dec 2026): on a cause
/// only the creator funded, a 1-stroop outside gift gets nothing of the fee on
/// the creator's money; the creator's part goes to the Vault at the sweep.
#[test]
fn a_tiny_outside_gift_gets_none_of_the_fee_on_creator_money() {
    let s = Setup::new();
    let id = s.create();
    s.client().donate(&id, &s.cfg.creator, &1_000_000, &0);
    let x = s.rich();
    let start = s.balance(&x);
    s.client().donate(&id, &x, &1, &0);
    s.withdraw(id, 1_000_000); // 50_000 fee; the 1 stroop left ends the epoch
    s.client().freeze(&id);
    assert_eq!(s.client().refund_quote(&id, &x).income, 0);
    assert_eq!(
        s.client().try_refund(&id, &x),
        Err(Ok(Error::NothingToRefund))
    );
    assert_eq!(s.client().refund_quote(&id, &s.cfg.creator).payout, 0);
    assert_eq!(s.balance(&x) - start, -1);
    let c = s.client().campaign(&id);
    s.time(c.frozen_at.unwrap() + REFUND_WINDOW_SECONDS);
    let vault = s.balance(&s.vault);
    assert_eq!(s.client().sweep(&id), 50_001);
    assert_eq!(s.balance(&s.vault) - vault, 50_001);
    assert_eq!(s.balance(&s.id), 0);
}

/// Extreme magnitudes: a 1-stroop gift, a 2^61 creator gift with an i64::MAX
/// tip, an epoch-ending take-out, a 2^61 gift after. No U256 overflow; the
/// 1-stroop gift gets nothing of the fee on the creator's money, the whale the
/// fee on its own taken money to within a stroop, the Vault the rest.
#[test]
fn extreme_fee_magnitudes_never_overflow_or_over_pay() {
    let s = Setup::new();
    let id = s.create();
    let (tiny, whale) = (s.rich(), s.rich());
    let big = 1i128 << 61;
    let max = i64::MAX as i128;
    s.client().donate(&id, &tiny, &1, &0);
    s.mint(&s.cfg.creator, big);
    s.mint(&s.cfg.creator, max);
    s.client().donate(&id, &s.cfg.creator, &big, &max);
    s.withdraw(id, big); // 1 stroop left: the epoch ends
    s.client().donate(&id, &whale, &big, &0);
    s.withdraw(id, big / 2); // the whale's money only
    s.client().freeze(&id);
    let c = s.client().campaign(&id);
    let (first_fee, whale_fee) = (big / 20, big / 2 / 20);
    assert_eq!(c.frozen_income, tip_held_of(max) + first_fee + whale_fee);
    assert_eq!(s.client().refund_quote(&id, &tiny).income, 0);
    assert_eq!(
        s.client().try_refund(&id, &tiny),
        Err(Ok(Error::NothingToRefund))
    );
    let quote = s.client().refund(&id, &whale);
    assert_eq!(quote.share, big / 2);
    assert!(quote.income <= whale_fee && whale_fee - quote.income <= 1);
    s.time(c.frozen_at.unwrap() + REFUND_WINDOW_SECONDS);
    let swept = s.client().sweep(&id);
    assert_eq!(swept, 1 + c.frozen_income - quote.income);
    assert_eq!(s.balance(&s.id), 0);
}

/// Many donors and many 1-stroop incomes on a large base: each donor gets
/// its own 1-stroop tip back, rounding never over-pays, the dust is swept.
#[test]
fn tiny_incomes_on_a_large_base_round_down_and_the_dust_is_swept() {
    let s = Setup::new();
    let id = s.create_with(
        &Config {
            organizer_fee_bps: 50,
            ..s.cfg.clone()
        },
        false,
    );
    let donors: std::vec::Vec<Address> = (0..30).map(|_| s.rich()).collect();
    for (k, d) in donors.iter().enumerate() {
        s.client().donate(&id, d, &(1_000_003 + 7 * k as i128), &1);
    }
    for _ in 0..40 {
        s.withdraw(id, 201); // a 1-stroop fee each
    }
    let held = s.client().income(&id).0;
    assert_eq!(held, 30 + 40);
    s.client().freeze(&id);
    let incomes: std::vec::Vec<i128> = donors
        .iter()
        .map(|d| s.client().refund(&id, d).income)
        .collect();
    assert!(incomes.iter().all(|income| *income >= 1));
    assert!(incomes.iter().sum::<i128>() <= held);
    s.time(s.client().campaign(&id).frozen_at.unwrap() + REFUND_WINDOW_SECONDS);
    s.client().sweep(&id);
    assert_eq!(s.balance(&s.id), 0);
}

/// The second review's rent check: with entries aged to just above archival,
/// no user call costs more than the fee sponsor's 2.5 XLM cap at Testnet's
/// prices of 21 Dec 2026 (write 1,250 per entry, 437 per KB; read 781 per
/// entry + 223 per KB; events 2,500 per KB; 3 per 10,000 instructions;
/// persistent rent at up to 10,000 per KB-ledger over 1,215).
#[test]
fn user_calls_on_aged_entries_stay_under_the_fee_sponsor_cap() {
    let s = Setup::new();
    let attestation = s.attestation(&s.cfg, false);
    let signature = s.sign(&attestation);
    let id = s.client().create(
        &s.cfg,
        &s.text(&"t".repeat(90)),
        &s.text(&"c".repeat(40)),
        &s.text(&"s".repeat(280)),
        &s.text(&"u".repeat(512)),
        &s.hash(7),
        &7,
        &attestation,
        &signature,
    );
    let under_cap = |what: &str| {
        let r = s.env.cost_estimate().resources();
        let other = r.write_entries as i64 * 1_250 * 2
            + (r.write_bytes as i64 * 437 + 1_023) / 1_024
            + (r.read_entries + r.write_entries) as i64 * 781
            + (r.read_bytes as i64 * 223 + 1_023) / 1_024
            + (r.contract_events_size_bytes as i64 * 2_500 + 1_023) / 1_024
            + r.instructions * 3 / 10_000;
        let rent = r.persistent_rent_ledger_bytes * 10_000 / (1_024 * 1_215);
        std::println!("fee cap check {what}: rent {rent} + other {other} stroops");
        assert!(
            rent + other < 25_000_000,
            "{what}: {} stroops",
            rent + other
        );
    };
    under_cap("create");
    let keep = [
        s.id.clone(),
        s.vault.clone(),
        s.salapi.clone(),
        s.cfg.creator.clone(),
        s.cfg.cause_wallet.clone(),
        s.donor(0),
        s.donor(1),
        s.donor(2),
        s.admin.clone(),
    ];
    let age = || {
        for _ in 0..5 {
            s.env
                .ledger()
                .with_mut(|ledger| ledger.sequence_number += 99_700);
            for a in &keep {
                s.mint(a, 1);
            }
        }
    };
    s.client()
        .donate(&id, &s.donor(0), &900_000_000, &1_000_000);
    s.withdraw(id, 1_000);
    s.client().post_proof(&id, &s.hash(1));
    age();
    s.client().rate(&id, &s.donor(0), &5, &Some(s.hash(3)));
    under_cap("rate");
    age();
    s.withdraw(id, 1_000);
    under_cap("withdraw");
    age();
    s.client().donate(&id, &s.donor(1), &100_000, &1_000);
    under_cap("donate");
    age();
    s.client().post_proof(&id, &s.hash(2));
    under_cap("post_proof");
    s.client().donor(&id, &s.donor(1));
    s.client().freeze(&id);
    under_cap("freeze");
    age();
    s.client().refund(&id, &s.donor(1));
    under_cap("refund");
}

/// The third review's L1, closed by Ariq's rule (21 Dec 2026): each held fee
/// belongs to the donors whose money its take-out took. A second account's
/// gift, once taken out in full, shares only in that take-out's fee, so
/// cycling it costs the organizer the 2% cut and wins back nothing of the
/// honest donor's fee (the old split by lifetime gifts paid 95_454 and
/// 454_545 here).
#[test]
fn each_fee_goes_to_the_donors_its_take_out_took_from() {
    let s = Setup::new();
    let id = s.create(); // organizer fee 5%
    let second = s.rich();
    let second_start = s.balance(&second);
    s.client().donate(&id, &second, &1_000_000, &0);
    s.withdraw(id, 1_000_000); // 50_000 held, all on the second account's money
    let honest = s.rich();
    let honest_start = s.balance(&honest);
    s.client().donate(&id, &honest, &10_000_000, &0);
    s.withdraw(id, 10_000_000); // 500_000 held, all on the honest donor's money
    s.client().freeze(&id);
    let quote = s.client().refund(&id, &second);
    assert_eq!((quote.share, quote.income), (0, 50_000));
    let quote = s.client().refund(&id, &honest);
    assert_eq!((quote.share, quote.income), (0, 500_000));
    // 930_000 of the second account's 1_000_000 reached the cause wallet.
    assert_eq!(s.balance(&second) - second_start + 930_000, -20_000);
    assert_eq!(s.balance(&honest) - honest_start, -9_500_000);
    assert_eq!(s.balance(&s.id), 0);
}

/// A gift made after a take-out gets nothing of that take-out's fee, and a
/// later take-out's fee is split by pool share at that moment.
#[test]
fn a_gift_after_a_take_out_gets_none_of_its_fee() {
    let s = Setup::new();
    let id = s.create();
    s.donate(id, 0, 100_000);
    s.withdraw(id, 50_000); // 2_500, all donor 0's
    s.donate(id, 1, 1_000_000); // 2_000_000 shares at 0.5
    s.withdraw(id, 105_000); // 5_250: 10% of each value, 5_000 and 100_000
    s.client().freeze(&id);
    let q0 = s.client().refund(&id, &s.donor(0));
    let q1 = s.client().refund(&id, &s.donor(1));
    assert_eq!((q0.share, q0.income), (45_000, 2_500 + 250));
    assert_eq!((q1.share, q1.income), (900_000, 5_000));
    assert_eq!(s.balance(&s.id), 0);
}

/// Take-outs across a halving and an epoch end, with donors left untouched
/// in between: each fee still goes to the donors its take-out took from, to
/// the stroop (every gross is a multiple of 20, so every 5% fee is exact).
#[test]
fn fees_follow_the_taken_money_across_a_halving_and_an_epoch_end() {
    let s = Setup::new();
    let id = s.create();
    let (a, b, c) = (s.rich(), s.rich(), s.rich());
    let big = 20i128 << 58;
    s.client().donate(&id, &a, &big, &0);
    s.withdraw(id, big - 1_000); // 1_000 left: every share halved 52 times
    assert_eq!(s.client().campaign(&id).share_shift, 52);
    s.client().donate(&id, &b, &1_000, &0); // a and b own 1_000 each
    s.withdraw(id, 1_000); // 50: 25 on each
    s.withdraw(id, 1_000); // the epoch ends; 50: 25 on each
    s.client().donate(&id, &c, &10_000, &0);
    s.withdraw(id, 5_000); // 250, all on c's money
    let camp = s.client().campaign(&id);
    assert_eq!(
        (camp.share_epoch, camp.income_held),
        (1, (big - 1_000) / 20 + 350)
    );
    s.client().freeze(&id);
    let parts: std::vec::Vec<(i128, i128)> = [&a, &b, &c]
        .iter()
        .map(|d| {
            let quote = s.client().refund(&id, d);
            (quote.share, quote.income)
        })
        .collect();
    assert_eq!(
        parts,
        std::vec![(0, (big - 1_000) / 20 + 50), (0, 50), (5_000, 250)]
    );
    assert_eq!(s.balance(&s.id), 0);
}

/// A donor who refunded (with the cut) before a late freeze still gets the
/// fee on its taken money, and the order of the refunds changes no part.
#[test]
fn a_donor_who_refunded_before_a_late_freeze_still_gets_its_fee_part() {
    for donor_0_first in [true, false] {
        let s = Setup::new();
        let id = s.create();
        s.client().donate(&id, &s.donor(0), &100_000, &10_000);
        s.donate(id, 1, 100_000);
        s.withdraw(id, 40_000);
        s.client().post_proof(&id, &s.hash(1)); // 11_800 claimable
        s.client().donate(&id, &s.donor(1), &1_000, &3_000); // 2_940 donor 1's own
        s.withdraw(id, 20_000); // 1_000: 80_000 : 81_000 of the pool
        let close = DEADLINE + REFUND_DELAY_SECONDS + REFUND_WINDOW_SECONDS;
        s.time(DEADLINE + REFUND_DELAY_SECONDS);
        s.client().refund(&id, &s.donor(0));
        s.time(close + 10 * DAY);
        s.client().freeze(&id);
        let order = if donor_0_first { [0, 1] } else { [1, 0] };
        let mut incomes = [0i128; 2];
        for i in order {
            incomes[i] = s.client().refund(&id, &s.donor(i as u32)).income;
        }
        assert_eq!(incomes, [496, 2_940 + 503]);
        assert_eq!(s.owed(id), s.balance(&s.id));
        s.time(close + 10 * DAY + REFUND_WINDOW_SECONDS);
        assert_eq!(s.client().sweep(&id), 3_940 - 496 - 3_443);
        assert_eq!(s.client().claim_income(&id), 11_800);
        assert_eq!(s.balance(&s.id), 0);
    }
}

/// From the third review: a second account's gift on a pool that is mostly
/// the creator's own money. Its fee part is the fee on its own taken money
/// only, so it loses money; the creator's part goes to the Vault.
#[test]
fn a_second_account_on_a_creator_funded_pool_loses_money() {
    let s = Setup::new();
    let id = s.create();
    let honest = s.donor(0);
    let second = s.rich();
    let honest_start = s.balance(&honest);
    s.client().donate(&id, &honest, &100_000, &5_000); // 4_900 honest's tip
    s.mint(&s.cfg.creator, 10_000_000);
    s.client().donate(&id, &s.cfg.creator, &10_000_000, &0);
    let second_start = s.balance(&second);
    s.client().donate(&id, &second, &100_000, &0);
    s.withdraw(id, 10_100_000); // 505_000 fee; 99_020 taken from each 100_000
    s.client().freeze(&id);
    let qs = s.client().refund(&id, &second);
    let qh = s.client().refund(&id, &honest);
    assert_eq!((qs.share, qs.income), (980, 4_951));
    assert_eq!((qh.share, qh.income), (980, 4_900 + 4_951));
    assert_eq!(s.balance(&second) - second_start, -94_069);
    assert_eq!(s.balance(&honest) - honest_start, -94_169);
}

/// From the third review: random tips from eight donors and the creator.
/// Each donor gets back exactly its own held tips, the creator none, and
/// the sweep takes exactly the creator's own held tips.
#[test]
fn no_address_receives_another_donors_tip() {
    for seed in 1..=20u64 {
        let s = Setup::new();
        let mut rng = Lcg(seed * 7_919 + 3);
        let id = s.create();
        let mut addrs: std::vec::Vec<Address> = (0..8).map(|_| s.rich()).collect();
        addrs.push(s.cfg.creator.clone());
        s.mint(&s.cfg.creator, i64::MAX as i128 / 4);
        let creator = addrs.len() - 1;
        let k = addrs.len();
        let (mut own, mut cut, mut tipped) = (
            std::vec![0i128; k],
            std::vec![0i128; k],
            std::vec![0i128; k],
        );
        let starts: std::vec::Vec<i128> = addrs.iter().map(|a| s.balance(a)).collect();
        for _ in 0..60 {
            let d = rng.below(k as u64) as usize;
            let amount = 1 + rng.below(1_000_000_000) as i128;
            let tip = match rng.below(4) {
                0 => 0,
                1 => rng.below(300) as i128,
                2 => rng.below(1_000_000) as i128,
                _ => rng.below(1u64 << 40) as i128,
            };
            s.client().donate(&id, &addrs[d], &amount, &tip);
            own[d] += tip_held_of(tip);
            cut[d] += tip - tip_held_of(tip);
            tipped[d] += tip;
        }
        assert_eq!(s.client().income(&id).0, own.iter().sum::<i128>());
        s.client().freeze(&id);
        for (i, a) in addrs.iter().enumerate() {
            let expect = if i == creator { 0 } else { own[i] };
            assert_eq!(
                s.client().refund_quote(&id, a).income,
                expect,
                "seed {seed} addr {i}"
            );
        }
        for a in &addrs {
            match s.client().try_refund(&id, a) {
                Ok(Ok(q)) => assert_eq!(q.vault_fee + q.salapi_fee, 0),
                Err(Ok(Error::NothingToRefund)) => {}
                other => panic!("seed {seed}: {other:?}"),
            }
        }
        for i in 0..k {
            let net = s.balance(&addrs[i]) - starts[i];
            let expect = if i == creator { -tipped[i] } else { -cut[i] };
            assert_eq!(net, expect, "seed {seed}: addr {i} net");
        }
        let c = s.client().campaign(&id);
        s.time(c.frozen_at.unwrap() + REFUND_WINDOW_SECONDS);
        assert_eq!(s.client().sweep(&id), own[creator], "seed {seed}: sweep");
        assert_eq!(s.balance(&s.id), 0);
    }
}

/// From the third review, with its L2b closed: tips before the last proof
/// never come back, a donor's next gift resets before adding its new tip,
/// and the `donor` getter shows an untouched donor's record brought up to
/// date (no stale pre-proof tips or fee count).
#[test]
fn tips_before_the_last_proof_never_come_back_and_the_getter_is_up_to_date() {
    let s = Setup::new();
    let id = s.create();
    let (a, b, c) = (s.donor(0), s.donor(1), s.donor(2));
    s.client().donate(&id, &a, &100_000, &10_000); // 9_800
    s.client().donate(&id, &a, &100_000, &20_000); // 19_600
    s.client().donate(&id, &b, &100_000, &5_000); // 4_900
    s.client().donate(&id, &c, &100_000, &7_000); // 6_860
    s.withdraw(id, 40_000); // 2_000 fee
    let rb = s.client().donor(&id, &b);
    assert_eq!((rb.tips_held, rb.fee_taken), (4_900, 10_000));
    s.client().post_proof(&id, &s.hash(1));
    assert_eq!(s.client().income(&id), (0, 43_160, 0));
    s.client().donate(&id, &a, &1_000, &1_000); // reset, then 980
    let ra = s.client().donor(&id, &a);
    assert_eq!((ra.tips_held, ra.fee_taken, ra.proof_seen), (980, 0, 1));
    s.client().donate(&id, &c, &1_000, &0); // reset, no new tip
    assert_eq!(s.client().donor(&id, &c).tips_held, 0);
    let rb = s.client().donor(&id, &b);
    assert_eq!(
        (rb.tips_held, rb.fee_taken, rb.proof_seen, rb.value_mark),
        (0, 0, 1, 90_000)
    );
    s.client().freeze(&id);
    assert_eq!(s.client().campaign(&id).frozen_income, 980);
    assert_eq!(s.client().refund_quote(&id, &a).income, 980);
    assert_eq!(s.client().refund_quote(&id, &b).income, 0);
    assert_eq!(s.client().refund_quote(&id, &c).income, 0);
    assert_eq!(s.client().refund(&id, &b).income, 0);
    assert_eq!(s.client().refund(&id, &a).income, 980);
    s.client().refund(&id, &c);
    assert_eq!(s.client().claim_income(&id), 43_160);
    assert_eq!(s.owed(id), s.balance(&s.id));
}

/// From the third review: 98% / 1% / 1% to the stroop for edge tips; the
/// frozen refund returns exactly the held part recorded.
#[test]
fn the_tip_split_is_exact_to_the_stroop() {
    let s = Setup::new();
    let id = s.create();
    let max = i64::MAX as i128;
    let tips = [
        0i128,
        1,
        2,
        49,
        50,
        99,
        100,
        101,
        149,
        150,
        199,
        200,
        201,
        9_999,
        10_000,
        10_001,
        123_456_789,
        max - 1,
        max,
    ];
    let mut who = std::vec::Vec::new();
    let mut total = 0i128;
    for tip in tips {
        let d = s.rich();
        s.mint(&d, 7);
        let (b0, c0, v0, sa0) = (
            s.balance(&d),
            s.balance(&s.id),
            s.balance(&s.vault),
            s.balance(&s.salapi),
        );
        let h0 = s.client().income(&id).0;
        s.client().donate(&id, &d, &7, &tip);
        let held = tip_held_of(tip);
        assert_eq!(b0 - s.balance(&d), 7 + tip);
        assert_eq!(s.balance(&s.id) - c0, 7 + held);
        assert_eq!(s.balance(&s.vault) - v0, tip / 100);
        assert_eq!(s.balance(&s.salapi) - sa0, tip / 100);
        assert_eq!(held + 2 * (tip / 100), tip);
        assert_eq!(s.client().income(&id).0 - h0, held);
        assert_eq!(s.client().donor(&id, &d).tips_held, held);
        total += held;
        who.push((d, held));
    }
    s.client().freeze(&id);
    assert_eq!(s.client().campaign(&id).frozen_income, total);
    for (d, held) in &who {
        let q = s.client().refund(&id, d);
        assert_eq!((q.share, q.income), (7, *held));
    }
    assert_eq!(s.balance(&s.id), 0);
}

/// From the third review: a donor that took a normal refund (cut, no income)
/// calls again after a freeze for its held tip, never twice.
#[test]
fn a_normal_refund_then_a_freeze_pays_the_held_tip_once() {
    let s = Setup::new();
    let id = s.create();
    s.client().donate(&id, &s.donor(0), &100_000, &10_000);
    s.donate(id, 1, 100_000);
    s.time(DEADLINE + REFUND_DELAY_SECONDS);
    let q = s.client().refund(&id, &s.donor(0));
    assert_eq!((q.share, q.income, q.payout), (100_000, 0, 98_000));
    s.client().freeze(&id);
    let q = s.client().refund(&id, &s.donor(0));
    assert_eq!((q.share, q.income, q.payout), (0, 9_800, 9_800));
    assert_eq!(
        s.client().try_refund(&id, &s.donor(0)),
        Err(Ok(Error::AlreadyRefunded))
    );
    let q = s.client().refund(&id, &s.donor(1));
    assert_eq!((q.share, q.income), (100_000, 0));
    assert_eq!(s.balance(&s.id), 0);
}

/// From the third review: unclaimed post-proof tips and the creator's own
/// reach the Vault at the sweep; pre-proof ones stay the creator's
/// claimable income.
#[test]
fn unclaimed_tips_and_creator_tips_reach_the_vault() {
    let s = Setup::new();
    let id = s.create();
    s.client().donate(&id, &s.donor(0), &100_000, &10_000);
    s.client().donate(&id, &s.cfg.creator, &100_000, &1_000);
    s.client().donate(&id, &s.donor(1), &100_000, &500);
    s.withdraw(id, 30_000);
    s.client().post_proof(&id, &s.hash(1));
    assert_eq!(s.client().income(&id), (0, 12_770, 0));
    s.client().donate(&id, &s.donor(0), &1, &3_000); // 2_940, never claimed
    s.client().donate(&id, &s.cfg.creator, &1, &3_000); // 2_940, the creator's
    s.client().donate(&id, &s.donor(1), &1, &700); // 686, claimed
    s.client().freeze(&id);
    let c = s.client().campaign(&id);
    assert_eq!(c.frozen_income, 2_940 * 2 + 686);
    assert_eq!(s.client().refund_quote(&id, &s.cfg.creator).income, 0);
    assert_eq!(s.client().refund(&id, &s.donor(1)).income, 686);
    s.time(c.frozen_at.unwrap() + REFUND_WINDOW_SECONDS);
    let vault = s.balance(&s.vault);
    let pool = s.pool(id);
    let swept = s.client().sweep(&id);
    assert_eq!(swept, pool + 2_940 * 2);
    assert_eq!(s.balance(&s.vault) - vault, swept);
    assert_eq!(s.balance(&s.id), 12_770);
    s.client().claim_income(&id);
    assert_eq!(s.balance(&s.id), 0);
}

/// Rounding can make the fee parts quoted before any is paid sum past the
/// fees held: 40 donors of 100 each, a take-out of 780 (fee 39) leaves each
/// value at 80.5, read as 80, so each counts 20 taken and is quoted 1. The
/// parts paid never pass the fees held: each refund leaves its rounding dust
/// in the pool, which lifts the later donors back to the 19.5 really taken
/// (quoted 0), and a part is capped at the fees not yet paid anyway.
#[test]
fn fee_parts_paid_never_sum_past_the_fees_held() {
    let s = Setup::new();
    let id = s.create();
    let donors: std::vec::Vec<Address> = (0..40).map(|_| s.rich()).collect();
    for d in &donors {
        s.client().donate(&id, d, &100, &0);
    }
    s.withdraw(id, 780);
    s.client().freeze(&id);
    let c = s.client().campaign(&id);
    assert_eq!(c.frozen_income, 39);
    let quoted: i128 = donors
        .iter()
        .map(|d| s.client().refund_quote(&id, d).income)
        .sum();
    assert_eq!(quoted, 40);
    let paid: i128 = donors
        .iter()
        .map(|d| s.client().refund(&id, d).income)
        .sum();
    assert!(paid <= 39, "paid {paid}");
    assert_eq!(s.client().campaign(&id).frozen_income_refunded, paid);
    s.time(c.frozen_at.unwrap() + REFUND_WINDOW_SECONDS);
    s.client().sweep(&id);
    assert_eq!(s.balance(&s.id), 0);
}

/// What one cause took in and paid out, kept by the test from the calls alone.
struct Book {
    id: u64,
    config: Config,
    gave: std::vec::Vec<i128>,
    refunded: std::vec::Vec<i128>,
    donated: i128,
    withdrawn: i128,
    /// The part of it that reached the cause wallet.
    to_cause: i128,
    /// Organizer fees and the tips' 98%, and what a claim paid of them.
    income: i128,
    /// The part of it a proof unlocked.
    unlocked: i128,
    claimed: i128,
    /// Everything this cause paid to anybody, and everything it was paid.
    paid_in: i128,
    paid_out: i128,
    refunds_began: bool,
}

/// The money rules of docs/operations/cause-v5-money-rules.md, seen from the
/// outside: three causes with their own organizers, every call in random order
/// and time, and a book kept by the test from the calls alone. After every
/// step each party's balance is the book's to the stroop, and each cause owes
/// exactly what it took in less what it paid out, so one never pays for
/// another. A take-out never passes what is left, its permit works once, none
/// goes through once refunds began, and what was taken out and refunded never
/// passes what was given, for the cause and for each donor.
#[test]
fn randomized_calls_keep_every_partys_book_to_the_stroop() {
    let mut done = [0u32; 6];
    for seed in 1..=6u64 {
        let s = Setup::new();
        let mut rng = Lcg(seed.wrapping_mul(0x9FB2_1C65_1E98_DF25) ^ 0x55);
        let donors: std::vec::Vec<Address> = (0..5).map(|_| s.rich()).collect();
        let n = donors.len();
        let mut purse = std::vec![i64::MAX as i128; n];
        let (mut vault, mut salapi) = (0i128, 0i128);
        let mut books: std::vec::Vec<Book> = (0..3)
            .map(|_| {
                let config = Config {
                    creator: Address::generate(&s.env),
                    cause_wallet: Address::generate(&s.env),
                    deadline: START + (5 + rng.below(50)) * DAY,
                    organizer_fee_bps: (rng.below(11) * 50) as u32,
                    ..s.cfg.clone()
                };
                Book {
                    id: s.create_with(&config, false),
                    config,
                    gave: std::vec![0; n],
                    refunded: std::vec![0; n],
                    donated: 0,
                    withdrawn: 0,
                    to_cause: 0,
                    income: 0,
                    unlocked: 0,
                    claimed: 0,
                    paid_in: 0,
                    paid_out: 0,
                    refunds_began: false,
                }
            })
            .collect();
        for step in 0..320u32 {
            let at = std::format!("seed {seed} step {step}");
            let b = &mut books[rng.below(3) as usize];
            let id = b.id;
            let now = s.env.ledger().timestamp();
            let refunds_open = b.refunds_began || now >= b.config.deadline + 60 * DAY;
            match rng.below(20) {
                0..=6 => {
                    let d = rng.below(n as u64) as usize;
                    let amount = (1 + rng.below(9_999)) as i128 * 10i128.pow(rng.below(7) as u32);
                    let tip = rng.below(3) as i128 * (1 + rng.below(1_000_000)) as i128;
                    if let Ok(Ok(())) = s.client().try_donate(&id, &donors[d], &amount, &tip) {
                        assert!(
                            !refunds_open && now < b.config.deadline,
                            "{at}: a gift too late"
                        );
                        purse[d] -= amount + tip;
                        vault += tip / 100;
                        salapi += tip / 100;
                        b.gave[d] += amount;
                        b.donated += amount;
                        b.income += tip - 2 * (tip / 100);
                        b.paid_in += amount + tip;
                        b.paid_out += 2 * (tip / 100);
                        done[0] += 1;
                    }
                }
                7..=11 => {
                    let left = b.donated - b.withdrawn - b.refunded.iter().sum::<i128>();
                    let gross = match rng.below(4) {
                        0 => left,
                        1 => left + 1 + rng.below(1_000) as i128,
                        2 => 1 + rng.below(200) as i128,
                        _ => left * (1 + rng.below(98) as i128) / 100,
                    };
                    let note = s.text("Rent");
                    let (permit, signature) = s.permit(id, gross, &note);
                    let take = || {
                        s.client()
                            .try_withdraw(&id, &gross, &note, &permit, &signature)
                    };
                    if let Ok(Ok(())) = take() {
                        assert!(gross > 0 && gross <= left, "{at}: took {gross} of {left}");
                        assert!(!refunds_open, "{at}: a take-out once refunds are open");
                        let organizer = gross * b.config.organizer_fee_bps as i128 / 10_000;
                        vault += gross / 100;
                        salapi += gross / 100;
                        b.withdrawn += gross;
                        b.to_cause += gross - organizer - 2 * (gross / 100);
                        b.income += organizer;
                        b.paid_out += gross - organizer;
                        done[1] += 1;
                        assert!(!matches!(take(), Ok(Ok(()))), "{at}: a permit worked twice");
                    }
                }
                12 => {
                    if let Ok(Ok(_)) = s.client().try_post_proof(&id, &s.hash(3)) {
                        assert!(b.withdrawn > 0, "{at}: a proof of nothing");
                        b.unlocked = b.income;
                    }
                }
                13 => {
                    if let Ok(Ok(paid)) = s.client().try_claim_income(&id) {
                        b.claimed += paid;
                        b.paid_out += paid;
                        assert!(
                            paid > 0 && b.claimed <= b.unlocked,
                            "{at}: claimed too much"
                        );
                        assert!(
                            !matches!(s.client().try_claim_income(&id), Ok(Ok(_))),
                            "{at}: claimed twice"
                        );
                        done[2] += 1;
                    }
                }
                14..=16 => {
                    let d = rng.below(n as u64) as usize;
                    if let Ok(Ok(q)) = s.client().try_refund(&id, &donors[d]) {
                        let cut = if s.client().campaign(&id).frozen_at.is_some() {
                            0
                        } else {
                            q.share / 100
                        };
                        assert_eq!((q.vault_fee, q.salapi_fee), (cut, cut), "{at}: refund fees");
                        assert_eq!(q.payout, q.share - 2 * cut + q.income, "{at}: payout");
                        purse[d] += q.payout;
                        vault += cut;
                        salapi += cut;
                        b.refunded[d] += q.share;
                        b.paid_out += q.share + q.income;
                        b.refunds_began = true;
                        assert!(b.refunded[d] <= b.gave[d], "{at}: more back than given");
                        assert!(
                            !matches!(s.client().try_refund(&id, &donors[d]), Ok(Ok(_))),
                            "{at}: refunded twice"
                        );
                        done[3] += 1;
                    }
                }
                17 => {
                    if let Ok(Ok(swept)) = s.client().try_sweep(&id) {
                        vault += swept;
                        b.paid_out += swept;
                        b.refunds_began = true;
                        assert!(
                            !matches!(s.client().try_sweep(&id), Ok(Ok(_))),
                            "{at}: swept twice"
                        );
                        done[4] += 1;
                    }
                }
                18 if step > 100 && rng.below(4) == 0 => {
                    if let Ok(Ok(())) = s.client().try_freeze(&id) {
                        b.refunds_began = true;
                        done[5] += 1;
                    }
                }
                _ => {
                    let longest = if step < 180 { 2 * DAY } else { 120 * DAY };
                    s.time(s.env.ledger().timestamp() + rng.below(longest));
                }
            }
            let mut all = 0;
            for b in &books {
                let taken: i128 = b.withdrawn + b.refunded.iter().sum::<i128>();
                assert!(taken <= b.donated, "{at}: took out more than was given");
                assert_eq!(b.paid_in - b.paid_out, s.owed(b.id), "{at}: cause {}", b.id);
                let wallets = (&b.config.cause_wallet, &b.config.creator);
                assert_eq!(s.balance(wallets.0), b.to_cause, "{at}: cause wallet");
                assert_eq!(s.balance(wallets.1), b.claimed, "{at}: organizer");
                all += b.paid_in - b.paid_out;
            }
            assert_eq!(s.balance(&s.id), all, "{at}: contract");
            assert_eq!(s.balance(&s.vault), vault, "{at}: Vault");
            assert_eq!(s.balance(&s.salapi), salapi, "{at}: Salapi");
            for (d, donor) in donors.iter().enumerate() {
                assert_eq!(s.balance(donor), purse[d], "{at}: donor {d}");
            }
        }
    }
    assert!(
        done.iter().all(|&count| count >= 8),
        "calls that landed: {done:?}"
    );
}
