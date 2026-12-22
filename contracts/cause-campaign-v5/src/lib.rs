#![no_std]

//! Salapi Cause v5 (`version()` 5): withdraw any time, the owner decisions of
//! 13 and 20 Dec 2026 (docs/product/plan-v42.md row 93, "Pencairan Cause:
//! tarik kapan saja"). No stages, no recurring; one admin key that can only
//! freeze (last point below).
//!
//! - Creating needs a fresh attestor signature bound to the creator, the
//!   cause wallet and the first metadata hash: a Sumsub pass, or the explicit
//!   Testnet waiver, which only a Testnet ledger accepts. Later metadata edits
//!   need only the creator, as in Cause v2/v3.
//! - Donations stay open until the deadline and may pass the goal. A tip pays
//!   1% Disaster Vault and 1% Salapi at once (the tip router's 1% + 1%, but
//!   rounded down like every fee here); the rest is held as the organizer's
//!   income.
//! - The creator takes out any amount of what was never taken out, any time
//!   before refunds open, with a note of at most 140 characters and no proof.
//!   Each take-out also needs a fresh attestor signature over the cause, its
//!   withdrawal index, the amount and the note's SHA-256 (row 93: "Syarat
//!   itu ditegakkan lewat izin penarikan bertanda tangan server (attestation)
//!   yang diverifikasi kontrak"), so the server can stop take-outs by
//!   refusing to sign.
//!   Each take-out pays 1% to the Vault and 1% to Salapi, holds the organizer
//!   fee as income, and sends the rest to the cause's own wallet.
//! - A proof unlocks all held income (fees and tips so far) for
//!   `claim_income`, which pays the creator. Proofs close with the refund
//!   window, so unproven income cannot dodge the sweep.
//! - From 60 days after the deadline each donor reclaims, once, their part of
//!   the pool (what was never taken out), less 1% Vault and 1% Salapi. The part
//!   is measured in shares, like a vault: a gift buys shares at the pool's
//!   current value, so a take-out only shrinks the gifts that were in the pool
//!   when it happened, and a later donor never pays for an earlier one. A
//!   take-out that leaves less than `DUST` stroops ends the share epoch: older
//!   shares are worth 0 and new gifts start fresh. Past 2^40 shares per stroop
//!   every share is halved in bulk (lazily for donors), so shares never
//!   overflow however many take-outs run. After one year anyone can
//!   `sweep` the unclaimed rest and any income still held (never proven) to
//!   the Vault.
//! - The admin (Ariq, 20 Dec 2026: a dedicated key, apart from the attestor)
//!   may `freeze` a reported cause, once and for good. Gifts, take-outs and
//!   proofs stop; refunds open at once for one year with no cut. Of the
//!   income still held (never proven), each held tip goes back to the donor
//!   who gave it, and each organizer fee goes to the donors whose money its
//!   take-out took, in proportion to their pool share at that moment (Ariq,
//!   21 Dec 2026). The creator's own part of either goes to the Vault at the
//!   sweep. Income already claimable (proven) stays the creator's (Ariq, 21
//!   Dec 2026). The admin moves no money.
//!
//! Amounts are token stroops. Fees round down; the cause wallet or the donor
//! gets the remainder. Published content is anchored by SHA-256 digests;
//! private documents never belong in this contract.
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, xdr::ToXdr, Address,
    Bytes, BytesN, Env, IntoVal, String, TryFromVal, Val, Vec, U256,
};

/// Data entries (Campaign, Donor, Proof, Rating) extend to `TTL_EXTEND`
/// whenever a call reads or writes one below `TTL_THRESHOLD`. The threshold
/// sits above Testnet's minimum persistent TTL (120,960 ledgers), so a new
/// entry is extended at birth instead of archiving 7 days later. The
/// review's estimate for the costliest user call (`rate`, which writes and
/// extends several entries) is about 1 Testnet XLM, under the fee sponsor's
/// 2.5 XLM cap. Instance and code are never extended by a user call (see
/// `extend_instance_and_code`).
const TTL_THRESHOLD: u32 = 150_000;
const TTL_EXTEND: u32 = 500_000;
const DAY: u64 = 24 * 60 * 60;
const MIN_FUNDING_DAYS: u64 = 1;
const MAX_FUNDING_DAYS: u64 = 365;
/// Refunds open 60 days after the deadline (Ariq, 13 Dec 2026; replaced 90).
const REFUND_DELAY_SECONDS: u64 = 60 * DAY;
/// Donors have one year from refund open to claim (Ariq, 13 Dec 2026).
const REFUND_WINDOW_SECONDS: u64 = 365 * DAY;
const MIN_PHOTOS: u32 = 3;
const MAX_PHOTOS: u32 = 7;
/// 1% each to the Disaster Vault and Salapi.
const FEE_BPS: u32 = 100;
const MAX_ORGANIZER_FEE_BPS: u32 = 500;
const MAX_NOTE_CHARS: usize = 140;
/// The UTF-8 bytes of 140 four-byte characters.
const MAX_NOTE_BYTES: usize = MAX_NOTE_CHARS * 4;
/// Every attestation, as in Cause v2/v3: issued at most 5 minutes ago and
/// expiring at most 5 minutes after it was issued, so a signed permission
/// cannot sit around.
const MAX_ATTESTATION_AGE_SECONDS: u64 = 300;
/// Used nonces live in temporary storage for 1,000 ledgers (over an hour),
/// far past the 5-minute window; a replay after that fails the window.
const NONCE_TTL: u32 = 1_000;
/// A take-out that leaves less than this in the pool (0.00001 USDC) ends the
/// share epoch, so share counts never balloon over a few stroops. The dust
/// goes to the Vault at the sweep.
const DUST: i128 = 100;
/// After a take-out, shares above this many per stroop of pool are halved
/// `k` times at once (`share_shift`), so a long run of take-outs never
/// overflows. Donors catch up lazily in `sync`.
const MAX_SHARES_PER_STROOP: i128 = 1 << 40;
const MAX_PAGE: u32 = 20;
const CREATE_ATTESTATION_DOMAIN: &str = "salapi:cause:v5:create:1";
const WITHDRAW_ATTESTATION_DOMAIN: &str = "salapi:cause:v5:withdraw:1";
// SHA-256("Test SDF Network ; September 2015"), as in Cause v2/v3.
const TESTNET_NETWORK_ID: [u8; 32] = [
    0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd, 0x44,
    0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec, 0xd4, 0x72,
];
const MAX_DONATION: i128 = 9_223_372_036_854_775_807;

#[derive(Clone)]
#[contracttype]
pub enum DataKey {
    Token,
    Vault,
    Salapi,
    Attestor,
    Admin,
    NextId,
    Campaign(u64),
    Donor(u64, Address),
    Rating(u64, Address),
    Proof(u64, u32),
    UsedNonce(BytesN<32>),
}

