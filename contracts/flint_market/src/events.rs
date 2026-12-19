//! Contract events. The off-chain indexer rebuilds history from these.

use soroban_sdk::{contractevent, Address};

#[contractevent]
pub struct SeriesCreated {
    #[topic]
    pub series_id: u64,
    pub creator: Address,
    pub base_asset: Address,
    pub quote_asset: Address,
    pub strike_price: i128,
    pub is_call: bool,
    pub half_life_sec: u64,
}

#[contractevent]
pub struct OptionMinted {
    #[topic]
    pub series_id: u64,
    #[topic]
    pub writer: Address,
    pub collateral: i128,
    pub active_minted: i128,
    pub scaled_minted: i128,
    pub decay_factor: i128,
}

#[contractevent]
pub struct LongTransferred {
    #[topic]
    pub series_id: u64,
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub active_amount: i128,
    pub scaled_amount: i128,
}

#[contractevent]
pub struct OptionExercised {
    #[topic]
    pub series_id: u64,
    #[topic]
    pub holder: Address,
    pub active_amount: i128,
    pub collateral_out: i128,
    pub payment_in: i128,
    pub fee: i128,
    pub decay_factor: i128,
}

#[contractevent]
pub struct CollateralReclaimed {
    #[topic]
    pub series_id: u64,
    #[topic]
    pub writer: Address,
    pub collateral: i128,
    pub yield_amount: i128,
    pub proceeds: i128,
}

#[contractevent]
pub struct StatusChanged {
    #[topic]
    pub series_id: u64,
    pub status: u32,
}

#[contractevent]
pub struct ClawbackHaircut {
    #[topic]
    pub series_id: u64,
    pub collateral_haircut: i128,
    pub proceeds_haircut: i128,
    pub collateral_factor: i128,
    pub proceeds_factor: i128,
}
