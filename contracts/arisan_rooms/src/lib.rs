#![no_std]

//! Arisan Rooms — a roomed, invite-only, PREFUND arisan/ROSCA on Stellar.
//!
//! Every member locks their FULL cycle commitment (N × s) into the contract
//! before round 1. Each round the contract draws a random winner from members
//! who haven't won yet and transfers the pot (N × s) to them. After N rounds
//! everyone has won exactly once and the contract balance for the room is
//! exactly zero. Late payment, default, and abscond are structurally
//! impossible — there is no payment owed after join.
//!
//! Every draw uses commit-reveal. Eligible members first submit a SHA-256
//! commitment bound to this contract, room, round, and member. They reveal the
//! underlying 32-byte secret in a later window. Finalization combines valid
//! reveals in immutable roster order and excludes non-revealers for that round.
//! If nobody reveals, immutable round context provides a deterministic liveness
//! fallback so the prefunded pool cannot be stranded. See the Week 2 threat
//! model for residual last-revealer influence and the predictable fallback.
//!
//! One contract holds many rooms keyed by `room_id`. Each room has a unique
//! 6-char invite code — that is the only way to find or join a room. There
//! is NO discovery mechanism by design.
//!
//! The separate installment mode reserves seats without a token transfer.
//! Members may contribute in several payments while Open, but the SAME full
//! cycle commitment must be funded by every member before the host starts.
//! Legacy rooms keep their original pay-in-full-at-join behavior and storage.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, xdr::ToXdr, Address,
    Bytes, BytesN, Env, String, Symbol, Vec,
};

// ── TIMINGS ───────────────────────────────────────────────────────────────
// The default build runs in SECONDS so a full N=3 cycle is observable in a
// hackathon demo (~3 minutes total). The "Pratinjau · Build-Award" chip in
// the UI flags this honestly.
//
// Build with `--features production-cadences` for the mainnet candidate:
// the same source compiled with real days-based timings. This avoids two
// divergent forks of the contract — same code, one cargo flag.
// ─────────────────────────────────────────────────────────────────────────
// First kocok must be at least this far in the future at room creation.
#[cfg(not(feature = "production-cadences"))]
const JOIN_WINDOW: u64 = 60; // demo: 60s
#[cfg(feature = "production-cadences")]
const JOIN_WINDOW: u64 = 3 * 24 * 60 * 60; // production: 3 days

// Host can postpone one kocok per round by at most this much.
#[cfg(not(feature = "production-cadences"))]
const MAX_POSTPONE_SECONDS: u64 = 300; // demo: 5 min
#[cfg(feature = "production-cadences")]
const MAX_POSTPONE_SECONDS: u64 = 3 * 24 * 60 * 60; // production: 3 days

// Grace before any member can emergency-dissolve a stuck active room.
#[cfg(not(feature = "production-cadences"))]
const GRACE_PERIOD: u64 = 180; // demo: 3 min
#[cfg(feature = "production-cadences")]
const GRACE_PERIOD: u64 = 14 * 24 * 60 * 60; // production: 14 days

// Time reserved for members to reveal secrets after the commit deadline.
#[cfg(not(feature = "production-cadences"))]
const REVEAL_WINDOW: u64 = 30; // demo: 30s
#[cfg(feature = "production-cadences")]
const REVEAL_WINDOW: u64 = 24 * 60 * 60; // long cadence: 1 day

// Installment rooms start the first commitment clock only after all deposits
// are funded. Funding can take days without consuming the first draw window.
#[cfg(not(feature = "production-cadences"))]
const FIRST_COMMIT_WINDOW: u64 = 300;
#[cfg(feature = "production-cadences")]
const FIRST_COMMIT_WINDOW: u64 = 24 * 60 * 60;

// Contract-level bounds. The UI enforces stricter display-currency bounds.
const MIN_MEMBERS: u32 = 3;
const MAX_MEMBERS: u32 = 20;
const MAX_FUNDING_WINDOW: u64 = 30 * 24 * 60 * 60;
const SECONDS_PER_DAY: u64 = 24 * 60 * 60;
const MIN_INTERVAL_DAYS: u32 = 1;
const MAX_INTERVAL_DAYS: u32 = 365;
const MAX_SCHEDULED_SHARE: i128 = 10_000_000_000_000_000;
const MAX_PROTOTYPE_DRAW_AHEAD: u64 = 365 * SECONDS_PER_DAY;
// The prototype's fixed illustrative conversion is $1 = 89,230,769 stroops.
const MIN_PROTOTYPE_SHARE_STROOPS: i128 = 89_230_769;
const MAX_PROTOTYPE_SHARE_STROOPS: i128 = 89_230_769_231;
// Scheduled rooms must leave a real commitment window between daily draws.
// Keep the original reveal window for existing legacy/installment rooms.
#[cfg(not(feature = "production-cadences"))]
const SCHEDULED_REVEAL_WINDOW: u64 = REVEAL_WINDOW;
#[cfg(feature = "production-cadences")]
const SCHEDULED_REVEAL_WINDOW: u64 = 6 * 60 * 60;
const MAX_FIRST_DRAW_DELAY: u64 =
    MAX_FUNDING_WINDOW + FIRST_COMMIT_WINDOW + SCHEDULED_REVEAL_WINDOW;

