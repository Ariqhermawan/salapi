#![no_std]

//! Salapi tip router (owner decision, 13 Dec 2026): a tip to an organizer moves
//! from the tipper's wallet in one atomic call, 1% to the Disaster Vault, 1% to
//! Salapi and the rest to the organizer, at the Cause v2 rate and rounding.
//! It has no admin, setter or upgrade, and it never holds a balance: every
//! transfer goes straight from the tipper to its receiver.
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, Env,
};

/// 1% each to the Disaster Vault and Salapi, as Cause v2's `FEE_BPS`.
const FEE_BPS: i128 = 100;
const TTL_THRESHOLD: u32 = 100_000;
const TTL_EXTEND: u32 = 500_000;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Token,
    Vault,
    Salapi,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidAmount = 1,
    SameAddress = 2,
    FeeReceiver = 3,
    Arithmetic = 4,
    Missing = 5,
}

/// Cause v2's `rounded_fee`: `amount * bps / 10_000`, rounded half up.
fn rounded_fee(amount: i128) -> Result<i128, Error> {
    amount
        .checked_mul(FEE_BPS)
        .and_then(|value| value.checked_add(5_000))
        .map(|value| value / 10_000)
        .ok_or(Error::Arithmetic)
}

/// What a tip of `amount` moves: (organizer, vault, salapi), summing to `amount`.
fn split(amount: i128) -> Result<(i128, i128, i128), Error> {
    if amount <= 0 {
        return Err(Error::InvalidAmount);
    }
    let fee = rounded_fee(amount)?;
    let organizer = amount
        .checked_sub(fee)
        .and_then(|value| value.checked_sub(fee))
        .ok_or(Error::Arithmetic)?;
    if organizer <= 0 {
        return Err(Error::InvalidAmount);
    }
    Ok((organizer, fee, fee))
}

fn address(env: &Env, key: DataKey) -> Result<Address, Error> {
    env.storage().instance().get(&key).ok_or(Error::Missing)
}

fn touch(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
}

#[contract]
pub struct TipRouter;

#[contractimpl]
impl TipRouter {
    /// The asset and both fee receivers are fixed for this deployment.
    pub fn __constructor(env: Env, token: Address, vault: Address, salapi: Address) {
        if token == vault || token == salapi || vault == salapi {
            panic!("token, vault and salapi must differ");
        }
        env.storage().instance().set(&DataKey::Token, &token);
        env.storage().instance().set(&DataKey::Vault, &vault);
        env.storage().instance().set(&DataKey::Salapi, &salapi);
        touch(&env);
    }

    pub fn version() -> u32 {
        1
    }

    /// (token, vault, salapi), so the app and the deploy read-back can check them.
    pub fn config(env: Env) -> Result<(Address, Address, Address), Error> {
        touch(&env);
        Ok((
            address(&env, DataKey::Token)?,
            address(&env, DataKey::Vault)?,
            address(&env, DataKey::Salapi)?,
        ))
    }

    /// Tip `to` with `amount` of the token from `from`. Returns (organizer, vault, salapi).
    pub fn tip(env: Env, from: Address, to: Address, amount: i128) -> Result<(i128, i128, i128), Error> {
        let (organizer, vault_fee, salapi_fee) = split(amount)?;
        let token = address(&env, DataKey::Token)?;
        let vault = address(&env, DataKey::Vault)?;
        let salapi = address(&env, DataKey::Salapi)?;
        if from == to {
            return Err(Error::SameAddress);
        }
        // Neither side may be a fee receiver, the token or this router: a tip to the router would stay locked here.
        let router = env.current_contract_address();
        for side in [&from, &to] {
            if *side == vault || *side == salapi || *side == token || *side == router {
                return Err(Error::FeeReceiver);
            }
        }
        from.require_auth();
        let client = token::Client::new(&env, &token);
        if vault_fee > 0 {
            client.transfer(&from, &vault, &vault_fee);
        }
        if salapi_fee > 0 {
            client.transfer(&from, &salapi, &salapi_fee);
        }
        client.transfer(&from, &to, &organizer);
        // The same order as the return value: (organizer, vault, salapi).
        env.events().publish(
            (symbol_short!("tipped"), from, to),
            (organizer, vault_fee, salapi_fee),
        );
        touch(&env);
        Ok((organizer, vault_fee, salapi_fee))
    }
}

#[cfg(test)]
mod test;
