//! Storage layout, shared types and TTL policy.
//!
//! | Tier       | Key                         | Value                         |
//! |------------|-----------------------------|-------------------------------|
//! | Instance   | `Config`                    | admin, oracle guard, fee, ids |
//! | Persistent | `Series(id)`                | `SeriesState`                 |
//! | Persistent | `LongPos(id, holder)`       | scaled long balance           |
//! | Persistent | `ShortPos(id, writer)`      | `ShortPosition`               |
//! | Persistent | `IndexSums(id, epoch, scale)` | closed sum-index accumulators |
//! | Persistent | `Reserve(asset)`            | tokens the vault must hold    |
//! | Persistent | `Fees(asset)`               | uncollected protocol fees     |
//! | Persistent | `Haircut(asset)`            | cumulative clawback haircut   |
//! | Temporary  | `Allowance(id, owner, spender)` | long allowance, TTL = expiry |
//!
//! Every touch extends the entry to 30 days (SEC-08).

use soroban_sdk::{contracterror, contracttype, Address, Env, U256};

pub const DAY_IN_LEDGERS: u32 = 17_280;
pub const BUMP: u32 = 30 * DAY_IN_LEDGERS;
pub const BUMP_THRESHOLD: u32 = BUMP - DAY_IN_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum FlintError {
    Unauthorized = 1,
    SeriesNotFound = 2,
    InvalidParams = 3,
    SeriesNotActive = 4,
    AmountTooSmall = 5,
    InsufficientBalance = 6,
    InsufficientAllowance = 7,
    InvalidExpiration = 8,
    TransferDeltaMismatch = 9,
    ClawbackDetected = 10,
    AdapterIlliquid = 11,
    MathOverflow = 12,
    FullyDecayed = 13,
}

#[contracttype]
pub enum DataKey {
    Config,
    Series(u64),
    LongPos(u64, Address),
    ShortPos(u64, Address),
    Allowance(u64, Address, Address),
    IndexSums(u64, u32, u32),
    Reserve(Address),
    Fees(Address),
    Haircut(Address),
}

#[contracttype]
#[derive(Clone)]
pub struct Config {
    pub admin: Address,
    /// Stored for the UI and integrators only. No settlement path reads it.
    pub oracle_guard: Address,
    pub fee_bps: u32,
    pub next_series_id: u64,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum SeriesStatus {
    /// Minting, trading, exercise and reclaim are all open.
    Active = 0,
    /// Precision floor reached: no new mints, existing positions settle.
    SettlementOnly = 1,
    /// A clawback or adapter loss was absorbed: wind-down at a haircut.
    ClawbackPaused = 2,
}

#[contracttype]
#[derive(Clone)]
pub struct SeriesConfig {
    pub series_id: u64,
    pub base_asset: Address,
    pub quote_asset: Address,
    /// Quote units (smallest) per one whole base token.
    pub strike_price: i128,
    pub is_call: bool,
    pub half_life_sec: u64,
    pub yield_adapter: Option<Address>,
    pub liquid_buffer_bps: u32,
}

#[contracttype]
#[derive(Clone)]
pub struct SeriesState {
    pub config: SeriesConfig,
    pub creator: Address,
    pub status: SeriesStatus,
    /// `10^decimals` of the base asset. One option unit = one smallest base unit.
    pub base_unit: i128,
    pub created_ts: u64,

    // --- Long side: O(1) decay ---
    /// Global decay factor G, 12 decimals, monotonically non-increasing.
    pub decay_factor: i128,
    pub last_update_ts: u64,
    /// Sum of all holders' scaled balances. Active supply = this * G / 1e12.
    pub total_scaled_long: i128,

    // --- Short side: O(1) pro-rata exercise assignment ---
    /// Cumulative exercise ratio P (18 decimals): the fraction of writer
    /// obligations that has not been exercised since `(epoch, scale)` opened.
    pub exercise_index: i128,
    /// Bumped whenever every outstanding long has been exercised.
    pub epoch: u32,
    /// Bumped whenever P is renormalised by 1e9 to keep its precision.
    pub scale: u32,
    /// Collateral unlocked by decay per unit of writer obligation.
    pub unlock_sum: U256,
    /// Exercise proceeds per unit of writer obligation.
    pub proceeds_sum: U256,
    /// Collateral yield per unit of writer obligation.
    pub yield_sum: U256,

    // --- Per-series reserves (isolated accounting) ---
    /// Collateral owed by the series: active long claims + unclaimed writer collateral.
    pub collateral_nominal: i128,
    /// Exercise proceeds owed to writers.
    pub proceeds_nominal: i128,
    /// Yield recognised for writers and not yet paid.
    pub yield_unpaid: i128,
    /// Collateral tokens this series holds in the vault contract.
    pub liquid_collateral: i128,
    /// Proceeds tokens this series holds in the vault contract.
    pub liquid_proceeds: i128,
    /// Shares this series holds in its yield adapter.
    pub adapter_shares: i128,
    /// Payout multipliers (12 decimals). 1e12 unless a clawback was absorbed.
    pub collateral_factor: i128,
    pub proceeds_factor: i128,
    /// Asset-level haircuts this series has already applied to its holdings.
    pub collateral_haircut: AssetHaircut,
    pub proceeds_haircut: AssetHaircut,

