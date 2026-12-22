extern crate std;

use std::vec::Vec;

use flint_yield_adapter::{FlintYieldAdapter, FlintYieldAdapterClient};
use mock_rwa_token::{MockRwaToken, MockRwaTokenClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    Address, Env, String,
};

use crate::{
    math::{decay_multiplier, SCALE},
    FlintError, FlintMarket, FlintMarketClient, SeriesStatus, DUST_TOLERANCE,
};

/// Both mock tokens use 7 decimals, like Stellar classic assets.
const UNIT: i128 = 10_000_000;
/// 500 tUSDC per whole tJQQQ.
const STRIKE: i128 = 500 * UNIT;
const DAY: u64 = 86_400;
const WEEK: u64 = 7 * DAY;
const T0: u64 = 1_797_552_000;
const RICH: i128 = 1_000_000_000 * UNIT;

struct Ctx {
    env: Env,
    market: FlintMarketClient<'static>,
    base: MockRwaTokenClient<'static>,
    quote: MockRwaTokenClient<'static>,
    admin: Address,
}

fn token(env: &Env, admin: &Address, symbol: &str) -> MockRwaTokenClient<'static> {
    let id = env.register(
        MockRwaToken,
        (
            admin.clone(),
            7u32,
            String::from_str(env, symbol),
            String::from_str(env, symbol),
            10 * UNIT,
        ),
    );
    MockRwaTokenClient::new(env, &id)
}

fn setup(fee_bps: u32) -> Ctx {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    let admin = Address::generate(&env);
    // Invariant 4 (zero-oracle settlement): the oracle guard slot points at an
    // address with no contract behind it. Every flow in this file settles
    // anyway, because no settlement path ever calls an oracle.
    let no_oracle = Address::generate(&env);
    let market_id = env.register(FlintMarket, (admin.clone(), no_oracle, fee_bps));
    Ctx {
        market: FlintMarketClient::new(&env, &market_id),
        base: token(&env, &admin, "tJQQQ"),
        quote: token(&env, &admin, "tUSDC"),
        env,
        admin,
    }
}

impl Ctx {
    fn user(&self) -> Address {
        let a = Address::generate(&self.env);
        self.base.mint(&a, &RICH);
        self.quote.mint(&a, &RICH);
        a
    }

    fn series(&self, is_call: bool, half_life: u64) -> u64 {
        self.market.create_series(
            &self.admin,
            &self.base.address,
            &self.quote.address,
            &STRIKE,
            &is_call,
            &half_life,
            &None,
        )
    }

    fn advance(&self, secs: u64) {
        self.env.ledger().with_mut(|l| l.timestamp += secs);
    }

    fn vault(&self, token: &MockRwaTokenClient) -> i128 {
        token.balance(&self.market.address)
    }
}

fn xorshift(state: &mut u64) -> u64 {
    let mut x = *state;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    *state = x;
    x
}

fn near(a: i128, b: i128) -> bool {
    (a - b).abs() <= 2
}

// --- FR-03 / NFR precision ---------------------------------------------------

#[test]
fn decay_multiplier_matches_float_reference_10k() {
    assert_eq!(decay_multiplier(0, 300), SCALE);
    assert_eq!(decay_multiplier(300, 300), SCALE / 2);
    assert_eq!(decay_multiplier(3 * WEEK, WEEK), SCALE / 8);
    // SEC-04: 64 or more half-lives clamp to zero instead of overflowing a shift.
    assert_eq!(decay_multiplier(64 * 300, 300), 0);
    assert_eq!(decay_multiplier(u64::MAX, 300), 0);

    let mut rng = 0x9E37_79B9_7F4A_7C15u64;
    let mut worst = 0f64;
    for _ in 0..10_000 {
        let half_life = 300 + xorshift(&mut rng) % (365 * DAY - 299);
        let dt = xorshift(&mut rng) % (8 * half_life);
        let got = decay_multiplier(dt, half_life) as f64 / 1e12;
        let want = 0.5f64.powf(dt as f64 / half_life as f64);
        let err = (got - want).abs();
        worst = worst.max(err);
        assert!(
            err <= 3e-12 && err <= want * 1e-9,
            "dt={dt} H={half_life} got={got} want={want}"
        );
    }
    std::println!("worst absolute decay error over 10,000 samples: {worst:e}");

    let mut prev = SCALE;
    for dt in (0..=70 * WEEK).step_by(3_571) {
        let d = decay_multiplier(dt, WEEK);
        assert!(d <= prev, "decay must be monotonic at dt={dt}");
        prev = d;
    }
    assert_eq!(prev, 0);
}