// TTL uses ledgers, not seconds. At the usual five-second ledger cadence these
// are 30/21 days of room data and 7/6 days of instance plus WASM-code retention.
// Extending an instance ALSO rents its whole code entry. Never renew code to
// the network maximum on every room operation: that can exceed transaction
// fee limits. A submitted daily keeper is needed for bounded code renewals.
const LEDGERS_PER_DAY: u32 = 17_280;
const DATA_TTL_TARGET: u32 = 30 * LEDGERS_PER_DAY;
const DATA_TTL_THRESHOLD: u32 = 21 * LEDGERS_PER_DAY;
const CODE_TTL_TARGET: u32 = 7 * LEDGERS_PER_DAY;
const CODE_TTL_THRESHOLD: u32 = 6 * LEDGERS_PER_DAY;

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum RoomStatus {
    Open,
    Active,
    Done,
    Dissolved,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum DrawPhase {
    Commit,
    Reveal,
    Finalizable,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Cadence {
    Weekly,
    Biweekly,
    Monthly,
}

#[contracttype]
#[derive(Clone)]
pub struct Room {
    pub host: Address,
    pub name: String,
    pub code: Symbol,
    pub member_target: u32,
    pub share: i128,
    pub cadence: Cadence,
    pub first_kocok: u64,
    pub join_deadline: u64,
    pub status: RoomStatus,
    pub member_count: u32,
    pub round: u32,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum FundingMode {
    LegacyFull,
    Installments,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FundingState {
    pub mode: FundingMode,
    /// Full cycle obligation per member, not a flexible final contribution.
    pub obligation: i128,
    /// Unspent room-attributed pool. Never the aggregate contract balance.
    pub pooled: i128,
    pub fully_funded_count: u32,
    pub deadline: u64,
}

#[contracttype]
#[derive(Clone)]
pub struct InstallmentContractInfo {
    pub version: u32,
    pub token: Address,
    pub cadence_weekly: u64,
    pub cadence_biweekly: u64,
    pub cadence_monthly: u64,
    pub max_postpone: u64,
    pub first_commit_window: u64,
    pub max_funding_window: u64,
}

/// User-visible creation preferences for the prototype room flow. The
/// location itself stays off-chain because it can reveal a private meeting
/// place; the draw timezone and edit permission are safe room metadata.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PrototypeRoomSettings {
    pub version: u32,
    pub time_zone: String,
    pub editable: bool,
}

/// Isolated metadata, deliberately not a change to the deployed Room layout.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RoomSchedule {
    pub version: u32,
    pub interval_seconds: u64,
    /// Earliest first payout/finalization, not a guaranteed automatic payment.
    pub first_draw_at: u64,
    pub first_commit_at: u64,
    pub funding_deadline: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ScheduledContractInfo {
    pub version: u32,
    pub token: Address,
    pub min_interval_days: u32,
    pub max_interval_days: u32,
    pub first_commit_window: u64,
    pub reveal_window: u64,
    pub max_first_draw_delay: u64,
    pub max_funding_window: u64,
}

#[contracttype]
pub enum DataKey {
    Token,
    RoomCount,
    Room(u32),
    Members(u32),
    RoomByCode(Symbol),
    Locked(u32, Address),
    Won(u32, Address),
    Winner(u32, u32),
    KocokAt(u32, u32),
    Postponed(u32, u32),
    Commitment(u32, u32, Address),
    Reveal(u32, u32, Address),
    CommitCount(u32, u32),
    RevealCount(u32, u32),
    Installment(u32),
    RoomPool(u32),
    RoomSchedule(u32),
    ScheduledOnly,
    // Keep new persistent keys at the end so older enum discriminants remain stable.
    PrototypeRoomSettings(u32),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidParams = 3,
    NotFound = 4,
    WrongStatus = 5,
    NotHost = 6,
    NotMember = 7,
    AlreadyJoined = 8,
    RoomFull = 9,
    NotYet = 10,
    AlreadyPostponed = 11,
    AlreadyCommitted = 14,
    AlreadyRevealed = 15,
    NoCommitment = 16,
    InvalidReveal = 17,
    NotEligible = 18,
    CommitStarted = 19,
    NotFullyFunded = 20,
}

#[contract]
pub struct ArisanRooms;

#[contractimpl]
impl ArisanRooms {
    /// Capability probe for servers before preparing or signing a new-mode
    /// operation. A legacy deployment does not expose this entry point.
    pub fn installments_version(_env: Env) -> u32 {
        1
    }

    pub fn scheduled_version(_env: Env) -> u32 {
        1
    }

    /// Capability probe for rooms created with the prototype's full-deposit
    /// terms, real schedule, timezone and edit preference.
    pub fn prototype_rooms_version(_env: Env) -> u32 {
        1
    }

    pub fn token_address(env: Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Token)
            .ok_or(Error::NotInitialized)
    }

    pub fn installment_contract_info(env: Env) -> Result<InstallmentContractInfo, Error> {
        let token = env
            .storage()
            .instance()
            .get(&DataKey::Token)
            .ok_or(Error::NotInitialized)?;
        Ok(InstallmentContractInfo {
            version: 1,
            token,
            cadence_weekly: cadence_seconds(Cadence::Weekly),
            cadence_biweekly: cadence_seconds(Cadence::Biweekly),
            cadence_monthly: cadence_seconds(Cadence::Monthly),
            max_postpone: MAX_POSTPONE_SECONDS,
            first_commit_window: FIRST_COMMIT_WINDOW,
            max_funding_window: MAX_FUNDING_WINDOW,
        })
    }

    pub fn scheduled_contract_info(env: Env) -> Result<ScheduledContractInfo, Error> {
        let token = Self::token_address(env)?;
        Ok(ScheduledContractInfo {
            version: 1,
            token,
            min_interval_days: MIN_INTERVAL_DAYS,
            max_interval_days: MAX_INTERVAL_DAYS,
            first_commit_window: FIRST_COMMIT_WINDOW,
            reveal_window: SCHEDULED_REVEAL_WINDOW,
            max_first_draw_delay: MAX_FIRST_DRAW_DELAY,
            max_funding_window: MAX_FUNDING_WINDOW,
        })
    }

    /// NotFound means this is an unscheduled legacy/installment room.
    pub fn scheduled_room_info(env: Env, room_id: u32) -> Result<RoomSchedule, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::RoomSchedule(room_id))
            .ok_or(Error::NotFound)
    }

    pub fn initialize(env: Env, token: Address) -> Result<(), Error> {
        let inst = env.storage().instance();
        if inst.has(&DataKey::Token) {
            return Err(Error::AlreadyInitialized);
        }
        inst.set(&DataKey::Token, &token);
        inst.set(&DataKey::RoomCount, &0u32);
        Ok(())
    }

    /// A fresh scheduled-only deployment cannot be polluted by unscheduled
    /// rooms through the retained legacy creation ABIs.
    pub fn initialize_scheduled(env: Env, token: Address) -> Result<(), Error> {
        Self::initialize(env.clone(), token)?;
        env.storage().instance().set(&DataKey::ScheduledOnly, &true);
        Ok(())
    }

    pub fn scheduled_only(env: Env) -> bool {
        is_scheduled_only(&env)
    }

    /// Settings getter for rooms created through the prototype-compatible
    /// full-deposit entry point. Older rooms return NotFound.
    pub fn prototype_room_settings(env: Env, room_id: u32) -> Result<PrototypeRoomSettings, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::PrototypeRoomSettings(room_id))
            .ok_or(Error::NotFound)
    }

    /// Create a room and lock the host's full cycle commitment (N × share).
    ///
    /// The CALLER supplies the 6-char invite `code` (generated client-side
    /// from a CSPRNG); the contract verifies it isn't already in use and
    /// then stores it. Generating the code on-chain via `env.prng()` would
    /// mismatch the storage footprint between simulation and execution.
    pub fn create_room(
        env: Env,
        host: Address,
        code: Symbol,
        name: String,
        member_target: u32,
        share: i128,
        cadence: Cadence,
        first_kocok: u64,
        join_deadline: u64,
    ) -> Result<u32, Error> {
        create_room_inner(
            &env,
            host,
            code,
            name,
            member_target,
            share,
            cadence,
            first_kocok,
            join_deadline,
            None,
        )
    }

    /// Prototype-compatible full-deposit creation. Unlike create_room's
    /// historical test/demo bounds, this validates the actual selected
    /// first-draw and join times and enforces 4–20 members.
    pub fn create_prototype_room(
        env: Env,
        host: Address,
        code: Symbol,
        name: String,
        member_target: u32,
        share: i128,
        cadence: Cadence,
        first_kocok: u64,
        join_deadline: u64,
        time_zone: String,
        editable: bool,
    ) -> Result<u32, Error> {
        create_room_inner(
            &env,
            host,
            code,
            name,
            member_target,
            share,
            cadence,
            first_kocok,
            join_deadline,
            Some(PrototypeRoomSettings {
                version: 1,
                time_zone,
                editable,
            }),
        )
    }

    /// Change the agreed draw interval and dates while the room is still
    /// Open. This is gated by the host's prototype setting and cannot alter
    /// an active roster or any locked amount.
    pub fn update_room_schedule(
        env: Env,
        room_id: u32,
        host: Address,
        cadence: Cadence,
        first_kocok: u64,
        join_deadline: u64,
        time_zone: String,
    ) -> Result<(), Error> {
        host.require_auth();
        let mut room: Room = env
            .storage()
            .persistent()
            .get(&DataKey::Room(room_id))
            .ok_or(Error::NotFound)?;
        if room.host != host {
            return Err(Error::NotHost);
        }
        if room.status != RoomStatus::Open {
            return Err(Error::WrongStatus);
        }
        let mut settings: PrototypeRoomSettings = env
            .storage()
            .persistent()
            .get(&DataKey::PrototypeRoomSettings(room_id))
            .ok_or(Error::WrongStatus)?;
        if !settings.editable {
            return Err(Error::WrongStatus);
        }
        let now = env.ledger().timestamp();
        if !valid_prototype_schedule(&env, now, first_kocok, join_deadline, &time_zone) {
            return Err(Error::InvalidParams);
        }
        room.cadence = cadence;
        room.first_kocok = first_kocok;
        room.join_deadline = join_deadline;
        settings.time_zone = time_zone;
        env.storage()
            .persistent()
            .set(&DataKey::Room(room_id), &room);
        env.storage()
            .persistent()
            .set(&DataKey::PrototypeRoomSettings(room_id), &settings);
        env.events().publish(
            (symbol_short!("schedule"), host),
            (room_id, first_kocok, join_deadline),
        );
        Ok(())
    }

    /// Reserve the host's seat without charging tokens. Each member may fund
    /// their fixed N × share obligation in installments until funding_deadline.
    /// This distinct entry point cannot change the mode of an existing room.
    pub fn create_installment_room(
        env: Env,
        host: Address,
        code: Symbol,
        name: String,
        member_target: u32,
        share: i128,
        cadence: Cadence,
        funding_deadline: u64,
    ) -> Result<u32, Error> {
        if is_scheduled_only(&env) {
            return Err(Error::WrongStatus);
        }
        create_installment_room_inner(
            &env,
            host,
            code,
            name,
            member_target,
            share,
            cadence,
            funding_deadline,
        )
    }

    /// Reserve a seat with immutable day-based draw terms agreed at creation.
    /// Every member must still fully prefund before Start. first_draw_at is
    /// the earliest finalization time; a member must submit finalization.
    pub fn create_scheduled_room(
        env: Env,
        host: Address,
        code: Symbol,
        name: String,
        member_target: u32,
        share: i128,
        interval_seconds: u64,
        first_draw_at: u64,
        funding_deadline: u64,
    ) -> Result<u32, Error> {
        // The shared creation path below requires host auth once in this
        // invocation frame, bound to all create_scheduled_room arguments.
        // Calling require_auth twice for the same frame is rejected by Soroban.
        let now = env.ledger().timestamp();
        if !valid_scheduled_name(&name)
            || !valid_scheduled_code(&env, &code)
            || share > MAX_SCHEDULED_SHARE
            || (is_scheduled_only(&env) && !is_account_address(&host))
            || interval_seconds % SECONDS_PER_DAY != 0
            || interval_seconds < MIN_INTERVAL_DAYS as u64 * SECONDS_PER_DAY
            || interval_seconds > MAX_INTERVAL_DAYS as u64 * SECONDS_PER_DAY
            || funding_deadline <= now
            || funding_deadline - now > MAX_FUNDING_WINDOW
            || first_draw_at <= now
            || first_draw_at - now > MAX_FIRST_DRAW_DELAY
        {
            return Err(Error::InvalidParams);
        }
        let first_commit_at = first_draw_at
            .checked_sub(SCHEDULED_REVEAL_WINDOW)
            .ok_or(Error::InvalidParams)?;
        let minimum_commit_at = funding_deadline
            .checked_add(FIRST_COMMIT_WINDOW)
            .ok_or(Error::InvalidParams)?;
        if first_commit_at < minimum_commit_at {
            return Err(Error::InvalidParams);
        }
        // Validate the whole immutable schedule, including emergency refunds,
        // before creating a room or accepting any contributions.
        let remaining_intervals = member_target.checked_sub(1).ok_or(Error::InvalidParams)?;
        interval_seconds
            .checked_mul(remaining_intervals as u64)
            .and_then(|offset| first_draw_at.checked_add(offset))
            .and_then(|last_draw| last_draw.checked_add(GRACE_PERIOD))
            .ok_or(Error::InvalidParams)?;
        // Preserve the existing Room cadence field for older decoders. The
        // schedule getter, not this compatibility enum, defines custom days.
        let cadence = if interval_seconds == 30 * SECONDS_PER_DAY {
            Cadence::Monthly
        } else {
            Cadence::Weekly
        };
        let room_id = create_installment_room_inner(
            &env,
            host,
            code,
            name,
            member_target,
            share,
            cadence,
            funding_deadline,
        )?;
        let schedule = RoomSchedule {
            version: 1,
            interval_seconds,
            first_draw_at,
            first_commit_at,
            funding_deadline,
        };
        env.storage()
            .persistent()
            .set(&DataKey::RoomSchedule(room_id), &schedule);
        let mut room: Room = env
            .storage()
            .persistent()
            .get(&DataKey::Room(room_id))
            .ok_or(Error::NotFound)?;
        room.first_kocok = first_commit_at;
        env.storage()
            .persistent()
            .set(&DataKey::Room(room_id), &room);
        refresh_installment_state(&env, room_id, &room);
        Ok(room_id)
    }

    /// Contribute a positive installment from the authenticated member's own
    /// wallet. A failed token transfer rolls back both accounting and payment.
    pub fn deposit_room(
        env: Env,
        room_id: u32,
        member: Address,
        amount: i128,
    ) -> Result<(), Error> {
        member.require_auth();
        let room: Room = env
            .storage()
            .persistent()
            .get(&DataKey::Room(room_id))
            .ok_or(Error::NotFound)?;
        if !is_installment(&env, room_id)
            || room.status != RoomStatus::Open
            || env.ledger().timestamp() >= room.join_deadline
        {
            return Err(Error::WrongStatus);
        }
        let members: Vec<Address> = env
            .storage()
            .persistent()
            .get(&DataKey::Members(room_id))
            .unwrap_or_else(|| Vec::new(&env));
        if !members.iter().any(|m| m == member) {
            return Err(Error::NotMember);
        }
        let obligation = room
            .share
            .checked_mul(room.member_target as i128)
            .ok_or(Error::InvalidParams)?;
        let key = DataKey::Locked(room_id, member.clone());
        let paid: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        let remaining = obligation.checked_sub(paid).ok_or(Error::InvalidParams)?;
        if amount <= 0 || amount > remaining {
            return Err(Error::InvalidParams);
        }
        let next_paid = paid.checked_add(amount).ok_or(Error::InvalidParams)?;
        let pool = room_pool(&env, room_id);
        let next_pool = pool.checked_add(amount).ok_or(Error::InvalidParams)?;
        let token: Address = env
            .storage()
            .instance()
            .get(&DataKey::Token)
            .ok_or(Error::NotInitialized)?;
        token::Client::new(&env, &token).transfer(
            &member,
            &env.current_contract_address(),
            &amount,
        );
        env.storage().persistent().set(&key, &next_paid);
        env.storage()
            .persistent()
            .set(&DataKey::RoomPool(room_id), &next_pool);
        refresh_installment_state(&env, room_id, &room);
        env.events()
            .publish((symbol_short!("deposit"), room_id, member), amount);
        Ok(())
    }

    /// Join a room by its code before the join deadline, locking N × share.
    pub fn join_room(env: Env, room_id: u32, code: Symbol, member: Address) -> Result<(), Error> {
        if is_scheduled_only(&env) && !is_account_address(&member) {
            return Err(Error::InvalidParams);
        }
        member.require_auth();
        let mut room: Room = env
            .storage()
            .persistent()
            .get(&DataKey::Room(room_id))
            .ok_or(Error::NotFound)?;
        if room.status != RoomStatus::Open {
            return Err(Error::WrongStatus);
        }
        if room.code != code {
            return Err(Error::NotFound);
        }
        // The join window closes at the deadline even if the room stays Open.
        if env.ledger().timestamp() >= room.join_deadline {
            return Err(Error::WrongStatus);
        }
        let mut members: Vec<Address> = env
            .storage()
            .persistent()
            .get(&DataKey::Members(room_id))
            .unwrap_or_else(|| Vec::new(&env));
        if members.iter().any(|m| m == member) {
            return Err(Error::AlreadyJoined);
        }
        if members.len() >= room.member_target {
            return Err(Error::RoomFull);
        }
        let total = if is_installment(&env, room_id) {
            0
        } else {
            let token: Address = env
                .storage()
                .instance()
                .get(&DataKey::Token)
                .ok_or(Error::NotInitialized)?;
            let total = room.share * (room.member_target as i128);
            token::Client::new(&env, &token).transfer(
                &member,
                &env.current_contract_address(),
                &total,
            );
            total
        };
        members.push_back(member.clone());
        env.storage()
            .persistent()
            .set(&DataKey::Members(room_id), &members);
        env.storage()
            .persistent()
            .set(&DataKey::Locked(room_id, member.clone()), &total);
        // Keep room.member_count in sync with the actual roster so off-chain
        // readers (UI, scripts) don't have to load Members separately.
        room.member_count = members.len();
        env.storage()
            .persistent()
            .set(&DataKey::Room(room_id), &room);

        refresh_installment_state(&env, room_id, &room);

        env.events()
            .publish((symbol_short!("join"), member), room_id);
        Ok(())
    }

    /// Leave a room while still Open; full refund of the lock.
    pub fn leave_room(env: Env, room_id: u32, member: Address) -> Result<(), Error> {
        member.require_auth();
        let mut room: Room = env
            .storage()
            .persistent()
            .get(&DataKey::Room(room_id))
            .ok_or(Error::NotFound)?;
        if room.status != RoomStatus::Open {
            return Err(Error::WrongStatus);
        }
        // Host can't leave — they cancel the room instead (refunds everyone).
        if member == room.host {
            return Err(Error::InvalidParams);
        }
        let members: Vec<Address> = env
            .storage()
            .persistent()
            .get(&DataKey::Members(room_id))
            .unwrap_or_else(|| Vec::new(&env));
        let mut found = false;
        let mut next: Vec<Address> = Vec::new(&env);
        for m in members.iter() {
            if m == member {
                found = true;
                continue;
            }
            next.push_back(m);
        }
        if !found {
            return Err(Error::NotMember);
        }
        refund_member(&env, room_id, &member);
        env.storage()
            .persistent()
            .set(&DataKey::Members(room_id), &next);
        // Keep room.member_count in sync (see join_room).
        room.member_count = next.len();
        env.storage()
            .persistent()
            .set(&DataKey::Room(room_id), &room);

        refresh_installment_state(&env, room_id, &room);

        env.events()
            .publish((symbol_short!("leave"), member), room_id);
        Ok(())
    }

    /// Host starts the room when all N seats are filled. Locks the roster.
    pub fn start_room(env: Env, room_id: u32, host: Address) -> Result<(), Error> {
        host.require_auth();
        let mut room: Room = env
            .storage()
            .persistent()
            .get(&DataKey::Room(room_id))
            .ok_or(Error::NotFound)?;
        if host != room.host {
            return Err(Error::NotHost);
        }
        if room.status != RoomStatus::Open {
            return Err(Error::WrongStatus);
        }
        // Starting after the first commit deadline would create an Active room
        // with no opportunity for commitments. The still-Open room can be
        // cancelled and fully refunded instead.
        let installment = is_installment(&env, room_id);
        let now = env.ledger().timestamp();
        if now
            >= if installment {
                room.join_deadline
            } else {
                room.first_kocok
            }
        {
            return Err(Error::WrongStatus);
        }
        let members: Vec<Address> = env
            .storage()
            .persistent()
            .get(&DataKey::Members(room_id))
            .unwrap_or_else(|| Vec::new(&env));
        if members.len() != room.member_target {
            return Err(Error::InvalidParams);
        }
        if installment {
            let obligation = room
                .share
                .checked_mul(room.member_target as i128)
                .ok_or(Error::InvalidParams)?;
            let expected_pool = obligation
                .checked_mul(room.member_target as i128)
                .ok_or(Error::InvalidParams)?;
            for member in members.iter() {
                let paid: i128 = env
                    .storage()
                    .persistent()
                    .get(&DataKey::Locked(room_id, member))
                    .unwrap_or(0);
                if paid != obligation {
                    return Err(Error::NotFullyFunded);
                }
            }
            // A balance belonging to another room cannot satisfy this gate.
            if room_pool(&env, room_id) != expected_pool {
                return Err(Error::NotFullyFunded);
            }
            if let Some(schedule) = room_schedule(&env, room_id) {
                if now >= schedule.first_commit_at {
                    return Err(Error::WrongStatus);
                }
                room.first_kocok = schedule.first_commit_at;
            } else {
                room.first_kocok = now
                    .checked_add(FIRST_COMMIT_WINDOW)
                    .ok_or(Error::InvalidParams)?;
            }
        }
        room.status = RoomStatus::Active;
        room.member_count = room.member_target;
        room.round = 1;
        env.storage()
            .persistent()
            .set(&DataKey::Room(room_id), &room);
        env.storage()
            .persistent()
            .set(&DataKey::KocokAt(room_id, 1u32), &room.first_kocok);

        refresh_installment_state(&env, room_id, &room);

        env.events()
            .publish((symbol_short!("start"), host), room_id);
        Ok(())
    }

    /// Cancel a room while Open. Host can always cancel. After the join
    /// deadline, anyone can cancel a still-unstarted room (anti-deadlock).
    /// Every member is refunded their lock.
    pub fn cancel_room(env: Env, room_id: u32, caller: Address) -> Result<(), Error> {
        caller.require_auth();
        let mut room: Room = env
            .storage()
            .persistent()
            .get(&DataKey::Room(room_id))
            .ok_or(Error::NotFound)?;
        if room.status != RoomStatus::Open {
            return Err(Error::WrongStatus);
        }
        let now = env.ledger().timestamp();
        let not_expired = if is_installment(&env, room_id) {
            now < room.join_deadline
        } else {
            // Preserve the historical boundary for legacy rooms.
            now <= room.join_deadline
        };
        if caller != room.host && not_expired {
            return Err(Error::NotHost);
        }
        let members: Vec<Address> = env
            .storage()
            .persistent()
            .get(&DataKey::Members(room_id))
            .unwrap_or_else(|| Vec::new(&env));
        for m in members.iter() {
            refund_member(&env, room_id, &m);
        }
        room.status = RoomStatus::Dissolved;
        env.storage()
            .persistent()
            .set(&DataKey::Room(room_id), &room);

        refresh_installment_state(&env, room_id, &room);

        env.events()
            .publish((symbol_short!("dissolve"), caller), room_id);
        Ok(())
    }

    /// Fix an eligible member's secret before the reveal window opens.
    pub fn commit_draw(
        env: Env,
        room_id: u32,
        member: Address,
        commitment: BytesN<32>,
    ) -> Result<(), Error> {
        member.require_auth();
        let room: Room = env
            .storage()
            .persistent()
            .get(&DataKey::Room(room_id))
            .ok_or(Error::NotFound)?;
        ensure_eligible(&env, room_id, &room, &member)?;
        if draw_phase_for(&env, room_id, &room)? != DrawPhase::Commit {
            return Err(Error::WrongStatus);
        }
        let key = DataKey::Commitment(room_id, room.round, member.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyCommitted);
        }
        env.storage().persistent().set(&key, &commitment);
        let count_key = DataKey::CommitCount(room_id, room.round);
        let count: u32 = env.storage().persistent().get(&count_key).unwrap_or(0);
        env.storage().persistent().set(&count_key, &(count + 1));
        refresh_installment_state(&env, room_id, &room);
        env.events().publish(
            (symbol_short!("commit"), room_id, room.round, member),
            commitment,
        );
        Ok(())
    }

    /// Open a prior commitment during the reveal window. The contract
    /// recomputes the commitment with its own address and the current room
    /// round, so copied values from another round or deployment cannot open.
    pub fn reveal_draw(
        env: Env,
        room_id: u32,
        member: Address,
        secret: BytesN<32>,
    ) -> Result<(), Error> {
        member.require_auth();
        let room: Room = env
            .storage()
            .persistent()
            .get(&DataKey::Room(room_id))
            .ok_or(Error::NotFound)?;
        ensure_eligible(&env, room_id, &room, &member)?;
        if draw_phase_for(&env, room_id, &room)? != DrawPhase::Reveal {
            return Err(Error::WrongStatus);
        }
        let reveal_key = DataKey::Reveal(room_id, room.round, member.clone());
        if env.storage().persistent().has(&reveal_key) {
            return Err(Error::AlreadyRevealed);
        }
        let committed: BytesN<32> = env
            .storage()
            .persistent()
            .get(&DataKey::Commitment(room_id, room.round, member.clone()))
            .ok_or(Error::NoCommitment)?;
        let expected = commitment_hash(
            &env,
            &env.current_contract_address(),
            room_id,
            room.round,
            &member,
            &secret,
        );
        if committed != expected {
            return Err(Error::InvalidReveal);
        }
        env.storage().persistent().set(&reveal_key, &secret);
        let count_key = DataKey::RevealCount(room_id, room.round);
        let count: u32 = env.storage().persistent().get(&count_key).unwrap_or(0);
        env.storage().persistent().set(&count_key, &(count + 1));
        refresh_installment_state(&env, room_id, &room);
        env.events().publish(
            (symbol_short!("reveal"), room_id, room.round, member),
            expected,
        );
        Ok(())
    }

    /// Complete a round after the reveal deadline. Revealed secrets are
    /// combined in roster order and only revealers can win that round. If no
    /// eligible member revealed, immutable round context selects from all
    /// unwon members so the prefunded cycle still advances.
    pub fn finalize_draw(env: Env, room_id: u32, caller: Address) -> Result<Address, Error> {
        caller.require_auth();
        let mut room: Room = env
            .storage()
            .persistent()
            .get(&DataKey::Room(room_id))
            .ok_or(Error::NotFound)?;
        if room.status != RoomStatus::Active {
            return Err(Error::WrongStatus);
        }
        let members: Vec<Address> = env
            .storage()
            .persistent()
            .get(&DataKey::Members(room_id))
            .unwrap_or_else(|| Vec::new(&env));
        if !members.iter().any(|m| m == caller) {
            return Err(Error::NotMember);
        }
        if draw_phase_for(&env, room_id, &room)? != DrawPhase::Finalizable {
            return Err(Error::NotYet);
        }
        let deadline: u64 = env
            .storage()
            .persistent()
            .get(&DataKey::KocokAt(room_id, room.round))
            .ok_or(Error::NotFound)?;

        let mut entropy: Bytes = env.current_contract_address().to_xdr(&env);
        entropy.append(&room_id.to_xdr(&env));
        entropy.append(&room.round.to_xdr(&env));
        let mut unwon: Vec<Address> = Vec::new(&env);
        let mut pool: Vec<Address> = Vec::new(&env);
        for m in members.iter() {
            let won: bool = env
                .storage()
                .persistent()
                .get(&DataKey::Won(room_id, m.clone()))
                .unwrap_or(false);
            if !won {
                unwon.push_back(m.clone());
                if let Some(secret) = env
                    .storage()
                    .persistent()
                    .get::<_, BytesN<32>>(&DataKey::Reveal(room_id, room.round, m.clone()))
                {
                    pool.push_back(m);
                    entropy.append(&Bytes::from(secret));
                }
            }
        }
        if unwon.is_empty() {
            return Err(Error::WrongStatus);
        }
        let fallback = pool.is_empty();
        if fallback {
            pool = unwon;
        }
        let digest = env.crypto().sha256(&entropy).to_bytes();
        let mut ticket = 0u64;
        for i in 0..8 {
            ticket = (ticket << 8) | (digest.get_unchecked(i) as u64);
        }
        let winner_idx: u32 = (ticket % (pool.len() as u64)) as u32;
        let winner: Address = pool.get(winner_idx).unwrap();
        let pot = room.share * (room.member_count as i128);
        let next_pool = if is_installment(&env, room_id) {
            Some(
                room_pool(&env, room_id)
                    .checked_sub(pot)
                    .filter(|balance| *balance >= 0)
                    .ok_or(Error::NotFullyFunded)?,
            )
        } else {
            None
        };
        let token: Address = env
            .storage()
            .instance()
            .get(&DataKey::Token)
            .ok_or(Error::NotInitialized)?;
        token::Client::new(&env, &token).transfer(&env.current_contract_address(), &winner, &pot);
        if let Some(pool) = next_pool {
            env.storage()
                .persistent()
                .set(&DataKey::RoomPool(room_id), &pool);
        }
        env.storage()
            .persistent()
            .set(&DataKey::Won(room_id, winner.clone()), &true);
        env.storage()
            .persistent()
            .set(&DataKey::Winner(room_id, room.round), &winner);

        let reveals: u32 = env
            .storage()
            .persistent()
            .get(&DataKey::RevealCount(room_id, room.round))
            .unwrap_or(0);
        env.events().publish(
            (
                symbol_short!("finalize"),
                room_id,
                room.round,
                winner.clone(),
            ),
            (pot, reveals, fallback),
        );

        // Advance to the next round, or close the cycle.
        if room.round >= room.member_count {
            room.status = RoomStatus::Done;
        } else {
            let interval = room_schedule(&env, room_id)
                .map(|schedule| schedule.interval_seconds)
                .unwrap_or_else(|| cadence_seconds(room.cadence));
            let next_at = deadline.checked_add(interval).ok_or(Error::InvalidParams)?;
            env.storage()
                .persistent()
                .set(&DataKey::KocokAt(room_id, room.round + 1), &next_at);
        }
        room.round += 1;
        env.storage()
            .persistent()
            .set(&DataKey::Room(room_id), &room);
        refresh_installment_state(&env, room_id, &room);
        Ok(winner)
    }

    /// Host can push the current kocok later by up to MAX_POSTPONE_SECONDS,
    /// once per round. Subsequent kocoks compound the delay because the
    /// next deadline is derived from the current one.
    pub fn postpone_kocok(env: Env, room_id: u32, host: Address, delay: u64) -> Result<(), Error> {
        host.require_auth();
        let room: Room = env
            .storage()
            .persistent()
            .get(&DataKey::Room(room_id))
            .ok_or(Error::NotFound)?;
        if host != room.host {
            return Err(Error::NotHost);
        }
        if room.status != RoomStatus::Active {
            return Err(Error::WrongStatus);
        }
        // Members agreed to immutable dates before funding a scheduled room.
        // A unilateral host delay would violate those terms.
        if room_schedule(&env, room_id).is_some() {
            return Err(Error::WrongStatus);
        }
        // Changing the deadline after a commitment exists would change the
        // agreed protocol window. Postpone is valid only before the first
        // commitment and while the round is still in Commit.
        if draw_phase_for(&env, room_id, &room)? != DrawPhase::Commit {
            return Err(Error::WrongStatus);
        }
        let commit_count: u32 = env
            .storage()
            .persistent()
            .get(&DataKey::CommitCount(room_id, room.round))
            .unwrap_or(0);
        if commit_count > 0 {
            return Err(Error::CommitStarted);
        }
        if delay == 0 || delay > MAX_POSTPONE_SECONDS {
            return Err(Error::InvalidParams);
        }
        let used: bool = env
            .storage()
            .persistent()
            .get(&DataKey::Postponed(room_id, room.round))
            .unwrap_or(false);
        if used {
            return Err(Error::AlreadyPostponed);
        }
        let deadline: u64 = env
            .storage()
            .persistent()
            .get(&DataKey::KocokAt(room_id, room.round))
            .ok_or(Error::NotFound)?;
        env.storage()
            .persistent()
            .set(&DataKey::KocokAt(room_id, room.round), &(deadline + delay));
        env.storage()
            .persistent()
            .set(&DataKey::Postponed(room_id, room.round), &true);
        refresh_installment_state(&env, room_id, &room);
        Ok(())
    }

    /// Safety valve: any member may dissolve a stuck Active room after the
    /// current reveal deadline has lapsed by GRACE_PERIOD. Each unwon member
    /// is refunded N × share (their full unwon allocation). In normal use
    /// the permissionless `finalize_draw()` keeps this from ever firing.
    pub fn emergency_dissolve(env: Env, room_id: u32, caller: Address) -> Result<(), Error> {
        caller.require_auth();
        let mut room: Room = env
            .storage()
            .persistent()
            .get(&DataKey::Room(room_id))
            .ok_or(Error::NotFound)?;
        if room.status != RoomStatus::Active {
            return Err(Error::WrongStatus);
        }
        let members: Vec<Address> = env
            .storage()
            .persistent()
            .get(&DataKey::Members(room_id))
            .unwrap_or_else(|| Vec::new(&env));
        if !members.iter().any(|m| m == caller) {
            return Err(Error::NotMember);
        }
        let now = env.ledger().timestamp();
        let deadline: u64 = env
            .storage()
            .persistent()
            .get(&DataKey::KocokAt(room_id, room.round))
            .ok_or(Error::NotFound)?;
        let dissolve_at = deadline
            .checked_add(reveal_window(&env, room_id))
            .and_then(|reveal_at| reveal_at.checked_add(GRACE_PERIOD))
            .ok_or(Error::InvalidParams)?;
        if now < dissolve_at {
            return Err(Error::NotYet);
        }
        let token: Address = env
            .storage()
            .instance()
            .get(&DataKey::Token)
            .ok_or(Error::NotInitialized)?;
        let client = token::Client::new(&env, &token);
        let refund_each = room.share * (room.member_count as i128);
        for m in members.iter() {
            let won: bool = env
                .storage()
                .persistent()
                .get(&DataKey::Won(room_id, m.clone()))
                .unwrap_or(false);
            if !won {
                if is_installment(&env, room_id) {
                    let next_pool = room_pool(&env, room_id)
                        .checked_sub(refund_each)
                        .filter(|balance| *balance >= 0)
                        .ok_or(Error::NotFullyFunded)?;
                    env.storage()
                        .persistent()
                        .set(&DataKey::RoomPool(room_id), &next_pool);
                }
                client.transfer(&env.current_contract_address(), &m, &refund_each);
            }
        }
        room.status = RoomStatus::Dissolved;
        env.storage()
            .persistent()
            .set(&DataKey::Room(room_id), &room);

        refresh_installment_state(&env, room_id, &room);

        env.events()
            .publish((symbol_short!("emerg"), caller), room_id);
        Ok(())
    }

    // ───────── read-only getters ─────────

    /// Permissionless rent maintenance for installment rooms. This renews
    /// existing live entries; it cannot restore already archived entries.
    /// Multi-month production cycles must keep invoking this or restore state
    /// before expiration. It does not move tokens or change room terms.
    pub fn keepalive_room(env: Env, room_id: u32) -> Result<(), Error> {
        let room: Room = env
            .storage()
            .persistent()
            .get(&DataKey::Room(room_id))
            .ok_or(Error::NotFound)?;
        if !is_installment(&env, room_id) {
            return Err(Error::WrongStatus);
        }
        refresh_installment_state(&env, room_id, &room);
        Ok(())
    }

    pub fn get_room(env: Env, room_id: u32) -> Result<Room, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Room(room_id))
            .ok_or(Error::NotFound)
    }
    pub fn get_members(env: Env, room_id: u32) -> Vec<Address> {
        env.storage()
            .persistent()
            .get(&DataKey::Members(room_id))
            .unwrap_or_else(|| Vec::new(&env))
    }
    pub fn room_by_code(env: Env, code: Symbol) -> Result<u32, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::RoomByCode(code))
            .ok_or(Error::NotFound)
    }
    pub fn locked_of(env: Env, room_id: u32, member: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::Locked(room_id, member))
            .unwrap_or(0)
    }
    pub fn funding_state(env: Env, room_id: u32) -> Result<FundingState, Error> {
        let room: Room = env
            .storage()
            .persistent()
            .get(&DataKey::Room(room_id))
            .ok_or(Error::NotFound)?;
        let obligation = room
            .share
            .checked_mul(room.member_target as i128)
            .ok_or(Error::InvalidParams)?;
        let installment = is_installment(&env, room_id);
        let members: Vec<Address> = env
            .storage()
            .persistent()
            .get(&DataKey::Members(room_id))
            .unwrap_or_else(|| Vec::new(&env));
        let mut fully_funded_count = 0;
        let mut legacy_pool = 0i128;
        for member in members.iter() {
            let paid: i128 = env
                .storage()
                .persistent()
                .get(&DataKey::Locked(room_id, member.clone()))
                .unwrap_or(0);
            if paid == obligation {
                fully_funded_count += 1;
            }
            if !installment {
                // Old active rooms retain historical Locked values after each
                // payout. Derive their unspent allocation from winners instead.
                let won: bool = env
                    .storage()
                    .persistent()
                    .get(&DataKey::Won(room_id, member))
                    .unwrap_or(false);
                if room.status == RoomStatus::Open || (room.status == RoomStatus::Active && !won) {
                    legacy_pool = legacy_pool.checked_add(paid).ok_or(Error::InvalidParams)?;
                }
            }
        }
        Ok(FundingState {
            mode: if installment {
                FundingMode::Installments
            } else {
                FundingMode::LegacyFull
            },
            obligation,
            pooled: if installment {
                room_pool(&env, room_id)
            } else {
                legacy_pool
            },
            fully_funded_count,
            deadline: room.join_deadline,
        })
    }
    pub fn has_won(env: Env, room_id: u32, member: Address) -> bool {
        env.storage()
            .persistent()
            .get(&DataKey::Won(room_id, member))
            .unwrap_or(false)
    }
    pub fn winner_of(env: Env, room_id: u32, round: u32) -> Result<Address, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Winner(room_id, round))
            .ok_or(Error::NotFound)
    }
    pub fn kocok_at(env: Env, room_id: u32, round: u32) -> Result<u64, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::KocokAt(room_id, round))
            .ok_or(Error::NotFound)
    }
    pub fn reveal_at(env: Env, room_id: u32, round: u32) -> Result<u64, Error> {
        let commit_at: u64 = env
            .storage()
            .persistent()
            .get(&DataKey::KocokAt(room_id, round))
            .ok_or(Error::NotFound)?;
        commit_at
            .checked_add(reveal_window(&env, room_id))
            .ok_or(Error::InvalidParams)
    }
    pub fn draw_phase(env: Env, room_id: u32) -> Result<DrawPhase, Error> {
        let room: Room = env
            .storage()
            .persistent()
            .get(&DataKey::Room(room_id))
            .ok_or(Error::NotFound)?;
        draw_phase_for(&env, room_id, &room)
    }
    pub fn has_committed(env: Env, room_id: u32, round: u32, member: Address) -> bool {
        env.storage()
            .persistent()
            .has(&DataKey::Commitment(room_id, round, member))
    }
    pub fn has_revealed(env: Env, room_id: u32, round: u32, member: Address) -> bool {
        env.storage()
            .persistent()
            .has(&DataKey::Reveal(room_id, round, member))
    }
    pub fn commit_count(env: Env, room_id: u32, round: u32) -> u32 {
        env.storage()
            .persistent()
            .get(&DataKey::CommitCount(room_id, round))
            .unwrap_or(0)
    }
    pub fn reveal_count(env: Env, room_id: u32, round: u32) -> u32 {
        env.storage()
            .persistent()
            .get(&DataKey::RevealCount(room_id, round))
            .unwrap_or(0)
    }
    pub fn room_count(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::RoomCount)
            .unwrap_or(0)
    }
}

