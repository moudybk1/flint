#![no_std]
//! # Flint Book
//!
//! On-chain limit asks for live long options, priced per **active** unit.
//!
//! Asks are non-custodial: the seller keeps the option (and it keeps decaying
//! in their wallet) while the book holds a long allowance on `flint_market`
//! that expires with the order. An order that is never filled therefore just
//! evaporates with its Temporary storage entry and nothing is stranded.
//!
//! Decay is why the price is per active unit and is applied at fill time
//! (SEC-07): the buyer pays for what the option is worth of at the ledger it
//! fills in, never for a stale quantity captured when the ask was placed.
//!
//! The index of a series has a fixed number of places, and an ask costs its
//! seller nothing to leave behind once the options behind it are gone. So only
//! held options can be listed, and a full book gives the places of asks that
//! nobody could fill to new ones (`make_room`).

#[cfg(test)]
mod test;

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    token::TokenClient, Address, Env, Map, Vec, U256,
};

/// Fixed-point scale of `flint_market`'s decay factor.
pub const SCALE: i128 = 1_000_000_000_000;
pub const MIN_TTL_SEC: u64 = 60;
pub const MAX_TTL_SEC: u64 = 30 * 86_400;
/// Open asks tracked per series by the on-chain index.
pub const MAX_OPEN_PER_SERIES: u32 = 64;
/// Asks a full book looks at, and may drop, for one new ask. Each look is two
/// calls to the market: five keep a listing under 35M instructions on Testnet,
/// all 64 would take over 100M.
const CHECK_AT_ONCE: u32 = 5;

const LEDGER_SEC: u64 = 5;
const DAY_IN_LEDGERS: u32 = 17_280;
const BUMP: u32 = 30 * DAY_IN_LEDGERS;
const BUMP_THRESHOLD: u32 = BUMP - DAY_IN_LEDGERS;
/// `flint_market::SeriesStatus::ClawbackPaused`.
const STATUS_CLAWBACK_PAUSED: u32 = 2;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum BookError {
    InvalidParams = 1,
    OrderNotFound = 2,
    OrderExpired = 3,
    NotSeller = 4,
    SeriesNotTradable = 5,
    BelowMinNotional = 6,
    SlippageExceeded = 7,
    NothingToFill = 8,
    BookFull = 9,
    NotHeld = 10,
}

#[contracttype]
enum BookKey {
    Config,
    Order(u64),
    SeriesOrders(u64),
}

#[contracttype]
#[derive(Clone)]
pub struct BookConfig {
    pub market: Address,
    /// Smallest order (and partial fill) allowed, in quote units. Anti-griefing.
    pub min_notional_quote: i128,
    pub next_order_id: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AskOrder {
    pub order_id: u64,
    pub series_id: u64,
    pub seller: Address,
    pub initial_scaled: i128,
    /// Unfilled quantity in scaled units. Live quantity = this * G / 1e12.
    pub remaining_scaled: i128,
    /// Quote units per one whole option (one whole base token of exposure).
    pub price_per_active_unit: i128,
    pub expiry_ts: u64,
    /// Long allowance on `flint_market` still reserved for this order. Handed
    /// back when the order is filled or cancelled.
    pub allowance_left: i128,
}

/// An ask with its quantity and cost projected to the current ledger.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AskView {
    pub order: AskOrder,
    pub active_qty_now: i128,
    pub total_quote_now: i128,
}

// --- Mirror of the `flint_market` surface the book uses ----------------------

#[contracttype]
#[derive(Clone)]
pub struct SeriesTerms {
    pub quote_asset: Address,
    pub strike_price: i128,
    pub is_call: bool,
    pub base_unit: i128,
    pub decay_factor: i128,
    pub status: u32,
}

#[contracttype]
#[derive(Clone)]
pub struct AllowanceValue {
    pub amount: i128,
    pub expiration_ledger: u32,
}