// --- FR-01..FR-05 on a call series -------------------------------------------

#[test]
fn call_lifecycle_mint_decay_reclaim_exercise() {
    let c = setup(0);
    let id = c.series(true, WEEK);
    let (writer, buyer) = (c.user(), c.user());

    assert_eq!(
        c.market.mint_option(&writer, &id, &(10 * UNIT)),
        (10 * UNIT, 10 * UNIT)
    );
    assert_eq!(c.vault(&c.base), 10 * UNIT);
    assert_eq!(c.market.get_locked_collateral(&writer, &id), 10 * UNIT);

    // SEC-02: more ledgers inside the same second change nothing.
    assert_eq!(c.market.accrue_decay(&id), SCALE);
    assert_eq!(c.market.accrue_decay(&id), SCALE);
    assert_eq!(c.market.get_active_long_balance(&writer, &id), 10 * UNIT);

    c.advance(WEEK);
    assert_eq!(c.market.accrue_decay(&id), SCALE / 2);
    assert_eq!(c.market.get_active_long_balance(&writer, &id), 5 * UNIT);
    assert_eq!(c.market.preview_reclaim(&writer, &id).collateral, 5 * UNIT);

    let before = c.base.balance(&writer);
    let receipt = c.market.reclaim_decayed(&writer, &id);
    assert_eq!(
        (receipt.collateral, receipt.yield_amount, receipt.proceeds),
        (5 * UNIT, 0, 0)
    );
    assert_eq!(c.base.balance(&writer) - before, 5 * UNIT);
    // Nothing more to take until more time passes.
    assert_eq!(c.market.reclaim_decayed(&writer, &id).collateral, 0);

    c.market.transfer_long(&writer, &buyer, &id, &(2 * UNIT));
    let (b0, q0) = (c.base.balance(&buyer), c.quote.balance(&buyer));
    assert_eq!(c.market.exercise(&buyer, &id, &(2 * UNIT)), 2 * UNIT);
    assert_eq!(c.base.balance(&buyer) - b0, 2 * UNIT);
    assert_eq!(q0 - c.quote.balance(&buyer), 1_000 * UNIT);

    assert_eq!(
        c.market.reclaim_decayed(&writer, &id).proceeds,
        1_000 * UNIT
    );
    assert_eq!(c.market.get_locked_collateral(&writer, &id), 3 * UNIT);
    let view = c.market.get_account_view(&writer, &id);
    assert_eq!(
        (view.active_long, view.short_units, view.locked_collateral),
        (3 * UNIT, 3 * UNIT, 3 * UNIT)
    );
    assert_eq!(view.claimable, c.market.preview_reclaim(&writer, &id));

    let audit = c.market.get_solvency_audit(&id);
    assert!(audit.is_solvent);
    assert_eq!(audit.solvency_ratio_ppm, 1_000_000);
    assert_eq!(audit.active_long_claims, 3 * UNIT);
    assert_eq!(audit.reserve_tracked, audit.reserve_actual);
}