/// The attestor signs this exact contract-type XDR when the creator may open a
/// cause: a Sumsub pass, or (`testnet_waiver`) the explicit Testnet waiver.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct CreateAttestation {
    pub domain: String,
    pub network_id: BytesN<32>,
    pub contract_id: Address,
    pub creator: Address,
    pub cause_wallet: Address,
    pub metadata_hash: BytesN<32>,
    pub testnet_waiver: bool,
    pub issued_at: u64,
    pub expires_at: u64,
    pub nonce: BytesN<32>,
}

/// The attestor signs this exact contract-type XDR to permit one take-out.
/// `note_hash` is SHA-256 of the note's UTF-8 bytes.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct WithdrawAttestation {
    pub domain: String,
    pub network_id: BytesN<32>,
    pub contract_id: Address,
    pub campaign_id: u64,
    pub gross: i128,
    /// Must equal the cause's `withdrawal_count`, so permits apply in order
    /// and parallel permits cannot get around a cumulative server limit.
    pub withdrawal_index: u32,
    pub note_hash: BytesN<32>,
    pub issued_at: u64,
    pub expires_at: u64,
    pub nonce: BytesN<32>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct Config {
    pub creator: Address,
    /// Where take-outs go: the cause's own account, created by the server. The
    /// contract treats it as any address, so it may even equal the creator.
    pub cause_wallet: Address,
    pub token: Address,
    pub organizer_fee_bps: u32,
    /// Display only: donations may pass it.
    pub goal: i128,
    /// `end` moves it to the moment donations were closed early.
    pub deadline: u64,
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub enum State {
    Open,
    Paused,
    /// Donations closed; take-outs continue until refunds open.
    Ended,
    Refunding,
    /// The refund window is over (or the cause was swept).
    Closed,
    /// Frozen by the admin: refunds are open with no cut. Once the year of
    /// refunds is over (or the cause is swept) the state reads `Closed`;
    /// `frozen_at` keeps the mark.
    Frozen,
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
    /// Created under the Testnet waiver, not a Sumsub pass.
    pub kyc_waived: bool,
    /// Live in getters; as of the last write in storage.
    pub state: State,
    /// Every donation, tips excluded: the refund base.
    pub donated: i128,
    pub donor_count: u32,
    /// Gross tips.
    pub tips: i128,
    /// Gross taken out; `donated - withdrawn` was never taken out.
    pub withdrawn: i128,
    pub withdrawal_count: u32,
    /// Refund shares outstanding in the current epoch.
    pub shares: i128,
    /// Bumped when a take-out leaves less than `DUST`: older shares are worth 0.
    pub share_epoch: u32,
    /// How many times every share has been halved (see `MAX_SHARES_PER_STROOP`).
    pub share_shift: u32,
    /// Pool dust left when an epoch ended. No share can claim it, the creator
    /// cannot take it out, and `sweep` sends it to the Vault.
    pub forfeited: i128,
    /// Organizer fees and net tips waiting for a proof.
    pub income_held: i128,
    /// The organizer fees within `income_held`. A proof moves them to the
    /// creator and restarts at 0; after a freeze they cap the fee parts paid.
    pub fee_held: i128,
    /// Pool money the take-outs since the latest proof took (their gross
    /// plus any dust an epoch end forfeited): `fee_held` is the fee on it.
    pub fee_base: i128,
    /// The fee parts of frozen refunds paid so far, never past `fee_held`.
    pub fee_refunded: i128,
    /// The pool at the latest proof: a donor last seen before it restarts
    /// their fee count from their value then (`settle`).
    pub proof_mark: PoolMark,
    pub income_claimable: i128,
    pub income_claimed: i128,
    pub proof_count: u32,
    pub last_proof_at: Option<u64>,
    pub ratings_count: u32,
    pub ratings_sum: u32,
    /// Gross refund shares claimed (each includes its 1% + 1% cut).
    pub refunded: i128,
    /// What `sweep` moved to the Vault: unclaimed refunds plus held income.
    pub swept: i128,
    pub swept_at: Option<u64>,
    /// When the admin froze the cause; refunds run one year from then.
    pub frozen_at: Option<u64>,
    pub frozen_ledger: Option<u32>,
    /// Held income `freeze` set aside for the donors: their own held tips and
    /// the fee parts on their taken money (`settle`).
    pub frozen_income: i128,
    /// How much of `frozen_income` donors have taken; `sweep` sends the rest.
    pub frozen_income_refunded: i128,
    pub paused: bool,
    pub unlisted: bool,
}

/// The pool, its shares, epoch and halvings at one moment.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct PoolMark {
    pub pool: i128,
    pub shares: i128,
    pub epoch: u32,
    pub shift: u32,
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct Donor {
    /// Donations, tips excluded, never reduced: for ratings, display and a
    /// frozen cause's income split, not for the pool refund.
    pub total: i128,
    pub tips: i128,
    /// The gross refund share claimed; 0 until claimed.
    pub refunded: i128,
    /// The part of a frozen cause's income claimed; 0 until claimed.
    pub income_refunded: i128,
    /// Pool money take-outs took from this donor since the last proof seen
    /// (see `settle`): on a freeze the donor gets the organizer fee on it.
    pub fee_taken: i128,
    /// This donor's pool value when last settled.
    pub value_mark: i128,
    /// This donor's own held tips (the 98% kept) since the last proof seen.
    /// On a freeze they come back to this donor (Ariq, 21 Dec 2026); a
    /// proof makes them claimable by the creator instead.
    pub tips_held: i128,
    /// The cause's `proof_count` when `fee_taken` and `tips_held` were last
    /// brought up to date (see `settle`).
    pub proof_seen: u32,
    /// Refund shares, valid only while `epoch` is the cause's `share_epoch`,
    /// in units of `shift` halvings (`sync` brings them up to date).
    pub shares: i128,
    pub epoch: u32,
    pub shift: u32,
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct Proof {
    pub hash: BytesN<32>,
    pub posted_at: u64,
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct Rating {
    pub stars: u32,
    pub comment_hash: Option<BytesN<32>>,
}

/// A donor's refund: `share` is the gross pool part, `income` the part of a
/// frozen cause's held income (never cut), `payout` what reaches the donor:
/// `share - vault_fee - salapi_fee + income`.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct RefundQuote {
    pub share: i128,
    pub vault_fee: i128,
    pub salapi_fee: i128,
    pub income: i128,
    pub payout: i128,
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
    RatingClosed = 8,
    InvalidProof = 9,
    NotDonor = 10,
    InvalidRating = 11,
    AlreadyRated = 12,
    OrganizerCannotRate = 13,
    RefundUnavailable = 14,
    NothingToRefund = 15,
    Arithmetic = 16,
    InsufficientFunds = 17,
    InvalidMetadata = 18,
    InvalidNote = 19,
    InvalidGoal = 20,
    InvalidAttestation = 21,
    AttestationAlreadyUsed = 22,
    AlreadyRefunded = 23,
    NothingToClaim = 24,
    WithdrawalsClosed = 25,
    AlreadySwept = 26,
    NoWithdrawal = 27,
    ProofsClosed = 28,
    AlreadyFrozen = 29,
}

/// Only the constructor calls this, so the deployer pays, up to the
/// network's maximum TTL so a missed keeper day cannot archive the contract.
/// No user call
/// extends the instance: `instance().extend_ttl` also extends the WASM code,
/// which costs tens of Testnet XLM (about 45 XLM measured for Cause v2), far
/// over the fee sponsor's 2.5 XLM cap. The first user write below the
/// threshold would then fail for everyone, as Tip did on 15-16 Dec 2026
/// (docs/operations/contract-ttl.md). The daily keeper
/// (web/lib/server/contractTtl.ts) keeps instance and code alive instead,
/// with a v5 entry added on the day of deploy.
fn extend_instance_and_code(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage().instance().extend_ttl(max, max);
}

fn read<V: TryFromVal<Env, Val>>(env: &Env, key: &DataKey) -> Option<V> {
    let value = env.storage().persistent().get(key);
    if value.is_some() {
        env.storage()
            .persistent()
            .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND);
    }
    value
}

fn write<V: IntoVal<Env, Val>>(env: &Env, key: &DataKey, value: &V) {
    env.storage().persistent().set(key, value);
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND);
}

