#![no_std]
//! Testnet-only SEP-41 token that simulates a regulated Stellar RWA (`tJQQQ`) or
//! stablecoin (`tUSDC`).
//!
//! Real Mainnet RWAs such as JQQQ are allowlisted and carry
//! `AUTH_CLAWBACK_ENABLED`. This mock reproduces the two behaviours Flint has to
//! survive: an issuer `clawback` that removes balance from any holder (including
//! the Flint vault), and a public `faucet` so judges can fund themselves.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::TokenInterface, Address, Env, MuxedAddress, String,
};

const DAY_IN_LEDGERS: u32 = 17_280;
const BUMP: u32 = 30 * DAY_IN_LEDGERS;
const BUMP_THRESHOLD: u32 = BUMP - DAY_IN_LEDGERS;

/// Seconds an address must wait between faucet claims.
pub const FAUCET_COOLDOWN_SEC: u64 = 300;
/// Stellar issuer flag bits, mirrored so the audit screen can show them.
pub const FLAG_AUTH_REVOCABLE: u32 = 2;
pub const FLAG_AUTH_CLAWBACK_ENABLED: u32 = 8;

#[contracttype]
enum Key {
    Meta,
    Balance(Address),
    Allowance(Address, Address),
    FaucetAt(Address),
}

#[contracttype]
#[derive(Clone)]
pub struct Meta {
    pub admin: Address,
    pub decimals: u32,
    pub name: String,
    pub symbol: String,
    pub faucet_amount: i128,
}

#[contracttype]
struct AllowanceValue {
    amount: i128,
    live_until: u32,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum TokenError {
    NegativeAmount = 1,
    InsufficientBalance = 2,
    InsufficientAllowance = 3,
    FaucetCooldown = 4,
    InvalidExpiration = 5,
}

#[contractevent(data_format = "single-value")]
pub struct Transfer {
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub amount: i128,
}

#[contractevent(data_format = "single-value")]
pub struct Mint {
    #[topic]
    pub to: Address,
    pub amount: i128,
}

#[contractevent(data_format = "single-value")]
pub struct Burn {
    #[topic]
    pub from: Address,
    pub amount: i128,
}

#[contractevent(data_format = "single-value")]
pub struct Clawback {
    #[topic]
    pub from: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Approve {
    #[topic]
    pub from: Address,
    #[topic]
    pub spender: Address,
    pub amount: i128,
    pub live_until_ledger: u32,
}

fn meta(env: &Env) -> Meta {
    env.storage().instance().extend_ttl(BUMP_THRESHOLD, BUMP);
    env.storage().instance().get(&Key::Meta).unwrap()
}

fn balance_of(env: &Env, id: &Address) -> i128 {
    let key = Key::Balance(id.clone());
    match env.storage().persistent().get::<_, i128>(&key) {
        Some(b) => {
            env.storage()
                .persistent()
                .extend_ttl(&key, BUMP_THRESHOLD, BUMP);
            b
        }
        None => 0,
    }
}

fn set_balance(env: &Env, id: &Address, amount: i128) {
    let key = Key::Balance(id.clone());
    env.storage().persistent().set(&key, &amount);
    env.storage()
        .persistent()
        .extend_ttl(&key, BUMP_THRESHOLD, BUMP);
}

fn check_amount(env: &Env, amount: i128) {
    if amount < 0 {
        panic_with_error!(env, TokenError::NegativeAmount);
    }
}

fn debit(env: &Env, id: &Address, amount: i128) {
    let bal = balance_of(env, id);
    if bal < amount {
        panic_with_error!(env, TokenError::InsufficientBalance);
    }
    set_balance(env, id, bal - amount);
}

fn credit(env: &Env, id: &Address, amount: i128) {
    set_balance(env, id, balance_of(env, id) + amount);
}

fn allowance_of(env: &Env, from: &Address, spender: &Address) -> i128 {
    let key = Key::Allowance(from.clone(), spender.clone());
    match env.storage().temporary().get::<_, AllowanceValue>(&key) {
        Some(a) if a.live_until >= env.ledger().sequence() => a.amount,
        _ => 0,
    }
}

fn set_allowance(env: &Env, from: &Address, spender: &Address, amount: i128, live_until: u32) {
    let now = env.ledger().sequence();
    if amount > 0 && live_until < now {
        panic_with_error!(env, TokenError::InvalidExpiration);
    }
    let key = Key::Allowance(from.clone(), spender.clone());
    env.storage()
        .temporary()
        .set(&key, &AllowanceValue { amount, live_until });
    if amount > 0 {
        let live_for = live_until - now;
        env.storage()
            .temporary()
            .extend_ttl(&key, live_for, live_for);
    }
}

fn spend_allowance(env: &Env, from: &Address, spender: &Address, amount: i128) {
    let key = Key::Allowance(from.clone(), spender.clone());
    let current = allowance_of(env, from, spender);
    if current < amount {
        panic_with_error!(env, TokenError::InsufficientAllowance);
    }
    let live_until = env
        .storage()
        .temporary()
        .get::<_, AllowanceValue>(&key)
        .map(|a| a.live_until)
        .unwrap_or(0);
    set_allowance(env, from, spender, current - amount, live_until);
}

#[contract]
pub struct MockRwaToken;

#[contractimpl]
impl MockRwaToken {
    pub fn __constructor(
        env: Env,
        admin: Address,
        decimals: u32,
        name: String,
        symbol: String,
        faucet_amount: i128,
    ) {
        env.storage().instance().set(
            &Key::Meta,
            &Meta {
                admin,
                decimals,
                name,
                symbol,
                faucet_amount,
            },
        );
    }

