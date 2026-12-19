#![no_std]
//! # Flint Market
//!
//! Amortizing perpetual options for Stellar RWAs.
//!
//! * **No expiry.** A long claim decays with a fixed half-life instead of
//!   expiring; decayed claims unlock the same amount of collateral for writers.
//! * **No margin, no liquidations.** Every option is 100% physically
//!   collateralised at mint. A buyer can lose the premium and nothing else.
//! * **No oracle in settlement.** `exercise` swaps strike for the underlying
//!   straight from the vault. This contract stores the oracle guard address for
//!   the UI and never calls it.
//! * **Isolated series.** Each series owns its reserves; an issuer clawback on
//!   one asset is absorbed by the series that hold it and by nobody else.

mod accounting;
mod events;
pub mod math;
mod storage;

#[cfg(test)]
mod test;

use soroban_sdk::{contract, contractimpl, token::TokenClient, Address, Env};

use accounting::{
    accrue, active_of, adapter_value, apply_exercise, apply_haircuts, collateral_asset,
    detect_clawback, distribute_proceeds, pay_collateral, pay_proceeds, proceeds_asset, pull,
    rederive_factors, route_to_adapter, settle, units_to_collateral,
};
pub use accounting::{DUST_TOLERANCE, INDEX_RENORM, MIN_DECAY_FACTOR};
use events::{
    ClawbackHaircut, CollateralReclaimed, LongTransferred, OptionExercised, OptionMinted,
    SeriesCreated, StatusChanged,
};
use math::{mul_div_ceil, mul_div_floor, INDEX_SCALE, SCALE};
use soroban_sdk::U256;
use storage::{
    add_fees, asset_haircut, fees, load_allowance, load_config, load_long, load_series, load_short,
    reserve, save_allowance, save_config, save_long, save_series, save_short,
};
pub use storage::{
    AccountView, AllowanceValue, AssetHaircut, Config, FlintError, ReclaimReceipt, SeriesConfig,
    SeriesState, SeriesStatus, SeriesTerms, ShortPosition, SolvencyReport,
};

pub const MIN_HALF_LIFE_SEC: u64 = 300;
pub const MAX_HALF_LIFE_SEC: u64 = 365 * 86_400;
pub const DEFAULT_LIQUID_BUFFER_BPS: u32 = 2_000;
pub const MAX_FEE_BPS: u32 = 1_000;
/// Upper bound on one series' option supply, keeps every product inside 256 bits.
pub const MAX_SERIES_UNITS: i128 = 1_000_000_000_000_000_000_000_000;

#[contract]
pub struct FlintMarket;

/// Moves `active_amount` live option units between holders, in scaled units.
/// Returns the scaled amount moved.
fn move_long(
    env: &Env,
    s: &SeriesState,
    from: &Address,
    to: &Address,
    active_amount: i128,
) -> Result<i128, FlintError> {
    if active_amount <= 0 {
        return Err(FlintError::AmountTooSmall);
    }
    if s.decay_factor == 0 {
        return Err(FlintError::FullyDecayed);
    }
    let id = s.config.series_id;
    let from_scaled = load_long(env, id, from);
    let from_active = active_of(env, s, from_scaled);
    if active_amount > from_active {
        return Err(FlintError::InsufficientBalance);
    }
    // Sending the whole live balance sweeps the sub-unit remainder with it.
    let scaled = if active_amount == from_active {
        from_scaled
    } else {
        mul_div_ceil(env, active_amount, SCALE, s.decay_factor).min(from_scaled)
    };
    if from != to {
        save_long(env, id, from, from_scaled - scaled);
        save_long(env, id, to, load_long(env, id, to) + scaled);
    }
    LongTransferred {
        series_id: id,
        from: from.clone(),
        to: to.clone(),
        active_amount,
        scaled_amount: scaled,
    }
    .publish(env);
    Ok(scaled)
}

