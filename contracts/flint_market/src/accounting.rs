//! O(1) accounting for decay, pro-rata exercise assignment, yield and
//! per-series reserves. No function here loops over users.
//!
//! # Long side
//! A holder stores `scaled = floor(units * 1e12 / G_at_mint)`. Their live claim
//! is `floor(scaled * G / 1e12)`, so one write to the global decay factor `G`
//! decays every holder at once.
//!
//! # Short side
//! Writers are assigned exercises pro rata to their outstanding obligation.
//! That makes every obligation shrink by the same factor on each exercise, so
//! it is tracked with a cumulative product index `P` (the exercise ratio) and
//! three sum indices (collateral unlocked by decay, exercise proceeds, yield),
//! the same product-sum construction used by stability pools:
//!
//! ```text
//!   obligation_now = scaled * P / P_snapshot
//!   gain           = scaled * (S - S_snapshot) / P_snapshot
//! ```
//!
//! `P` is renormalised by 1e9 whenever it drops below 1e9 (`scale += 1`) and
//! reset when every long has been exercised (`epoch += 1`), so its precision
//! never runs out however often the series is minted and exercised.
//!
//! # Rounding (SEC-01)
//! Everything a user is entitled to rounds down, everything a user must pay
//! rounds up. `P` rounds down, so writer gains are never overstated. Residual
//! dust stays in the vault.

use soroban_sdk::{contractclient, token::TokenClient, Address, Env, U256};

use crate::math::{
    decay_multiplier, mul_div_ceil, mul_div_floor, mul_div_u256, to_i128, u256, INDEX_SCALE, SCALE,
    SUM_SCALE,
};
use crate::storage::{
    add_fees, add_reserve, asset_haircut, close_index_sums, fees, load_index_sums, reserve,
    save_asset_haircut, set_reserve, AssetHaircut, FlintError, SeriesState, SeriesStatus,
    ShortPosition,
};

/// Below this decay factor (1e-6) a series stops minting (SEC-05).
pub const MIN_DECAY_FACTOR: i128 = 1_000_000;
/// `P` is renormalised by this factor when it falls below it.
pub const INDEX_RENORM: i128 = 1_000_000_000;
/// Smallest-unit slack tolerated between adapter share value and principal.
pub const DUST_TOLERANCE: i128 = 16;

/// Vault surface Flint needs from a yield venue (Blend v2.1 / YLDS style).
#[allow(dead_code)]
#[contractclient(name = "YieldAdapterClient")]
pub trait YieldAdapter {
    /// Pulls `amount` from `owner` via allowance, returns shares minted.
    fn deposit(env: Env, owner: Address, amount: i128) -> i128;
    /// Burns `shares` of `owner`, pays out and returns their value.
    fn withdraw(env: Env, owner: Address, shares: i128) -> i128;
    /// Current underlying value of `shares`.
    fn accrued(env: Env, shares: i128) -> i128;
}

pub fn collateral_asset(s: &SeriesState) -> Address {
    if s.config.is_call {
        s.config.base_asset.clone()
    } else {
        s.config.quote_asset.clone()
    }
}

pub fn proceeds_asset(s: &SeriesState) -> Address {
    if s.config.is_call {
        s.config.quote_asset.clone()
    } else {
        s.config.base_asset.clone()
    }
}

/// Collateral backing `units` option units, rounded down.
/// Calls lock the base asset 1:1, puts lock `strike` quote per whole base token.
pub fn units_to_collateral(env: &Env, s: &SeriesState, units: i128) -> i128 {
    if s.config.is_call {
        units
    } else {
        mul_div_floor(env, units, s.config.strike_price, s.base_unit)
    }
}

/// Live option units for a scaled balance.
pub fn active_of(env: &Env, s: &SeriesState, scaled: i128) -> i128 {
    mul_div_floor(env, scaled, s.decay_factor, SCALE)
}

