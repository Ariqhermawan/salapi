#![no_std]

//! Salapi Cause v4.2: one-time and staged causes, gross refunds, net goals,
//! immutable payout terms, three-donor approval, and attested payouts, with
//! explicit Testnet waiver releases.
//! Version 3 is Cause v2 with the organizer fee claimed apart (owner decision
//! K14, 20 Dec 2026): a stage release pays the cause money and the 1% Vault and
//! 1% Salapi fees, and the organizer fee stays held until `claim_fee`, which
//! opens only after that stage's release. Campaign and Stage keep the v2 shape.
//! Published content is anchored by a SHA-256 digest; private documents never
//! belong in this contract.
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, xdr::ToXdr, Address,
    Bytes, BytesN, Env, String, Vec,
};

const TTL_THRESHOLD: u32 = 100_000;
const TTL_EXTEND: u32 = 500_000;
const MIN_STAGES: u32 = 2;
const MAX_STAGES: u32 = 6;
const MIN_PHOTOS: u32 = 3;
const MAX_PHOTOS: u32 = 7;
const RATINGS_REQUIRED: u32 = 3;
const REVIEW_WINDOW_SECONDS: u64 = 7 * 24 * 60 * 60;
const KYC_RELEASE_WINDOW_SECONDS: u64 = 30 * 24 * 60 * 60;
const MIN_FUNDING_DAYS: u64 = 1;
const MAX_FUNDING_DAYS: u64 = 365;
const MIN_STAGE_DAYS: u64 = 1;
const MAX_STAGE_DAYS: u64 = 730;
const FEE_BPS: u32 = 100;
const MAX_ORGANIZER_FEE_BPS: u32 = 500;
const MAX_ATTESTATION_AGE_SECONDS: u64 = 300;
const PAYOUT_ATTESTATION_DOMAIN: &str = "salapi:cause:v2:payout:1";
const KYC_ATTESTATION_DOMAIN: &str = "salapi:cause:v2:kyc:1";
const TESTNET_KYC_WAIVER_DOMAIN: &str = "salapi:cause:v2:testnet-kyc-waiver:1";
// SHA-256("Test SDF Network ; September 2015"). This gate is deliberately
// independent of the attestation's claimed network ID.
const TESTNET_NETWORK_ID: [u8; 32] = [
    0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd, 0x44,
    0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec, 0xd4, 0x72,
];
// Matches the wallet's signed balance envelope and keeps fee multiplication
// safely inside i128 before the Soroban token transfer.
const MAX_DONATION: i128 = 9_223_372_036_854_775_807;

#[derive(Clone)]
#[contracttype]
pub enum DataKey {
    Token,
    Vault,
    Salapi,
    Attestor,
    NextId,
    Campaign(u64),
    KycPassed(Address),
    Contribution(u64, Address),
    Rating(u64, u32, Address),
    UsedNonce(BytesN<32>),
    TestnetKycWaived(u64, u32, Address),
    /// When the organizer fee of a released stage was claimed (ledger time).
    FeeClaimed(u64, u32),
}

/// This exact contract-type XDR is signed by the payout attestor.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct PayoutAttestation {
    pub domain: String,
    pub network_id: BytesN<32>,
    pub contract_id: Address,
    pub campaign_id: u64,
    pub stage_index: u32,
    pub payout_wallet: Address,
    pub issued_at: u64,
    pub expires_at: u64,
    pub nonce: BytesN<32>,
}

/// A durable record that this exact payout wallet passed KYC. `verified_at`
/// comes from the authenticated Sumsub review event; `issued_at` is fresh.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct KycAttestation {
    pub domain: String,
    pub network_id: BytesN<32>,
    pub contract_id: Address,
    pub payout_wallet: Address,
    pub verified_at: u64,
    pub issued_at: u64,
    pub expires_at: u64,
    pub nonce: BytesN<32>,
}

