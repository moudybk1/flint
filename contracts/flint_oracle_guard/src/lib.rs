#![no_std]
//! Flint oracle guard: an advisory cross-check of three independent price
//! sources (Reflector, RedStone, Chainlink).
//!
//! Nothing in `flint_market` settlement reads this contract. Exercise is
//! physical (`active x strike`), so a stale, halted or manipulated oracle can
//! never block or misprice a settlement. The guard exists for marks, UI
//! banners and any integrator that wants a sanity-checked reference price.
//!
//! Every feed is read through a `try_` call: a missing, paused or
//! format-changing oracle downgrades to "not ok" instead of trapping.

use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, Address, BytesN, Env,
    String, Symbol, Vec, I256, U256,
};

const DAY_IN_LEDGERS: u32 = 17_280;
const BUMP: u32 = 30 * DAY_IN_LEDGERS;
const BUMP_THRESHOLD: u32 = BUMP - DAY_IN_LEDGERS;

/// All prices leave this contract with 18 decimals.
pub const PRICE_DECIMALS: u32 = 18;
const REDSTONE_DECIMALS: u32 = 8;
const MAX_ASSETS: u32 = 32;

pub const SOURCE_REFLECTOR: u32 = 0;
pub const SOURCE_REDSTONE: u32 = 1;
pub const SOURCE_CHAINLINK: u32 = 2;

pub const STATUS_HEALTHY: u32 = 0;
/// Fewer than two sources are inside the staleness window (weekends for RWAs).
pub const STATUS_STALE: u32 = 1;
/// Fresh sources disagree by more than the configured spread.
pub const STATUS_DEVIATION: u32 = 2;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum GuardError {
    Unauthorized = 1,
    AssetNotConfigured = 2,
    InvalidParams = 3,
    OracleStale = 4,
    OracleDeviation = 5,
    TooManyAssets = 6,
}

// --- Foreign oracle interfaces (verified against the Testnet deployments) ---

#[contracttype]
#[derive(Clone)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contracttype]
pub struct RedStonePriceData {
    pub package_timestamp: u64,
    pub price: U256,
    pub write_timestamp: u64,
}

#[contracttype]
pub struct Round {
    pub answer: I256,
    pub round_id: u64,
    pub timestamp: u64,
}

#[allow(dead_code)]
#[contractclient(name = "ReflectorClient")]
trait Reflector {
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
    fn decimals(env: Env) -> u32;
}

#[allow(dead_code)]
#[contractclient(name = "RedStoneClient")]
trait RedStone {
    fn read_price_data_for_feed(env: Env, feed_id: String) -> RedStonePriceData;
}

#[allow(dead_code)]
#[contractclient(name = "ChainlinkClient")]
trait Chainlink {
    fn latest_round(env: Env, data_id: BytesN<32>, decimals: u32) -> Round;
}

// --- Guard types -------------------------------------------------------------

#[contracttype]
#[derive(Clone)]
pub struct AssetConfig {
    pub reflector: Address,
    pub reflector_decimals: u32,
    pub redstone: Address,
    pub redstone_feed_id: String,
    pub chainlink: Address,
    pub chainlink_data_id: BytesN<32>,
    pub max_staleness_sec: u64,
    pub max_deviation_bps: u32,
}

#[contracttype]
#[derive(Clone)]
pub struct FeedStatus {
    /// `SOURCE_*`
    pub source: u32,
    /// The oracle answered with a positive price.
    pub ok: bool,
    /// 18 decimals; 0 when `ok` is false.
    pub price: i128,
    pub timestamp: u64,
    pub age_sec: u64,
    pub fresh: bool,
}

#[contracttype]
#[derive(Clone)]
pub struct GuardReport {
    pub asset: Symbol,
    /// `STATUS_*`
    pub status: u32,
    /// Median of the fresh sources, 18 decimals; 0 when none is fresh.
    pub price: i128,
    pub fresh_count: u32,
    pub spread_bps: u32,
    pub max_staleness_sec: u64,
    pub max_deviation_bps: u32,
    pub now: u64,
    pub feeds: Vec<FeedStatus>,
}

#[contracttype]
enum Key {
    Admin,
    Assets,
    Asset(Symbol),
}