fn address(env: &Env, key: DataKey) -> Result<Address, Error> {
    env.storage().instance().get(&key).ok_or(Error::Missing)
}

fn load(env: &Env, id: u64) -> Result<Campaign, Error> {
    read(env, &DataKey::Campaign(id)).ok_or(Error::Missing)
}

fn save(env: &Env, campaign: &mut Campaign) {
    campaign.state = effective_state(env, campaign);
    write(env, &DataKey::Campaign(campaign.id), campaign);
}

fn donor_record(env: &Env, id: u64, donor: &Address) -> Donor {
    read(env, &DataKey::Donor(id, donor.clone())).unwrap_or(Donor {
        total: 0,
        tips: 0,
        refunded: 0,
        income_refunded: 0,
        fee_taken: 0,
        value_mark: 0,
        tips_held: 0,
        proof_seen: 0,
        shares: 0,
        epoch: 0,
        shift: 0,
    })
}

/// A donor's shares in the units of `epoch` and `shift`: zero for an ended
/// epoch, else halved once for every halving since the donor's last touch.
/// Floor rounding keeps the donors' shares within the cause total, so refunds
/// stay within the pool and the rounding dust goes to the sweep.
fn shares_at(donor: &Donor, epoch: u32, shift: u32) -> i128 {
    if donor.epoch != epoch {
        return 0;
    }
    let k = shift.saturating_sub(donor.shift);
    if k >= 127 {
        0
    } else {
        donor.shares >> k
    }
}

/// Brings a donor's shares into the cause's current units.
fn sync(campaign: &Campaign, donor: &mut Donor) {
    donor.shares = shares_at(donor, campaign.share_epoch, campaign.share_shift);
    donor.epoch = campaign.share_epoch;
    donor.shift = campaign.share_shift;
}

/// What `shares` of `all` are worth in `pool`, rounded down: the uncut refund.
fn value_of(env: &Env, pool: i128, shares: i128, all: i128) -> Result<i128, Error> {
    if shares <= 0 || all <= 0 {
        return Ok(0);
    }
    mul_div(env, pool, shares, all)
}

/// Syncs a donor's shares and counts the pool money take-outs took from them
/// since they were last settled: the drop in their pool value. Gifts and
/// refunds by others never lower it (both round in the stayers' favour), the
/// donor's own gifts and refunds re-mark it, so only take-outs (and an epoch's
/// forfeited dust) do. Each organizer fee is charged on its take-out's gross,
/// and the take-out takes from every donor in proportion to their pool share,
/// so the fee on a donor's taken money is their part of the held fees (Ariq,
/// 21 Dec 2026). A proof makes everything before it the creator's: a donor
/// last seen before the latest proof restarts from their value at that proof,
/// which the snapshot in `Campaign` gives because their shares have not
/// changed since. Idempotent.
fn settle(env: &Env, campaign: &Campaign, donor: &mut Donor) -> Result<(), Error> {
    if donor.proof_seen != campaign.proof_count {
        let mark = &campaign.proof_mark;
        let shares = shares_at(donor, mark.epoch, mark.shift);
        donor.value_mark = value_of(env, mark.pool, shares, mark.shares)?;
        donor.fee_taken = 0;
        donor.tips_held = 0;
        donor.proof_seen = campaign.proof_count;
    }
    sync(campaign, donor);
    let now = value_of(env, pool(campaign)?, donor.shares, campaign.shares)?;
    if donor.value_mark > now {
        donor.fee_taken = add(donor.fee_taken, sub(donor.value_mark, now)?)?;
    }
    donor.value_mark = now;
    Ok(())
}

/// A settled donor's part of the held organizer fees: `fee_held` in the
/// proportion of the money take-outs took from them to all they took, rounded
/// down. Each take-out's fee is charged at one rate on what it took, so this
/// is the fee on the donor's taken money (exact for the reviewer's case), and
/// the parts sum to at most `fee_held` as long as the donors' counted losses
/// sum to at most `fee_base`; their per-donor rounding can break that by a
/// few stroops, so a part is also capped at what is left unpaid.
fn fee_part(env: &Env, campaign: &Campaign, donor: &Donor) -> Result<i128, Error> {
    if donor.fee_taken <= 0 || campaign.fee_base <= 0 {
        return Ok(0);
    }
    let owed = mul_div(env, donor.fee_taken, campaign.fee_held, campaign.fee_base)?;
    Ok(owed
        .min(sub(campaign.fee_held, campaign.fee_refunded)?)
        .max(0))
}

/// Never taken out, refunded or forfeited: what the current shares split.
/// Income moved by a freeze is kept apart (see `quote`).
fn pool(campaign: &Campaign) -> Result<i128, Error> {
    sub(
        sub(
            sub(campaign.donated, campaign.withdrawn)?,
            campaign.refunded,
        )?,
        campaign.forfeited,
    )
}

/// `a * b / c`, rounded down, through 256 bits so the product never overflows.
fn mul_div(env: &Env, a: i128, b: i128, c: i128) -> Result<i128, Error> {
    if a < 0 || b < 0 || c <= 0 {
        return Err(Error::Arithmetic);
    }
    let wide = |value: i128| U256::from_u128(env, value as u128);
    wide(a)
        .mul(&wide(b))
        .div(&wide(c))
        .to_u128()
        .and_then(|value| i128::try_from(value).ok())
        .ok_or(Error::Arithmetic)
}

/// `amount * bps / 10_000`, rounded down.
fn fee(amount: i128, bps: u32) -> Result<i128, Error> {
    amount
        .checked_mul(i128::from(bps))
        .map(|value| value / 10_000)
        .ok_or(Error::Arithmetic)
}

fn sub(a: i128, b: i128) -> Result<i128, Error> {
    a.checked_sub(b).ok_or(Error::Arithmetic)
}

