extern crate std;

use flint_market::{FlintMarket, FlintMarketClient};
use mock_rwa_token::{MockRwaToken, MockRwaTokenClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger as _, MockAuth, MockAuthInvoke},
    Address, Env, IntoVal, String,
};

use crate::{BookError, FlintBook, FlintBookClient, MAX_OPEN_PER_SERIES};

const UNIT: i128 = 10_000_000;
const STRIKE: i128 = 500 * UNIT;
const HALF_LIFE: u64 = 300;
/// 12 tUSDC of premium per option.
const PRICE: i128 = 12 * UNIT;

struct Ctx {
    env: Env,
    market: FlintMarketClient<'static>,
    book: FlintBookClient<'static>,
    base: MockRwaTokenClient<'static>,
    quote: MockRwaTokenClient<'static>,
    series: u64,
    writer: Address,
    buyer: Address,
}

fn setup() -> Ctx {
    let env = Env::default();
    env.mock_all_auths();
    // Filling a book takes more calls than the default budget of one test covers.
    env.cost_estimate().budget().reset_unlimited();
    env.ledger().set_timestamp(1_797_552_000);
    let admin = Address::generate(&env);
    let token = |symbol: &str| {
        let id = env.register(
            MockRwaToken,
            (
                admin.clone(),
                7u32,
                String::from_str(&env, symbol),
                String::from_str(&env, symbol),
                10 * UNIT,
            ),
        );
        MockRwaTokenClient::new(&env, &id)
    };
    let (base, quote) = (token("tJQQQ"), token("tUSDC"));
    let market_id = env.register(FlintMarket, (admin.clone(), Address::generate(&env), 0u32));
    let market = FlintMarketClient::new(&env, &market_id);
    // Orders under 1 tUSDC of notional are rejected.
    let book_id = env.register(FlintBook, (market_id.clone(), UNIT));
    let series = market.create_series(
        &admin,
        &base.address,
        &quote.address,
        &STRIKE,
        &true,
        &HALF_LIFE,
        &None,
    );
    let (writer, buyer) = (Address::generate(&env), Address::generate(&env));
    base.mint(&writer, &(100 * UNIT));
    quote.mint(&buyer, &(100_000 * UNIT));
    Ctx {
        book: FlintBookClient::new(&env, &book_id),
        env,
        market,
        base,
        quote,
        series,
        writer,
        buyer,
    }
}