fn create_room_inner(
    env: &Env,
    host: Address,
    code: Symbol,
    name: String,
    member_target: u32,
    share: i128,
    cadence: Cadence,
    first_kocok: u64,
    join_deadline: u64,
    prototype: Option<PrototypeRoomSettings>,
) -> Result<u32, Error> {
    if is_scheduled_only(env) {
        return Err(Error::WrongStatus);
    }
    host.require_auth();
    let now = env.ledger().timestamp();
    let prototype_valid = prototype.as_ref().map_or(true, |settings| {
        member_target >= 4
            && name.len() >= 2
            && name.len() <= 40
            && share >= MIN_PROTOTYPE_SHARE_STROOPS
            && share <= MAX_PROTOTYPE_SHARE_STROOPS
            && valid_prototype_schedule(env, now, first_kocok, join_deadline, &settings.time_zone)
    });
    let legacy_valid = prototype.is_some()
        || member_target >= MIN_MEMBERS
            && first_kocok >= now + JOIN_WINDOW
            && join_deadline < first_kocok;
    if member_target > MAX_MEMBERS || share <= 0 || !prototype_valid || !legacy_valid {
        return Err(Error::InvalidParams);
    }
    if env
        .storage()
        .persistent()
        .has(&DataKey::RoomByCode(code.clone()))
    {
        return Err(Error::InvalidParams);
    }
    let token: Address = env
        .storage()
        .instance()
        .get(&DataKey::Token)
        .ok_or(Error::NotInitialized)?;
    let prev: u32 = env
        .storage()
        .instance()
        .get(&DataKey::RoomCount)
        .unwrap_or(0);
    let room_id = prev.checked_add(1).ok_or(Error::InvalidParams)?;
    let total = share
        .checked_mul(member_target as i128)
        .ok_or(Error::InvalidParams)?;
    token::Client::new(env, &token).transfer(&host, &env.current_contract_address(), &total);
    let room = Room {
        host: host.clone(),
        name,
        code: code.clone(),
        member_target,
        share,
        cadence,
        first_kocok,
        join_deadline,
        status: RoomStatus::Open,
        member_count: 1,
        round: 0,
    };
    env.storage()
        .persistent()
        .set(&DataKey::Room(room_id), &room);
    env.storage()
        .persistent()
        .set(&DataKey::RoomByCode(code), &room_id);
    let mut members: Vec<Address> = Vec::new(env);
    members.push_back(host.clone());
    env.storage()
        .persistent()
        .set(&DataKey::Members(room_id), &members);
    env.storage()
        .persistent()
        .set(&DataKey::Locked(room_id, host.clone()), &total);
    if let Some(settings) = prototype {
        env.storage()
            .persistent()
            .set(&DataKey::PrototypeRoomSettings(room_id), &settings);
    }
    env.storage().instance().set(&DataKey::RoomCount, &room_id);
    env.events()
        .publish((symbol_short!("create"), host), room_id);
    Ok(room_id)
}