/// Value of the series' adapter position, or `None` if the adapter cannot be read.
pub fn adapter_value(env: &Env, s: &SeriesState) -> Option<i128> {
    if s.adapter_shares == 0 {
        return Some(0);
    }
    let adapter = s.config.yield_adapter.as_ref()?;
    match YieldAdapterClient::new(env, adapter).try_accrued(&s.adapter_shares) {
        Ok(Ok(v)) if v >= 0 => Some(v),
        _ => None,
    }
}

/// Applies half-life decay up to the current ledger and recognises new yield.
///
/// Returns `false` without touching anything when no time has passed. Protocol
/// 30 can close several ledgers inside the same second (CAP-0088), so `dt == 0`
/// is a normal case and must be a clean no-op (SEC-02).
pub fn accrue(env: &Env, s: &mut SeriesState) -> bool {
    let now = env.ledger().timestamp();
    if now <= s.last_update_ts {
        return false;
    }
    let d = decay_multiplier(now - s.last_update_ts, s.config.half_life_sec);
    let next = s.decay_factor * d / SCALE;
    if next < s.decay_factor && s.total_scaled_long > 0 {
        // Collateral unlocked per unit of obligation: P * dG.
        let unlocked = u256(env, s.exercise_index * (s.decay_factor - next));
        s.unlock_sum = s.unlock_sum.add(&unlocked);
    }
    s.decay_factor = next;
    s.last_update_ts = now;
    if next < MIN_DECAY_FACTOR && s.status == SeriesStatus::Active {
        s.status = SeriesStatus::SettlementOnly;
    }
    harvest_yield(env, s);
    true
}

/// Credits adapter yield above the series' liabilities to writers, pro rata
/// to their outstanding obligation.
fn harvest_yield(env: &Env, s: &mut SeriesState) {
    if s.status == SeriesStatus::ClawbackPaused || s.adapter_shares == 0 || s.total_scaled_long == 0
    {
        return;
    }
    let Some(value) = adapter_value(env, s) else {
        return;
    };
    let surplus = s.liquid_collateral + value - s.collateral_nominal - s.yield_unpaid;
    if surplus <= 0 {
        return;
    }
    // A misbehaving adapter must not be able to brick the series: skip on overflow.
    let increment = u256(env, surplus)
        .checked_mul(&u256(env, s.exercise_index * SUM_SCALE))
        .and_then(|n| n.checked_div(&u256(env, s.total_scaled_long)))
        .and_then(|inc| s.yield_sum.checked_add(&inc));
    if let Some(sum) = increment {
        s.yield_sum = sum;
        s.yield_unpaid += surplus;
    }
}

/// Distributes `amount` of exercise proceeds across all writers.
pub fn distribute_proceeds(env: &Env, s: &mut SeriesState, amount: i128) {
    let inc = mul_div_u256(
        env,
        &u256(env, amount),
        &u256(env, s.exercise_index * SUM_SCALE),
        &u256(env, s.total_scaled_long),
    );
    s.proceeds_sum = s.proceeds_sum.add(&inc);
}

/// Removes `scaled_burn` exercised units from the long supply and shrinks
/// every writer's obligation by the same ratio.
pub fn apply_exercise(env: &Env, s: &mut SeriesState, scaled_burn: i128) {
    let before = s.total_scaled_long;
    let after = before - scaled_burn;
    s.total_scaled_long = after;

    if after == 0 {
        // Every outstanding long is gone: all writer obligations are zero.
        close_index_sums(env, s);
        s.epoch += 1;
        s.scale = 0;
        s.exercise_index = INDEX_SCALE;
        return;
    }
    let next = mul_div_floor(env, s.exercise_index, after, before);
    if next >= INDEX_RENORM {
        s.exercise_index = next;
        return;
    }
    // Renormalise so P keeps at least 9 significant digits.
    let renormed = to_i128(
        env,
        &mul_div_u256(
            env,
            &u256(env, s.exercise_index * INDEX_RENORM),
            &u256(env, after),
            &u256(env, before),
        ),
    );
    close_index_sums(env, s);
    s.scale += 1;
    if renormed >= INDEX_RENORM {
        s.exercise_index = renormed;
    } else {
        // More than 18 orders of magnitude in one exercise. Positions from
        // before this point round to zero, so P can simply restart.
        close_index_sums(env, s);
        s.scale += 1;
        s.exercise_index = INDEX_SCALE;
    }
}