/// Explicit Testnet-only KYC waiver. Kept separate from real Sumsub pass data
/// and bound to one campaign stage and payout wallet.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct TestnetKycWaiverAttestation {
    pub domain: String,
    pub network_id: BytesN<32>,
    pub contract_id: Address,
    pub campaign_id: u64,
    pub stage_index: u32,
    pub payout_wallet: Address,
    pub issued_at: u64,
    pub expires_at: u64,
    pub nonce: BytesN<32>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct Config {
    pub creator: Address,
    pub beneficiary: Address,
    pub token: Address,
    pub organizer_fee_bps: u32,
    pub funding_deadline: u64,
    pub recurring: bool,
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct StageTerms {
    /// Net amount the stage is intended to receive, in token stroops.
    pub amount: i128,
    pub due_date: u64,
    pub title: String,
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct Stage {
    pub amount: i128,
    pub due_date: u64,
    pub title: String,
    pub funded: i128,
    pub gross_funded: i128,
    pub vault_fee: i128,
    pub salapi_fee: i128,
    pub organizer_fee: i128,
    pub proof_hash: Option<BytesN<32>>,
    pub proof_uri: String,
    pub review_deadline: u64,
    pub ratings_count: u32,
    pub ratings_sum: u32,
    pub approved: bool,
    pub approved_at: Option<u64>,
    pub released: bool,
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub enum State {
    Funding,
    Scheduled,
    AwaitingProof,
    InReview,
    Approved,
    Refundable,
    Released,
    Closed,
    TestnetWaived,
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct Campaign {
    pub id: u64,
    pub config: Config,
    pub title: String,
    pub category: String,
    pub summary: String,
    pub metadata_uri: String,
    pub metadata_hash: BytesN<32>,
    pub photo_count: u32,
    pub created_at: u64,
    pub state: State,
    pub total: i128,
    pub net_total: i128,
    pub donor_count: u32,
    pub goal: i128,
    pub escrow: i128,
    pub stages: Vec<Stage>,
    pub current_stage: u32,
    pub funding_closed_at: Option<u64>,
    pub last_release_at: Option<u64>,
    pub review_deadline: u64,
    pub proof_hash: Option<BytesN<32>>,
    pub proof_uri: String,
    pub ratings_count: u32,
    pub ratings_sum: u32,
    pub paused: bool,
    pub unlisted: bool,
    /// Once a donor starts reclaiming, later KYC evidence cannot reopen payout.
    pub refund_started: bool,
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct Contribution {
    pub amount: i128,
    pub net_amount: i128,
    /// Net and gross allocations are aligned with Campaign.stages. Gross
    /// allocations include the fee shares that are returned if that stage fails.
    pub stages: Vec<i128>,
    pub gross_stages: Vec<i128>,
    pub refunded: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Rating {
    pub stars: u32,
    pub comment_hash: Option<BytesN<32>>,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    Missing = 1,
    InvalidTerms = 2,
    InvalidDeadline = 3,
    InvalidAmount = 4,
    FundingClosed = 5,
    InvalidState = 6,
    TooEarly = 7,
    ReviewClosed = 8,
    InvalidProof = 9,
    NotDonor = 10,
    InvalidRating = 11,
    AlreadyRated = 12,
    BelowThreshold = 13,
    RefundUnavailable = 14,
    NothingToRefund = 15,
    Arithmetic = 16,
    InvalidStages = 17,
    InvalidMetadata = 18,
    InvalidGoal = 20,
    InvalidAttestation = 21,
    AttestationAlreadyUsed = 22,
    FeeAlreadyClaimed = 23,
    NothingToClaim = 24,
}

fn touch(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
}

fn load(env: &Env, id: u64) -> Result<Campaign, Error> {
    touch(env);
    let key = DataKey::Campaign(id);
    let campaign = env.storage().persistent().get(&key).ok_or(Error::Missing)?;
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
    Ok(campaign)
}

fn save(env: &Env, campaign: &Campaign) {
    let key = DataKey::Campaign(campaign.id);
    env.storage().persistent().set(&key, campaign);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
}

fn blank_contribution(env: &Env, stage_count: u32) -> Contribution {
    let mut stages = Vec::new(env);
    let mut gross_stages = Vec::new(env);
    for _ in 0..stage_count {
        stages.push_back(0i128);
        gross_stages.push_back(0i128);
    }
    Contribution {
        amount: 0,
        net_amount: 0,
        stages,
        gross_stages,
        refunded: false,
    }
}

fn contribution(env: &Env, id: u64, donor: &Address, stage_count: u32) -> Contribution {
    let key = DataKey::Contribution(id, donor.clone());
    match env.storage().persistent().get(&key) {
        Some(value) => {
            env.storage()
                .persistent()
                .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
            value
        }
        None => blank_contribution(env, stage_count),
    }
}

fn save_contribution(env: &Env, id: u64, donor: &Address, value: &Contribution) {
    let key = DataKey::Contribution(id, donor.clone());
    env.storage().persistent().set(&key, value);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
}

fn rounded_fee(amount: i128, bps: u32) -> Result<i128, Error> {
    let product = amount
        .checked_mul(i128::from(bps))
        .ok_or(Error::Arithmetic)?;
    product
        .checked_add(5_000)
        .ok_or(Error::Arithmetic)
        .map(|value| value / 10_000)
}

fn stage_fee_allocations(
    env: &Env,
    allocations: &Vec<i128>,
    fee: i128,
    net: i128,
) -> Result<Vec<i128>, Error> {
    let mut result = Vec::new(env);
    let mut remaining_fee = fee;
    let mut remaining_net = net;
    for allocation in allocations.iter() {
        let share = if allocation == 0 {
            0
        } else if allocation == remaining_net {
            remaining_fee
        } else {
            fee.checked_mul(allocation).ok_or(Error::Arithmetic)? / net
        };
        if share < 0 || share > remaining_fee {
            return Err(Error::Arithmetic);
        }
        result.push_back(share);
        if allocation > 0 {
            remaining_net = remaining_net
                .checked_sub(allocation)
                .ok_or(Error::Arithmetic)?;
            remaining_fee = remaining_fee.checked_sub(share).ok_or(Error::Arithmetic)?;
        }
    }
    if remaining_net != 0 || remaining_fee != 0 {
        return Err(Error::Arithmetic);
    }
    Ok(result)
}

fn current_stage_start(campaign: &Campaign) -> Result<u64, Error> {
    if campaign.current_stage == 0 {
        let close = campaign
            .funding_closed_at
            .unwrap_or(campaign.config.funding_deadline);
        if campaign.config.recurring {
            let stage = campaign.stages.get(0).ok_or(Error::InvalidStages)?;
            Ok(close.max(stage.due_date))
        } else {
            Ok(close)
        }
    } else {
        let stage = campaign
            .stages
            .get(campaign.current_stage)
            .ok_or(Error::InvalidStages)?;
        Ok(campaign
            .last_release_at
            .unwrap_or(campaign.config.funding_deadline)
            .max(stage.due_date))
    }
}

fn no_proof_deadline(campaign: &Campaign) -> Result<u64, Error> {
    current_stage_start(campaign)?
        .checked_add(REVIEW_WINDOW_SECONDS)
        .ok_or(Error::Arithmetic)
}

fn effective_state(env: &Env, campaign: &Campaign) -> Result<State, Error> {
    match &campaign.state {
        State::Released | State::Closed => return Ok(campaign.state.clone()),
        _ => {}
    }
    if campaign.refund_started {
        return Ok(State::Refundable);
    }
    if campaign.escrow == 0 && campaign.total > 0 {
        return Ok(State::Released);
    }
    let now = env.ledger().timestamp();
    if let Some(_) = campaign.proof_hash {
        if campaign.ratings_count >= RATINGS_REQUIRED {
            let stage = campaign
                .stages
                .get(campaign.current_stage)
                .ok_or(Error::InvalidStages)?;
            let kyc_deadline = stage
                .approved_at
                .ok_or(Error::InvalidState)?
                .checked_add(KYC_RELEASE_WINDOW_SECONDS)
                .ok_or(Error::Arithmetic)?;
            let kyc_key = DataKey::KycPassed(campaign.config.beneficiary.clone());
            let kyc_passed_at: Option<u64> = env.storage().persistent().get(&kyc_key);
            if kyc_passed_at.is_some() {
                env.storage()
                    .persistent()
                    .extend_ttl(&kyc_key, TTL_THRESHOLD, TTL_EXTEND);
            }
            let waiver_key = DataKey::TestnetKycWaived(
                campaign.id,
                campaign.current_stage,
                campaign.config.beneficiary.clone(),
            );
            let waiver_at: Option<u64> = env.storage().persistent().get(&waiver_key);
            if waiver_at.is_some() {
                env.storage()
                    .persistent()
                    .extend_ttl(&waiver_key, TTL_THRESHOLD, TTL_EXTEND);
            }
            let real_pass_on_time =
                kyc_passed_at.map_or(false, |passed_at| passed_at <= kyc_deadline);
            let waiver_on_time = waiver_at.map_or(false, |waived_at| waived_at <= kyc_deadline);
            if now >= kyc_deadline && !real_pass_on_time && !waiver_on_time {
                return Ok(State::Refundable);
            }
            if !real_pass_on_time && waiver_on_time {
                return Ok(State::TestnetWaived);
            }
            return Ok(State::Approved);
        }
        return Ok(if now >= campaign.review_deadline {
            State::Refundable
        } else {
            State::InReview
        });
    }
    let closed = campaign.funding_closed_at.is_some()
        || campaign.net_total >= campaign.goal
        || now >= campaign.config.funding_deadline;
    if !closed {
        return Ok(State::Funding);
    }
    if now >= no_proof_deadline(campaign)? {
        return Ok(State::Refundable);
    }
    if campaign.config.recurring {
        let stage = campaign
            .stages
            .get(campaign.current_stage)
            .ok_or(Error::InvalidStages)?;
        if now < stage.due_date {
            return Ok(State::Scheduled);
        }
    }
    Ok(State::AwaitingProof)
}

fn valid_text(value: &String, min: u32, max: u32) -> bool {
    value.len() >= min && value.len() <= max
}

fn release_stage(
    env: &Env,
    id: u64,
    mut campaign: Campaign,
    stage_index: u32,
    mut stage: Stage,
) -> Result<(), Error> {
    let amount = stage.gross_funded;
    campaign.escrow = campaign
        .escrow
        .checked_sub(amount)
        .filter(|value| *value >= 0)
        .ok_or(Error::Arithmetic)?;
    stage.released = true;
    campaign.stages.set(stage_index, stage.clone());
    campaign.current_stage = campaign
        .current_stage
        .checked_add(1)
        .ok_or(Error::Arithmetic)?;
    campaign.last_release_at = Some(env.ledger().timestamp());
    campaign.proof_hash = None;
    campaign.proof_uri = String::from_str(env, "");
    campaign.review_deadline = 0;
    campaign.ratings_count = 0;
    campaign.ratings_sum = 0;
    campaign.state = if campaign.escrow == 0 || campaign.current_stage >= campaign.stages.len() {
        State::Released
    } else {
        State::Scheduled
    };
    save(env, &campaign);
    let token = token::Client::new(env, &campaign.config.token);
    let vault: Address = env
        .storage()
        .instance()
        .get(&DataKey::Vault)
        .ok_or(Error::Missing)?;
    let salapi: Address = env
        .storage()
        .instance()
        .get(&DataKey::Salapi)
        .ok_or(Error::Missing)?;
    if stage.vault_fee > 0 {
        token.transfer(&env.current_contract_address(), &vault, &stage.vault_fee);
    }
    if stage.salapi_fee > 0 {
        token.transfer(&env.current_contract_address(), &salapi, &stage.salapi_fee);
    }
    // The organizer fee leaves the escrow total here but stays in the contract
    // until claim_fee: refunds only ever read unreleased stages, so it is never
    // refundable, and the event reports 0 because nothing moved to the organizer.
    if stage.funded > 0 {
        token.transfer(
            &env.current_contract_address(),
            &campaign.config.beneficiary,
            &stage.funded,
        );
    }
    env.events().publish(
        (symbol_short!("released"), id, stage_index),
        (stage.funded, stage.vault_fee, stage.salapi_fee, 0i128),
    );
    Ok(())
}

#[contract]
pub struct CauseCampaignV3;

#[contractimpl]
impl CauseCampaignV3 {
    /// Fee destinations and asset are immutable for this deployment.
    /// The payout attestation key is immutable too; production must use a
    /// separately controlled production KYC signer, never the Sandbox key.
    pub fn __constructor(
        env: Env,
        token: Address,
        vault: Address,
        salapi: Address,
        attestor: BytesN<32>,
    ) {
        env.storage().instance().set(&DataKey::Token, &token);
        env.storage().instance().set(&DataKey::Vault, &vault);
        env.storage().instance().set(&DataKey::Salapi, &salapi);
        if attestor == BytesN::from_array(&env, &[0; 32]) {
            panic!("empty payout attestor key");
        }
        env.storage().instance().set(&DataKey::Attestor, &attestor);
        env.storage().instance().set(&DataKey::NextId, &1u64);
        touch(&env);
    }

    pub fn version() -> u32 {
        3
    }
    pub fn payout_attestation_key(env: Env) -> Result<BytesN<32>, Error> {
        touch(&env);
        env.storage()
            .instance()
            .get(&DataKey::Attestor)
            .ok_or(Error::Missing)
    }
    /// Returns the canonical XDR message that the attestor must sign.
    pub fn payout_attestation_message(env: Env, attestation: PayoutAttestation) -> Bytes {
        attestation.to_xdr(&env)
    }
    pub fn kyc_attestation_message(env: Env, attestation: KycAttestation) -> Bytes {
        attestation.to_xdr(&env)
    }
    pub fn testnet_waiver_message(env: Env, attestation: TestnetKycWaiverAttestation) -> Bytes {
        attestation.to_xdr(&env)
    }
    /// Record an attestor-signed, wallet-bound Sumsub pass. This is permissionless
    /// so the verified webhook can persist it before a donor's refund deadline.
    pub fn attest_kyc_pass(
        env: Env,
        attestation: KycAttestation,
        signature: BytesN<64>,
    ) -> Result<(), Error> {
        let now = env.ledger().timestamp();
        let latest_expiry = attestation
            .issued_at
            .checked_add(MAX_ATTESTATION_AGE_SECONDS)
            .ok_or(Error::InvalidAttestation)?;
        if attestation.domain != String::from_str(&env, KYC_ATTESTATION_DOMAIN)
            || attestation.network_id != env.ledger().network_id()
            || attestation.contract_id != env.current_contract_address()
            || attestation.payout_wallet == env.current_contract_address()
            || attestation.verified_at == 0
            || attestation.verified_at > attestation.issued_at
            || attestation.issued_at > now
            || now.saturating_sub(attestation.issued_at) > MAX_ATTESTATION_AGE_SECONDS
            || attestation.expires_at <= now
            || attestation.expires_at <= attestation.issued_at
            || attestation.expires_at > latest_expiry
            || attestation.nonce == BytesN::from_array(&env, &[0; 32])
        {
            return Err(Error::InvalidAttestation);
        }
        let nonce_key = DataKey::UsedNonce(attestation.nonce.clone());
        if env.storage().persistent().has(&nonce_key) {
            return Err(Error::AttestationAlreadyUsed);
        }
        let message = attestation.clone().to_xdr(&env);
        let attestor: BytesN<32> = env
            .storage()
            .instance()
            .get(&DataKey::Attestor)
            .ok_or(Error::Missing)?;
        env.crypto().ed25519_verify(&attestor, &message, &signature);
        let pass_key = DataKey::KycPassed(attestation.payout_wallet.clone());
        let earliest: u64 = env
            .storage()
            .persistent()
            .get(&pass_key)
            .map_or(attestation.verified_at, |current: u64| {
                current.min(attestation.verified_at)
            });
        env.storage().persistent().set(&pass_key, &earliest);
        env.storage()
            .persistent()
            .extend_ttl(&pass_key, TTL_THRESHOLD, TTL_EXTEND);
        env.storage().persistent().set(&nonce_key, &true);
        env.storage()
            .persistent()
            .extend_ttl(&nonce_key, TTL_THRESHOLD, TTL_EXTEND);
        env.events().publish(
            (symbol_short!("kycpass"), attestation.payout_wallet),
            earliest,
        );
        Ok(())
    }
    pub fn kyc_passed(env: Env, payout_wallet: Address) -> Result<Option<u64>, Error> {
        touch(&env);
        let key = DataKey::KycPassed(payout_wallet);
        let value = env.storage().persistent().get(&key);
        if value.is_some() {
            env.storage()
                .persistent()
                .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
        }
        Ok(value)
    }
    /// Record an explicit, separately attested Testnet-only KYC waiver for one
    /// approved stage. The ledger network gate prevents use on Mainnet even if
    /// a signer accidentally issues a Testnet-domain message there.
    pub fn attest_testnet_kyc_waiver(
        env: Env,
        attestation: TestnetKycWaiverAttestation,
        signature: BytesN<64>,
    ) -> Result<(), Error> {
        let testnet_id = BytesN::from_array(&env, &TESTNET_NETWORK_ID);
        let now = env.ledger().timestamp();
        let latest_expiry = attestation
            .issued_at
            .checked_add(MAX_ATTESTATION_AGE_SECONDS)
            .ok_or(Error::InvalidAttestation)?;
        if env.ledger().network_id() != testnet_id
            || attestation.domain != String::from_str(&env, TESTNET_KYC_WAIVER_DOMAIN)
            || attestation.network_id != testnet_id
            || attestation.contract_id != env.current_contract_address()
            || attestation.payout_wallet == env.current_contract_address()
            || attestation.issued_at > now
            || now.saturating_sub(attestation.issued_at) > MAX_ATTESTATION_AGE_SECONDS
            || attestation.expires_at <= now
            || attestation.expires_at <= attestation.issued_at
            || attestation.expires_at > latest_expiry
            || attestation.nonce == BytesN::from_array(&env, &[0; 32])
        {
            return Err(Error::InvalidAttestation);
        }
        let mut campaign = load(&env, attestation.campaign_id)?;
        if campaign.refund_started || campaign.current_stage != attestation.stage_index {
            return Err(Error::InvalidState);
        }
        let stage = campaign
            .stages
            .get(attestation.stage_index)
            .ok_or(Error::InvalidStages)?;
        let approved_at = stage.approved_at.ok_or(Error::InvalidState)?;
        let waiver_deadline = approved_at
            .checked_add(KYC_RELEASE_WINDOW_SECONDS)
            .ok_or(Error::Arithmetic)?;
        if !stage.approved
            || stage.ratings_count < RATINGS_REQUIRED
            || campaign.config.beneficiary != attestation.payout_wallet
            || now > waiver_deadline
        {
            return Err(Error::InvalidAttestation);
        }
        let nonce_key = DataKey::UsedNonce(attestation.nonce.clone());
        if env.storage().persistent().has(&nonce_key) {
            return Err(Error::AttestationAlreadyUsed);
        }
        let message = attestation.clone().to_xdr(&env);
        let attestor: BytesN<32> = env
            .storage()
            .instance()
            .get(&DataKey::Attestor)
            .ok_or(Error::Missing)?;
        env.crypto().ed25519_verify(&attestor, &message, &signature);
        let key = DataKey::TestnetKycWaived(
            attestation.campaign_id,
            attestation.stage_index,
            attestation.payout_wallet.clone(),
        );
        let earliest: u64 = env
            .storage()
            .persistent()
            .get(&key)
            .map_or(attestation.issued_at, |current: u64| {
                current.min(attestation.issued_at)
            });
        env.storage().persistent().set(&key, &earliest);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
        env.storage().persistent().set(&nonce_key, &true);
        env.storage()
            .persistent()
            .extend_ttl(&nonce_key, TTL_THRESHOLD, TTL_EXTEND);
        campaign.state = effective_state(&env, &campaign)?;
        save(&env, &campaign);
        env.events().publish(
            (
                symbol_short!("testwaive"),
                attestation.campaign_id,
                attestation.stage_index,
            ),
            (attestation.payout_wallet, earliest),
        );
        Ok(())
    }
    pub fn testnet_kyc_waived(
        env: Env,
        campaign_id: u64,
        stage_index: u32,
        payout_wallet: Address,
    ) -> Result<Option<u64>, Error> {
        touch(&env);
        let key = DataKey::TestnetKycWaived(campaign_id, stage_index, payout_wallet);
        let value = env.storage().persistent().get(&key);
        if value.is_some() {
            env.storage()
                .persistent()
                .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
        }
        Ok(value)
    }
    pub fn token(env: Env) -> Result<Address, Error> {
        touch(&env);
        env.storage()
            .instance()
            .get(&DataKey::Token)
            .ok_or(Error::Missing)
    }
    pub fn clock(env: Env) -> u64 {
        env.ledger().timestamp()
    }

    pub fn create(
        env: Env,
        config: Config,
        title: String,
        category: String,
        summary: String,
        metadata_uri: String,
        metadata_hash: BytesN<32>,
        photo_count: u32,
        terms: Vec<StageTerms>,
    ) -> Result<u64, Error> {
        config.creator.require_auth();
        let now = env.ledger().timestamp();
        if config.funding_deadline < now.saturating_add(MIN_FUNDING_DAYS * 24 * 60 * 60)
            || config.funding_deadline > now.saturating_add(MAX_FUNDING_DAYS * 24 * 60 * 60)
        {
            return Err(Error::InvalidDeadline);
        }
        if config.token != Self::token(env.clone())?
            || config.organizer_fee_bps > MAX_ORGANIZER_FEE_BPS
            || config.organizer_fee_bps % 50 != 0
            || config.creator == env.current_contract_address()
            || config.beneficiary == env.current_contract_address()
            || config.token == env.current_contract_address()
            || metadata_hash == BytesN::from_array(&env, &[0; 32])
        {
            return Err(Error::InvalidTerms);
        }
        if !valid_text(&title, 3, 90)
            || !valid_text(&category, 1, 40)
            || !valid_text(&summary, 40, 280)
            || !valid_text(&metadata_uri, 1, 512)
            || photo_count < MIN_PHOTOS
            || photo_count > MAX_PHOTOS
        {
            return Err(Error::InvalidMetadata);
        }
        if (!config.recurring && terms.len() != 1)
            || (config.recurring && (terms.len() < MIN_STAGES || terms.len() > MAX_STAGES))
        {
            return Err(Error::InvalidStages);
        }
        let mut stages = Vec::new(&env);
        let mut previous_due = 0u64;
        let mut total_goal = 0i128;
        for (index, term) in terms.iter().enumerate() {
            if term.amount <= 0
                || term.amount > MAX_DONATION
                || !valid_text(&term.title, 2, 40)
                || config.recurring
                    && (term.due_date < now.saturating_add(MIN_STAGE_DAYS * 24 * 60 * 60)
                        || term.due_date > now.saturating_add(MAX_STAGE_DAYS * 24 * 60 * 60)
                        || (index > 0 && term.due_date < previous_due))
                || !config.recurring && term.due_date != 0
            {
                return Err(Error::InvalidStages);
            }
            total_goal = total_goal
                .checked_add(term.amount)
                .ok_or(Error::Arithmetic)?;
            if total_goal > MAX_DONATION {
                return Err(Error::InvalidStages);
            }
            previous_due = term.due_date;
            stages.push_back(Stage {
                amount: term.amount,
                due_date: term.due_date,
                title: term.title,
                funded: 0,
                gross_funded: 0,
                vault_fee: 0,
                salapi_fee: 0,
                organizer_fee: 0,
                proof_hash: None,
                proof_uri: String::from_str(&env, ""),
                review_deadline: 0,
                ratings_count: 0,
                ratings_sum: 0,
                approved: false,
                approved_at: None,
                released: false,
            });
        }
        touch(&env);
        let id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextId)
            .ok_or(Error::Missing)?;
        let next = id.checked_add(1).ok_or(Error::Arithmetic)?;
        let campaign = Campaign {
            id,
            config,
            title,
            category,
            summary,
            metadata_uri,
            metadata_hash,
            photo_count,
            created_at: now,
            state: State::Funding,
            total: 0,
            net_total: 0,
            donor_count: 0,
            goal: total_goal,
            escrow: 0,
            stages,
            current_stage: 0,
            funding_closed_at: None,
            last_release_at: None,
            review_deadline: 0,
            proof_hash: None,
            proof_uri: String::from_str(&env, ""),
            ratings_count: 0,
            ratings_sum: 0,
            paused: false,
            unlisted: false,
            refund_started: false,
        };
        save(&env, &campaign);
        env.storage().instance().set(&DataKey::NextId, &next);
        env.events()
            .publish((symbol_short!("created"), id), campaign);
        Ok(id)
    }

    /// The whole donation is accepted when it crosses the net goal. Fees stay
    /// in escrow until a stage is approved, so a full refund remains possible.
    pub fn donate(env: Env, id: u64, donor: Address, amount: i128) -> Result<(), Error> {
        donor.require_auth();
        let mut campaign = load(&env, id)?;
        let now = env.ledger().timestamp();
        if effective_state(&env, &campaign)? != State::Funding || campaign.paused {
            return Err(Error::FundingClosed);
        }
        if amount <= 0 || amount > MAX_DONATION || donor == env.current_contract_address() {
            return Err(Error::InvalidAmount);
        }
        let vault_fee = rounded_fee(amount, FEE_BPS)?;
        let salapi_fee = rounded_fee(amount, FEE_BPS)?;
        let organizer_fee = rounded_fee(amount, campaign.config.organizer_fee_bps)?;
        let fee_total = vault_fee
            .checked_add(salapi_fee)
            .and_then(|value| value.checked_add(organizer_fee))
            .ok_or(Error::Arithmetic)?;
        let net = amount
            .checked_sub(fee_total)
            .filter(|value| *value > 0)
            .ok_or(Error::InvalidAmount)?;
        let mut allocations = Vec::new(&env);
        let mut remaining = net;
        for index in 0..campaign.stages.len() {
            let stage = campaign.stages.get(index).ok_or(Error::InvalidStages)?;
            let capacity = if index + 1 == campaign.stages.len() {
                remaining
            } else {
                stage
                    .amount
                    .checked_sub(stage.funded)
                    .filter(|value| *value >= 0)
                    .ok_or(Error::Arithmetic)?
            };
            let allocation = remaining.min(capacity);
            allocations.push_back(allocation);
            remaining = remaining.checked_sub(allocation).ok_or(Error::Arithmetic)?;
            campaign.stages.set(index, stage);
        }
        if remaining != 0 {
            return Err(Error::Arithmetic);
        }
        let vault_by_stage = stage_fee_allocations(&env, &allocations, vault_fee, net)?;
        let salapi_by_stage = stage_fee_allocations(&env, &allocations, salapi_fee, net)?;
        let organizer_by_stage = stage_fee_allocations(&env, &allocations, organizer_fee, net)?;
        let mut paid = contribution(&env, id, &donor, campaign.stages.len());
        if paid.refunded || paid.stages.len() != campaign.stages.len() {
            return Err(Error::InvalidState);
        }
        let new_donor = paid.amount == 0;
        for index in 0..campaign.stages.len() {
            let mut stage = campaign.stages.get(index).ok_or(Error::InvalidStages)?;
            let allocated = allocations.get(index).ok_or(Error::InvalidStages)?;
            let vault_part = vault_by_stage.get(index).ok_or(Error::InvalidStages)?;
            let salapi_part = salapi_by_stage.get(index).ok_or(Error::InvalidStages)?;
            let organizer_part = organizer_by_stage.get(index).ok_or(Error::InvalidStages)?;
            let fees = vault_part
                .checked_add(salapi_part)
                .and_then(|value| value.checked_add(organizer_part))
                .ok_or(Error::Arithmetic)?;
            let gross_part = allocated.checked_add(fees).ok_or(Error::Arithmetic)?;
            stage.funded = stage
                .funded
                .checked_add(allocated)
                .ok_or(Error::Arithmetic)?;
            stage.gross_funded = stage
                .gross_funded
                .checked_add(gross_part)
                .ok_or(Error::Arithmetic)?;
            stage.vault_fee = stage
                .vault_fee
                .checked_add(vault_part)
                .ok_or(Error::Arithmetic)?;
            stage.salapi_fee = stage
                .salapi_fee
                .checked_add(salapi_part)
                .ok_or(Error::Arithmetic)?;
            stage.organizer_fee = stage
                .organizer_fee
                .checked_add(organizer_part)
                .ok_or(Error::Arithmetic)?;
            let donor_net = paid.stages.get(index).ok_or(Error::InvalidStages)?;
            let donor_gross = paid.gross_stages.get(index).ok_or(Error::InvalidStages)?;
            paid.stages.set(
                index,
                donor_net.checked_add(allocated).ok_or(Error::Arithmetic)?,
            );
            paid.gross_stages.set(
                index,
                donor_gross
                    .checked_add(gross_part)
                    .ok_or(Error::Arithmetic)?,
            );
            campaign.stages.set(index, stage);
        }
        paid.amount = paid.amount.checked_add(amount).ok_or(Error::Arithmetic)?;
        paid.net_amount = paid.net_amount.checked_add(net).ok_or(Error::Arithmetic)?;
        campaign.total = campaign
            .total
            .checked_add(amount)
            .ok_or(Error::Arithmetic)?;
        if new_donor {
            campaign.donor_count = campaign
                .donor_count
                .checked_add(1)
                .ok_or(Error::Arithmetic)?;
        }
        campaign.net_total = campaign
            .net_total
            .checked_add(net)
            .ok_or(Error::Arithmetic)?;
        campaign.escrow = campaign
            .escrow
            .checked_add(amount)
            .ok_or(Error::Arithmetic)?;
        if campaign.net_total >= campaign.goal && campaign.funding_closed_at.is_none() {
            campaign.funding_closed_at = Some(now);
        }
        save(&env, &campaign);
        save_contribution(&env, id, &donor, &paid);
        token::Client::new(&env, &campaign.config.token).transfer(
            &donor,
            &env.current_contract_address(),
            &amount,
        );
        env.events().publish(
            (symbol_short!("donated"), id, donor),
            (amount, net, vault_fee, salapi_fee, organizer_fee),
        );
        Ok(())
    }

    pub fn submit_proof(env: Env, id: u64, hash: BytesN<32>, uri: String) -> Result<(), Error> {
        let mut campaign = load(&env, id)?;
        campaign.config.creator.require_auth();
        let now = env.ledger().timestamp();
        if campaign.proof_hash.is_some() {
            return Err(Error::InvalidState);
        }
        if effective_state(&env, &campaign)? != State::AwaitingProof {
            return Err(Error::InvalidState);
        }
        if now >= no_proof_deadline(&campaign)? {
            return Err(Error::ReviewClosed);
        }
        if hash == BytesN::from_array(&env, &[0; 32]) || !valid_text(&uri, 1, 512) {
            return Err(Error::InvalidProof);
        }
        if campaign.config.recurring {
            let stage = campaign
                .stages
                .get(campaign.current_stage)
                .ok_or(Error::InvalidStages)?;
            if now < stage.due_date {
                return Err(Error::TooEarly);
            }
        }
        campaign.proof_hash = Some(hash.clone());
        campaign.proof_uri = uri.clone();
        campaign.review_deadline = now
            .checked_add(REVIEW_WINDOW_SECONDS)
            .ok_or(Error::Arithmetic)?;
        campaign.ratings_count = 0;
        campaign.ratings_sum = 0;
        campaign.state = State::InReview;
        let mut stage = campaign
            .stages
            .get(campaign.current_stage)
            .ok_or(Error::InvalidStages)?;
        stage.proof_hash = Some(hash.clone());
        stage.proof_uri = uri.clone();
        stage.review_deadline = campaign.review_deadline;
        stage.ratings_count = 0;
        stage.ratings_sum = 0;
        stage.approved = false;
        stage.approved_at = None;
        campaign.stages.set(campaign.current_stage, stage);
        save(&env, &campaign);
        env.events().publish(
            (symbol_short!("proof"), id, campaign.current_stage),
            (hash, uri),
        );
        Ok(())
    }

    /// Ratings are the prototype's release gate: three distinct donors unlock
    /// payout regardless of the average star score.
    pub fn rate(
        env: Env,
        id: u64,
        donor: Address,
        stars: u32,
        comment_hash: Option<BytesN<32>>,
    ) -> Result<(), Error> {
        donor.require_auth();
        let mut campaign = load(&env, id)?;
        if effective_state(&env, &campaign)? != State::InReview {
            return Err(Error::ReviewClosed);
        }
        if stars < 1 || stars > 5 {
            return Err(Error::InvalidRating);
        }
        let key = DataKey::Rating(id, campaign.current_stage, donor.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyRated);
        }
        let paid = contribution(&env, id, &donor, campaign.stages.len());
        let staged_amount = paid
            .stages
            .get(campaign.current_stage)
            .ok_or(Error::InvalidStages)?;
        if paid.refunded || staged_amount <= 0 {
            return Err(Error::NotDonor);
        }
        env.storage().persistent().set(
            &key,
            &Rating {
                stars,
                comment_hash: comment_hash.clone(),
            },
        );
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
        campaign.ratings_count = campaign
            .ratings_count
            .checked_add(1)
            .ok_or(Error::Arithmetic)?;
        campaign.ratings_sum = campaign
            .ratings_sum
            .checked_add(stars)
            .ok_or(Error::Arithmetic)?;
        let mut stage = campaign
            .stages
            .get(campaign.current_stage)
            .ok_or(Error::InvalidStages)?;
        stage.ratings_count = campaign.ratings_count;
        stage.ratings_sum = campaign.ratings_sum;
        if campaign.ratings_count >= RATINGS_REQUIRED {
            campaign.state = State::Approved;
            stage.approved = true;
            stage.approved_at = Some(env.ledger().timestamp());
        }
        campaign.stages.set(campaign.current_stage, stage);
        save(&env, &campaign);
        env.events().publish(
            (symbol_short!("rated"), id, campaign.current_stage, donor),
            (stars, comment_hash),
        );
        Ok(())
    }

    /// Only an organizer with donor approval and a fresh, deployment-bound
    /// KYC payout attestation can execute the fixed payout.
    pub fn release(
        env: Env,
        id: u64,
        attestation: PayoutAttestation,
        signature: BytesN<64>,
    ) -> Result<(), Error> {
        let campaign = load(&env, id)?;
        campaign.config.creator.require_auth();
        let state = effective_state(&env, &campaign)?;
        if state != State::Approved && state != State::TestnetWaived {
            return Err(Error::BelowThreshold);
        }
        let stage_index = campaign.current_stage;
        let stage = campaign
            .stages
            .get(stage_index)
            .ok_or(Error::InvalidStages)?;
        if stage.released || stage.gross_funded <= 0 {
            return Err(Error::InvalidState);
        }
        let now = env.ledger().timestamp();
        let latest_expiry = attestation
            .issued_at
            .checked_add(MAX_ATTESTATION_AGE_SECONDS)
            .ok_or(Error::InvalidAttestation)?;
        if attestation.domain != String::from_str(&env, PAYOUT_ATTESTATION_DOMAIN)
            || attestation.network_id != env.ledger().network_id()
            || attestation.contract_id != env.current_contract_address()
            || attestation.campaign_id != id
            || attestation.stage_index != stage_index
            || attestation.payout_wallet != campaign.config.beneficiary
            || attestation.nonce == BytesN::from_array(&env, &[0; 32])
            || attestation.issued_at > now
            || now.saturating_sub(attestation.issued_at) > MAX_ATTESTATION_AGE_SECONDS
            || attestation.expires_at <= now
            || attestation.expires_at <= attestation.issued_at
            || attestation.expires_at > latest_expiry
        {
            return Err(Error::InvalidAttestation);
        }
        let nonce_key = DataKey::UsedNonce(attestation.nonce.clone());
        if env.storage().persistent().has(&nonce_key) {
            return Err(Error::AttestationAlreadyUsed);
        }
        let message = attestation.clone().to_xdr(&env);
        let attestor: BytesN<32> = env
            .storage()
            .instance()
            .get(&DataKey::Attestor)
            .ok_or(Error::Missing)?;
        env.crypto().ed25519_verify(&attestor, &message, &signature);
        // The payout transfers and nonce reservation commit atomically.
        env.storage().persistent().set(&nonce_key, &true);
        env.storage()
            .persistent()
            .extend_ttl(&nonce_key, TTL_THRESHOLD, TTL_EXTEND);
        release_stage(&env, id, campaign, stage_index, stage)
    }

    /// Testnet-only organizer release that records a wallet-specific waiver
    /// and pays the approved stage without requiring an attestor signature.
    pub fn release_testnet(env: Env, id: u64) -> Result<(), Error> {
        let testnet_id = BytesN::from_array(&env, &TESTNET_NETWORK_ID);
        if env.ledger().network_id() != testnet_id {
            return Err(Error::InvalidAttestation);
        }
        let campaign = load(&env, id)?;
        campaign.config.creator.require_auth();
        if campaign.refund_started || campaign.proof_hash.is_none() {
            return Err(Error::BelowThreshold);
        }
        let stage_index = campaign.current_stage;
        let stage = campaign
            .stages
            .get(stage_index)
            .ok_or(Error::InvalidStages)?;
        let approved_at = stage.approved_at.ok_or(Error::BelowThreshold)?;
        let release_deadline = approved_at
            .checked_add(KYC_RELEASE_WINDOW_SECONDS)
            .ok_or(Error::Arithmetic)?;
        if !stage.approved
            || stage.ratings_count < RATINGS_REQUIRED
            || campaign.ratings_count < RATINGS_REQUIRED
            || env.ledger().timestamp() > release_deadline
        {
            return Err(Error::BelowThreshold);
        }
        if stage.released || stage.gross_funded <= 0 {
            return Err(Error::InvalidState);
        }

        let payout_wallet = campaign.config.beneficiary.clone();
        let waiver_key = DataKey::TestnetKycWaived(id, stage_index, payout_wallet.clone());
        let now = env.ledger().timestamp();
        let waived_at: u64 = env
            .storage()
            .persistent()
            .get(&waiver_key)
            .map_or(now, |current: u64| current.min(now));
        env.storage().persistent().set(&waiver_key, &waived_at);
        env.storage()
            .persistent()
            .extend_ttl(&waiver_key, TTL_THRESHOLD, TTL_EXTEND);
        env.events().publish(
            (symbol_short!("testwaive"), id, stage_index),
            (payout_wallet, waived_at),
        );

        release_stage(&env, id, campaign, stage_index, stage)
    }

    pub fn refund(env: Env, id: u64, donor: Address) -> Result<(), Error> {
        donor.require_auth();
        let mut campaign = load(&env, id)?;
        if effective_state(&env, &campaign)? != State::Refundable {
            return Err(Error::RefundUnavailable);
        }
        let mut paid = contribution(&env, id, &donor, campaign.stages.len());
        if paid.amount <= 0 || paid.refunded {
            return Err(Error::NothingToRefund);
        }
        let mut refundable = 0i128;
        for index in campaign.current_stage..paid.gross_stages.len() {
            refundable = refundable
                .checked_add(paid.gross_stages.get(index).ok_or(Error::InvalidStages)?)
                .ok_or(Error::Arithmetic)?;
        }
        if refundable <= 0 {
            return Err(Error::NothingToRefund);
        }
        campaign.escrow = campaign
            .escrow
            .checked_sub(refundable)
            .filter(|value| *value >= 0)
            .ok_or(Error::Arithmetic)?;
        paid.refunded = true;
        campaign.refund_started = true;
        campaign.state = if campaign.escrow == 0 {
            State::Closed
        } else {
            State::Refundable
        };
        save(&env, &campaign);
        save_contribution(&env, id, &donor, &paid);
        token::Client::new(&env, &campaign.config.token).transfer(
            &env.current_contract_address(),
            &donor,
            &refundable,
        );
        env.events()
            .publish((symbol_short!("refunded"), id, donor), refundable);
        Ok(())
    }

    pub fn close_empty(env: Env, id: u64) -> Result<(), Error> {
        let mut campaign = load(&env, id)?;
        if campaign.total != 0 || effective_state(&env, &campaign)? != State::Refundable {
            return Err(Error::RefundUnavailable);
        }
        campaign.state = State::Closed;
        save(&env, &campaign);
        env.events().publish((symbol_short!("closed"), id), ());
        Ok(())
    }

    pub fn edit_metadata(
        env: Env,
        id: u64,
        title: String,
        category: String,
        summary: String,
        metadata_uri: String,
        metadata_hash: BytesN<32>,
        photo_count: u32,
    ) -> Result<(), Error> {
        let mut campaign = load(&env, id)?;
        campaign.config.creator.require_auth();
        if effective_state(&env, &campaign)? != State::Funding {
            return Err(Error::InvalidState);
        }
        if !valid_text(&title, 3, 90)
            || !valid_text(&category, 1, 40)
            || !valid_text(&summary, 40, 280)
            || !valid_text(&metadata_uri, 1, 512)
            || metadata_hash == BytesN::from_array(&env, &[0; 32])
            || photo_count < MIN_PHOTOS
            || photo_count > MAX_PHOTOS
        {
            return Err(Error::InvalidMetadata);
        }
        campaign.title = title;
        campaign.category = category;
        campaign.summary = summary;
        campaign.metadata_uri = metadata_uri;
        campaign.metadata_hash = metadata_hash.clone();
        campaign.photo_count = photo_count;
        save(&env, &campaign);
        env.events()
            .publish((symbol_short!("edited"), id), metadata_hash);
        Ok(())
    }

    /// One-time goals can move while funding is still open. If existing net
    /// donations already meet a lowered goal, close funding in this call.
    pub fn update_goal(env: Env, id: u64, amount: i128) -> Result<(), Error> {
        let mut campaign = load(&env, id)?;
        campaign.config.creator.require_auth();
        if campaign.config.recurring
            || effective_state(&env, &campaign)? != State::Funding
            || campaign.funding_closed_at.is_some()
        {
            return Err(Error::InvalidState);
        }
        if amount <= 0 || amount > MAX_DONATION {
            return Err(Error::InvalidGoal);
        }
        let mut stage = campaign.stages.get(0).ok_or(Error::InvalidStages)?;
        stage.amount = amount;
        campaign.stages.set(0, stage);
        campaign.goal = amount;
        if campaign.net_total >= amount {
            campaign.funding_closed_at = Some(env.ledger().timestamp());
        }
        save(&env, &campaign);
        env.events().publish((symbol_short!("goal"), id), amount);
        Ok(())
    }

    pub fn set_paused(env: Env, id: u64, paused: bool) -> Result<(), Error> {
        let mut campaign = load(&env, id)?;
        campaign.config.creator.require_auth();
        if effective_state(&env, &campaign)? != State::Funding {
            return Err(Error::InvalidState);
        }
        campaign.paused = paused;
        save(&env, &campaign);
        env.events().publish((symbol_short!("paused"), id), paused);
        Ok(())
    }

    pub fn set_unlisted(env: Env, id: u64, unlisted: bool) -> Result<(), Error> {
        let mut campaign = load(&env, id)?;
        campaign.config.creator.require_auth();
        if campaign.state == State::Released || campaign.state == State::Closed {
            return Err(Error::InvalidState);
        }
        campaign.unlisted = unlisted;
        save(&env, &campaign);
        env.events()
            .publish((symbol_short!("unlisted"), id), unlisted);
        Ok(())
    }

    pub fn end(env: Env, id: u64) -> Result<(), Error> {
        let mut campaign = load(&env, id)?;
        campaign.config.creator.require_auth();
        if effective_state(&env, &campaign)? != State::Funding {
            return Err(Error::InvalidState);
        }
        campaign.funding_closed_at = Some(env.ledger().timestamp());
        campaign.state = State::AwaitingProof;
        save(&env, &campaign);
        env.events()
            .publish((symbol_short!("ended"), id), campaign.funding_closed_at);
        Ok(())
    }

    /// Pays a released stage's organizer fee to the creator, once. The cause
    /// money must leave first (owner decision: funds before fee), so a stage
    /// that is not released, or has no fee, has nothing to claim.
    pub fn claim_fee(env: Env, id: u64, stage_index: u32) -> Result<(), Error> {
        let campaign = load(&env, id)?;
        campaign.config.creator.require_auth();
        let stage = campaign
            .stages
            .get(stage_index)
            .ok_or(Error::InvalidStages)?;
        if !stage.released {
            return Err(Error::InvalidState);
        }
        if stage.organizer_fee <= 0 {
            return Err(Error::NothingToClaim);
        }
        let key = DataKey::FeeClaimed(id, stage_index);
        if env.storage().persistent().has(&key) {
            return Err(Error::FeeAlreadyClaimed);
        }
        let now = env.ledger().timestamp();
        env.storage().persistent().set(&key, &now);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
        token::Client::new(&env, &campaign.config.token).transfer(
            &env.current_contract_address(),
            &campaign.config.creator,
            &stage.organizer_fee,
        );
        env.events().publish(
            (symbol_short!("feeclaim"), id, stage_index),
            stage.organizer_fee,
        );
        Ok(())
    }

    /// When each stage's organizer fee was claimed, aligned with the stages;
    /// None while it is unclaimed (or the stage is unreleased or has no fee).
    pub fn fee_claims(env: Env, id: u64) -> Result<Vec<Option<u64>>, Error> {
        let campaign = load(&env, id)?;
        let mut claims = Vec::new(&env);
        for index in 0..campaign.stages.len() {
            let key = DataKey::FeeClaimed(id, index);
            let claimed: Option<u64> = env.storage().persistent().get(&key);
            if claimed.is_some() {
                env.storage()
                    .persistent()
                    .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
            }
            claims.push_back(claimed);
        }
        Ok(claims)
    }

    pub fn campaign(env: Env, id: u64) -> Result<Campaign, Error> {
        let mut campaign = load(&env, id)?;
        campaign.state = effective_state(&env, &campaign)?;
        Ok(campaign)
    }
    pub fn contribution(env: Env, id: u64, donor: Address) -> Result<Contribution, Error> {
        let campaign = load(&env, id)?;
        Ok(contribution(&env, id, &donor, campaign.stages.len()))
    }
    pub fn rating(env: Env, id: u64, stage: u32, donor: Address) -> Result<Option<Rating>, Error> {
        load(&env, id)?;
        touch(&env);
        Ok(env
            .storage()
            .persistent()
            .get(&DataKey::Rating(id, stage, donor)))
    }
    pub fn campaigns(env: Env, before: u64, limit: u32) -> Result<Vec<Campaign>, Error> {
        touch(&env);
        if limit == 0 || limit > 20 {
            return Err(Error::InvalidTerms);
        }
        let next: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextId)
            .ok_or(Error::Missing)?;
        let mut cursor = if before == 0 { next } else { before.min(next) };
        let mut page = Vec::new(&env);
        while cursor > 1 && page.len() < limit {
            cursor -= 1;
            let mut campaign = load(&env, cursor)?;
            campaign.state = effective_state(&env, &campaign)?;
            page.push_back(campaign);
        }
        Ok(page)
    }
}

mod test;