fn valid_prototype_schedule(
    env: &Env,
    now: u64,
    first_kocok: u64,
    join_deadline: u64,
    time_zone: &String,
) -> bool {
    join_deadline > now
        && first_kocok > join_deadline
        && first_kocok - now <= MAX_PROTOTYPE_DRAW_AHEAD
        && valid_prototype_time_zone(env, time_zone)
}

fn valid_prototype_time_zone(env: &Env, time_zone: &String) -> bool {
    ["UTC", "Asia/Manila", "Asia/Jakarta", "Asia/Ho_Chi_Minh"]
        .iter()
        .any(|zone| *time_zone == String::from_str(env, zone))
}

fn is_scheduled_only(env: &Env) -> bool {
    env.storage()
        .instance()
        .get(&DataKey::ScheduledOnly)
        .unwrap_or(false)
}

fn is_account_address(address: &Address) -> bool {
    let encoded = address.to_string();
    if encoded.len() != 56 {
        return false;
    }
    let mut bytes = [0u8; 56];
    encoded.copy_into_slice(&mut bytes);
    bytes[0] == b'G'
}

fn valid_scheduled_code(env: &Env, code: &Symbol) -> bool {
    // SDK22 exposes Symbol::to_string only on the host, not WASM. Canonical
    // ScVal symbol XDR has a four-byte discriminant, u32 byte length, then
    // padded bytes. Symbols are at most32bytes, so the low length byte suffices.
    let encoded = code.to_xdr(env);
    if encoded.len() != 16 || encoded.get(7) != Some(6) {
        return false;
    }
    (8..14).all(|index| b"23456789ABCDEFGHJKLMNPQRSTUVWXYZ".contains(&encoded.get(index).unwrap()))
}