fn gain(env: &Env, scaled: &U256, sum: &U256, denominator: i128) -> i128 {
    to_i128(
        env,
        &mul_div_u256(env, scaled, sum, &u256(env, denominator)),
    )
}

/// Brings a writer position up to date with the series indices, moving what
/// they earned since the last snapshot into their unclaimed balances.
pub fn settle(env: &Env, s: &SeriesState, pos: &mut ShortPosition) {
    if pos.scaled > 0 {
        let id = s.config.series_id;
        let renorm = u256(env, INDEX_RENORM);
        let same_epoch = pos.epoch == s.epoch;
        let scale_gap = if same_epoch {
            s.scale - pos.scale
        } else {
            u32::MAX
        };

        // Sums of the bucket the snapshot was taken in, and of the next one.
        let (first, second) = if scale_gap == 0 {
            (
                (
                    s.unlock_sum.clone(),
                    s.proceeds_sum.clone(),
                    s.yield_sum.clone(),
                ),
                None,
            )
        } else {
            let closed = load_index_sums(env, id, pos.epoch, pos.scale).unwrap();
            let next = if scale_gap == 1 {
                Some((
                    s.unlock_sum.clone(),
                    s.proceeds_sum.clone(),
                    s.yield_sum.clone(),
                ))
            } else {
                load_index_sums(env, id, pos.epoch, pos.scale + 1)
                    .map(|n| (n.unlock_sum, n.proceeds_sum, n.yield_sum))
            };
            (
                (closed.unlock_sum, closed.proceeds_sum, closed.yield_sum),
                next,
            )
        };
        let total = |first: &U256, snapshot: &U256, second: Option<&U256>| -> U256 {
            let base = first.sub(snapshot);
            match second {
                Some(n) => base.add(&n.div(&renorm)),
                None => base,
            }
        };
        let scaled = u256(env, pos.scaled);
        let (n_unlock, n_proceeds, n_yield) = match &second {
            Some((a, b, c)) => (Some(a), Some(b), Some(c)),
            None => (None, None, None),
        };

        let units = gain(
            env,
            &scaled,
            &total(&first.0, &pos.unlock_sum, n_unlock),
            pos.index * SCALE,
        );
        pos.unclaimed_collateral += units_to_collateral(env, s, units);
        pos.unclaimed_proceeds += gain(
            env,
            &scaled,
            &total(&first.1, &pos.proceeds_sum, n_proceeds),
            pos.index * SUM_SCALE,
        );
        pos.unclaimed_yield += gain(
            env,
            &scaled,
            &total(&first.2, &pos.yield_sum, n_yield),
            pos.index * SUM_SCALE,
        );

        pos.scaled = match scale_gap {
            0 => mul_div_floor(env, pos.scaled, s.exercise_index, pos.index),
            1 => to_i128(
                env,
                &mul_div_u256(
                    env,
                    &scaled,
                    &u256(env, s.exercise_index),
                    &u256(env, pos.index).mul(&renorm),
                ),
            ),
            _ => 0,
        };
    }
    pos.index = s.exercise_index;
    pos.epoch = s.epoch;
    pos.scale = s.scale;
    pos.unlock_sum = s.unlock_sum.clone();
    pos.proceeds_sum = s.proceeds_sum.clone();
    pos.yield_sum = s.yield_sum.clone();
}

/// Pulls exactly `amount` of `asset` from `from` into the vault.
///
/// The transfer is verified by actual balance delta, and refused if the vault
/// already holds less than its tracked reserve, which means an issuer clawback
/// has not been absorbed yet (SEC-03).
pub fn pull(env: &Env, asset: &Address, from: &Address, amount: i128) -> Result<(), FlintError> {
    let me = env.current_contract_address();
    let token = TokenClient::new(env, asset);
    let before = token.balance(&me);
    if before < reserve(env, asset) {
        return Err(FlintError::ClawbackDetected);
    }
    token.transfer(from, &me, &amount);
    if token.balance(&me) - before != amount {
        return Err(FlintError::TransferDeltaMismatch);
    }
    add_reserve(env, asset, amount);
    Ok(())
}