#[test]
fn exercise_is_assigned_pro_rata_to_writer_obligations() {
    let c = setup(0);
    let id = c.series(true, WEEK);
    let (early, late, buyer) = (c.user(), c.user(), c.user());

    c.market.mint_option(&early, &id, &(10 * UNIT));
    c.advance(WEEK); // early's obligation has halved to 5
    c.market.mint_option(&late, &id, &(10 * UNIT)); // late owes the full 10

    c.market.transfer_long(&early, &buyer, &id, &(5 * UNIT));
    c.market.transfer_long(&late, &buyer, &id, &(10 * UNIT));
    assert_eq!(c.market.get_active_long_balance(&buyer, &id), 15 * UNIT);

    // 6 of the 15 outstanding are exercised: early is assigned 2, late 4.
    c.market.exercise(&buyer, &id, &(6 * UNIT));
    assert!(near(c.market.get_locked_collateral(&early, &id), 3 * UNIT));
    assert!(near(c.market.get_locked_collateral(&late, &id), 6 * UNIT));

    let e = c.market.reclaim_decayed(&early, &id);
    let l = c.market.reclaim_decayed(&late, &id);
    assert!(near(e.proceeds, 1_000 * UNIT) && near(l.proceeds, 2_000 * UNIT));
    assert_eq!((e.collateral, l.collateral), (5 * UNIT, 0));
    // Invariant 2: writers can never take out more than buyers paid in.
    assert!(e.proceeds + l.proceeds <= 3_000 * UNIT);
}

#[test]
fn full_exercise_opens_a_new_epoch() {
    let c = setup(0);
    let id = c.series(true, WEEK);
    let (w1, w2, buyer) = (c.user(), c.user(), c.user());

    c.market.mint_option(&w1, &id, &(10 * UNIT));
    c.market.transfer_long(&w1, &buyer, &id, &(10 * UNIT));
    c.market.exercise(&buyer, &id, &(10 * UNIT));
    let s = c.market.get_series(&id);
    assert_eq!((s.epoch, s.total_scaled_long), (1, 0));
    assert_eq!(c.market.get_locked_collateral(&w1, &id), 0);

    // The series keeps working and the old writer has no share in the new epoch.
    c.market.mint_option(&w2, &id, &(4 * UNIT));
    c.market.transfer_long(&w2, &buyer, &id, &(4 * UNIT));
    c.market.exercise(&buyer, &id, &UNIT);
    assert_eq!(c.market.reclaim_decayed(&w1, &id).proceeds, 5_000 * UNIT);
    assert_eq!(c.market.reclaim_decayed(&w2, &id).proceeds, 500 * UNIT);
    assert_eq!(c.market.get_locked_collateral(&w2, &id), 3 * UNIT);
}

#[test]
fn exercise_index_renormalises_without_losing_writers() {
    let c = setup(0);
    let id = c.series(true, WEEK);
    let (w1, w2, buyer) = (c.user(), c.user(), c.user());
    let big = 100_000 * UNIT; // 1e12 option units

    c.market.mint_option(&w1, &id, &big);
    c.market.transfer_long(&w1, &buyer, &id, &big);
    // All but 100 raw units are exercised: the exercise index falls by 1e10.
    c.market.exercise(&buyer, &id, &(big - 100));
    let s = c.market.get_series(&id);
    assert_eq!((s.epoch, s.scale), (0, 1));
    assert_eq!(c.market.get_locked_collateral(&w1, &id), 100);

    // A writer joining after the renormalisation shares the next exercise 50/50
    // with what is left of the first writer.
    c.market.mint_option(&w2, &id, &100);
    c.market.transfer_long(&w2, &buyer, &id, &100);
    c.market.exercise(&buyer, &id, &100);
    assert_eq!(
        c.market.reclaim_decayed(&w1, &id).proceeds,
        (big - 100) * 500 + 25_000
    );
    assert_eq!(c.market.reclaim_decayed(&w2, &id).proceeds, 25_000);
    assert_eq!(c.market.get_locked_collateral(&w1, &id), 50);
    assert_eq!(c.market.get_locked_collateral(&w2, &id), 50);
}

// --- SEC-04 / SEC-05 ---------------------------------------------------------

