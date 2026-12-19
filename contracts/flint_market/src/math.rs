//! Fixed-point half-life decay and checked 256-bit helpers.
//!
//! All on-chain factors use 12 decimals (`SCALE`). Products that can exceed
//! 128 bits go through the host's checked 256-bit integers (CAP-0082), so an
//! overflow reverts the transaction instead of wrapping.

use soroban_sdk::{panic_with_error, Env, U256};

use crate::storage::FlintError;

/// 12-decimal fixed-point scale of the decay factor.
pub const SCALE: i128 = 1_000_000_000_000;
/// 18-decimal scale of the pro-rata exercise index.
pub const INDEX_SCALE: i128 = 1_000_000_000_000_000_000;
/// Extra precision carried by the proceeds and yield sum indices.
pub const SUM_SCALE: i128 = 1_000_000_000;

const ONE_18: i128 = 1_000_000_000_000_000_000;
/// ln(2) with 18 decimals.
const LN2_18: i128 = 693_147_180_559_945_309;

/// Decay multiplier `D(dt) = 2^(-dt / half_life)` with 12 decimals, rounded down.
///
/// `dt = k * H + r`, so `D = 2^-k * e^(-ln2 * r / H)`:
/// * `dt == 0` returns exactly `SCALE` (same-second ledgers are a no-op).
/// * `k >= 64` returns 0 (full decay clamp, no shift overflow).
/// * `e^-x` for `x in [0, ln 2)` is a 6th-order Taylor polynomial in Horner
///   form evaluated at `x / 16` with 18 decimals, then squared four times.
///   Reducing the argument first is what gets the error under 1e-12; the same
///   polynomial applied to `x` directly is only good to about 1.5e-5.
pub fn decay_multiplier(dt: u64, half_life: u64) -> i128 {
    if dt == 0 {
        return SCALE;
    }
    let k = dt / half_life;
    if k >= 64 {
        return 0;
    }
    let r = (dt % half_life) as i128;
    let y = r * LN2_18 / half_life as i128 / 16;

    let mut p = ONE_18 - y / 6;
    p = ONE_18 - y * p / ONE_18 / 5;
    p = ONE_18 - y * p / ONE_18 / 4;
    p = ONE_18 - y * p / ONE_18 / 3;
    p = ONE_18 - y * p / ONE_18 / 2;
    p = ONE_18 - y * p / ONE_18;
    for _ in 0..4 {
        p = p * p / ONE_18;
    }
    (p >> k) / 1_000_000
}

fn overflow(env: &Env) -> ! {
    panic_with_error!(env, FlintError::MathOverflow)
}

/// Non-negative `i128` into the host's 256-bit unsigned integer.
pub fn u256(env: &Env, x: i128) -> U256 {
    if x < 0 {
        overflow(env);
    }
    U256::from_u128(env, x as u128)
}

pub fn to_i128(env: &Env, x: &U256) -> i128 {
    match x.to_u128() {
        Some(v) if v <= i128::MAX as u128 => v as i128,
        _ => overflow(env),
    }
}

/// `floor(a * b / c)` in checked 256-bit math.
pub fn mul_div_u256(env: &Env, a: &U256, b: &U256, c: &U256) -> U256 {
    a.checked_mul(b)
        .and_then(|p| p.checked_div(c))
        .unwrap_or_else(|| overflow(env))
}

/// `floor(a * b / c)` for non-negative inputs. Entitlements round down.
pub fn mul_div_floor(env: &Env, a: i128, b: i128, c: i128) -> i128 {
    if c <= 0 {
        overflow(env);
    }
    to_i128(
        env,
        &mul_div_u256(env, &u256(env, a), &u256(env, b), &u256(env, c)),
    )
}

/// `ceil(a * b / c)` for non-negative inputs. Required payments round up.
pub fn mul_div_ceil(env: &Env, a: i128, b: i128, c: i128) -> i128 {
    if c <= 0 {
        overflow(env);
    }
    let c256 = u256(env, c);
    let q = u256(env, a)
        .checked_mul(&u256(env, b))
        .and_then(|p| p.checked_add(&u256(env, c - 1)))
        .and_then(|p| p.checked_div(&c256))
        .unwrap_or_else(|| overflow(env));
    to_i128(env, &q)
}