/// Publishes what changed on a series between `before` and now.
fn publish_changes(env: &Env, s: &SeriesState, before: SeriesStatus, cuts: (i128, i128)) {
    let series_id = s.config.series_id;
    if s.status != before {
        StatusChanged {
            series_id,
            status: s.status as u32,
        }
        .publish(env);
    }
    if cuts != (0, 0) || (s.status != before && s.status == SeriesStatus::ClawbackPaused) {
        ClawbackHaircut {
            series_id,
            collateral_haircut: cuts.0,
            proceeds_haircut: cuts.1,
            collateral_factor: s.collateral_factor,
            proceeds_factor: s.proceeds_factor,
        }
        .publish(env);
    }
}

/// Loads a series, applies any clawback haircut it has not seen yet, then
/// applies decay up to the current ledger. Every mutating entry point starts here.
fn load_accrued(env: &Env, series_id: u64) -> Result<SeriesState, FlintError> {
    let mut s = load_series(env, series_id)?;
    let before = s.status;
    let cuts = apply_haircuts(env, &mut s);
    accrue(env, &mut s);
    publish_changes(env, &s, before, cuts);
    Ok(s)
}

#[contractimpl]
impl FlintMarket {
    /// Deploy-time initialisation. `oracle_guard` is informational only.
    pub fn __constructor(env: Env, admin: Address, oracle_guard: Address, protocol_fee_bps: u32) {
        assert!(protocol_fee_bps <= MAX_FEE_BPS, "fee too high");
        save_config(
            &env,
            &Config {
                admin,
                oracle_guard,
                fee_bps: protocol_fee_bps,
                next_series_id: 1,
            },
        );
    }

    /// FR-01. Permissionless creation of a call or put series.
    ///
    /// `strike_price` is quote units per one whole base token. Calls lock the
    /// base asset, puts lock the quote asset. `half_life_sec` is 300s to 365d.
    #[allow(clippy::too_many_arguments)]
    pub fn create_series(
        env: Env,
        creator: Address,
        base_asset: Address,
        quote_asset: Address,
        strike_price: i128,
        is_call: bool,
        half_life_sec: u64,
        yield_adapter: Option<Address>,
    ) -> Result<u64, FlintError> {
        creator.require_auth();
        if strike_price <= 0
            || base_asset == quote_asset
            || !(MIN_HALF_LIFE_SEC..=MAX_HALF_LIFE_SEC).contains(&half_life_sec)
        {
            return Err(FlintError::InvalidParams);
        }
        let decimals = TokenClient::new(&env, &base_asset).decimals();
        if decimals > 18 {
            return Err(FlintError::InvalidParams);
        }
        let mut cfg = load_config(&env);
        let series_id = cfg.next_series_id;
        cfg.next_series_id += 1;
        save_config(&env, &cfg);

        let now = env.ledger().timestamp();
        let zero = U256::from_u32(&env, 0);
        save_series(
            &env,
            &SeriesState {
                config: SeriesConfig {
                    series_id,
                    base_asset: base_asset.clone(),
                    quote_asset: quote_asset.clone(),
                    strike_price,
                    is_call,
                    half_life_sec,
                    yield_adapter,
                    liquid_buffer_bps: DEFAULT_LIQUID_BUFFER_BPS,
                },
                creator: creator.clone(),
                status: SeriesStatus::Active,
                base_unit: 10i128.pow(decimals),
                created_ts: now,
                decay_factor: SCALE,
                last_update_ts: now,
                total_scaled_long: 0,
                exercise_index: INDEX_SCALE,
                epoch: 0,
                scale: 0,
                unlock_sum: zero.clone(),
                proceeds_sum: zero.clone(),
                yield_sum: zero,
                collateral_nominal: 0,
                proceeds_nominal: 0,
                yield_unpaid: 0,
                liquid_collateral: 0,
                liquid_proceeds: 0,
                adapter_shares: 0,
                collateral_factor: SCALE,
                proceeds_factor: SCALE,
                collateral_haircut: asset_haircut(
                    &env,
                    if is_call { &base_asset } else { &quote_asset },
                ),
                proceeds_haircut: asset_haircut(
                    &env,
                    if is_call { &quote_asset } else { &base_asset },
                ),
                total_minted: 0,
                total_exercised: 0,
            },
        );
        SeriesCreated {
            series_id,
            creator,
            base_asset,
            quote_asset,
            strike_price,
            is_call,
            half_life_sec,
        }
        .publish(&env);
        Ok(series_id)
    }

