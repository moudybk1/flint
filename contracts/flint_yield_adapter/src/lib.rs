#![no_std]
//! Share-based yield adapter with the vault surface Flint expects from
//! Blend v2.1 / YLDS: `deposit`, `withdraw`, `accrued`.
//!
//! TRANSPARENCY: this Testnet build is a mock. It pays a fixed simple-interest
//! APY out of a reserve the deployer funds, instead of lending collateral out.
//! The trait surface is what `flint_market` integrates against, so a real
//! Blend-backed adapter can replace it without touching the options engine.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, token::TokenClient,
    Address, Env,
};

/// Fixed-point scale of the share price.
pub const SCALE: i128 = 1_000_000_000_000;
const YEAR_SEC: i128 = 31_536_000;
const DAY_IN_LEDGERS: u32 = 17_280;
const BUMP: u32 = 30 * DAY_IN_LEDGERS;
const BUMP_THRESHOLD: u32 = BUMP - DAY_IN_LEDGERS;

#[contracttype]
enum Key {
    Config,
    Shares(Address),
}

#[contracttype]
#[derive(Clone)]
pub struct Config {
    pub admin: Address,
    pub asset: Address,
    pub apy_bps: u32,
    pub start_ts: u64,
    pub paused: bool,
    pub total_shares: i128,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum AdapterError {
    InvalidAmount = 1,
    InsufficientShares = 2,
    Paused = 3,
    Illiquid = 4,
}

fn config(env: &Env) -> Config {
    env.storage().instance().extend_ttl(BUMP_THRESHOLD, BUMP);
    env.storage().instance().get(&Key::Config).unwrap()
}

fn price(env: &Env, cfg: &Config) -> i128 {
    let elapsed = env.ledger().timestamp().saturating_sub(cfg.start_ts) as i128;
    SCALE + SCALE * cfg.apy_bps as i128 * elapsed / (10_000 * YEAR_SEC)
}

fn shares_of(env: &Env, owner: &Address) -> i128 {
    env.storage()
        .persistent()
        .get(&Key::Shares(owner.clone()))
        .unwrap_or(0)
}

fn set_shares(env: &Env, owner: &Address, shares: i128) {
    let key = Key::Shares(owner.clone());
    env.storage().persistent().set(&key, &shares);
    env.storage()
        .persistent()
        .extend_ttl(&key, BUMP_THRESHOLD, BUMP);
}

#[contract]
pub struct FlintYieldAdapter;

#[contractimpl]
impl FlintYieldAdapter {
    pub fn __constructor(env: Env, admin: Address, asset: Address, apy_bps: u32) {
        env.storage().instance().set(
            &Key::Config,
            &Config {
                admin,
                asset,
                apy_bps,
                start_ts: env.ledger().timestamp(),
                paused: false,
                total_shares: 0,
            },
        );
    }

    /// Pulls `amount` of the asset from `owner` through an allowance and
    /// credits shares at the current share price. Returns the shares minted.
    pub fn deposit(env: Env, owner: Address, amount: i128) -> i128 {
        owner.require_auth();
        let mut cfg = config(&env);
        if cfg.paused {
            panic_with_error!(&env, AdapterError::Paused);
        }
        let shares = amount * SCALE / price(&env, &cfg);
        if amount <= 0 || shares <= 0 {
            panic_with_error!(&env, AdapterError::InvalidAmount);
        }
        let me = env.current_contract_address();
        TokenClient::new(&env, &cfg.asset).transfer_from(&me, &owner, &me, &amount);
        set_shares(&env, &owner, shares_of(&env, &owner) + shares);
        cfg.total_shares += shares;
        env.storage().instance().set(&Key::Config, &cfg);
        shares
    }

    /// Burns `shares` owned by `owner` and pays out their current value.
    pub fn withdraw(env: Env, owner: Address, shares: i128) -> i128 {
        owner.require_auth();
        let mut cfg = config(&env);
        if cfg.paused {
            panic_with_error!(&env, AdapterError::Paused);
        }
        let held = shares_of(&env, &owner);
        if shares <= 0 || shares > held {
            panic_with_error!(&env, AdapterError::InsufficientShares);
        }
        let amount = shares * price(&env, &cfg) / SCALE;
        let me = env.current_contract_address();
        let token = TokenClient::new(&env, &cfg.asset);
        if token.balance(&me) < amount {
            panic_with_error!(&env, AdapterError::Illiquid);
        }
        set_shares(&env, &owner, held - shares);
        cfg.total_shares -= shares;
        env.storage().instance().set(&Key::Config, &cfg);
        token.transfer(&me, &owner, &amount);
        amount
    }

    /// Current underlying value (principal plus accrued yield) of `shares`.
    pub fn accrued(env: Env, shares: i128) -> i128 {
        shares * price(&env, &config(&env)) / SCALE
    }

    pub fn share_price(env: Env) -> i128 {
        price(&env, &config(&env))
    }

    pub fn shares(env: Env, owner: Address) -> i128 {
        shares_of(&env, &owner)
    }

    pub fn get_config(env: Env) -> Config {
        config(&env)
    }

    /// Admin switch that simulates a paused or capped yield venue (SEC-06).
    pub fn set_paused(env: Env, paused: bool) {
        let mut cfg = config(&env);
        cfg.admin.require_auth();
        cfg.paused = paused;
        env.storage().instance().set(&Key::Config, &cfg);
    }
}