fn add(a: i128, b: i128) -> Result<i128, Error> {
    a.checked_add(b).ok_or(Error::Arithmetic)
}

// The deadline is at most a year ahead of a real ledger time, so these never saturate.
fn refund_open(campaign: &Campaign) -> u64 {
    match campaign.frozen_at {
        // A freeze opens refunds at once, even inside a normal refund window.
        Some(frozen_at) => frozen_at,
        None => campaign
            .config
            .deadline
            .saturating_add(REFUND_DELAY_SECONDS),
    }
}

fn refund_close(campaign: &Campaign) -> u64 {
    refund_open(campaign).saturating_add(REFUND_WINDOW_SECONDS)
}

fn effective_state(env: &Env, campaign: &Campaign) -> State {
    let now = env.ledger().timestamp();
    if campaign.swept_at.is_some() || now >= refund_close(campaign) {
        State::Closed
    } else if campaign.frozen_at.is_some() {
        State::Frozen
    } else if now >= refund_open(campaign) {
        State::Refunding
    } else if now >= campaign.config.deadline {
        State::Ended
    } else if campaign.paused {
        State::Paused
    } else {
        State::Open
    }
}

/// Before the deadline and not frozen: when the creator may still manage.
fn require_open(env: &Env, campaign: &Campaign) -> Result<(), Error> {
    match effective_state(env, campaign) {
        State::Open | State::Paused => Ok(()),
        _ => Err(Error::InvalidState),
    }
}

fn valid_text(value: &String, min: u32, max: u32) -> bool {
    value.len() >= min && value.len() <= max
}

fn valid_metadata(
    env: &Env,
    title: &String,
    category: &String,
    summary: &String,
    metadata_uri: &String,
    metadata_hash: &BytesN<32>,
    photo_count: u32,
) -> bool {
    valid_text(title, 3, 90)
        && valid_text(category, 1, 40)
        && valid_text(summary, 40, 280)
        && valid_text(metadata_uri, 1, 512)
        && *metadata_hash != BytesN::from_array(env, &[0; 32])
        && (MIN_PHOTOS..=MAX_PHOTOS).contains(&photo_count)
}

/// SHA-256 of a note of 1 to 140 Unicode characters (code points, not bytes),
/// valid UTF-8, not blank; `None` for any other note.
fn note_hash(env: &Env, note: &String) -> Option<BytesN<32>> {
    let len = note.len() as usize;
    if len == 0 || len > MAX_NOTE_BYTES {
        return None;
    }
    let mut buffer = [0u8; MAX_NOTE_BYTES];
    note.copy_into_slice(&mut buffer[..len]);
    let text = core::str::from_utf8(&buffer[..len]).ok()?;
    if text.trim().is_empty() || text.chars().count() > MAX_NOTE_CHARS {
        return None;
    }
    Some(
        env.crypto()
            .sha256(&Bytes::from_slice(env, &buffer[..len]))
            .to_bytes(),
    )
}

/// The checks every attestation shares (v3's scheme): the time window, a
/// single-use non-zero nonce and the attestor's ed25519 signature over
/// `message`. The nonce entry outlives the 5-minute window (`NONCE_TTL`), and
/// a replay after it lapses fails the window anyway.
fn verify_signed(
    env: &Env,
    issued_at: u64,
    expires_at: u64,
    nonce: &BytesN<32>,
    message: &Bytes,
    signature: &BytesN<64>,
) -> Result<(), Error> {
    let now = env.ledger().timestamp();
    let latest_expiry = issued_at
        .checked_add(MAX_ATTESTATION_AGE_SECONDS)
        .ok_or(Error::InvalidAttestation)?;
    if issued_at > now
        || now - issued_at > MAX_ATTESTATION_AGE_SECONDS
        || expires_at <= now
        || expires_at <= issued_at
        || expires_at > latest_expiry
        || *nonce == BytesN::from_array(env, &[0; 32])
    {
        return Err(Error::InvalidAttestation);
    }
    let nonce_key = DataKey::UsedNonce(nonce.clone());
    if env.storage().temporary().has(&nonce_key) {
        return Err(Error::AttestationAlreadyUsed);
    }
    let attestor: BytesN<32> = env
        .storage()
        .instance()
        .get(&DataKey::Attestor)
        .ok_or(Error::Missing)?;
    env.crypto().ed25519_verify(&attestor, message, signature);
    env.storage().temporary().set(&nonce_key, &true);
    env.storage()
        .temporary()
        .extend_ttl(&nonce_key, NONCE_TTL, NONCE_TTL);
    Ok(())
}

fn verify_create_attestation(
    env: &Env,
    config: &Config,
    metadata_hash: &BytesN<32>,
    attestation: &CreateAttestation,
    signature: &BytesN<64>,
) -> Result<(), Error> {
    let network_id = env.ledger().network_id();
    if attestation.domain != String::from_str(env, CREATE_ATTESTATION_DOMAIN)
        || attestation.network_id != network_id
        || attestation.contract_id != env.current_contract_address()
        || attestation.creator != config.creator
        || attestation.cause_wallet != config.cause_wallet
        || attestation.metadata_hash != *metadata_hash
        // The ledger, not the claimed network ID, gates the waiver.
        || (attestation.testnet_waiver && network_id != BytesN::from_array(env, &TESTNET_NETWORK_ID))
    {
        return Err(Error::InvalidAttestation);
    }
    verify_signed(
        env,
        attestation.issued_at,
        attestation.expires_at,
        &attestation.nonce,
        &attestation.clone().to_xdr(env),
        signature,
    )
}

fn verify_withdraw_attestation(
    env: &Env,
    id: u64,
    withdrawal_index: u32,
    gross: i128,
    note_hash: &BytesN<32>,
    attestation: &WithdrawAttestation,
    signature: &BytesN<64>,
) -> Result<(), Error> {
    if attestation.domain != String::from_str(env, WITHDRAW_ATTESTATION_DOMAIN)
        || attestation.network_id != env.ledger().network_id()
        || attestation.contract_id != env.current_contract_address()
        || attestation.campaign_id != id
        || attestation.gross != gross
        || attestation.withdrawal_index != withdrawal_index
        || attestation.note_hash != *note_hash
    {
        return Err(Error::InvalidAttestation);
    }
    verify_signed(
        env,
        attestation.issued_at,
        attestation.expires_at,
        &attestation.nonce,
        &attestation.clone().to_xdr(env),
        signature,
    )
}