#[test]
fn precision_floor_is_settlement_only_and_full_decay_returns_collateral() {
    let c = setup(0);
    let id = c.series(true, 300);
    let (writer, buyer) = (c.user(), c.user());
    c.market.mint_option(&writer, &id, &(10 * UNIT));
    c.market.transfer_long(&writer, &buyer, &id, &(4 * UNIT));

    c.advance(20 * 300); // G = 2^-20, under the 1e-6 floor
    assert_eq!(
        c.market.get_series(&id).status,
        SeriesStatus::SettlementOnly
    );
    assert_eq!(
        c.market.try_mint_option(&writer, &id, &UNIT),
        Err(Ok(FlintError::SeriesNotActive))
    );
    // Exercise and reclaim stay open.
    let live = c.market.get_active_long_balance(&buyer, &id);
    assert!(live > 0);
    assert_eq!(c.market.exercise(&buyer, &id, &live), live);

    c.advance(64 * 300);
    assert_eq!(c.market.accrue_decay(&id), 0);
    assert_eq!(
        c.market.try_exercise(&writer, &id, &1),
        Err(Ok(FlintError::FullyDecayed))
    );
    // Everything that was not exercised is back with the writer.
    let reclaimed = c.market.reclaim_decayed(&writer, &id).collateral;
    let dust = 10 * UNIT - live - reclaimed;
    assert!((0..=2).contains(&dust), "dust {dust}");
    assert_eq!(c.vault(&c.base), dust);
}

// --- Puts --------------------------------------------------------------------

#[test]
fn put_series_locks_quote_and_delivers_base() {
    let c = setup(0);
    let id = c.series(false, WEEK);
    let (writer, buyer) = (c.user(), c.user());

    // 5,000 tUSDC backs 10 puts struck at 500.
    assert_eq!(
        c.market.mint_option(&writer, &id, &(5_000 * UNIT)),
        (10 * UNIT, 5_000 * UNIT)
    );
    assert_eq!(c.vault(&c.quote), 5_000 * UNIT);

    c.market.transfer_long(&writer, &buyer, &id, &(4 * UNIT));
    let (b0, q0) = (c.base.balance(&buyer), c.quote.balance(&buyer));
    assert_eq!(c.market.exercise(&buyer, &id, &(4 * UNIT)), 2_000 * UNIT);
    assert_eq!(b0 - c.base.balance(&buyer), 4 * UNIT);
    assert_eq!(c.quote.balance(&buyer) - q0, 2_000 * UNIT);

    c.advance(WEEK);
    let r = c.market.reclaim_decayed(&writer, &id);
    assert_eq!(r.proceeds, 4 * UNIT); // the delivered tJQQQ
    assert_eq!(r.collateral, 1_500 * UNIT); // half of the 3,000 still locked
    assert!(c.market.get_solvency_audit(&id).is_solvent);
}

// --- Fees --------------------------------------------------------------------

#[test]
fn exercise_fee_accrues_to_the_protocol() {
    let c = setup(5);
    let id = c.series(true, WEEK);
    let (writer, buyer) = (c.user(), c.user());
    c.market.mint_option(&writer, &id, &(10 * UNIT));
    c.market.transfer_long(&writer, &buyer, &id, &(2 * UNIT));
    c.market.exercise(&buyer, &id, &(2 * UNIT));

    let fee = 1_000 * UNIT * 5 / 10_000;
    assert_eq!(c.market.get_fees(&c.quote.address), fee);
    assert_eq!(
        c.market.reclaim_decayed(&writer, &id).proceeds,
        1_000 * UNIT - fee
    );
    assert_eq!(c.market.collect_fees(&c.quote.address), fee);
    assert_eq!(c.quote.balance(&c.admin), fee);
    assert_eq!(c.vault(&c.quote), 0);
}

// --- FR-08 / SEC-06 ----------------------------------------------------------