/// The spec's end-to-end path: Mint + List -> Fill -> Decay -> Reclaim -> Physical Exercise.
#[test]
fn mint_list_fill_decay_reclaim_exercise() {
    let c = setup();

    // Mint + List in one signature.
    let (order, minted) = c
        .book
        .mint_and_ask(&c.writer, &c.series, &(10 * UNIT), &PRICE, &3_600);
    assert_eq!(minted, 10 * UNIT);
    let ask = c.book.get_orders(&c.series).get(0).unwrap();
    assert_eq!(
        (ask.active_qty_now, ask.total_quote_now),
        (10 * UNIT, 120 * UNIT)
    );
    // Non-custodial: the option is still in the writer's wallet.
    assert_eq!(
        c.market.get_active_long_balance(&c.writer, &c.series),
        10 * UNIT
    );

    // Fill 4, with slippage protection.
    assert_eq!(
        c.book
            .try_fill_ask(&c.buyer, &order, &(4 * UNIT), &(48 * UNIT - 1)),
        Err(Ok(BookError::SlippageExceeded))
    );
    assert_eq!(
        c.book.fill_ask(&c.buyer, &order, &(4 * UNIT), &(48 * UNIT)),
        (4 * UNIT, 48 * UNIT)
    );
    assert_eq!(c.quote.balance(&c.writer), 48 * UNIT);
    assert_eq!(
        c.market.get_active_long_balance(&c.buyer, &c.series),
        4 * UNIT
    );

    // One half-life later the unfilled 6 are 3, and are priced as 3 (SEC-07).
    c.env.ledger().with_mut(|l| l.timestamp += HALF_LIFE);
    let ask = c.book.get_orders(&c.series).get(0).unwrap();
    assert_eq!(
        (ask.active_qty_now, ask.total_quote_now),
        (3 * UNIT, 36 * UNIT)
    );
    assert_eq!(
        c.book
            .fill_ask(&c.buyer, &order, &(10 * UNIT), &(36 * UNIT)),
        (3 * UNIT, 36 * UNIT)
    );
    assert_eq!(c.book.get_orders(&c.series).len(), 0);
    assert_eq!(c.book.get_order(&order), None);

    // The writer reclaims the decayed half of the collateral and keeps all premium.
    assert_eq!(
        c.market.reclaim_decayed(&c.writer, &c.series).collateral,
        5 * UNIT
    );
    assert_eq!(c.quote.balance(&c.writer), 84 * UNIT);

    // The buyer exercises physically: 5 live options -> 5 tJQQQ for 2,500 tUSDC.
    let live = c.market.get_active_long_balance(&c.buyer, &c.series);
    assert_eq!(live, 5 * UNIT);
    let q0 = c.quote.balance(&c.buyer);
    assert_eq!(c.market.exercise(&c.buyer, &c.series, &live), 5 * UNIT);
    assert_eq!(c.base.balance(&c.buyer), 5 * UNIT);
    assert_eq!(q0 - c.quote.balance(&c.buyer), 2_500 * UNIT);
    assert_eq!(
        c.market.reclaim_decayed(&c.writer, &c.series).proceeds,
        2_500 * UNIT
    );
    assert!(c.market.get_solvency_audit(&c.series).is_solvent);
}

#[test]
fn asks_cancel_expire_and_respect_min_notional() {
    let c = setup();
    c.market.mint_option(&c.writer, &c.series, &(10 * UNIT));

    assert_eq!(
        c.book
            .try_place_ask(&c.writer, &c.series, &(UNIT / 100), &PRICE, &600),
        Err(Ok(BookError::BelowMinNotional))
    );
    let order = c
        .book
        .place_ask(&c.writer, &c.series, &(4 * UNIT), &PRICE, &600);
    assert_eq!(
        c.book.try_cancel_ask(&c.buyer, &order),
        Err(Ok(BookError::NotSeller))
    );
    c.book.cancel_ask(&c.writer, &order);
    assert_eq!(
        c.market
            .get_long_allowance(&c.writer, &c.book.address, &c.series)
            .amount,
        0
    );
    assert_eq!(
        c.book.try_fill_ask(&c.buyer, &order, &UNIT, &(100 * UNIT)),
        Err(Ok(BookError::OrderNotFound))
    );

    let order = c
        .book
        .place_ask(&c.writer, &c.series, &(4 * UNIT), &PRICE, &60);
    c.env.ledger().with_mut(|l| l.timestamp += 60);
    assert_eq!(
        c.book.try_fill_ask(&c.buyer, &order, &UNIT, &(100 * UNIT)),
        Err(Ok(BookError::OrderExpired))
    );
    assert_eq!(c.book.get_orders(&c.series).len(), 0);
}

#[test]
fn only_held_options_can_be_listed() {
    let c = setup();
    let list = |who: &Address, qty: i128| {
        c.book
            .try_place_ask(who, &c.series, &qty, &PRICE, &600)
            .map(|ok| ok.unwrap())
    };
    assert_eq!(list(&c.buyer, UNIT), Err(Ok(BookError::NotHeld)));
    c.market.mint_option(&c.writer, &c.series, &(10 * UNIT));
    assert_eq!(list(&c.writer, 10 * UNIT + 1), Err(Ok(BookError::NotHeld)));
    assert!(list(&c.writer, 10 * UNIT).is_ok());
}