fn scale_to_18(value: i128, decimals: u32) -> Option<i128> {
    if decimals <= PRICE_DECIMALS {
        value.checked_mul(10i128.checked_pow(PRICE_DECIMALS - decimals)?)
    } else {
        Some(value / 10i128.checked_pow(decimals - PRICE_DECIMALS)?)
    }
}

/// (price with 18 decimals, observation time in seconds) per source.
fn read_feeds(env: &Env, asset: &Symbol, cfg: &AssetConfig) -> [Option<(i128, u64)>; 3] {
    let reflector = match ReflectorClient::new(env, &cfg.reflector)
        .try_lastprice(&Asset::Other(asset.clone()))
    {
        Ok(Ok(Some(p))) => scale_to_18(p.price, cfg.reflector_decimals).map(|v| (v, p.timestamp)),
        _ => None,
    };
    let redstone = match RedStoneClient::new(env, &cfg.redstone)
        .try_read_price_data_for_feed(&cfg.redstone_feed_id)
    {
        Ok(Ok(d)) => d
            .price
            .to_u128()
            .and_then(|v| i128::try_from(v).ok())
            .and_then(|v| scale_to_18(v, REDSTONE_DECIMALS))
            .map(|v| (v, d.package_timestamp / 1_000)),
        _ => None,
    };
    let chainlink = match ChainlinkClient::new(env, &cfg.chainlink)
        .try_latest_round(&cfg.chainlink_data_id, &PRICE_DECIMALS)
    {
        Ok(Ok(r)) => r.answer.to_i128().map(|v| (v, r.timestamp)),
        _ => None,
    };
    [reflector, redstone, chainlink]
}

fn report(env: &Env, asset: Symbol, cfg: &AssetConfig) -> GuardReport {
    let now = env.ledger().timestamp();
    let mut feeds = Vec::new(env);
    let mut fresh = [0i128; 3];
    let mut n = 0usize;
    for (source, reading) in read_feeds(env, &asset, cfg).into_iter().enumerate() {
        let (price, timestamp) = reading.filter(|(p, _)| *p > 0).unwrap_or((0, 0));
        let ok = price > 0;
        let age_sec = if ok { now.saturating_sub(timestamp) } else { 0 };
        let is_fresh = ok && age_sec <= cfg.max_staleness_sec;
        if is_fresh {
            fresh[n] = price;
            n += 1;
        }
        feeds.push_back(FeedStatus {
            source: source as u32,
            ok,
            price,
            timestamp,
            age_sec,
            fresh: is_fresh,
        });
    }
    let fresh = &mut fresh[..n];
    fresh.sort_unstable();
    let price = match n {
        0 => 0,
        2 => (fresh[0] + fresh[1]) / 2,
        _ => fresh[n / 2],
    };
    let spread_bps = if n < 2 {
        0
    } else {
        // Saturating: an absurd feed must read as "deviation", never trap.
        let spread = (fresh[n - 1] - fresh[0]).saturating_mul(10_000) / fresh[0];
        u32::try_from(spread).unwrap_or(u32::MAX)
    };
    let status = if n < 2 {
        STATUS_STALE
    } else if spread_bps > cfg.max_deviation_bps {
        STATUS_DEVIATION
    } else {
        STATUS_HEALTHY
    };
    GuardReport {
        asset,
        status,
        price,
        fresh_count: n as u32,
        spread_bps,
        max_staleness_sec: cfg.max_staleness_sec,
        max_deviation_bps: cfg.max_deviation_bps,
        now,
        feeds,
    }
}

fn load_asset(env: &Env, asset: &Symbol) -> Result<AssetConfig, GuardError> {
    let key = Key::Asset(asset.clone());
    let cfg = env
        .storage()
        .persistent()
        .get(&key)
        .ok_or(GuardError::AssetNotConfigured)?;
    env.storage()
        .persistent()
        .extend_ttl(&key, BUMP_THRESHOLD, BUMP);
    env.storage().instance().extend_ttl(BUMP_THRESHOLD, BUMP);
    Ok(cfg)
}

#[contract]
pub struct FlintOracleGuard;