#[test]
fn collateral_earns_base_yield_through_the_adapter() {
    let c = setup(0);
    let adapter_id = c.env.register(
        FlintYieldAdapter,
        (c.admin.clone(), c.base.address.clone(), 500u32),
    );
    let adapter = FlintYieldAdapterClient::new(&c.env, &adapter_id);
    c.base.mint(&adapter_id, &(1_000 * UNIT)); // the mock venue's yield reserve
    let id = c.market.create_series(
        &c.admin,
        &c.base.address,
        &c.quote.address,
        &STRIKE,
        &true,
        &WEEK,
        &Some(adapter_id.clone()),
    );
    let (writer, buyer) = (c.user(), c.user());

    c.market.mint_option(&writer, &id, &(100 * UNIT));
    // 20% stays liquid for instant exercise, 80% earns yield.
    assert_eq!(c.market.get_series(&id).liquid_collateral, 20 * UNIT);
    assert_eq!(adapter.shares(&c.market.address), 80 * UNIT);
    assert_eq!(c.vault(&c.base), 20 * UNIT);

    c.market.transfer_long(&writer, &buyer, &id, &(100 * UNIT));
    c.advance(WEEK);
    let expected_yield = 80 * UNIT * 500 * WEEK as i128 / (10_000 * 31_536_000);
    let r = c.market.reclaim_decayed(&writer, &id);
    assert_eq!(r.collateral, 50 * UNIT);
    assert!(expected_yield > 700_000 && near(r.yield_amount, expected_yield));

    // An exercise larger than the liquid buffer pulls from the venue atomically.
    let paid = c.market.exercise(&buyer, &id, &(50 * UNIT));
    assert!((0..=DUST_TOLERANCE).contains(&(50 * UNIT - paid)));
    assert!(c.market.get_solvency_audit(&id).is_solvent);

    // A paused venue never blocks minting: collateral simply stays liquid.
    adapter.set_paused(&true);
    c.market.mint_option(&writer, &id, &(10 * UNIT));
    assert_eq!(adapter.shares(&c.market.address), 0);
    assert!(c.market.get_series(&id).liquid_collateral >= 10 * UNIT);
}

// --- FR-07 / SEC-03 ----------------------------------------------------------

#[test]
fn issuer_clawback_is_contained_in_the_series_holding_the_asset() {
    let c = setup(0);
    let other = token(&c.env, &c.admin, "tSAFO");
    let a = c.series(true, WEEK); // tJQQQ
    let a2 = c.series(true, DAY); // tJQQQ as well
    let b = c.market.create_series(
        &c.admin,
        &other.address,
        &c.quote.address,
        &STRIKE,
        &true,
        &WEEK,
        &None,
    );
    let (writer, buyer) = (c.user(), c.user());
    other.mint(&writer, &RICH);
    for id in [a, a2, b] {
        c.market.mint_option(&writer, &id, &(10 * UNIT));
    }
    c.market.transfer_long(&writer, &buyer, &a, &(5 * UNIT));

    // The issuer claws back 4 of the vault's 20 tJQQQ.
    c.base.clawback(&c.market.address, &(4 * UNIT));

    // Until the loss is absorbed, tJQQQ series refuse to move funds...
    assert_eq!(
        c.market.try_mint_option(&writer, &a, &UNIT),
        Err(Ok(FlintError::ClawbackDetected))
    );
    // ...while the series on another asset never notices.
    c.market.mint_option(&writer, &b, &UNIT);

    assert_eq!(c.market.sync_clawback_haircut(&a), 2 * UNIT);
    let sa = c.market.get_series(&a);
    assert_eq!(
        (sa.status, sa.collateral_factor),
        (SeriesStatus::ClawbackPaused, SCALE * 8 / 10)
    );
    // The sibling takes exactly its own share whenever it is next touched:
    // the outcome does not depend on who syncs first.
    let sa2 = c.market.get_series(&a2);
    assert_eq!(
        (sa2.status, sa2.liquid_collateral),
        (SeriesStatus::ClawbackPaused, 8 * UNIT)
    );
    assert_eq!(c.market.sync_clawback_haircut(&a2), 2 * UNIT);

    let sb = c.market.get_series(&b);
    assert_eq!(
        (sb.status, sb.collateral_factor),
        (SeriesStatus::Active, SCALE)
    );
    assert!(c.market.get_solvency_audit(&b).is_solvent);

    // Wind-down at the haircut: 5 options deliver 4 tJQQQ for 4 x strike.
    assert_eq!(
        c.market.try_mint_option(&writer, &a, &UNIT),
        Err(Ok(FlintError::SeriesNotActive))
    );
    let q0 = c.quote.balance(&buyer);
    assert_eq!(c.market.exercise(&buyer, &a, &(5 * UNIT)), 4 * UNIT);
    assert_eq!(q0 - c.quote.balance(&buyer), 2_000 * UNIT);
    c.advance(70 * WEEK);
    let r = c.market.reclaim_decayed(&writer, &a);
    assert_eq!((r.collateral, r.proceeds), (4 * UNIT, 2_000 * UNIT));
    assert_eq!(c.market.get_reserve(&c.base.address), c.vault(&c.base));
}