#[contractclient(name = "MarketClient")]
pub trait Market {
    fn get_terms(env: Env, series_id: u64) -> SeriesTerms;
    fn get_active_long_balance(env: Env, holder: Address, series_id: u64) -> i128;
    fn get_scaled_long_balance(env: Env, holder: Address, series_id: u64) -> i128;
    fn get_long_allowance(
        env: Env,
        owner: Address,
        spender: Address,
        series_id: u64,
    ) -> AllowanceValue;
    fn increase_long_allowance(
        env: Env,
        owner: Address,
        spender: Address,
        series_id: u64,
        add_active_amount: i128,
        live_for_ledgers: u32,
    );
    fn decrease_long_allowance(
        env: Env,
        spender: Address,
        owner: Address,
        series_id: u64,
        sub_active_amount: i128,
    );
    fn transfer_long_from(
        env: Env,
        spender: Address,
        from: Address,
        to: Address,
        series_id: u64,
        active_amount: i128,
    ) -> i128;
    fn mint_option(
        env: Env,
        writer: Address,
        series_id: u64,
        collateral_amount: i128,
    ) -> (i128, i128);
}

// --- Events ------------------------------------------------------------------

#[contractevent]
pub struct AskPlaced {
    #[topic]
    pub series_id: u64,
    #[topic]
    pub seller: Address,
    pub order_id: u64,
    pub scaled_qty: i128,
    pub active_qty: i128,
    pub price_per_active_unit: i128,
    pub expiry_ts: u64,
}

#[contractevent]
pub struct AskFilled {
    #[topic]
    pub series_id: u64,
    #[topic]
    pub buyer: Address,
    pub order_id: u64,
    pub seller: Address,
    pub active_filled: i128,
    pub quote_paid: i128,
    pub remaining_scaled: i128,
}

/// A full book dropped this ask to make room for another.
#[contractevent]
pub struct AskEvicted {
    #[topic]
    pub series_id: u64,
    #[topic]
    pub seller: Address,
    pub order_id: u64,
}

#[contractevent]
pub struct AskCancelled {
    #[topic]
    pub series_id: u64,
    #[topic]
    pub seller: Address,
    pub order_id: u64,
}

// --- Helpers -----------------------------------------------------------------

fn config(env: &Env) -> BookConfig {
    env.storage().instance().extend_ttl(BUMP_THRESHOLD, BUMP);
    env.storage().instance().get(&BookKey::Config).unwrap()
}

/// `a * b / c` for non-negative inputs in checked 256-bit math (CAP-0082).
fn mul_div(env: &Env, a: i128, b: i128, c: i128, round_up: bool) -> i128 {
    let wide = |x: i128| U256::from_u128(env, x.max(0) as u128);
    let mut n = wide(a).mul(&wide(b));
    if round_up {
        n = n.add(&wide(c - 1));
    }
    n.div(&wide(c)).to_u128().unwrap() as i128
}

/// Live option units behind a scaled quantity, rounded down.
fn active_of(env: &Env, scaled: i128, decay_factor: i128) -> i128 {
    mul_div(env, scaled, decay_factor, SCALE, false)
}

/// Quote cost of `active` option units at `price`, rounded up (buyer pays dust).
fn cost_of(env: &Env, active: i128, price: i128, base_unit: i128) -> i128 {
    mul_div(env, active, price, base_unit, true)
}

fn load_order(env: &Env, order_id: u64) -> Option<AskOrder> {
    env.storage().temporary().get(&BookKey::Order(order_id))
}

fn open_ids(env: &Env, series_id: u64) -> Vec<u64> {
    env.storage()
        .persistent()
        .get(&BookKey::SeriesOrders(series_id))
        .unwrap_or(Vec::new(env))
}

fn save_open_ids(env: &Env, series_id: u64, ids: &Vec<u64>) {
    let key = BookKey::SeriesOrders(series_id);
    env.storage().persistent().set(&key, ids);
    env.storage()
        .persistent()
        .extend_ttl(&key, BUMP_THRESHOLD, BUMP);
}

/// Drops ids whose order was filled, cancelled or has expired out of storage.
fn prune(env: &Env, ids: &Vec<u64>) -> Vec<u64> {
    let now = env.ledger().timestamp();
    let mut live = Vec::new(env);
    for id in ids.iter() {
        if let Some(o) = load_order(env, id) {
            if o.expiry_ts > now {
                live.push_back(id);
            }
        }
    }
    live
}