#[contractimpl]
impl FlintOracleGuard {
    pub fn __constructor(env: Env, admin: Address) {
        env.storage().instance().set(&Key::Admin, &admin);
        env.storage()
            .instance()
            .set(&Key::Assets, &Vec::<Symbol>::new(&env));
    }

    /// Registers or replaces the three sources for `asset_symbol`.
    ///
    /// `redstone_feed_id` is separate from the symbol because a `Symbol` cannot
    /// be turned into the `String` RedStone's adapter expects on-chain.
    #[allow(clippy::too_many_arguments)]
    pub fn configure_asset(
        env: Env,
        admin: Address,
        asset_symbol: Symbol,
        reflector_contract: Address,
        redstone_contract: Address,
        redstone_feed_id: String,
        chainlink_proxy: Address,
        chainlink_data_id: BytesN<32>,
        max_staleness_sec: u64,
        max_deviation_bps: u32,
    ) -> Result<(), GuardError> {
        let stored: Address = env.storage().instance().get(&Key::Admin).unwrap();
        if admin != stored {
            return Err(GuardError::Unauthorized);
        }
        admin.require_auth();
        if max_staleness_sec == 0 || max_deviation_bps == 0 || max_deviation_bps > 10_000 {
            return Err(GuardError::InvalidParams);
        }

        let key = Key::Asset(asset_symbol.clone());
        if !env.storage().persistent().has(&key) {
            let mut assets: Vec<Symbol> = env.storage().instance().get(&Key::Assets).unwrap();
            if assets.len() >= MAX_ASSETS {
                return Err(GuardError::TooManyAssets);
            }
            assets.push_back(asset_symbol);
            env.storage().instance().set(&Key::Assets, &assets);
        }

        // Reflector feeds publish their own precision; cache it so reads stay cheap.
        let reflector_decimals =
            match ReflectorClient::new(&env, &reflector_contract).try_decimals() {
                Ok(Ok(d)) if d <= 36 => d,
                _ => 14,
            };
        env.storage().persistent().set(
            &key,
            &AssetConfig {
                reflector: reflector_contract,
                reflector_decimals,
                redstone: redstone_contract,
                redstone_feed_id,
                chainlink: chainlink_proxy,
                chainlink_data_id,
                max_staleness_sec,
                max_deviation_bps,
            },
        );
        env.storage()
            .persistent()
            .extend_ttl(&key, BUMP_THRESHOLD, BUMP);
        env.storage().instance().extend_ttl(BUMP_THRESHOLD, BUMP);
        Ok(())
    }

    /// Median price (18 decimals) if at least two sources are fresh and agree.
    pub fn get_guarded_price(env: Env, asset_symbol: Symbol) -> Result<i128, GuardError> {
        let cfg = load_asset(&env, &asset_symbol)?;
        let report = report(&env, asset_symbol, &cfg);
        match report.status {
            STATUS_HEALTHY => Ok(report.price),
            STATUS_STALE => Err(GuardError::OracleStale),
            _ => Err(GuardError::OracleDeviation),
        }
    }

    /// Per-source diagnostics. Never fails because of an oracle.
    pub fn get_report(env: Env, asset_symbol: Symbol) -> Result<GuardReport, GuardError> {
        let cfg = load_asset(&env, &asset_symbol)?;
        Ok(report(&env, asset_symbol, &cfg))
    }

    pub fn get_asset_config(env: Env, asset_symbol: Symbol) -> Result<AssetConfig, GuardError> {
        load_asset(&env, &asset_symbol)
    }

    pub fn list_assets(env: Env) -> Vec<Symbol> {
        env.storage().instance().get(&Key::Assets).unwrap()
    }