    // --- Lifetime counters ---
    pub total_minted: i128,
    pub total_exercised: i128,
}

/// Cumulative fraction of an asset that survived issuer clawbacks against the
/// vault. Series compare it with their own snapshot and scale their holdings
/// by the difference, so the result does not depend on who syncs first.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AssetHaircut {
    /// 18 decimals. 1e18 = nothing was ever clawed back in this epoch.
    pub factor: i128,
    /// Bumped when `factor` runs out of precision (a near-total clawback).
    pub epoch: u32,
}

#[contracttype]
#[derive(Clone)]
pub struct ShortPosition {
    /// Scaled obligation (same units as scaled long balances) as of the snapshot.
    pub scaled: i128,
    /// Snapshots of the series indices at the last settlement.
    pub index: i128,
    pub epoch: u32,
    pub scale: u32,
    pub unlock_sum: U256,
    pub proceeds_sum: U256,
    pub yield_sum: U256,
    /// Settled, not yet withdrawn balances (nominal units).
    pub unclaimed_collateral: i128,
    pub unclaimed_proceeds: i128,
    pub unclaimed_yield: i128,
    /// Lifetime collateral deposited by this writer.
    pub deposited: i128,
}

#[contracttype]
#[derive(Clone)]
pub struct IndexSums {
    pub unlock_sum: U256,
    pub proceeds_sum: U256,
    pub yield_sum: U256,
}

#[contracttype]
#[derive(Clone)]
pub struct AllowanceValue {
    pub amount: i128,
    pub expiration_ledger: u32,
}

/// The few series fields an integrator needs to price and fill an order.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SeriesTerms {
    pub quote_asset: Address,
    /// Quote units per one whole base token.
    pub strike_price: i128,
    pub is_call: bool,
    pub base_unit: i128,
    /// Decay factor projected to the current ledger, 12 decimals.
    pub decay_factor: i128,
    /// `SeriesStatus` as an integer.
    pub status: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReclaimReceipt {
    /// Decayed (unlocked) collateral, in the collateral asset.
    pub collateral: i128,
    /// Base yield earned on locked collateral, in the collateral asset.
    pub yield_amount: i128,
    /// Pro-rata exercise proceeds, in the proceeds asset.
    pub proceeds: i128,
}

/// Everything one account holds in one series, in a single read.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AccountView {
    /// Live long options (decayed to the current ledger).
    pub active_long: i128,
    /// Options this account has written that are still outstanding.
    pub short_units: i128,
    /// Collateral locked behind `short_units`.
    pub locked_collateral: i128,
    /// Lifetime collateral deposited as a writer.
    pub deposited: i128,
    /// What `reclaim_decayed` would pay right now.
    pub claimable: ReclaimReceipt,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SolvencyReport {
    pub status: SeriesStatus,
    /// Collateral actually backing the series: liquid + yield adapter value.
    pub vault_balance: i128,
    pub liquid_collateral: i128,
    pub adapter_value: i128,
    /// Collateral owed to long holders if every active option were exercised now.
    pub active_long_claims: i128,
    /// Decayed collateral owed to writers that has not been reclaimed.
    pub unclaimed_short_collateral: i128,
    pub accrued_yield: i128,
    /// Rounding dust left in the vault after every claim is honoured.
    pub surplus_dust: i128,
    pub proceeds_vault: i128,
    pub proceeds_claimable: i128,
    /// `vault_balance / liabilities`, parts per million. 1_000_000 = 100.00%.
    pub solvency_ratio_ppm: i128,
    pub is_solvent: bool,
    /// Vault-wide tokens tracked for the collateral asset vs. the live balance.
    pub reserve_tracked: i128,
    pub reserve_actual: i128,
    pub collateral_factor: i128,
    pub proceeds_factor: i128,
}

fn bump_persistent(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, BUMP_THRESHOLD, BUMP);
}

pub fn load_config(env: &Env) -> Config {
    env.storage().instance().get(&DataKey::Config).unwrap()
}

pub fn save_config(env: &Env, cfg: &Config) {
    env.storage().instance().set(&DataKey::Config, cfg);
    env.storage().instance().extend_ttl(BUMP_THRESHOLD, BUMP);
}

pub fn load_series(env: &Env, id: u64) -> Result<SeriesState, FlintError> {
    env.storage()
        .persistent()
        .get(&DataKey::Series(id))
        .ok_or(FlintError::SeriesNotFound)
}

pub fn save_series(env: &Env, s: &SeriesState) {
    let key = DataKey::Series(s.config.series_id);
    env.storage().persistent().set(&key, s);
    bump_persistent(env, &key);
    env.storage().instance().extend_ttl(BUMP_THRESHOLD, BUMP);
}

pub fn load_long(env: &Env, id: u64, holder: &Address) -> i128 {
    env.storage()
        .persistent()
        .get(&DataKey::LongPos(id, holder.clone()))
        .unwrap_or(0)
}