/// Sends `amount` of `asset` out of the vault, with the same clawback guard.
pub fn push(env: &Env, asset: &Address, to: &Address, amount: i128) -> Result<(), FlintError> {
    if amount == 0 {
        return Ok(());
    }
    let me = env.current_contract_address();
    let token = TokenClient::new(env, asset);
    if token.balance(&me) < reserve(env, asset) {
        return Err(FlintError::ClawbackDetected);
    }
    token.transfer(&me, to, &amount);
    add_reserve(env, asset, -amount);
    Ok(())
}

/// Moves collateral above the liquid buffer into the yield adapter. If the
/// adapter refuses (cap reached, paused), collateral simply stays liquid (SEC-06).
pub fn route_to_adapter(env: &Env, s: &mut SeriesState) {
    let Some(adapter) = s.config.yield_adapter.clone() else {
        return;
    };
    let target = mul_div_ceil(
        env,
        s.collateral_nominal + s.yield_unpaid,
        s.config.liquid_buffer_bps as i128,
        10_000,
    );
    let excess = s.liquid_collateral - target;
    if excess <= 0 {
        return;
    }
    let me = env.current_contract_address();
    let asset = collateral_asset(s);
    let token = TokenClient::new(env, &asset);
    let before = token.balance(&me);
    token.approve(&me, &adapter, &excess, &(env.ledger().sequence() + 10));
    match YieldAdapterClient::new(env, &adapter).try_deposit(&me, &excess) {
        Ok(Ok(shares)) if shares > 0 => {
            let sent = before - token.balance(&me);
            s.adapter_shares += shares;
            s.liquid_collateral -= sent;
            add_reserve(env, &asset, -sent);
        }
        _ => token.approve(&me, &adapter, &0, &0),
    }
}

fn withdraw_from_adapter(env: &Env, s: &mut SeriesState, need: i128) -> Result<(), FlintError> {
    let Some(adapter) = s.config.yield_adapter.clone() else {
        return Ok(());
    };
    if s.adapter_shares == 0 {
        return Ok(());
    }
    let value = adapter_value(env, s).ok_or(FlintError::AdapterIlliquid)?;
    let shares = if value <= need {
        s.adapter_shares
    } else {
        (mul_div_ceil(env, need, s.adapter_shares, value) + 1).min(s.adapter_shares)
    };
    let me = env.current_contract_address();
    let asset = collateral_asset(s);
    let token = TokenClient::new(env, &asset);
    let before = token.balance(&me);
    if before < reserve(env, &asset) {
        return Err(FlintError::ClawbackDetected);
    }
    match YieldAdapterClient::new(env, &adapter).try_withdraw(&me, &shares) {
        Ok(Ok(_)) => {}
        _ => return Err(FlintError::AdapterIlliquid),
    }
    let got = token.balance(&me) - before;
    s.adapter_shares -= shares;
    s.liquid_collateral += got;
    add_reserve(env, &asset, got);
    Ok(())
}

/// Pays `amount` of collateral out of this series' own reserve, pulling from
/// the yield adapter when the liquid buffer is not enough. A series can never
/// spend more than it holds, which is what isolates series from each other.
pub fn pay_collateral(
    env: &Env,
    s: &mut SeriesState,
    to: &Address,
    amount: i128,
) -> Result<i128, FlintError> {
    if amount == 0 {
        return Ok(0);
    }
    if s.liquid_collateral < amount {
        withdraw_from_adapter(env, s, amount - s.liquid_collateral)?;
    }
    let mut pay = amount;
    if s.liquid_collateral < pay {
        if pay - s.liquid_collateral > DUST_TOLERANCE {
            return Err(FlintError::AdapterIlliquid);
        }
        pay = s.liquid_collateral;
    }
    push(env, &collateral_asset(s), to, pay)?;
    s.liquid_collateral -= pay;
    Ok(pay)
}