    /// FR-03. Applies deterministic half-life decay and returns the decay
    /// factor (12 decimals). Calling it twice in the same second is a no-op
    /// that writes nothing.
    pub fn accrue_decay(env: Env, series_id: u64) -> Result<i128, FlintError> {
        let mut s = load_series(&env, series_id)?;
        let before = s.status;
        let cuts = apply_haircuts(&env, &mut s);
        if accrue(&env, &mut s) || cuts != (0, 0) {
            publish_changes(&env, &s, before, cuts);
            save_series(&env, &s);
        }
        Ok(s.decay_factor)
    }

    /// FR-02. Locks physical collateral and mints the same amount of live long
    /// claims to the writer, plus the matching short obligation.
    ///
    /// Returns `(active_long_minted, collateral_locked)`. For puts, at most
    /// `collateral_amount` is taken: exactly `strike` per option unit.
    pub fn mint_option(
        env: Env,
        writer: Address,
        series_id: u64,
        collateral_amount: i128,
    ) -> Result<(i128, i128), FlintError> {
        writer.require_auth();
        let mut s = load_accrued(&env, series_id)?;
        if s.status != SeriesStatus::Active {
            return Err(FlintError::SeriesNotActive);
        }
        if collateral_amount <= 0 {
            return Err(FlintError::AmountTooSmall);
        }
        let (units, collateral) = if s.config.is_call {
            (collateral_amount, collateral_amount)
        } else {
            let units = mul_div_floor(&env, collateral_amount, s.base_unit, s.config.strike_price);
            (
                units,
                mul_div_ceil(&env, units, s.config.strike_price, s.base_unit),
            )
        };
        let scaled = mul_div_floor(&env, units, SCALE, s.decay_factor);
        let active = active_of(&env, &s, scaled);
        if active <= 0 {
            return Err(FlintError::AmountTooSmall);
        }
        if s.total_minted + units > MAX_SERIES_UNITS {
            return Err(FlintError::InvalidParams);
        }

        // Actual-delta verified transfer into this series' reserve.
        pull(&env, &collateral_asset(&s), &writer, collateral)?;
        s.liquid_collateral += collateral;
        s.collateral_nominal += collateral;
        s.total_minted += units;

        // Short obligation first (snapshots the indices), then the long claim.
        let mut pos = load_short(&env, &s, &writer);
        settle(&env, &s, &mut pos);
        pos.scaled += scaled;
        pos.deposited += collateral;
        save_short(&env, series_id, &writer, &pos);

        s.total_scaled_long += scaled;
        save_long(
            &env,
            series_id,
            &writer,
            load_long(&env, series_id, &writer) + scaled,
        );

        route_to_adapter(&env, &mut s);
        save_series(&env, &s);
        OptionMinted {
            series_id,
            writer,
            collateral,
            active_minted: active,
            scaled_minted: scaled,
            decay_factor: s.decay_factor,
        }
        .publish(&env);
        Ok((active, collateral))
    }

    /// Transfers `active_amount` live option units to another holder.
    pub fn transfer_long(
        env: Env,
        from: Address,
        to: Address,
        series_id: u64,
        active_amount: i128,
    ) -> Result<(), FlintError> {
        from.require_auth();
        let s = load_accrued(&env, series_id)?;
        move_long(&env, &s, &from, &to, active_amount)?;
        save_series(&env, &s);
        Ok(())
    }

    /// Lets `spender` move up to `max_active_amount` of the owner's long until
    /// `expiration_ledger`. Used by `flint_book` for non-custodial asks.
    pub fn approve_long(
        env: Env,
        owner: Address,
        spender: Address,
        series_id: u64,
        max_active_amount: i128,
        expiration_ledger: u32,
    ) -> Result<(), FlintError> {
        owner.require_auth();
        load_series(&env, series_id)?;
        if max_active_amount < 0 {
            return Err(FlintError::InvalidParams);
        }
        save_allowance(
            &env,
            series_id,
            &owner,
            &spender,
            &AllowanceValue {
                amount: max_active_amount,
                expiration_ledger,
            },
        )
    }