fn valid_scheduled_name(name: &String) -> bool {
    let length = name.len() as usize;
    if length == 0 || length > 120 {
        return false;
    }
    let mut bytes = [0u8; 120];
    name.copy_into_slice(&mut bytes[..length]);
    let Ok(text) = core::str::from_utf8(&bytes[..length]) else {
        return false;
    };
    !text.trim().is_empty()
        && text.trim() == text
        && text
            .chars()
            .all(|c| !c.is_control() && c != '<' && c != '>')
}

// Called within the original creation invocation frame, so require_auth binds
// all entry-point arguments exactly once. No public bypass or storage toggle.
fn create_installment_room_inner(
    env: &Env,
    host: Address,
    code: Symbol,
    name: String,
    member_target: u32,
    share: i128,
    cadence: Cadence,
    funding_deadline: u64,
) -> Result<u32, Error> {
    host.require_auth();
    let now = env.ledger().timestamp();
    if member_target < MIN_MEMBERS
        || member_target > MAX_MEMBERS
        || share <= 0
        || funding_deadline <= now
        || funding_deadline - now > MAX_FUNDING_WINDOW
        || funding_deadline.checked_add(FIRST_COMMIT_WINDOW).is_none()
    {
        return Err(Error::InvalidParams);
    }
    // Preserve the old network retention-capability bound. Actual renewal uses
    // bounded TTLs and requires submitted operational upkeep.
    let retention_horizon = (funding_deadline - now)
        .checked_add(FIRST_COMMIT_WINDOW)
        .ok_or(Error::InvalidParams)?;
    if retention_horizon > env.storage().max_ttl() as u64 {
        return Err(Error::InvalidParams);
    }
    let obligation = share
        .checked_mul(member_target as i128)
        .ok_or(Error::InvalidParams)?;
    obligation
        .checked_mul(member_target as i128)
        .ok_or(Error::InvalidParams)?;
    if env
        .storage()
        .persistent()
        .has(&DataKey::RoomByCode(code.clone()))
    {
        return Err(Error::InvalidParams);
    }
    if !env.storage().instance().has(&DataKey::Token) {
        return Err(Error::NotInitialized);
    }
    let prev: u32 = env
        .storage()
        .instance()
        .get(&DataKey::RoomCount)
        .unwrap_or(0);
    let room_id = prev.checked_add(1).ok_or(Error::InvalidParams)?;
    let room = Room {
        host: host.clone(),
        name,
        code: code.clone(),
        member_target,
        share,
        cadence,
        first_kocok: 0,
        join_deadline: funding_deadline,
        status: RoomStatus::Open,
        member_count: 1,
        round: 0,
    };
    env.storage()
        .persistent()
        .set(&DataKey::Room(room_id), &room);
    env.storage()
        .persistent()
        .set(&DataKey::RoomByCode(code), &room_id);
    env.storage().persistent().set(
        &DataKey::Members(room_id),
        &Vec::from_array(env, [host.clone()]),
    );
    env.storage()
        .persistent()
        .set(&DataKey::Installment(room_id), &true);
    env.storage()
        .persistent()
        .set(&DataKey::RoomPool(room_id), &0i128);
    env.storage().instance().set(&DataKey::RoomCount, &room_id);
    refresh_installment_state(env, room_id, &room);
    env.events()
        .publish((symbol_short!("create"), host), room_id);
    Ok(room_id)
}