/// The donor's refund, in two parts, each paid at most once:
/// - `share`, their part of the pool, `pool * donor shares / all shares`, less
///   1% + 1%, or whole from a frozen cause. Zero for shares of an ended epoch.
///   Tips never buy shares.
/// - `income`, only from a frozen cause: the donor's own held tips, plus the
///   organizer fee on the pool money take-outs took from them since the
///   latest proof (Ariq, 21 Dec 2026; see `settle` and `fee_part`). It
///   reaches donors whose shares an emptied pool wiped out and donors who
///   refunded before the freeze, never the creator. Rounded down; the dust
///   goes to the sweep.
///
/// Both are zero after a sweep or the claim window.
fn quote(
    env: &Env,
    campaign: &Campaign,
    who: &Address,
    donor: &Donor,
) -> Result<RefundQuote, Error> {
    let mut donor = donor.clone();
    settle(env, campaign, &mut donor)?;
    let open = campaign.swept_at.is_none() && env.ledger().timestamp() < refund_close(campaign);
    let share = if !open || donor.refunded > 0 || donor.shares <= 0 {
        0
    } else {
        mul_div(env, pool(campaign)?, donor.shares, campaign.shares)?
    };
    let income = if !open
        || campaign.frozen_at.is_none()
        || donor.income_refunded > 0
        || *who == campaign.config.creator
    {
        0
    } else {
        add(fee_part(env, campaign, &donor)?, donor.tips_held)?
    };
    // A frozen cause refunds with no cut (Ariq, 20 Dec 2026).
    let cut = if campaign.frozen_at.is_some() {
        0
    } else {
        FEE_BPS
    };
    let vault_fee = fee(share, cut)?;
    let salapi_fee = fee(share, cut)?;
    let payout = add(sub(sub(share, vault_fee)?, salapi_fee)?, income)?;
    Ok(RefundQuote {
        share,
        vault_fee,
        salapi_fee,
        income,
        payout,
    })
}

fn pay(env: &Env, token: &token::Client, to: &Address, amount: i128) {
    if amount > 0 {
        token.transfer(&env.current_contract_address(), to, &amount);
    }
}

#[contract]
pub struct CauseCampaignV5;