    /// Adds `add_active_amount` to `spender`'s allowance and keeps it alive for
    /// at least `live_for_ledgers` more ledgers.
    ///
    /// Every argument is chosen by the caller and none is derived from ledger
    /// state. A contract (such as `flint_book`) can therefore make this call on
    /// the owner's behalf inside a larger transaction, and the owner's signature
    /// over the call tree still matches when the transaction executes a few
    /// ledgers after it was simulated.
    pub fn increase_long_allowance(
        env: Env,
        owner: Address,
        spender: Address,
        series_id: u64,
        add_active_amount: i128,
        live_for_ledgers: u32,
    ) -> Result<(), FlintError> {
        owner.require_auth();
        load_series(&env, series_id)?;
        if add_active_amount <= 0 {
            return Err(FlintError::InvalidParams);
        }
        let current = load_allowance(&env, series_id, &owner, &spender);
        let expiration = env.ledger().sequence().saturating_add(live_for_ledgers);
        save_allowance(
            &env,
            series_id,
            &owner,
            &spender,
            &AllowanceValue {
                amount: current
                    .amount
                    .checked_add(add_active_amount)
                    .ok_or(FlintError::MathOverflow)?,
                expiration_ledger: expiration.max(current.expiration_ledger),
            },
        )
    }

    /// Lets a spender hand back allowance it no longer needs (a cancelled or
    /// completed order). Needs the spender's authorization only.
    pub fn decrease_long_allowance(
        env: Env,
        spender: Address,
        owner: Address,
        series_id: u64,
        sub_active_amount: i128,
    ) -> Result<(), FlintError> {
        spender.require_auth();
        if sub_active_amount < 0 {
            return Err(FlintError::InvalidParams);
        }
        let mut current = load_allowance(&env, series_id, &owner, &spender);
        if current.amount == 0 {
            return Ok(());
        }
        current.amount = (current.amount - sub_active_amount).max(0);
        save_allowance(&env, series_id, &owner, &spender, &current)
    }

    /// Spends an allowance. Returns the scaled units moved.
    pub fn transfer_long_from(
        env: Env,
        spender: Address,
        from: Address,
        to: Address,
        series_id: u64,
        active_amount: i128,
    ) -> Result<i128, FlintError> {
        spender.require_auth();
        let s = load_accrued(&env, series_id)?;
        let mut allowance = load_allowance(&env, series_id, &from, &spender);
        if allowance.amount < active_amount {
            return Err(FlintError::InsufficientAllowance);
        }
        allowance.amount -= active_amount;
        save_allowance(&env, series_id, &from, &spender, &allowance)?;
        let scaled = move_long(&env, &s, &from, &to, active_amount)?;
        save_series(&env, &s);
        Ok(scaled)
    }