fn is_installment(env: &Env, room_id: u32) -> bool {
    env.storage()
        .persistent()
        .get(&DataKey::Installment(room_id))
        .unwrap_or(false)
}

fn room_schedule(env: &Env, room_id: u32) -> Option<RoomSchedule> {
    env.storage()
        .persistent()
        .get(&DataKey::RoomSchedule(room_id))
}

fn reveal_window(env: &Env, room_id: u32) -> u64 {
    if room_schedule(env, room_id).is_some() {
        SCHEDULED_REVEAL_WINDOW
    } else {
        REVEAL_WINDOW
    }
}

fn room_pool(env: &Env, room_id: u32) -> i128 {
    env.storage()
        .persistent()
        .get(&DataKey::RoomPool(room_id))
        .unwrap_or(0)
}

fn extend_entry(env: &Env, key: DataKey, threshold: u32, target: u32) {
    if env.storage().persistent().has(&key) {
        env.storage()
            .persistent()
            .extend_ttl(&key, threshold, target);
    }
}

fn refresh_installment_state(env: &Env, room_id: u32, room: &Room) {
    if !is_installment(env, room_id) {
        return;
    }
    let max_ttl = env.storage().max_ttl();
    let data_target = DATA_TTL_TARGET.min(max_ttl);
    let data_threshold = DATA_TTL_THRESHOLD.min(data_target);
    let code_target = CODE_TTL_TARGET.min(max_ttl);
    let code_threshold = CODE_TTL_THRESHOLD.min(code_target);
    env.storage()
        .instance()
        .extend_ttl(code_threshold, code_target);
    let token: Address = env
        .storage()
        .instance()
        .get(&DataKey::Token)
        .expect("initialized");
    env.deployer()
        .extend_ttl(token.clone(), code_threshold, code_target);
    if room_pool(env, room_id) > 0 {
        // The native SAC owns the contract's token-balance entry. Its balance
        // getter renews that entry to its own 30-day ledger TTL; we cannot
        // directly mutate another contract's storage. Keepalive must run before
        // that entry expires, or the caller must restore it first.
        token::Client::new(env, &token).balance(&env.current_contract_address());
    }
    extend_entry(env, DataKey::Room(room_id), data_threshold, data_target);
    extend_entry(env, DataKey::Members(room_id), data_threshold, data_target);
    extend_entry(
        env,
        DataKey::RoomByCode(room.code.clone()),
        data_threshold,
        data_target,
    );
    extend_entry(
        env,
        DataKey::Installment(room_id),
        data_threshold,
        data_target,
    );
    extend_entry(env, DataKey::RoomPool(room_id), data_threshold, data_target);
    extend_entry(
        env,
        DataKey::RoomSchedule(room_id),
        data_threshold,
        data_target,
    );
    let members: Vec<Address> = env
        .storage()
        .persistent()
        .get(&DataKey::Members(room_id))
        .unwrap_or_else(|| Vec::new(env));
    for member in members.iter() {
        extend_entry(
            env,
            DataKey::Locked(room_id, member.clone()),
            data_threshold,
            data_target,
        );
        extend_entry(
            env,
            DataKey::Won(room_id, member.clone()),
            data_threshold,
            data_target,
        );
        extend_entry(
            env,
            DataKey::Commitment(room_id, room.round, member.clone()),
            data_threshold,
            data_target,
        );
        extend_entry(
            env,
            DataKey::Reveal(room_id, room.round, member),
            data_threshold,
            data_target,
        );
    }
    for round in 1..=room.member_target {
        extend_entry(
            env,
            DataKey::Winner(room_id, round),
            data_threshold,
            data_target,
        );
        extend_entry(
            env,
            DataKey::KocokAt(room_id, round),
            data_threshold,
            data_target,
        );
    }
    extend_entry(
        env,
        DataKey::Postponed(room_id, room.round),
        data_threshold,
        data_target,
    );
    extend_entry(
        env,
        DataKey::CommitCount(room_id, room.round),
        data_threshold,
        data_target,
    );
    extend_entry(
        env,
        DataKey::RevealCount(room_id, room.round),
        data_threshold,
        data_target,
    );
}

