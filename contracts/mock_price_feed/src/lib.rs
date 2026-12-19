#![no_std]
//! Testnet-only price source for the mock RWA `tJQQQ`, which has no real
//! oracle feed.
//!
//! One contract answers all three read interfaces `flint_oracle_guard` talks
//! to, each in that oracle's native format:
//!   * Reflector SEP-40  -> `lastprice(asset)` / `decimals()`     (14 decimals)
//!   * RedStone adapter  -> `read_price_data_for_feed(feed_id)`  (8 decimals, ms timestamps)
//!   * Chainlink proxy   -> `latest_round(data_id, decimals)`    (caller-chosen decimals)
//!
//! The price is a deterministic function of ledger time, so no keeper or
//! private key is needed. With `market_hours` on, the feed stops updating
//! outside 14:30-21:00 UTC Monday-Friday (NYSE cash session), which reproduces
//! the weekend / Monday-gap staleness that real tokenized equities have.

use soroban_sdk::{
    contract, contractimpl, contracttype, Address, BytesN, Env, String, Symbol, I256, U256,
};

const DAY_IN_LEDGERS: u32 = 17_280;
const BUMP: u32 = 30 * DAY_IN_LEDGERS;
const BUMP_THRESHOLD: u32 = BUMP - DAY_IN_LEDGERS;

const DAY: u64 = 86_400;
const SESSION_OPEN: u64 = 14 * 3_600 + 30 * 60;
const SESSION_CLOSE: u64 = 21 * 3_600;
const TRI: i128 = 1_000_000;

#[contracttype]
#[derive(Clone)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

/// Reflector SEP-40 price record.
#[contracttype]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

/// RedStone adapter price record (timestamps in milliseconds).
#[contracttype]
pub struct RedStonePriceData {
    pub package_timestamp: u64,
    pub price: U256,
    pub write_timestamp: u64,
}

/// Chainlink data-feeds proxy round.
#[contracttype]
pub struct Round {
    pub answer: I256,
    pub round_id: u64,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone)]
pub struct FeedConfig {
    pub admin: Address,
    /// Mid price, 18 decimals.
    pub base_price: i128,
    /// Peak deviation of the synthetic price path from `base_price`.
    pub amplitude_bps: u32,
    pub period_sec: u64,
    pub market_hours: bool,
    /// Extra offset applied to the RedStone-format answer only. Raise it above
    /// the guard's deviation limit to rehearse a diverged oracle.
    pub redstone_skew_bps: i32,
}

#[contracttype]
enum Key {
    Config,
}

fn config(env: &Env) -> FeedConfig {
    env.storage().instance().extend_ttl(BUMP_THRESHOLD, BUMP);
    env.storage().instance().get(&Key::Config).unwrap()
}

fn is_weekend(day: u64) -> bool {
    // 1970-01-01 was a Thursday; 0 = Sunday.
    let dow = (day + 4) % 7;
    dow == 0 || dow == 6
}

/// Last instant at or before `now` when the simulated market was open.
pub fn market_time(now: u64) -> u64 {
    let day = now / DAY;
    let sod = now % DAY;
    let weekday = !is_weekend(day);
    if weekday && (SESSION_OPEN..SESSION_CLOSE).contains(&sod) {
        return now;
    }
    let mut d = if weekday && sod >= SESSION_CLOSE {
        day
    } else {
        day - 1
    };
    while is_weekend(d) {
        d -= 1;
    }
    d * DAY + SESSION_CLOSE
}

/// Triangle wave in [-TRI, TRI].
fn triangle(t: u64, period: u64) -> i128 {
    let phase = (t % period) as i128 * 4 * TRI / period as i128;
    if phase < TRI {
        phase
    } else if phase < 3 * TRI {
        2 * TRI - phase
    } else {
        phase - 4 * TRI
    }
}

/// (price with 18 decimals, observation timestamp).
fn observe(env: &Env, cfg: &FeedConfig) -> (i128, u64) {
    let now = env.ledger().timestamp();
    let ts = if cfg.market_hours {
        market_time(now)
    } else {
        now
    };
    let period = cfg.period_sec.max(60);
    let wave = (2 * triangle(ts, period) + triangle(ts, period * 7 / 3 + 1)) / 3;
    let price = cfg.base_price + cfg.base_price * cfg.amplitude_bps as i128 * wave / (TRI * 10_000);
    (price, ts)
}

fn skew(price: i128, bps: i32) -> i128 {
    price + price * bps as i128 / 10_000
}

#[contract]
pub struct MockPriceFeed;

#[contractimpl]
impl MockPriceFeed {
    pub fn __constructor(
        env: Env,
        admin: Address,
        base_price: i128,
        amplitude_bps: u32,
        period_sec: u64,
        market_hours: bool,
    ) {
        env.storage().instance().set(
            &Key::Config,
            &FeedConfig {
                admin,
                base_price,
                amplitude_bps,
                period_sec,
                market_hours,
                redstone_skew_bps: -4,
            },
        );
    }