    /// FR-04. Oracle-free physical exercise, open at any time in any status.
    ///
    /// Calls pay `active_long_amount * strike` in quote and receive the base
    /// asset; puts deliver the base asset and receive quote. The counter-asset
    /// is shared pro rata by all writers. Returns the collateral paid out.
    pub fn exercise(
        env: Env,
        holder: Address,
        series_id: u64,
        active_long_amount: i128,
    ) -> Result<i128, FlintError> {
        holder.require_auth();
        let mut s = load_accrued(&env, series_id)?;
        if active_long_amount <= 0 {
            return Err(FlintError::AmountTooSmall);
        }
        if s.decay_factor == 0 {
            return Err(FlintError::FullyDecayed);
        }
        let held_scaled = load_long(&env, series_id, &holder);
        let held_active = active_of(&env, &s, held_scaled);
        if active_long_amount > held_active {
            return Err(FlintError::InsufficientBalance);
        }
        let scaled_burn = if active_long_amount == held_active {
            held_scaled
        } else {
            mul_div_ceil(&env, active_long_amount, SCALE, s.decay_factor).min(held_scaled)
        };

        // What leaves the vault (rounded down) and what the holder owes (rounded up).
        let nominal_out = units_to_collateral(&env, &s, active_long_amount);
        let collateral_out = mul_div_floor(&env, nominal_out, s.collateral_factor, SCALE);
        let healthy = s.collateral_factor == SCALE;
        let payment = if s.config.is_call {
            mul_div_ceil(&env, collateral_out, s.config.strike_price, s.base_unit)
        } else if healthy {
            active_long_amount
        } else {
            mul_div_ceil(&env, collateral_out, s.base_unit, s.config.strike_price)
        };
        if collateral_out <= 0 || payment <= 0 {
            return Err(FlintError::AmountTooSmall);
        }

        pull(&env, &proceeds_asset(&s), &holder, payment)?;
        let fee = payment * load_config(&env).fee_bps as i128 / 10_000;
        let net = payment - fee;
        add_fees(&env, &proceeds_asset(&s), fee);
        s.liquid_proceeds += net;
        let net_nominal = mul_div_floor(&env, net, SCALE, s.proceeds_factor);
        s.proceeds_nominal += net_nominal;

        // Pro-rata assignment across every writer, O(1).
        distribute_proceeds(&env, &mut s, net_nominal);
        apply_exercise(&env, &mut s, scaled_burn);
        save_long(&env, series_id, &holder, held_scaled - scaled_burn);

        s.collateral_nominal -= nominal_out;
        s.total_exercised += active_long_amount;
        let paid = pay_collateral(&env, &mut s, &holder, collateral_out)?;

        save_series(&env, &s);
        OptionExercised {
            series_id,
            holder,
            active_amount: active_long_amount,
            collateral_out: paid,
            payment_in: payment,
            fee,
            decay_factor: s.decay_factor,
        }
        .publish(&env);
        Ok(paid)
    }

    /// FR-05. Withdraws everything the writer has earned so far: decayed
    /// collateral, base yield and pro-rata exercise proceeds.
    pub fn reclaim_decayed(
        env: Env,
        writer: Address,
        series_id: u64,
    ) -> Result<ReclaimReceipt, FlintError> {
        writer.require_auth();
        let mut s = load_accrued(&env, series_id)?;
        let mut pos = load_short(&env, &s, &writer);
        settle(&env, &s, &mut pos);

        let collateral = mul_div_floor(&env, pos.unclaimed_collateral, s.collateral_factor, SCALE);
        let yield_amount = mul_div_floor(&env, pos.unclaimed_yield, s.collateral_factor, SCALE);
        let proceeds = mul_div_floor(&env, pos.unclaimed_proceeds, s.proceeds_factor, SCALE);

        s.collateral_nominal -= pos.unclaimed_collateral;
        s.yield_unpaid -= pos.unclaimed_yield;
        s.proceeds_nominal -= pos.unclaimed_proceeds;
        pos.unclaimed_collateral = 0;
        pos.unclaimed_yield = 0;
        pos.unclaimed_proceeds = 0;

        let paid = pay_collateral(&env, &mut s, &writer, collateral + yield_amount)?;
        let proceeds = pay_proceeds(&env, &mut s, &writer, proceeds)?;
        // Dust shortfalls come out of the yield leg first.
        let yield_amount = yield_amount.min(paid);
        let receipt = ReclaimReceipt {
            collateral: paid - yield_amount,
            yield_amount,
            proceeds,
        };

        save_short(&env, series_id, &writer, &pos);
        save_series(&env, &s);
        CollateralReclaimed {
            series_id,
            writer,
            collateral: receipt.collateral,
            yield_amount: receipt.yield_amount,
            proceeds: receipt.proceeds,
        }
        .publish(&env);
        Ok(receipt)
    }