/// Deletes an order and hands its unused long allowance back to the seller.
/// The book is the spender, so this needs no signature from the seller.
fn remove_order(env: &Env, market: &MarketClient, order: &AskOrder) {
    let mut ids = open_ids(env, order.series_id);
    if let Some(i) = ids.first_index_of(order.order_id) {
        ids.remove(i);
        save_open_ids(env, order.series_id, &ids);
    }
    release(env, market, order);
}

/// `remove_order` for an order that is no longer in the index.
fn release(env: &Env, market: &MarketClient, order: &AskOrder) {
    env.storage()
        .temporary()
        .remove(&BookKey::Order(order.order_id));
    if order.allowance_left > 0 {
        market.decrease_long_allowance(
            &env.current_contract_address(),
            &order.seller,
            &order.series_id,
            &order.allowance_left,
        );
    }
}

/// Makes room in a full book for an ask at `price`.
///
/// Looks at the asks at the head of the queue and drops all that can no longer
/// deliver a minimum order: their options were sold, moved, exercised or have
/// decayed, or the book may not move them any more. Options of a seller with
/// several asks count once. Good asks go to the back, so the next call looks at
/// others. If all of these were good, the dearest ask of the whole book gives
/// way to a cheaper one.
fn make_room(
    env: &Env,
    cfg: &BookConfig,
    market: &MarketClient,
    terms: &SeriesTerms,
    ids: &mut Vec<u64>,
    price: i128,
) -> Result<(), BookError> {
    let me = env.current_contract_address();
    let mut unspoken_for: Map<Address, i128> = Map::new(env);
    let mut out: Vec<AskOrder> = Vec::new(env);
    for _ in 0..CHECK_AT_ONCE {
        let order = load_order(env, ids.pop_front_unchecked()).unwrap();
        let (seller, series_id) = (&order.seller, &order.series_id);
        let held = unspoken_for.get(seller.clone()).unwrap_or_else(|| {
            let scaled = market.get_scaled_long_balance(seller, series_id);
            active_of(env, scaled, terms.decay_factor)
                .min(market.get_long_allowance(seller, &me, series_id).amount)
        });
        let backed = active_of(env, order.remaining_scaled, terms.decay_factor).min(held);
        unspoken_for.set(seller.clone(), held - backed);
        let worth = cost_of(env, backed, order.price_per_active_unit, terms.base_unit);
        if worth < cfg.min_notional_quote {
            out.push_back(order);
        } else {
            ids.push_back(order.order_id);
        }
    }
    if out.is_empty() {
        let (i, dearest) = ids
            .iter()
            .map(|id| load_order(env, id).unwrap())
            .enumerate()
            .max_by_key(|(_, order)| order.price_per_active_unit)
            .unwrap();
        if dearest.price_per_active_unit <= price {
            return Err(BookError::BookFull);
        }
        ids.remove(i as u32);
        out.push_back(dearest);
    }
    for order in out.iter() {
        release(env, market, &order);
        AskEvicted {
            series_id: order.series_id,
            seller: order.seller,
            order_id: order.order_id,
        }
        .publish(env);
    }
    Ok(())
}