/// Pays `amount` of exercise proceeds out of this series' own reserve.
pub fn pay_proceeds(
    env: &Env,
    s: &mut SeriesState,
    to: &Address,
    amount: i128,
) -> Result<i128, FlintError> {
    let pay = amount.min(s.liquid_proceeds);
    push(env, &proceeds_asset(s), to, pay)?;
    s.liquid_proceeds -= pay;
    Ok(pay)
}

/// SEC-03, step 1. Detects an issuer clawback against the vault's balance of
/// `asset` and folds it into that asset's cumulative haircut factor.
///
/// Uncollected protocol fees are first-loss: they absorb the shortfall before
/// any series does. Whatever is left is spread over every series holding the
/// asset, in proportion to what each holds.
pub fn detect_clawback(env: &Env, asset: &Address) -> bool {
    let tracked = reserve(env, asset);
    let actual = TokenClient::new(env, asset).balance(&env.current_contract_address());
    if actual >= tracked {
        return false;
    }
    let fee_bucket = fees(env, asset);
    let fee_cut = fee_bucket.min(tracked - actual);
    add_fees(env, asset, -fee_cut);

    let held = tracked - fee_bucket;
    let remaining = actual - (fee_bucket - fee_cut);
    if remaining < held {
        let mut haircut = asset_haircut(env, asset);
        let next = mul_div_floor(env, haircut.factor, remaining, held);
        if next < INDEX_RENORM {
            // Under one billionth survives: write the old holdings off entirely.
            haircut.epoch += 1;
            haircut.factor = INDEX_SCALE;
        } else {
            haircut.factor = next;
        }
        save_asset_haircut(env, asset, &haircut);
    }
    set_reserve(env, asset, actual);
    true
}

fn apply_asset_haircut(
    env: &Env,
    asset: &Address,
    seen: &mut AssetHaircut,
    held: &mut i128,
) -> i128 {
    let current = asset_haircut(env, asset);
    if current == *seen {
        return 0;
    }
    let after = if current.epoch != seen.epoch {
        0
    } else {
        mul_div_floor(env, *held, current.factor, seen.factor)
    };
    let cut = *held - after;
    *held = after;
    *seen = current;
    cut
}

/// Lowers the series' payout factors to what its real backing supports.
/// Returns `true` if a factor changed, which also pauses the series.
pub fn rederive_factors(env: &Env, s: &mut SeriesState) -> bool {
    let mut changed = false;
    let backing = s.liquid_collateral + adapter_value(env, s).unwrap_or(0);
    let owed = s.collateral_nominal + s.yield_unpaid;
    if owed > 0 && backing + DUST_TOLERANCE < mul_div_floor(env, owed, s.collateral_factor, SCALE) {
        s.collateral_factor = mul_div_floor(env, backing, SCALE, owed);
        changed = true;
    }
    if s.proceeds_nominal > 0
        && s.liquid_proceeds + DUST_TOLERANCE
            < mul_div_floor(env, s.proceeds_nominal, s.proceeds_factor, SCALE)
    {
        s.proceeds_factor = mul_div_floor(env, s.liquid_proceeds, SCALE, s.proceeds_nominal);
        changed = true;
    }
    if changed {
        s.status = SeriesStatus::ClawbackPaused;
    }
    changed
}

/// SEC-03, step 2. Applies asset haircuts this series has not seen yet to its
/// own holdings. Returns `(collateral_written_off, proceeds_written_off)`.
pub fn apply_haircuts(env: &Env, s: &mut SeriesState) -> (i128, i128) {
    let collateral_cut = apply_asset_haircut(
        env,
        &collateral_asset(s),
        &mut s.collateral_haircut,
        &mut s.liquid_collateral,
    );
    let proceeds_cut = apply_asset_haircut(
        env,
        &proceeds_asset(s),
        &mut s.proceeds_haircut,
        &mut s.liquid_proceeds,
    );
    if collateral_cut > 0 || proceeds_cut > 0 {
        rederive_factors(env, s);
    }
    (collateral_cut, proceeds_cut)
}