    pub fn configure(
        env: Env,
        base_price: i128,
        amplitude_bps: u32,
        period_sec: u64,
        market_hours: bool,
        redstone_skew_bps: i32,
    ) {
        let mut cfg = config(&env);
        cfg.admin.require_auth();
        cfg.base_price = base_price;
        cfg.amplitude_bps = amplitude_bps;
        cfg.period_sec = period_sec;
        cfg.market_hours = market_hours;
        cfg.redstone_skew_bps = redstone_skew_bps;
        env.storage().instance().set(&Key::Config, &cfg);
    }

    pub fn get_config(env: Env) -> FeedConfig {
        config(&env)
    }

    // --- Reflector SEP-40 ---------------------------------------------------

    pub fn decimals(_env: Env) -> u32 {
        14
    }

    pub fn lastprice(env: Env, _asset: Asset) -> Option<PriceData> {
        let (price, timestamp) = observe(&env, &config(&env));
        Some(PriceData {
            price: price / 10_000,
            timestamp,
        })
    }

    // --- RedStone multi-feed adapter ----------------------------------------

    pub fn read_price_data_for_feed(env: Env, _feed_id: String) -> RedStonePriceData {
        let cfg = config(&env);
        let (price, ts) = observe(&env, &cfg);
        let price = skew(price, cfg.redstone_skew_bps) / 10_000_000_000;
        RedStonePriceData {
            package_timestamp: ts * 1_000,
            price: U256::from_u128(&env, price as u128),
            write_timestamp: ts * 1_000,
        }
    }

    // --- Chainlink data-feeds proxy -----------------------------------------

    pub fn latest_round(env: Env, _data_id: BytesN<32>, decimals: u32) -> Round {
        let (price, timestamp) = observe(&env, &config(&env));
        let price = skew(price, 3);
        let answer = if decimals >= 18 {
            price * 10i128.pow(decimals - 18)
        } else {
            price / 10i128.pow(18 - decimals)
        };
        Round {
            answer: I256::from_i128(&env, answer),
            round_id: timestamp / 60,
            timestamp,
        }
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger as _};

    // 2026-12-18 is a Friday.
    const FRI_OPEN: u64 = 1_797_552_000 + SESSION_OPEN + 3_600; // Fri 15:30 UTC
    const FRI_CLOSE: u64 = 1_797_552_000 + SESSION_CLOSE;

    #[test]
    fn market_clock_freezes_outside_the_session() {
        assert_eq!(FRI_OPEN / DAY * DAY, 1_797_552_000);
        assert!(!is_weekend(FRI_OPEN / DAY));
        assert_eq!(market_time(FRI_OPEN), FRI_OPEN);
        // Friday evening, Saturday, Sunday and Monday pre-open all read Friday's close.
        assert_eq!(market_time(FRI_CLOSE + 60), FRI_CLOSE);
        assert_eq!(market_time(FRI_CLOSE + DAY), FRI_CLOSE);
        assert_eq!(market_time(FRI_CLOSE + 2 * DAY), FRI_CLOSE);
        assert_eq!(market_time(1_797_552_000 + 3 * DAY + 3_600), FRI_CLOSE);
        // Monday in session is live again.
        let mon = 1_797_552_000 + 3 * DAY + SESSION_OPEN + 1;
        assert_eq!(market_time(mon), mon);
    }

    #[test]
    fn three_formats_agree_within_a_few_bps() {
        let env = Env::default();
        env.ledger().set_timestamp(FRI_OPEN);
        let admin = Address::generate(&env);
        let base = 518_000_000_000_000_000_000i128; // $518
        let id = env.register(MockPriceFeed, (admin, base, 150u32, 3_600u64, true));
        let feed = MockPriceFeedClient::new(&env, &id);

        let reflector = feed.lastprice(&Asset::Other(Symbol::new(&env, "tJQQQ")));
        let reflector = reflector.unwrap().price * 10_000;
        let redstone = feed
            .read_price_data_for_feed(&String::from_str(&env, "tJQQQ"))
            .price
            .to_u128()
            .unwrap() as i128
            * 10_000_000_000;
        let chainlink = feed
            .latest_round(&BytesN::from_array(&env, &[0; 32]), &18)
            .answer
            .to_i128()
            .unwrap();

        for p in [reflector, redstone, chainlink] {
            // inside the configured +/-1.5% band around the mid
            assert!((p - base).abs() * 10_000 / base <= 160, "price {p}");
        }
        let hi = reflector.max(redstone).max(chainlink);
        let lo = reflector.min(redstone).min(chainlink);
        assert!((hi - lo) * 10_000 / lo <= 10);
    }
}