/// Lists `active_long_qty` live options. `allowance` is the long allowance the
/// seller grants for this order; it must be a value the seller's signature
/// commits to (never something derived from the ledger), see
/// `flint_market::increase_long_allowance`.
fn place(
    env: &Env,
    seller: &Address,
    series_id: u64,
    active_long_qty: i128,
    allowance: i128,
    price_per_active_unit: i128,
    ttl_sec: u64,
) -> Result<u64, BookError> {
    if active_long_qty <= 0
        || price_per_active_unit <= 0
        || !(MIN_TTL_SEC..=MAX_TTL_SEC).contains(&ttl_sec)
    {
        return Err(BookError::InvalidParams);
    }
    let mut cfg = config(env);
    let market = MarketClient::new(env, &cfg.market);
    let terms = market.get_terms(&series_id);
    if terms.status == STATUS_CLAWBACK_PAUSED || terms.decay_factor <= 0 {
        return Err(BookError::SeriesNotTradable);
    }
    if cost_of(env, active_long_qty, price_per_active_unit, terms.base_unit)
        < cfg.min_notional_quote
    {
        return Err(BookError::BelowMinNotional);
    }
    if market.get_active_long_balance(seller, &series_id) < active_long_qty {
        return Err(BookError::NotHeld);
    }

    let mut ids = prune(env, &open_ids(env, series_id));
    if ids.len() >= MAX_OPEN_PER_SERIES {
        make_room(env, &cfg, &market, &terms, &mut ids, price_per_active_unit)?;
    }

    // The allowance lives exactly as long as the order, so an ask that is
    // never filled or cancelled leaves nothing behind.
    let ttl_ledgers = (ttl_sec / LEDGER_SEC) as u32 + 1;
    market.increase_long_allowance(
        seller,
        &env.current_contract_address(),
        &series_id,
        &allowance,
        &ttl_ledgers,
    );

    let order_id = cfg.next_order_id;
    cfg.next_order_id += 1;
    env.storage().instance().set(&BookKey::Config, &cfg);

    let scaled = mul_div(env, active_long_qty, SCALE, terms.decay_factor, true);
    let expiry_ts = env.ledger().timestamp() + ttl_sec;
    let key = BookKey::Order(order_id);
    env.storage().temporary().set(
        &key,
        &AskOrder {
            order_id,
            series_id,
            seller: seller.clone(),
            initial_scaled: scaled,
            remaining_scaled: scaled,
            price_per_active_unit,
            expiry_ts,
            allowance_left: allowance,
        },
    );
    env.storage()
        .temporary()
        .extend_ttl(&key, ttl_ledgers, ttl_ledgers);
    ids.push_back(order_id);
    save_open_ids(env, series_id, &ids);

    AskPlaced {
        series_id,
        seller: seller.clone(),
        order_id,
        scaled_qty: scaled,
        active_qty: active_long_qty,
        price_per_active_unit,
        expiry_ts,
    }
    .publish(env);
    Ok(order_id)
}

#[contract]
pub struct FlintBook;

#[contractimpl]
impl FlintBook {
    pub fn __constructor(env: Env, market_contract: Address, min_notional_quote: i128) {
        env.storage().instance().set(
            &BookKey::Config,
            &BookConfig {
                market: market_contract,
                min_notional_quote,
                next_order_id: 1,
            },
        );
    }

    /// FR-06. Lists `active_long_qty` live option units at
    /// `price_per_active_unit` (quote per whole option) for `ttl_sec` seconds.
    pub fn place_ask(
        env: Env,
        seller: Address,
        series_id: u64,
        active_long_qty: i128,
        price_per_active_unit: i128,
        ttl_sec: u64,
    ) -> Result<u64, BookError> {
        seller.require_auth();
        place(
            &env,
            &seller,
            series_id,
            active_long_qty,
            active_long_qty,
            price_per_active_unit,
            ttl_sec,
        )
    }

    /// Write & Earn in one signature: locks collateral on `flint_market` and
    /// lists every option it mints. Returns `(order_id, active_minted)`.
    pub fn mint_and_ask(
        env: Env,
        seller: Address,
        series_id: u64,
        collateral_amount: i128,
        price_per_active_unit: i128,
        ttl_sec: u64,
    ) -> Result<(u64, i128), BookError> {
        seller.require_auth();
        if collateral_amount <= 0 {
            return Err(BookError::InvalidParams);
        }
        let market = MarketClient::new(&env, &config(&env).market);
        let terms = market.get_terms(&series_id);
        // Options the collateral backs: an upper bound of what gets minted and
        // a pure function of the caller's inputs, so it is safe to sign over.
        let units = if terms.is_call {
            collateral_amount
        } else {
            mul_div(
                &env,
                collateral_amount,
                terms.base_unit,
                terms.strike_price,
                false,
            )
        };
        let (active, _) = market.mint_option(&seller, &series_id, &collateral_amount);
        let order_id = place(
            &env,
            &seller,
            series_id,
            active,
            units,
            price_per_active_unit,
            ttl_sec,
        )?;
        Ok((order_id, active))
    }