// --- Long allowances (used by flint_book) ------------------------------------

#[test]
fn long_allowances_are_bounded_and_expire() {
    let c = setup(0);
    let id = c.series(true, WEEK);
    let (owner, spender, to) = (c.user(), c.user(), c.user());
    c.market.mint_option(&owner, &id, &(10 * UNIT));
    c.env.ledger().set_sequence_number(100);

    assert_eq!(
        c.market.try_approve_long(&owner, &spender, &id, &UNIT, &99),
        Err(Ok(FlintError::InvalidExpiration))
    );
    c.market
        .approve_long(&owner, &spender, &id, &(3 * UNIT), &110);
    c.market
        .transfer_long_from(&spender, &owner, &to, &id, &(2 * UNIT));
    assert_eq!(
        c.market.get_long_allowance(&owner, &spender, &id).amount,
        UNIT
    );
    assert_eq!(
        c.market
            .try_transfer_long_from(&spender, &owner, &to, &id, &(2 * UNIT)),
        Err(Ok(FlintError::InsufficientAllowance))
    );

    c.env.ledger().set_sequence_number(111);
    assert_eq!(c.market.get_long_allowance(&owner, &spender, &id).amount, 0);
    assert_eq!(
        c.market
            .try_transfer_long_from(&spender, &owner, &to, &id, &UNIT),
        Err(Ok(FlintError::InsufficientAllowance))
    );
    assert_eq!(c.market.get_active_long_balance(&to, &id), 2 * UNIT);
}

// --- Invariants under random flows -------------------------------------------

/// Checks the protocol invariants from the outside, using only public views
/// and real token balances. Returns the current decay factor.
fn check_invariants(c: &Ctx, id: u64, actors: &[Address], last_decay: i128) -> i128 {
    let s = c.market.get_series(&id);
    // Invariant 3: monotonic decay.
    assert!(s.decay_factor <= last_decay);

    let (collateral, proceeds) = if s.config.is_call {
        (&c.base, &c.quote)
    } else {
        (&c.quote, &c.base)
    };
    let mut live_claims = 0;
    let mut writer_collateral = 0;
    let mut writer_proceeds = 0;
    for a in actors {
        let units = c.market.get_active_long_balance(a, &id);
        live_claims += if s.config.is_call {
            units
        } else {
            units * STRIKE / UNIT
        };
        let claim = c.market.preview_reclaim(a, &id);
        writer_collateral += claim.collateral + claim.yield_amount;
        writer_proceeds += claim.proceeds;
    }
    // Invariant 1: strict physical solvency. The vault really holds every
    // exercisable long claim plus everything writers can withdraw right now.
    assert!(
        c.vault(collateral) >= live_claims + writer_collateral,
        "vault {} < long {live_claims} + writers {writer_collateral}",
        c.vault(collateral)
    );
    // Invariant 2: proceeds conservation.
    assert!(c.vault(proceeds) - c.market.get_fees(&proceeds.address) >= writer_proceeds);

    let audit = c.market.get_solvency_audit(&id);
    assert!(audit.is_solvent);
    assert_eq!(audit.reserve_tracked, audit.reserve_actual);
    s.decay_factor
}