/// Found on Testnet: accounts without options filled the book of a series, and
/// its writers could not sell. One batch of options passed from wallet to
/// wallet does the same to a book that only looks when an ask is placed.
#[test]
fn full_book_drops_asks_nobody_can_fill() {
    let c = setup();
    c.market.mint_option(&c.writer, &c.series, &(10 * UNIT));
    let batch = 2 * UNIT;
    let mut holder = c.writer.clone();
    let mut pass_and_list = || {
        let next = Address::generate(&c.env);
        c.market.transfer_long(&holder, &next, &c.series, &batch);
        // Cheap, so that a lower price cannot be what clears it away.
        let order = c
            .book
            .place_ask(&next, &c.series, &batch, &UNIT, &(30 * 86_400));
        holder = next.clone();
        (next, order)
    };
    let (first, dead) = pass_and_list();
    for _ in 1..MAX_OPEN_PER_SERIES {
        pass_and_list();
    }
    assert_eq!(c.book.get_orders(&c.series).len(), MAX_OPEN_PER_SERIES);

    let (order, _) = c
        .book
        .mint_and_ask(&c.writer, &c.series, &(10 * UNIT), &PRICE, &3_600);
    assert_eq!(c.book.get_order(&dead), None);
    assert_eq!(
        c.market
            .get_long_allowance(&first, &c.book.address, &c.series)
            .amount,
        0
    );
    // Going on does not push the real ask out.
    for _ in 0..2 * MAX_OPEN_PER_SERIES {
        pass_and_list();
    }
    assert_eq!(
        c.book
            .fill_ask(&c.buyer, &order, &(10 * UNIT), &(120 * UNIT)),
        (10 * UNIT, 120 * UNIT)
    );
}

/// The same options, or options the book may not move, back one ask at most.
#[test]
fn full_book_counts_an_option_once() {
    for revoked in [false, true] {
        let c = setup();
        let hoarder = Address::generate(&c.env);
        c.base.mint(&hoarder, &(100 * UNIT));
        c.market.mint_option(&hoarder, &c.series, &(100 * UNIT));
        for _ in 0..MAX_OPEN_PER_SERIES {
            let qty = if revoked { UNIT } else { 100 * UNIT };
            c.book.place_ask(&hoarder, &c.series, &qty, &UNIT, &3_600);
        }
        if revoked {
            c.market
                .approve_long(&hoarder, &c.book.address, &c.series, &0, &0);
        }
        c.book
            .mint_and_ask(&c.writer, &c.series, &UNIT, &PRICE, &3_600);
    }
}

#[test]
fn full_book_of_real_asks_keeps_the_cheapest() {
    let c = setup();
    c.market
        .mint_option(&c.writer, &c.series, &(MAX_OPEN_PER_SERIES as i128 * UNIT));
    let list = |price: i128| {
        c.book
            .try_place_ask(&c.writer, &c.series, &UNIT, &price, &3_600)
            .map(|ok| ok.unwrap())
    };
    let dearest = list(3 * PRICE).unwrap();
    for _ in 1..MAX_OPEN_PER_SERIES {
        list(2 * PRICE).unwrap();
    }
    c.market.mint_option(&c.writer, &c.series, &UNIT);
    assert_eq!(list(3 * PRICE), Err(Ok(BookError::BookFull)));
    let cheap = list(PRICE).unwrap();
    assert_eq!(c.book.get_order(&dearest), None);
    assert!(c.book.get_order(&cheap).is_some());
    assert_eq!(c.book.get_orders(&c.series).len(), MAX_OPEN_PER_SERIES);
}