fn draw_phase_for(env: &Env, room_id: u32, room: &Room) -> Result<DrawPhase, Error> {
    if room.status != RoomStatus::Active {
        return Err(Error::WrongStatus);
    }
    let commit_at: u64 = env
        .storage()
        .persistent()
        .get(&DataKey::KocokAt(room_id, room.round))
        .ok_or(Error::NotFound)?;
    let now = env.ledger().timestamp();
    if now < commit_at {
        Ok(DrawPhase::Commit)
    } else if now
        < commit_at
            .checked_add(reveal_window(env, room_id))
            .ok_or(Error::InvalidParams)?
    {
        Ok(DrawPhase::Reveal)
    } else {
        Ok(DrawPhase::Finalizable)
    }
}

fn ensure_eligible(env: &Env, room_id: u32, room: &Room, member: &Address) -> Result<(), Error> {
    if room.status != RoomStatus::Active {
        return Err(Error::WrongStatus);
    }
    let members: Vec<Address> = env
        .storage()
        .persistent()
        .get(&DataKey::Members(room_id))
        .unwrap_or_else(|| Vec::new(env));
    if !members.iter().any(|m| m == *member) {
        return Err(Error::NotMember);
    }
    let won: bool = env
        .storage()
        .persistent()
        .get(&DataKey::Won(room_id, member.clone()))
        .unwrap_or(false);
    if won {
        return Err(Error::NotEligible);
    }
    Ok(())
}