pub fn save_long(env: &Env, id: u64, holder: &Address, scaled: i128) {
    let key = DataKey::LongPos(id, holder.clone());
    if scaled == 0 {
        env.storage().persistent().remove(&key);
    } else {
        env.storage().persistent().set(&key, &scaled);
        bump_persistent(env, &key);
    }
}

pub fn load_short(env: &Env, s: &SeriesState, writer: &Address) -> ShortPosition {
    env.storage()
        .persistent()
        .get(&DataKey::ShortPos(s.config.series_id, writer.clone()))
        .unwrap_or(ShortPosition {
            scaled: 0,
            index: s.exercise_index,
            epoch: s.epoch,
            scale: s.scale,
            unlock_sum: s.unlock_sum.clone(),
            proceeds_sum: s.proceeds_sum.clone(),
            yield_sum: s.yield_sum.clone(),
            unclaimed_collateral: 0,
            unclaimed_proceeds: 0,
            unclaimed_yield: 0,
            deposited: 0,
        })
}

pub fn save_short(env: &Env, id: u64, writer: &Address, pos: &ShortPosition) {
    let key = DataKey::ShortPos(id, writer.clone());
    env.storage().persistent().set(&key, pos);
    bump_persistent(env, &key);
}

/// Final accumulators of a closed `(epoch, scale)`, if that bucket ever existed.
pub fn load_index_sums(env: &Env, id: u64, epoch: u32, scale: u32) -> Option<IndexSums> {
    let key = DataKey::IndexSums(id, epoch, scale);
    let sums = env.storage().persistent().get(&key);
    if sums.is_some() {
        bump_persistent(env, &key);
    }
    sums
}

/// Closes the current `(epoch, scale)` bucket and zeroes the live accumulators.
pub fn close_index_sums(env: &Env, s: &mut SeriesState) {
    let key = DataKey::IndexSums(s.config.series_id, s.epoch, s.scale);
    let zero = U256::from_u32(env, 0);
    env.storage().persistent().set(
        &key,
        &IndexSums {
            unlock_sum: core::mem::replace(&mut s.unlock_sum, zero.clone()),
            proceeds_sum: core::mem::replace(&mut s.proceeds_sum, zero.clone()),
            yield_sum: core::mem::replace(&mut s.yield_sum, zero),
        },
    );
    bump_persistent(env, &key);
}

fn load_amount(env: &Env, key: &DataKey) -> i128 {
    env.storage().persistent().get(key).unwrap_or(0)
}

fn add_amount(env: &Env, key: &DataKey, delta: i128) {
    let next = load_amount(env, key) + delta;
    env.storage().persistent().set(key, &next);
    bump_persistent(env, key);
}

/// Tokens of `asset` the vault contract must hold across every series.
pub fn reserve(env: &Env, asset: &Address) -> i128 {
    load_amount(env, &DataKey::Reserve(asset.clone()))
}

pub fn add_reserve(env: &Env, asset: &Address, delta: i128) {
    add_amount(env, &DataKey::Reserve(asset.clone()), delta);
}

pub fn set_reserve(env: &Env, asset: &Address, value: i128) {
    let key = DataKey::Reserve(asset.clone());
    env.storage().persistent().set(&key, &value);
    bump_persistent(env, &key);
}

pub fn asset_haircut(env: &Env, asset: &Address) -> AssetHaircut {
    env.storage()
        .persistent()
        .get(&DataKey::Haircut(asset.clone()))
        .unwrap_or(AssetHaircut {
            factor: 1_000_000_000_000_000_000,
            epoch: 0,
        })
}

pub fn save_asset_haircut(env: &Env, asset: &Address, haircut: &AssetHaircut) {
    let key = DataKey::Haircut(asset.clone());
    env.storage().persistent().set(&key, haircut);
    bump_persistent(env, &key);
}

pub fn fees(env: &Env, asset: &Address) -> i128 {
    load_amount(env, &DataKey::Fees(asset.clone()))
}

pub fn add_fees(env: &Env, asset: &Address, delta: i128) {
    add_amount(env, &DataKey::Fees(asset.clone()), delta);
}

pub fn load_allowance(env: &Env, id: u64, owner: &Address, spender: &Address) -> AllowanceValue {
    let key = DataKey::Allowance(id, owner.clone(), spender.clone());
    match env.storage().temporary().get::<_, AllowanceValue>(&key) {
        Some(a) if a.expiration_ledger >= env.ledger().sequence() => a,
        _ => AllowanceValue {
            amount: 0,
            expiration_ledger: 0,
        },
    }
}

pub fn save_allowance(
    env: &Env,
    id: u64,
    owner: &Address,
    spender: &Address,
    value: &AllowanceValue,
) -> Result<(), FlintError> {
    let now = env.ledger().sequence();
    if value.amount > 0 && value.expiration_ledger < now {
        return Err(FlintError::InvalidExpiration);
    }
    let key = DataKey::Allowance(id, owner.clone(), spender.clone());
    env.storage().temporary().set(&key, value);
    if value.amount > 0 {
        let live_for = value.expiration_ledger - now;
        env.storage()
            .temporary()
            .extend_ttl(&key, live_for, live_for);
    }
    Ok(())
}