    /// Issuer mint.
    pub fn mint(env: Env, to: Address, amount: i128) {
        check_amount(&env, amount);
        meta(&env).admin.require_auth();
        credit(&env, &to, amount);
        Mint { to, amount }.publish(&env);
    }

    /// Issuer clawback: removes `amount` from any holder, exactly like a
    /// Stellar `AUTH_CLAWBACK_ENABLED` asset. This is the hook the Flint
    /// isolation tests drive against the vault.
    pub fn clawback(env: Env, from: Address, amount: i128) {
        check_amount(&env, amount);
        meta(&env).admin.require_auth();
        debit(&env, &from, amount);
        Clawback { from, amount }.publish(&env);
    }

    /// Open Testnet faucet. Anyone may mint `faucet_amount` to `to`, at most
    /// once every `FAUCET_COOLDOWN_SEC` per recipient.
    pub fn faucet(env: Env, to: Address) -> i128 {
        let m = meta(&env);
        let key = Key::FaucetAt(to.clone());
        let now = env.ledger().timestamp();
        if let Some(last) = env.storage().temporary().get::<_, u64>(&key) {
            if now < last + FAUCET_COOLDOWN_SEC {
                panic_with_error!(&env, TokenError::FaucetCooldown);
            }
        }
        env.storage().temporary().set(&key, &now);
        env.storage().temporary().extend_ttl(&key, 600, 600);
        credit(&env, &to, m.faucet_amount);
        Mint {
            to,
            amount: m.faucet_amount,
        }
        .publish(&env);
        m.faucet_amount
    }

    pub fn admin(env: Env) -> Address {
        meta(&env).admin
    }

    pub fn faucet_amount(env: Env) -> i128 {
        meta(&env).faucet_amount
    }

    /// Issuer account flags this token simulates.
    pub fn asset_flags(_env: Env) -> u32 {
        FLAG_AUTH_REVOCABLE | FLAG_AUTH_CLAWBACK_ENABLED
    }
}

#[contractimpl]
impl TokenInterface for MockRwaToken {
    fn allowance(env: Env, from: Address, spender: Address) -> i128 {
        allowance_of(&env, &from, &spender)
    }

    fn approve(env: Env, from: Address, spender: Address, amount: i128, live_until_ledger: u32) {
        from.require_auth();
        check_amount(&env, amount);
        set_allowance(&env, &from, &spender, amount, live_until_ledger);
        Approve {
            from,
            spender,
            amount,
            live_until_ledger,
        }
        .publish(&env);
    }

    fn balance(env: Env, id: Address) -> i128 {
        balance_of(&env, &id)
    }

    fn transfer(env: Env, from: Address, to: MuxedAddress, amount: i128) {
        from.require_auth();
        check_amount(&env, amount);
        let to = to.address();
        debit(&env, &from, amount);
        credit(&env, &to, amount);
        Transfer { from, to, amount }.publish(&env);
    }

    fn transfer_from(env: Env, spender: Address, from: Address, to: Address, amount: i128) {
        spender.require_auth();
        check_amount(&env, amount);
        spend_allowance(&env, &from, &spender, amount);
        debit(&env, &from, amount);
        credit(&env, &to, amount);
        Transfer { from, to, amount }.publish(&env);
    }

    fn burn(env: Env, from: Address, amount: i128) {
        from.require_auth();
        check_amount(&env, amount);
        debit(&env, &from, amount);
        Burn { from, amount }.publish(&env);
    }

    fn burn_from(env: Env, spender: Address, from: Address, amount: i128) {
        spender.require_auth();
        check_amount(&env, amount);
        spend_allowance(&env, &from, &spender, amount);
        debit(&env, &from, amount);
        Burn { from, amount }.publish(&env);
    }

    fn decimals(env: Env) -> u32 {
        meta(&env).decimals
    }

    fn name(env: Env) -> String {
        meta(&env).name
    }

    fn symbol(env: Env) -> String {
        meta(&env).symbol
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger as _};

    #[test]
    fn faucet_transfer_and_clawback() {
        let env = Env::default();
        env.mock_all_auths();
        let admin = Address::generate(&env);
        let alice = Address::generate(&env);
        let bob = Address::generate(&env);
        let id = env.register(
            MockRwaToken,
            (
                admin.clone(),
                7u32,
                String::from_str(&env, "Test JQQQ"),
                String::from_str(&env, "tJQQQ"),
                100_000_000i128,
            ),
        );
        let token = MockRwaTokenClient::new(&env, &id);

        assert_eq!(token.faucet(&alice), 100_000_000);
        // Cooldown: a second claim inside 5 minutes is rejected.
        assert!(token.try_faucet(&alice).is_err());
        env.ledger()
            .with_mut(|l| l.timestamp += FAUCET_COOLDOWN_SEC);
        token.faucet(&alice);
        assert_eq!(token.balance(&alice), 200_000_000);

        token.transfer(&alice, &bob, &50_000_000);
        token.approve(&bob, &alice, &10_000_000, &(env.ledger().sequence() + 10));
        token.transfer_from(&alice, &bob, &alice, &10_000_000);
        assert_eq!(token.balance(&bob), 40_000_000);
        assert!(token.try_transfer_from(&alice, &bob, &alice, &1).is_err());

        // Issuer clawback removes balance from any holder.
        token.clawback(&bob, &40_000_000);
        assert_eq!(token.balance(&bob), 0);
        assert!(token.try_transfer(&bob, &alice, &1).is_err());
        assert_eq!(
            token.asset_flags() & FLAG_AUTH_CLAWBACK_ENABLED,
            FLAG_AUTH_CLAWBACK_ENABLED
        );
    }
}