/// Regression for a failure first seen on Testnet. A wallet signs the exact
/// call tree returned by simulation, then the transaction executes a few
/// ledgers later, after more decay. Every nested call a user signs must
/// therefore take arguments fixed by that user's inputs. This test signs
/// first, lets ledgers close, then executes with strict (non-mocked) trees.
#[test]
fn signatures_survive_ledgers_closing_before_execution() {
    let c = setup();
    let env = &c.env;
    let tick = || {
        env.ledger().with_mut(|l| {
            l.timestamp += 17;
            l.sequence_number += 3;
        })
    };
    let collateral = 10 * UNIT;

    // --- Seller: mint + list ---------------------------------------------------
    let pay_in = MockAuthInvoke {
        contract: &c.base.address,
        fn_name: "transfer",
        args: (c.writer.clone(), c.market.address.clone(), collateral).into_val(env),
        sub_invokes: &[],
    };
    let mint = MockAuthInvoke {
        contract: &c.market.address,
        fn_name: "mint_option",
        args: (c.writer.clone(), c.series, collateral).into_val(env),
        sub_invokes: &[pay_in],
    };
    let allow = MockAuthInvoke {
        contract: &c.market.address,
        fn_name: "increase_long_allowance",
        args: (
            c.writer.clone(),
            c.book.address.clone(),
            c.series,
            collateral,
            3_600u32 / 5 + 1,
        )
            .into_val(env),
        sub_invokes: &[],
    };
    tick();
    let (order, minted) = c
        .book
        .mock_auths(&[MockAuth {
            address: &c.writer,
            invoke: &MockAuthInvoke {
                contract: &c.book.address,
                fn_name: "mint_and_ask",
                args: (c.writer.clone(), c.series, collateral, PRICE, 3_600u64).into_val(env),
                sub_invokes: &[mint, allow],
            },
        }])
        .mint_and_ask(&c.writer, &c.series, &collateral, &PRICE, &3_600);
    // Decay since the series opened already shaved dust off the minted amount,
    // which is exactly why the allowance cannot be derived from it.
    assert!(minted < collateral && minted > collateral * 9 / 10);

    // --- Buyer: fill -------------------------------------------------------------
    let (qty, cost) = (4 * UNIT, 48 * UNIT);
    let pay_seller = MockAuthInvoke {
        contract: &c.quote.address,
        fn_name: "transfer",
        args: (c.buyer.clone(), c.writer.clone(), cost).into_val(env),
        sub_invokes: &[],
    };
    tick();
    assert_eq!(
        c.book
            .mock_auths(&[MockAuth {
                address: &c.buyer,
                invoke: &MockAuthInvoke {
                    contract: &c.book.address,
                    fn_name: "fill_ask",
                    args: (c.buyer.clone(), order, qty, cost).into_val(env),
                    sub_invokes: &[pay_seller],
                },
            }])
            .fill_ask(&c.buyer, &order, &qty, &cost),
        (qty, cost)
    );

    // --- Buyer: physical exercise ---------------------------------------------------
    let (amount, strike_due) = (2 * UNIT, 1_000 * UNIT);
    let pay_strike = MockAuthInvoke {
        contract: &c.quote.address,
        fn_name: "transfer",
        args: (c.buyer.clone(), c.market.address.clone(), strike_due).into_val(env),
        sub_invokes: &[],
    };
    tick();
    assert_eq!(
        c.market
            .mock_auths(&[MockAuth {
                address: &c.buyer,
                invoke: &MockAuthInvoke {
                    contract: &c.market.address,
                    fn_name: "exercise",
                    args: (c.buyer.clone(), c.series, amount).into_val(env),
                    sub_invokes: &[pay_strike],
                },
            }])
            .exercise(&c.buyer, &c.series, &amount),
        amount
    );

    // --- Seller: cancel needs nothing but the seller's own signature ---------------
    tick();
    c.book
        .mock_auths(&[MockAuth {
            address: &c.writer,
            invoke: &MockAuthInvoke {
                contract: &c.book.address,
                fn_name: "cancel_ask",
                args: (c.writer.clone(), order).into_val(env),
                sub_invokes: &[],
            },
        }])
        .cancel_ask(&c.writer, &order);
    assert_eq!(
        c.market
            .get_long_allowance(&c.writer, &c.book.address, &c.series)
            .amount,
        0
    );
}