    /// Buys up to `desired_active_qty` from an ask, paying the seller directly.
    ///
    /// The quantity is capped by what the order, the seller's wallet and the
    /// seller's allowance still hold after decay. Reverts if the cost exceeds
    /// `max_quote_spend`. Returns `(active_filled, quote_paid)`.
    ///
    /// The buyer's signature covers the exact quote transfer, so ask for a
    /// little less than the live quantity when taking a whole order: it keeps
    /// decaying between signing and execution.
    pub fn fill_ask(
        env: Env,
        buyer: Address,
        order_id: u64,
        desired_active_qty: i128,
        max_quote_spend: i128,
    ) -> Result<(i128, i128), BookError> {
        buyer.require_auth();
        let cfg = config(&env);
        let mut order = load_order(&env, order_id).ok_or(BookError::OrderNotFound)?;
        if env.ledger().timestamp() >= order.expiry_ts {
            return Err(BookError::OrderExpired);
        }
        let market = MarketClient::new(&env, &cfg.market);
        let terms = market.get_terms(&order.series_id);
        if terms.status == STATUS_CLAWBACK_PAUSED {
            return Err(BookError::SeriesNotTradable);
        }
        let me = env.current_contract_address();

        let available = active_of(&env, order.remaining_scaled, terms.decay_factor)
            .min(market.get_active_long_balance(&order.seller, &order.series_id))
            .min(
                market
                    .get_long_allowance(&order.seller, &me, &order.series_id)
                    .amount,
            );
        let fill = desired_active_qty.min(available);
        if fill <= 0 {
            return Err(BookError::NothingToFill);
        }
        let cost = cost_of(&env, fill, order.price_per_active_unit, terms.base_unit);
        if cost > max_quote_spend {
            return Err(BookError::SlippageExceeded);
        }
        // Dust fills are only allowed when they clear the order.
        if cost < cfg.min_notional_quote && fill < available {
            return Err(BookError::BelowMinNotional);
        }

        TokenClient::new(&env, &terms.quote_asset).transfer(&buyer, &order.seller, &cost);
        let moved = market.transfer_long_from(&me, &order.seller, &buyer, &order.series_id, &fill);

        order.remaining_scaled = (order.remaining_scaled - moved).max(0);
        order.allowance_left = (order.allowance_left - fill).max(0);
        if fill == available || order.remaining_scaled == 0 {
            remove_order(&env, &market, &order);
            order.remaining_scaled = 0;
        } else {
            env.storage()
                .temporary()
                .set(&BookKey::Order(order_id), &order);
        }
        AskFilled {
            series_id: order.series_id,
            buyer,
            order_id,
            seller: order.seller,
            active_filled: fill,
            quote_paid: cost,
            remaining_scaled: order.remaining_scaled,
        }
        .publish(&env);
        Ok((fill, cost))
    }

    /// Withdraws an ask and the allowance that backed it.
    pub fn cancel_ask(env: Env, seller: Address, order_id: u64) -> Result<(), BookError> {
        seller.require_auth();
        let order = load_order(&env, order_id).ok_or(BookError::OrderNotFound)?;
        if order.seller != seller {
            return Err(BookError::NotSeller);
        }
        let market = MarketClient::new(&env, &config(&env).market);
        remove_order(&env, &market, &order);
        AskCancelled {
            series_id: order.series_id,
            seller,
            order_id,
        }
        .publish(&env);
        Ok(())
    }

    pub fn get_order(env: Env, order_id: u64) -> Option<AskOrder> {
        load_order(&env, order_id)
    }

    /// Open asks of a series with their live, decayed quantity and cost.
    pub fn get_orders(env: Env, series_id: u64) -> Vec<AskView> {
        let cfg = config(&env);
        let terms = MarketClient::new(&env, &cfg.market).get_terms(&series_id);
        let mut out = Vec::new(&env);
        for id in prune(&env, &open_ids(&env, series_id)).iter() {
            let order = load_order(&env, id).unwrap();
            let active_qty_now = active_of(&env, order.remaining_scaled, terms.decay_factor);
            out.push_back(AskView {
                total_quote_now: cost_of(
                    &env,
                    active_qty_now,
                    order.price_per_active_unit,
                    terms.base_unit,
                ),
                active_qty_now,
                order,
            });
        }
        out
    }

    pub fn get_config(env: Env) -> BookConfig {
        config(&env)
    }
}