#[contractimpl]
impl CauseCampaignV5 {
    /// Asset, fee receivers, attestor key and admin are immutable for this
    /// deployment. Production must use a separately controlled production KYC
    /// signer. The admin can only `freeze`.
    pub fn __constructor(
        env: Env,
        token: Address,
        vault: Address,
        salapi: Address,
        attestor: BytesN<32>,
        admin: Address,
    ) {
        if token == vault || token == salapi || vault == salapi {
            panic!("token, vault and salapi must differ");
        }
        if admin == token || admin == vault || admin == salapi {
            panic!("admin must be its own account");
        }
        if attestor == BytesN::from_array(&env, &[0; 32]) {
            panic!("empty attestor key");
        }
        env.storage().instance().set(&DataKey::Token, &token);
        env.storage().instance().set(&DataKey::Vault, &vault);
        env.storage().instance().set(&DataKey::Salapi, &salapi);
        env.storage().instance().set(&DataKey::Attestor, &attestor);
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::NextId, &1u64);
        extend_instance_and_code(&env);
    }

    pub fn version() -> u32 {
        5
    }

    /// (token, vault, salapi, attestor), for the app and the deploy read-back.
    pub fn config(env: Env) -> Result<(Address, Address, Address, BytesN<32>), Error> {
        Ok((
            address(&env, DataKey::Token)?,
            address(&env, DataKey::Vault)?,
            address(&env, DataKey::Salapi)?,
            env.storage()
                .instance()
                .get(&DataKey::Attestor)
                .ok_or(Error::Missing)?,
        ))
    }

    /// The account that may `freeze`, for the app and the deploy read-back.
    pub fn admin(env: Env) -> Result<Address, Error> {
        address(&env, DataKey::Admin)
    }

    pub fn clock(env: Env) -> u64 {
        env.ledger().timestamp()
    }

    /// The canonical XDR message the attestor signs for `create`.
    pub fn create_attestation_message(env: Env, attestation: CreateAttestation) -> Bytes {
        attestation.to_xdr(&env)
    }

    /// The canonical XDR message the attestor signs for one `withdraw`.
    pub fn withdraw_attestation_message(env: Env, attestation: WithdrawAttestation) -> Bytes {
        attestation.to_xdr(&env)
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
        attestation: CreateAttestation,
        signature: BytesN<64>,
    ) -> Result<u64, Error> {
        config.creator.require_auth();
        let now = env.ledger().timestamp();
        if config.deadline < now.saturating_add(MIN_FUNDING_DAYS * DAY)
            || config.deadline > now.saturating_add(MAX_FUNDING_DAYS * DAY)
        {
            return Err(Error::InvalidDeadline);
        }
        let contract = env.current_contract_address();
        if config.token != address(&env, DataKey::Token)?
            || config.organizer_fee_bps > MAX_ORGANIZER_FEE_BPS
            || config.organizer_fee_bps % 50 != 0
            || config.creator == contract
            || config.cause_wallet == contract
            || config.cause_wallet == config.token
        {
            return Err(Error::InvalidTerms);
        }
        if config.goal <= 0 || config.goal > MAX_DONATION {
            return Err(Error::InvalidGoal);
        }
        if !valid_metadata(
            &env,
            &title,
            &category,
            &summary,
            &metadata_uri,
            &metadata_hash,
            photo_count,
        ) {
            return Err(Error::InvalidMetadata);
        }
        verify_create_attestation(&env, &config, &metadata_hash, &attestation, &signature)?;
        let id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextId)
            .ok_or(Error::Missing)?;
        let next = id.checked_add(1).ok_or(Error::Arithmetic)?;
        let mut campaign = Campaign {
            id,
            config,
            title,
            category,
            summary,
            metadata_uri,
            metadata_hash,
            photo_count,
            created_at: now,
            kyc_waived: attestation.testnet_waiver,
            state: State::Open,
            donated: 0,
            donor_count: 0,
            tips: 0,
            withdrawn: 0,
            withdrawal_count: 0,
            shares: 0,
            share_epoch: 0,
            share_shift: 0,
            forfeited: 0,
            income_held: 0,
            fee_held: 0,
            fee_base: 0,
            fee_refunded: 0,
            proof_mark: PoolMark {
                pool: 0,
                shares: 0,
                epoch: 0,
                shift: 0,
            },
            income_claimable: 0,
            income_claimed: 0,
            proof_count: 0,
            last_proof_at: None,
            ratings_count: 0,
            ratings_sum: 0,
            refunded: 0,
            swept: 0,
            swept_at: None,
            frozen_at: None,
            frozen_ledger: None,
            frozen_income: 0,
            frozen_income_refunded: 0,
            paused: false,
            unlisted: false,
        };
        save(&env, &mut campaign);
        env.storage().instance().set(&DataKey::NextId, &next);
        env.events()
            .publish((symbol_short!("created"), id), campaign);
        Ok(id)
    }

    /// Open until the deadline, past the goal too. The creator may donate, as
    /// in Cause v2/v3; the cause wallet may not. A tip pays 1% Vault and 1%
    /// Salapi now; the rest is held for the organizer. The amount buys refund
    /// shares at the pool's current value.
    pub fn donate(env: Env, id: u64, donor: Address, amount: i128, tip: i128) -> Result<(), Error> {
        donor.require_auth();
        let mut campaign = load(&env, id)?;
        if effective_state(&env, &campaign) != State::Open {
            return Err(Error::FundingClosed);
        }
        if amount <= 0
            || amount > MAX_DONATION
            || tip < 0
            || tip > MAX_DONATION
            || donor == env.current_contract_address()
            // A loop through the cause wallet would inflate the totals.
            || donor == campaign.config.cause_wallet
        {
            return Err(Error::InvalidAmount);
        }
        let tip_vault = fee(tip, FEE_BPS)?;
        let tip_salapi = fee(tip, FEE_BPS)?;
        let tip_held = sub(sub(tip, tip_vault)?, tip_salapi)?;
        let mut record = donor_record(&env, id, &donor);
        if record.total == 0 {
            campaign.donor_count = campaign
                .donor_count
                .checked_add(1)
                .ok_or(Error::Arithmetic)?;
        }
        settle(&env, &campaign, &mut record)?;
        let minted = if campaign.shares == 0 {
            amount
        } else {
            mul_div(&env, amount, campaign.shares, pool(&campaign)?)?
        };
        if minted <= 0 {
            return Err(Error::InvalidAmount);
        }
        record.shares = add(record.shares, minted)?;
        campaign.shares = add(campaign.shares, minted)?;
        record.total = add(record.total, amount)?;
        record.tips = add(record.tips, tip)?;
        campaign.donated = add(campaign.donated, amount)?;
        // Keeps every pool amount inside i64, as in Cause v2/v3.
        if campaign.donated > MAX_DONATION {
            return Err(Error::InvalidAmount);
        }
        campaign.tips = add(campaign.tips, tip)?;
        // A held tip stays its tipper's until a proof makes it the creator's.
        campaign.income_held = add(campaign.income_held, tip_held)?;
        record.tips_held = add(record.tips_held, tip_held)?;
        // Take-outs from now on take from this gift too.
        record.value_mark = value_of(&env, pool(&campaign)?, record.shares, campaign.shares)?;
        save(&env, &mut campaign);
        write(&env, &DataKey::Donor(id, donor.clone()), &record);
        let token = token::Client::new(&env, &campaign.config.token);
        token.transfer(
            &donor,
            &env.current_contract_address(),
            &add(amount, tip_held)?,
        );
        if tip_vault > 0 {
            token.transfer(&donor, &address(&env, DataKey::Vault)?, &tip_vault);
        }
        if tip_salapi > 0 {
            token.transfer(&donor, &address(&env, DataKey::Salapi)?, &tip_salapi);
        }
        env.events().publish(
            (symbol_short!("donated"), id, donor),
            (amount, tip, tip_vault, tip_salapi),
        );
        Ok(())
    }

    /// Any amount of what was never taken out, any time before refunds open,
    /// no proof needed, with a fresh attestor permission for this cause, this
    /// withdrawal index, this gross and this note. Split: 1% Vault, 1% Salapi, organizer fee held as
    /// income, the rest to the cause wallet.
    pub fn withdraw(
        env: Env,
        id: u64,
        gross: i128,
        note: String,
        attestation: WithdrawAttestation,
        signature: BytesN<64>,
    ) -> Result<(), Error> {
        let mut campaign = load(&env, id)?;
        campaign.config.creator.require_auth();
        if env.ledger().timestamp() >= refund_open(&campaign) {
            return Err(Error::WithdrawalsClosed);
        }
        let note_hash = note_hash(&env, &note).ok_or(Error::InvalidNote)?;
        if gross <= 0 {
            return Err(Error::InvalidAmount);
        }
        let pool = pool(&campaign)?;
        if gross > pool {
            return Err(Error::InsufficientFunds);
        }
        let index = campaign.withdrawal_count;
        verify_withdraw_attestation(&env, id, index, gross, &note_hash, &attestation, &signature)?;
        let vault_fee = fee(gross, FEE_BPS)?;
        let salapi_fee = fee(gross, FEE_BPS)?;
        let organizer_fee = fee(gross, campaign.config.organizer_fee_bps)?;
        let to_cause = sub(sub(sub(gross, vault_fee)?, salapi_fee)?, organizer_fee)?;
        campaign.withdrawn = add(campaign.withdrawn, gross)?;
        campaign.withdrawal_count = index.checked_add(1).ok_or(Error::Arithmetic)?;
        // Held for the creator until a proof; on a freeze it goes to the
        // donors this take-out took from (`settle`).
        campaign.income_held = add(campaign.income_held, organizer_fee)?;
        campaign.fee_held = add(campaign.fee_held, organizer_fee)?;
        // Shares keep their count and lose value with the pool. An (almost)
        // empty pool ends the epoch: the dust goes to the Vault at the sweep.
        let left = sub(pool, gross)?;
        campaign.fee_base = add(campaign.fee_base, gross)?;
        if left < DUST {
            campaign.forfeited = add(campaign.forfeited, left)?;
            campaign.fee_base = add(campaign.fee_base, left)?;
            campaign.shares = 0;
            campaign.share_epoch = campaign
                .share_epoch
                .checked_add(1)
                .ok_or(Error::Arithmetic)?;
        } else if campaign.shares / left > MAX_SHARES_PER_STROOP {
            // Halve every share k times, leaving 1 to 2 shares per stroop.
            let k = (campaign.shares / left).ilog2();
            campaign.shares >>= k;
            campaign.share_shift = campaign
                .share_shift
                .checked_add(k)
                .ok_or(Error::Arithmetic)?;
        }
        save(&env, &mut campaign);
        let token = token::Client::new(&env, &campaign.config.token);
        pay(&env, &token, &address(&env, DataKey::Vault)?, vault_fee);
        pay(&env, &token, &address(&env, DataKey::Salapi)?, salapi_fee);
        pay(&env, &token, &campaign.config.cause_wallet, to_cause);
        // The index (the permit's `withdrawal_index`) lets the app reconcile a
        // take-out by index, as the proof event does.
        env.events().publish(
            (symbol_short!("withdrawn"), id, index),
            (gross, to_cause, vault_fee, salapi_fee, organizer_fee, note),
        );
        Ok(())
    }

    /// Records a proof of use and unlocks all income held so far (organizer
    /// fees on past take-outs and tips) for `claim_income`. Needs at least one
    /// take-out: a proof shows how taken-out money was used. Closes with the
    /// refund window, so income still held then goes to `sweep`, and with a
    /// freeze, which moves that income to the refunds.
    pub fn post_proof(env: Env, id: u64, proof_hash: BytesN<32>) -> Result<(), Error> {
        let mut campaign = load(&env, id)?;
        campaign.config.creator.require_auth();
        if matches!(
            effective_state(&env, &campaign),
            State::Closed | State::Frozen
        ) {
            return Err(Error::ProofsClosed);
        }
        if campaign.withdrawn == 0 {
            return Err(Error::NoWithdrawal);
        }
        if proof_hash == BytesN::from_array(&env, &[0; 32]) {
            return Err(Error::InvalidProof);
        }
        let now = env.ledger().timestamp();
        let index = campaign.proof_count;
        write(
            &env,
            &DataKey::Proof(id, index),
            &Proof {
                hash: proof_hash.clone(),
                posted_at: now,
            },
        );
        campaign.proof_count = index.checked_add(1).ok_or(Error::Arithmetic)?;
        campaign.last_proof_at = Some(now);
        let unlocked = campaign.income_held;
        campaign.income_claimable = add(campaign.income_claimable, unlocked)?;
        campaign.income_held = 0;
        campaign.fee_held = 0;
        campaign.fee_base = 0;
        campaign.proof_mark = PoolMark {
            pool: pool(&campaign)?,
            shares: campaign.shares,
            epoch: campaign.share_epoch,
            shift: campaign.share_shift,
        };
        save(&env, &mut campaign);
        env.events()
            .publish((symbol_short!("proof"), id, index), (proof_hash, unlocked));
        Ok(())
    }

    /// Pays the unlocked income to the creator (the organizer's Personal wallet).
    pub fn claim_income(env: Env, id: u64) -> Result<i128, Error> {
        let mut campaign = load(&env, id)?;
        campaign.config.creator.require_auth();
        let amount = campaign.income_claimable;
        if amount <= 0 {
            return Err(Error::NothingToClaim);
        }
        campaign.income_claimable = 0;
        campaign.income_claimed = add(campaign.income_claimed, amount)?;
        save(&env, &mut campaign);
        let token = token::Client::new(&env, &campaign.config.token);
        pay(&env, &token, &campaign.config.creator, amount);
        env.events().publish((symbol_short!("claimed"), id), amount);
        Ok(amount)
    }

    /// One immutable 1 to 5 star rating per donor, open after the first proof,
    /// a freeze, or the deadline when no proof was posted. The organizer
    /// (creator or cause wallet) cannot rate. A refunded donor still donated,
    /// so may rate.
    pub fn rate(
        env: Env,
        id: u64,
        donor: Address,
        stars: u32,
        comment_hash: Option<BytesN<32>>,
    ) -> Result<(), Error> {
        donor.require_auth();
        let mut campaign = load(&env, id)?;
        if donor == campaign.config.creator || donor == campaign.config.cause_wallet {
            return Err(Error::OrganizerCannotRate);
        }
        if campaign.proof_count == 0
            && campaign.frozen_at.is_none()
            && env.ledger().timestamp() < campaign.config.deadline
        {
            return Err(Error::RatingClosed);
        }
        if !(1..=5).contains(&stars) {
            return Err(Error::InvalidRating);
        }
        let key = DataKey::Rating(id, donor.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyRated);
        }
        if donor_record(&env, id, &donor).total <= 0 {
            return Err(Error::NotDonor);
        }
        write(
            &env,
            &key,
            &Rating {
                stars,
                comment_hash: comment_hash.clone(),
            },
        );
        campaign.ratings_count = campaign
            .ratings_count
            .checked_add(1)
            .ok_or(Error::Arithmetic)?;
        campaign.ratings_sum = campaign
            .ratings_sum
            .checked_add(stars)
            .ok_or(Error::Arithmetic)?;
        save(&env, &mut campaign);
        env.events()
            .publish((symbol_short!("rated"), id, donor), (stars, comment_hash));
        Ok(())
    }

    /// From 60 days after the deadline for one year, or from a freeze for one
    /// year with no cut. Pays the pool part and (frozen only) the income part,
    /// each once: a donor who refunded before the freeze, or whose shares are
    /// 0, may call again for the income part.
    pub fn refund(env: Env, id: u64, donor: Address) -> Result<RefundQuote, Error> {
        donor.require_auth();
        let mut campaign = load(&env, id)?;
        let now = env.ledger().timestamp();
        if now < refund_open(&campaign) {
            return Err(Error::TooEarly);
        }
        if now >= refund_close(&campaign) || campaign.swept_at.is_some() {
            return Err(Error::RefundUnavailable);
        }
        let mut record = donor_record(&env, id, &donor);
        settle(&env, &campaign, &mut record)?;
        let quote = quote(&env, &campaign, &donor, &record)?;
        if quote.share <= 0 && quote.income <= 0 {
            return Err(if record.refunded > 0 || record.income_refunded > 0 {
                Error::AlreadyRefunded
            } else {
                Error::NothingToRefund
            });
        }
        // Each part once. A share that rounds to 0 keeps its shares, so it
        // can still be claimed if the pool's rounding dust lifts it later.
        if quote.share > 0 {
            record.refunded = quote.share;
            campaign.shares = sub(campaign.shares, record.shares)?;
            record.shares = 0;
            campaign.refunded = add(campaign.refunded, quote.share)?;
        }
        if quote.income > 0 {
            // `quote` paid `fee_part` plus the donor's own held tips.
            let fee_paid = sub(quote.income, record.tips_held)?;
            campaign.fee_refunded = add(campaign.fee_refunded, fee_paid)?;
            record.income_refunded = quote.income;
            campaign.frozen_income_refunded = add(campaign.frozen_income_refunded, quote.income)?;
        }
        record.value_mark = value_of(&env, pool(&campaign)?, record.shares, campaign.shares)?;
        save(&env, &mut campaign);
        write(&env, &DataKey::Donor(id, donor.clone()), &record);
        let token = token::Client::new(&env, &campaign.config.token);
        pay(&env, &token, &donor, quote.payout);
        pay(
            &env,
            &token,
            &address(&env, DataKey::Vault)?,
            quote.vault_fee,
        );
        pay(
            &env,
            &token,
            &address(&env, DataKey::Salapi)?,
            quote.salapi_fee,
        );
        env.events().publish(
            (symbol_short!("refunded"), id, donor),
            (
                quote.share,
                quote.vault_fee,
                quote.salapi_fee,
                quote.income,
                quote.payout,
            ),
        );
        Ok(quote)
    }

    /// After the refund window anyone may move the unclaimed refunds, any
    /// income still held (never proven) and a frozen cause's income no donor
    /// took to the Vault, once. Claimable income stays the creator's.
    pub fn sweep(env: Env, id: u64) -> Result<i128, Error> {
        let mut campaign = load(&env, id)?;
        if campaign.swept_at.is_some() {
            return Err(Error::AlreadySwept);
        }
        let now = env.ledger().timestamp();
        if now < refund_close(&campaign) {
            return Err(Error::TooEarly);
        }
        // Includes the forfeited dust of ended epochs and, after a freeze,
        // the income part no donor took (its rounding dust too).
        let unclaimed = add(
            sub(
                sub(campaign.donated, campaign.withdrawn)?,
                campaign.refunded,
            )?,
            sub(campaign.frozen_income, campaign.frozen_income_refunded)?,
        )?;
        let held = campaign.income_held;
        let amount = add(unclaimed, held)?;
        campaign.income_held = 0;
        campaign.swept = amount;
        campaign.swept_at = Some(now);
        save(&env, &mut campaign);
        let token = token::Client::new(&env, &campaign.config.token);
        pay(&env, &token, &address(&env, DataKey::Vault)?, amount);
        env.events()
            .publish((symbol_short!("swept"), id), (unclaimed, held));
        Ok(amount)
    }

    /// The admin freezes a reported cause, once and for good (Ariq, 20 Dec
    /// 2026), at any time before the sweep (even after a refund window closed,
    /// which reopens refunds). Gifts, take-outs, proofs and every edit
    /// (metadata, goal, pause, end, unlisting) stop. Refunds open now for one
    /// year with no cut; donors who already took their pool part keep it. The
    /// income still held (never proven) is set aside, apart from the pool:
    /// each held tip for the donor who gave it, and each organizer fee for the
    /// donors whose money its take-out took, in proportion to their pool
    /// share at that moment (Ariq, 21 Dec 2026; `settle`). A gift made after
    /// a take-out, or just before the freeze, gets none of its fee; the
    /// creator never gets any part; it still reaches donors whose shares an
    /// emptied pool wiped out or who refunded before the freeze. The
    /// creator's parts, rounding dust and parts never claimed go to the Vault
    /// at the sweep. Income already claimable (proven) stays
    /// the creator's and `claim_income` keeps working (Ariq, 21 Dec 2026). The
    /// admin receives and moves nothing: money still only reaches donors, the
    /// creator or the Vault.
    pub fn freeze(env: Env, id: u64) -> Result<(), Error> {
        address(&env, DataKey::Admin)?.require_auth();
        let mut campaign = load(&env, id)?;
        if campaign.swept_at.is_some() {
            return Err(Error::AlreadySwept);
        }
        if campaign.frozen_at.is_some() {
            return Err(Error::AlreadyFrozen);
        }
        let moved = campaign.income_held;
        campaign.frozen_income = moved;
        campaign.income_held = 0;
        campaign.frozen_at = Some(env.ledger().timestamp());
        campaign.frozen_ledger = Some(env.ledger().sequence());
        save(&env, &mut campaign);
        env.events().publish((symbol_short!("frozen"), id), moved);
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
        require_open(&env, &campaign)?;
        if !valid_metadata(
            &env,
            &title,
            &category,
            &summary,
            &metadata_uri,
            &metadata_hash,
            photo_count,
        ) {
            return Err(Error::InvalidMetadata);
        }
        campaign.title = title;
        campaign.category = category;
        campaign.summary = summary;
        campaign.metadata_uri = metadata_uri;
        campaign.metadata_hash = metadata_hash.clone();
        campaign.photo_count = photo_count;
        save(&env, &mut campaign);
        env.events()
            .publish((symbol_short!("edited"), id), metadata_hash);
        Ok(())
    }

    /// The goal is display only here: it never closes donations.
    pub fn update_goal(env: Env, id: u64, amount: i128) -> Result<(), Error> {
        let mut campaign = load(&env, id)?;
        campaign.config.creator.require_auth();
        require_open(&env, &campaign)?;
        if amount <= 0 || amount > MAX_DONATION {
            return Err(Error::InvalidGoal);
        }
        campaign.config.goal = amount;
        save(&env, &mut campaign);
        env.events().publish((symbol_short!("goal"), id), amount);
        Ok(())
    }

    /// Pauses new donations only; take-outs, proofs and claims go on.
    pub fn set_paused(env: Env, id: u64, paused: bool) -> Result<(), Error> {
        let mut campaign = load(&env, id)?;
        campaign.config.creator.require_auth();
        require_open(&env, &campaign)?;
        campaign.paused = paused;
        save(&env, &mut campaign);
        env.events().publish((symbol_short!("paused"), id), paused);
        Ok(())
    }

    /// Refused once frozen, so a reported organizer cannot hide the cause.
    pub fn set_unlisted(env: Env, id: u64, unlisted: bool) -> Result<(), Error> {
        let mut campaign = load(&env, id)?;
        campaign.config.creator.require_auth();
        if campaign.frozen_at.is_some() {
            return Err(Error::InvalidState);
        }
        campaign.unlisted = unlisted;
        save(&env, &mut campaign);
        env.events()
            .publish((symbol_short!("unlisted"), id), unlisted);
        Ok(())
    }

    /// Closes donations now: the deadline becomes now, so rating (without a
    /// proof) opens now and refunds open 60 days from now.
    pub fn end(env: Env, id: u64) -> Result<(), Error> {
        let mut campaign = load(&env, id)?;
        campaign.config.creator.require_auth();
        require_open(&env, &campaign)?;
        let now = env.ledger().timestamp();
        campaign.config.deadline = now;
        save(&env, &mut campaign);
        env.events().publish((symbol_short!("ended"), id), now);
        Ok(())
    }

    pub fn campaign(env: Env, id: u64) -> Result<Campaign, Error> {
        let mut campaign = load(&env, id)?;
        campaign.state = effective_state(&env, &campaign);
        Ok(campaign)
    }

    /// Newest first, up to 20 before `before` (0 = from the newest).
    pub fn campaigns(env: Env, before: u64, limit: u32) -> Result<Vec<Campaign>, Error> {
        if limit == 0 || limit > MAX_PAGE {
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
            page.push_back(Self::campaign(env.clone(), cursor)?);
        }
        Ok(page)
    }

    /// The donor's record brought up to date (`settle`), as the next call
    /// would see it: shares in current units, `fee_taken` and `tips_held`
    /// since the latest proof.
    pub fn donor(env: Env, id: u64, donor: Address) -> Result<Donor, Error> {
        let campaign = load(&env, id)?;
        let mut record = donor_record(&env, id, &donor);
        settle(&env, &campaign, &mut record)?;
        Ok(record)
    }

    /// (held, claimable, claimed).
    pub fn income(env: Env, id: u64) -> Result<(i128, i128, i128), Error> {
        let campaign = load(&env, id)?;
        Ok((
            campaign.income_held,
            campaign.income_claimable,
            campaign.income_claimed,
        ))
    }

    /// Proofs in posting order, up to 20 from index `start`.
    pub fn proofs(env: Env, id: u64, start: u32, limit: u32) -> Result<Vec<Proof>, Error> {
        let campaign = load(&env, id)?;
        if limit == 0 || limit > MAX_PAGE {
            return Err(Error::InvalidTerms);
        }
        let mut page = Vec::new(&env);
        let end = start.saturating_add(limit).min(campaign.proof_count);
        for index in start..end {
            page.push_back(read(&env, &DataKey::Proof(id, index)).ok_or(Error::Missing)?);
        }
        Ok(page)
    }

    pub fn rating(env: Env, id: u64, donor: Address) -> Result<Option<Rating>, Error> {
        load(&env, id)?;
        Ok(read(&env, &DataKey::Rating(id, donor)))
    }

    /// The donor's refund as of now: before refunds open it assumes nothing
    /// more is taken out. For the Review screen and the receipt.
    pub fn refund_quote(env: Env, id: u64, donor: Address) -> Result<RefundQuote, Error> {
        let campaign = load(&env, id)?;
        quote(&env, &campaign, &donor, &donor_record(&env, id, &donor))
    }
}

mod test;