fn commitment_hash(
    env: &Env,
    contract: &Address,
    room_id: u32,
    round: u32,
    member: &Address,
    secret: &BytesN<32>,
) -> BytesN<32> {
    // Canonical 140-byte preimage shared with web/lib/server/arisanCommitment:
    // ScVal(Address)=40, ScVal(U32)=8, ScVal(U32)=8,
    // ScVal(Account Address)=44, ScVal(Bytes[32])=40.
    let mut preimage: Bytes = contract.clone().to_xdr(env);
    preimage.append(&room_id.to_xdr(env));
    preimage.append(&round.to_xdr(env));
    preimage.append(&member.clone().to_xdr(env));
    preimage.append(&secret.clone().to_xdr(env));
    env.crypto().sha256(&preimage).to_bytes()
}

fn cadence_seconds(c: Cadence) -> u64 {
    // Default build: cadences run in seconds so the full N=3 cycle is
    // observable in a demo. Build with `--features production-cadences` for
    // the days-based mainnet candidate.
    #[cfg(not(feature = "production-cadences"))]
    {
        match c {
            Cadence::Weekly => 60,
            Cadence::Biweekly => 120,
            Cadence::Monthly => 300,
        }
    }
    #[cfg(feature = "production-cadences")]
    {
        match c {
            Cadence::Weekly => 7 * 24 * 60 * 60,
            Cadence::Biweekly => 14 * 24 * 60 * 60,
            Cadence::Monthly => 30 * 24 * 60 * 60,
        }
    }
}

fn refund_member(env: &Env, room_id: u32, member: &Address) {
    let locked: i128 = env
        .storage()
        .persistent()
        .get(&DataKey::Locked(room_id, member.clone()))
        .unwrap_or(0);
    if locked <= 0 {
        return;
    }
    let token: Address = env
        .storage()
        .instance()
        .get(&DataKey::Token)
        .expect("initialized");
    token::Client::new(env, &token).transfer(&env.current_contract_address(), member, &locked);
    if is_installment(env, room_id) {
        let next_pool = room_pool(env, room_id)
            .checked_sub(locked)
            .filter(|balance| *balance >= 0)
            .expect("room pool covers refund");
        env.storage()
            .persistent()
            .set(&DataKey::RoomPool(room_id), &next_pool);
    }
    env.storage()
        .persistent()
        .remove(&DataKey::Locked(room_id, member.clone()));
}

mod test;