fn solvency_fuzz(is_call: bool, seed: u64) {
    const STEPS: u64 = 400;
    let c = setup(5);
    let id = c.series(is_call, DAY);
    let actors: Vec<Address> = (0..4).map(|_| c.user()).collect();
    let mut rng = seed;
    let mut last_decay = SCALE;

    for step in 0..STEPS {
        let who = &actors[(xorshift(&mut rng) % 4) as usize];
        let other = &actors[(xorshift(&mut rng) % 4) as usize];
        let percent = (xorshift(&mut rng) % 101) as i128;
        let outcome = match xorshift(&mut rng) % 100 {
            0..=29 => {
                // Mostly whole sizes, sometimes a few raw units to stress rounding.
                let amount = if xorshift(&mut rng).is_multiple_of(5) {
                    1 + (xorshift(&mut rng) % 5_000) as i128
                } else {
                    (1 + xorshift(&mut rng) % 50) as i128 * UNIT * if is_call { 1 } else { 500 }
                };
                c.market.try_mint_option(who, &id, &amount).err()
            }
            30..=49 => {
                let amount = c.market.get_active_long_balance(who, &id) * percent / 100;
                c.market.try_transfer_long(who, other, &id, &amount).err()
            }
            50..=69 => {
                let amount = c.market.get_active_long_balance(who, &id) * percent / 100;
                c.market.try_exercise(who, &id, &amount).err()
            }
            70..=84 => c.market.try_reclaim_decayed(who, &id).err(),
            _ => {
                // Includes zero: several operations inside one second.
                c.advance(xorshift(&mut rng) % (6 * 3_600));
                None
            }
        };
        if let Some(e) = outcome {
            let e = e.expect("host-level failure");
            assert!(
                matches!(
                    e,
                    FlintError::AmountTooSmall
                        | FlintError::InsufficientBalance
                        | FlintError::SeriesNotActive
                        | FlintError::FullyDecayed
                ),
                "step {step}: unexpected {e:?}"
            );
        }
        last_decay = check_invariants(&c, id, &actors, last_decay);
    }

    let s = c.market.get_series(&id);
    std::println!(
        "fuzz is_call={is_call} seed={seed}: minted {} exercised {} epoch {} scale {} decay {}",
        s.total_minted,
        s.total_exercised,
        s.epoch,
        s.scale,
        s.decay_factor
    );
    assert!(s.total_minted > 0 && s.total_exercised > 0);

    // Wind down: every option decays to zero and every writer withdraws.
    c.advance(70 * DAY);
    for a in &actors {
        c.market.reclaim_decayed(a, &id);
    }
    let (collateral, proceeds) = if is_call {
        (&c.base, &c.quote)
    } else {
        (&c.quote, &c.base)
    };
    c.market.collect_fees(&proceeds.address);
    // Only rounding dust is left behind, always in the vault's favour.
    let dust = 1_000_000;
    assert!(c.vault(collateral) <= dust, "{}", c.vault(collateral));
    assert!(c.vault(proceeds) <= dust, "{}", c.vault(proceeds));
}

/// Thirteen seeds of 400 steps for each side: 10,400 random operations in all,
/// each one followed by every invariant. More seeds rather than longer runs,
/// because a series is fully decayed after a few hundred steps.
fn fuzz_seeds(named: [u64; 2]) -> impl Iterator<Item = u64> {
    named
        .into_iter()
        .chain((1..=11u64).map(|i| i.wrapping_mul(0x9E37_79B9_7F4A_7C15)))
}

#[test]
fn solvency_holds_under_random_call_flows() {
    fuzz_seeds([0xF11E7, 42]).for_each(|seed| solvency_fuzz(true, seed));
}

#[test]
fn solvency_holds_under_random_put_flows() {
    fuzz_seeds([0xC0FFEE, 7]).for_each(|seed| solvency_fuzz(false, seed));
}