    pub fn admin(env: Env) -> Address {
        env.storage().instance().get(&Key::Admin).unwrap()
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use mock_price_feed::{MockPriceFeed, MockPriceFeedClient};
    use soroban_sdk::testutils::{Address as _, Ledger as _};

    const FRIDAY_IN_SESSION: u64 = 1_797_552_000 + 15 * 3_600 + 1_800; // 2026-12-18 15:30 UTC
    const SATURDAY: u64 = 1_797_552_000 + 86_400 + 12 * 3_600;
    const BASE: i128 = 518_000_000_000_000_000_000; // $518

    struct Setup {
        env: Env,
        guard: FlintOracleGuardClient<'static>,
        feed: MockPriceFeedClient<'static>,
        admin: Address,
        symbol: Symbol,
    }

    fn setup() -> Setup {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(FRIDAY_IN_SESSION);
        let admin = Address::generate(&env);
        let feed_id = env.register(MockPriceFeed, (admin.clone(), BASE, 150u32, 3_600u64, true));
        let guard_id = env.register(FlintOracleGuard, (admin.clone(),));
        let guard = FlintOracleGuardClient::new(&env, &guard_id);
        let symbol = Symbol::new(&env, "tJQQQ");
        guard.configure_asset(
            &admin,
            &symbol,
            &feed_id,
            &feed_id,
            &String::from_str(&env, "tJQQQ"),
            &feed_id,
            &BytesN::from_array(&env, &[0; 32]),
            &300,
            &150,
        );
        Setup {
            feed: MockPriceFeedClient::new(&env, &feed_id),
            env,
            guard,
            admin,
            symbol,
        }
    }

    #[test]
    fn healthy_when_three_sources_agree() {
        let s = setup();
        let report = s.guard.get_report(&s.symbol);
        assert_eq!(report.status, STATUS_HEALTHY);
        assert_eq!(report.fresh_count, 3);
        assert!(report.spread_bps <= 10);
        let price = s.guard.get_guarded_price(&s.symbol);
        assert_eq!(price, report.price);
        assert!((price - BASE).abs() * 10_000 / BASE <= 160);
        assert_eq!(s.guard.list_assets().len(), 1);
    }

    #[test]
    fn weekend_is_stale_but_still_reports() {
        let s = setup();
        s.env.ledger().set_timestamp(SATURDAY);
        assert_eq!(
            s.guard.try_get_guarded_price(&s.symbol),
            Err(Ok(GuardError::OracleStale))
        );
        let report = s.guard.get_report(&s.symbol);
        assert_eq!(report.status, STATUS_STALE);
        assert_eq!(report.fresh_count, 0);
        assert_eq!(report.price, 0);
        // The last close is still visible to the UI, with its age.
        let feed = report.feeds.get(0).unwrap();
        assert!(feed.ok && !feed.fresh && feed.age_sec > 300);
    }

    #[test]
    fn diverged_source_trips_the_spread_limit() {
        let s = setup();
        s.feed.configure(&BASE, &150, &3_600, &true, &400);
        assert_eq!(
            s.guard.try_get_guarded_price(&s.symbol),
            Err(Ok(GuardError::OracleDeviation))
        );
        let report = s.guard.get_report(&s.symbol);
        assert_eq!(report.status, STATUS_DEVIATION);
        assert!(report.spread_bps > 150);
    }

    #[test]
    fn dead_oracle_degrades_instead_of_trapping() {
        let s = setup();
        let nowhere = Address::generate(&s.env);
        let live = s.feed.address.clone();
        s.guard.configure_asset(
            &s.admin,
            &s.symbol,
            &nowhere,
            &live,
            &String::from_str(&s.env, "tJQQQ"),
            &live,
            &BytesN::from_array(&s.env, &[0; 32]),
            &300,
            &150,
        );
        let report = s.guard.get_report(&s.symbol);
        assert_eq!(report.status, STATUS_HEALTHY);
        assert_eq!(report.fresh_count, 2);
        assert!(!report.feeds.get(0).unwrap().ok);
        assert_eq!(s.guard.list_assets().len(), 1);
    }

    #[test]
    fn only_the_admin_configures() {
        let s = setup();
        let stranger = Address::generate(&s.env);
        let live = s.feed.address.clone();
        let result = s.guard.try_configure_asset(
            &stranger,
            &s.symbol,
            &live,
            &live,
            &String::from_str(&s.env, "tJQQQ"),
            &live,
            &BytesN::from_array(&s.env, &[0; 32]),
            &300,
            &150,
        );
        assert_eq!(result, Err(Ok(GuardError::Unauthorized)));
        assert_eq!(
            s.guard.try_get_report(&Symbol::new(&s.env, "NOPE")).err(),
            Some(Ok(GuardError::AssetNotConfigured))
        );
    }
}