    /// SEC-03. Absorbs an external issuer clawback (or yield adapter loss).
    ///
    /// Compares the vault's real balance of this series' two assets with what
    /// the vault is supposed to hold. A shortfall is written off, first against
    /// uncollected protocol fees, then across the series that hold that asset in
    /// proportion to their holdings. An affected series moves to
    /// `ClawbackPaused` and pays out at a haircut from then on. Series that do
    /// not hold the asset are untouched. Anyone may call this.
    ///
    /// Returns the tokens this series wrote off.
    pub fn sync_clawback_haircut(env: Env, series_id: u64) -> Result<i128, FlintError> {
        let mut s = load_series(&env, series_id)?;
        let before = s.status;
        detect_clawback(&env, &collateral_asset(&s));
        detect_clawback(&env, &proceeds_asset(&s));
        let cuts = apply_haircuts(&env, &mut s);
        accrue(&env, &mut s);
        rederive_factors(&env, &mut s);
        publish_changes(&env, &s, before, cuts);
        save_series(&env, &s);
        Ok(cuts.0 + cuts.1)
    }

    /// Sends accumulated protocol fees for `asset` to the admin.
    pub fn collect_fees(env: Env, asset: Address) -> Result<i128, FlintError> {
        let cfg = load_config(&env);
        cfg.admin.require_auth();
        let amount = fees(&env, &asset);
        accounting::push(&env, &asset, &cfg.admin, amount)?;
        add_fees(&env, &asset, -amount);
        Ok(amount)
    }

    // --- Views (decay projected to the current ledger, nothing written) ---

    pub fn get_config(env: Env) -> Config {
        load_config(&env)
    }

    pub fn get_series(env: Env, series_id: u64) -> Result<SeriesState, FlintError> {
        let mut s = load_series(&env, series_id)?;
        apply_haircuts(&env, &mut s);
        accrue(&env, &mut s);
        Ok(s)
    }

    /// Compact view for integrators such as `flint_book`.
    pub fn get_terms(env: Env, series_id: u64) -> Result<SeriesTerms, FlintError> {
        let s = Self::get_series(env, series_id)?;
        Ok(SeriesTerms {
            quote_asset: s.config.quote_asset,
            strike_price: s.config.strike_price,
            is_call: s.config.is_call,
            base_unit: s.base_unit,
            decay_factor: s.decay_factor,
            status: s.status as u32,
        })
    }

    pub fn get_active_long_balance(
        env: Env,
        holder: Address,
        series_id: u64,
    ) -> Result<i128, FlintError> {
        let s = Self::get_series(env.clone(), series_id)?;
        Ok(active_of(&env, &s, load_long(&env, series_id, &holder)))
    }

    pub fn get_scaled_long_balance(env: Env, holder: Address, series_id: u64) -> i128 {
        load_long(&env, series_id, &holder)
    }

    pub fn get_long_allowance(
        env: Env,
        owner: Address,
        spender: Address,
        series_id: u64,
    ) -> AllowanceValue {
        load_allowance(&env, series_id, &owner, &spender)
    }

    /// The writer's position settled to the current ledger.
    pub fn get_short_position(
        env: Env,
        writer: Address,
        series_id: u64,
    ) -> Result<ShortPosition, FlintError> {
        let s = Self::get_series(env.clone(), series_id)?;
        let mut pos = load_short(&env, &s, &writer);
        settle(&env, &s, &mut pos);
        Ok(pos)
    }

    /// Collateral still locked behind the writer's outstanding obligation.
    pub fn get_locked_collateral(
        env: Env,
        writer: Address,
        series_id: u64,
    ) -> Result<i128, FlintError> {
        let s = Self::get_series(env.clone(), series_id)?;
        let pos = Self::get_short_position(env.clone(), writer, series_id)?;
        let units = active_of(&env, &s, pos.scaled);
        Ok(mul_div_floor(
            &env,
            units_to_collateral(&env, &s, units),
            s.collateral_factor,
            SCALE,
        ))
    }

    /// What `reclaim_decayed` would pay right now.
    pub fn preview_reclaim(
        env: Env,
        writer: Address,
        series_id: u64,
    ) -> Result<ReclaimReceipt, FlintError> {
        let s = Self::get_series(env.clone(), series_id)?;
        let pos = Self::get_short_position(env.clone(), writer, series_id)?;
        Ok(ReclaimReceipt {
            collateral: mul_div_floor(&env, pos.unclaimed_collateral, s.collateral_factor, SCALE),
            yield_amount: mul_div_floor(&env, pos.unclaimed_yield, s.collateral_factor, SCALE),
            proceeds: mul_div_floor(&env, pos.unclaimed_proceeds, s.proceeds_factor, SCALE),
        })
    }

    /// Long, short and claimable balances of `account` in one call (for UIs).
    pub fn get_account_view(
        env: Env,
        account: Address,
        series_id: u64,
    ) -> Result<AccountView, FlintError> {
        let s = Self::get_series(env.clone(), series_id)?;
        let mut pos = load_short(&env, &s, &account);
        settle(&env, &s, &mut pos);
        let short_units = active_of(&env, &s, pos.scaled);
        Ok(AccountView {
            active_long: active_of(&env, &s, load_long(&env, series_id, &account)),
            short_units,
            locked_collateral: mul_div_floor(
                &env,
                units_to_collateral(&env, &s, short_units),
                s.collateral_factor,
                SCALE,
            ),
            deposited: pos.deposited,
            claimable: ReclaimReceipt {
                collateral: mul_div_floor(
                    &env,
                    pos.unclaimed_collateral,
                    s.collateral_factor,
                    SCALE,
                ),
                yield_amount: mul_div_floor(&env, pos.unclaimed_yield, s.collateral_factor, SCALE),
                proceeds: mul_div_floor(&env, pos.unclaimed_proceeds, s.proceeds_factor, SCALE),
            },
        })
    }

    /// Live vault audit for one series.
    pub fn get_solvency_audit(env: Env, series_id: u64) -> Result<SolvencyReport, FlintError> {
        let s = Self::get_series(env.clone(), series_id)?;
        let scale = |nominal: i128| mul_div_floor(&env, nominal, s.collateral_factor, SCALE);

        let adapter = adapter_value(&env, &s).unwrap_or(0);
        let vault_balance = s.liquid_collateral + adapter;
        let active_nominal =
            units_to_collateral(&env, &s, active_of(&env, &s, s.total_scaled_long))
                .min(s.collateral_nominal);
        let active_long_claims = scale(active_nominal);
        let unclaimed_short_collateral = scale(s.collateral_nominal - active_nominal);
        let accrued_yield = scale(s.yield_unpaid);
        let liabilities = active_long_claims + unclaimed_short_collateral + accrued_yield;
        let proceeds_claimable = mul_div_floor(&env, s.proceeds_nominal, s.proceeds_factor, SCALE);

        let asset = collateral_asset(&s);
        Ok(SolvencyReport {
            status: s.status,
            vault_balance,
            liquid_collateral: s.liquid_collateral,
            adapter_value: adapter,
            active_long_claims,
            unclaimed_short_collateral,
            accrued_yield,
            surplus_dust: (vault_balance - liabilities).max(0),
            proceeds_vault: s.liquid_proceeds,
            proceeds_claimable,
            solvency_ratio_ppm: if liabilities == 0 {
                1_000_000
            } else {
                mul_div_floor(&env, vault_balance + DUST_TOLERANCE, 1_000_000, liabilities)
                    .min(1_000_000)
            },
            is_solvent: vault_balance + DUST_TOLERANCE >= liabilities
                && s.liquid_proceeds + DUST_TOLERANCE >= proceeds_claimable,
            reserve_tracked: reserve(&env, &asset),
            reserve_actual: TokenClient::new(&env, &asset).balance(&env.current_contract_address()),
            collateral_factor: s.collateral_factor,
            proceeds_factor: s.proceeds_factor,
        })
    }

    pub fn get_reserve(env: Env, asset: Address) -> i128 {
        reserve(&env, &asset)
    }

    pub fn get_fees(env: Env, asset: Address) -> i128 {
        fees(&env, &asset)
    }
}
