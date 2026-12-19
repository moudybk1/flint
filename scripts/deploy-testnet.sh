#!/usr/bin/env bash
# Deploys the full Flint stack to Stellar Testnet, wires the oracle guard to
# the three live oracle networks, creates the demo series and seeds asks.
#
#   ./scripts/deploy-testnet.sh            resume / finish a deployment
#   ./scripts/deploy-testnet.sh --fresh    throw the old deployment away first
#
# Needs the Stellar CLI (>= 30). The signing key is a CLI identity
# (default `flint-deployer`), created and Friendbot-funded if it is missing.
# No secret is ever written to this repository.
set -euo pipefail
cd "$(dirname "$0")/.."

SOURCE="${FLINT_DEPLOYER:-flint-deployer}"
NETWORK=testnet
RPC_URL="https://soroban-testnet.stellar.org"
PASSPHRASE="Test SDF Network ; September 2015"
WASM=target/wasm32v1-none/release
STATE=deployments/.testnet.state
OUT=deployments/testnet.json
LOG=deployments/testnet-deploy.log

# Live Testnet oracle contracts (verified with `stellar contract info interface`).
REFLECTOR=CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63
REDSTONE=CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3
CHAINLINK=CBUF6IADAWPWIDWRTHJNINKXHG2UTIQ6TU2F2HRAXWAI7OT3KJPKK6O4
CHAINLINK_XLM_USD=017be2f55a000332000000000000000000000000000000000000000000000000
ZERO32=0000000000000000000000000000000000000000000000000000000000000000

U=10000000 # 1.0 of a 7-decimal token

command -v stellar >/dev/null || { echo "Stellar CLI not found: https://developers.stellar.org/docs/tools/cli" >&2; exit 1; }
mkdir -p deployments
if [[ "${1:-}" == "--fresh" ]]; then rm -f "$STATE" "$LOG"; fi
touch "$STATE"

stellar keys address "$SOURCE" >/dev/null 2>&1 || stellar keys generate "$SOURCE" --network "$NETWORK" --fund
ADMIN=$(stellar keys address "$SOURCE")
echo "deployer: $ADMIN"

get() { grep "^$1=" "$STATE" | tail -1 | cut -d= -f2- || true; }
put() { echo "$1=$2" >>"$STATE"; }

# deploy KEY WASM_NAME [constructor args...]: deploys once, remembers the id.
deploy() {
  local key=$1 wasm=$2; shift 2
  local id; id=$(get "$key")
  if [[ -z "$id" ]]; then
    echo "-> deploying $key"
    id=$(stellar contract deploy --wasm "$WASM/$wasm.wasm" --source-account "$SOURCE" \
      --network "$NETWORK" -- "$@" 2>>"$LOG")
    put "$key" "$id"
  fi
  printf -v "$key" '%s' "$id"
  echo "   $key = $id"
}

# call CONTRACT_ID fn [args...]: a signed, submitted invocation. Prints the result.
call() {
  local id=$1; shift
  # Execution lands a ledger or more after simulation, when extra decay and
  # yield have to be accrued, so budget more instructions than were simulated.
  stellar contract invoke --id "$id" --source-account "$SOURCE" --network "$NETWORK" \
    --send=yes --instruction-leeway 3000000 -- "$@" 2>>"$LOG"
}

# once KEY cmd...: runs a state-changing step exactly once per deployment.
once() {
  local key=$1; shift
  if [[ -z "$(get "$key")" ]]; then
    echo "-> $key"
    local result; result=$("$@")
    put "$key" "${result:-done}"
  fi
}

stellar contract build >>"$LOG" 2>&1

if [[ -z "$(get START_LEDGER)" ]]; then
  put START_LEDGER "$(curl -s -X POST -H 'Content-Type: application/json' \
    -d '{"jsonrpc":"2.0","id":1,"method":"getLatestLedger"}' "$RPC_URL" |
    sed -E 's/.*"sequence":([0-9]+).*/\1/')"
fi

# --- Tokens ------------------------------------------------------------------
deploy TJQQQ mock_rwa_token --admin "$ADMIN" --decimals 7 --name "Test JQQQ (mock RWA)" --symbol tJQQQ --faucet_amount $((10 * U))
deploy TUSDC mock_rwa_token --admin "$ADMIN" --decimals 7 --name "Test USDC" --symbol tUSDC --faucet_amount $((10000 * U))
deploy TSAFO mock_rwa_token --admin "$ADMIN" --decimals 7 --name "Test SAFO (clawback drill)" --symbol tSAFO --faucet_amount $((10 * U))
XLM=$(stellar contract id asset --asset native --network "$NETWORK")
echo "   XLM   = $XLM"

# --- Yield venue, price feed, oracle guard -------------------------------------
deploy ADAPTER flint_yield_adapter --admin "$ADMIN" --asset "$TJQQQ" --apy_bps 500
deploy FEED mock_price_feed --admin "$ADMIN" --base_price 518000000000000000000 --amplitude_bps 150 --period_sec 3600 --market_hours
deploy GUARD flint_oracle_guard --admin "$ADMIN"

# XLM reads the three real oracle networks. Their Testnet deployments update
# far less often than Mainnet (minutes to hours), so the staleness window is
# one hour here instead of the 300 s used for Mainnet-grade feeds.
once CFG_XLM call "$GUARD" configure_asset --admin "$ADMIN" --asset_symbol XLM \
  --reflector_contract "$REFLECTOR" --redstone_contract "$REDSTONE" --redstone_feed_id XLM \
  --chainlink_proxy "$CHAINLINK" --chainlink_data_id "$CHAINLINK_XLM_USD" \
  --max_staleness_sec 3600 --max_deviation_bps 150
# tJQQQ has no real feed: the guard reads the mock in all three formats, with
# the production parameters (300 s, 150 bps).
once CFG_TJQQQ call "$GUARD" configure_asset --admin "$ADMIN" --asset_symbol tJQQQ \
  --reflector_contract "$FEED" --redstone_contract "$FEED" --redstone_feed_id tJQQQ \
  --chainlink_proxy "$FEED" --chainlink_data_id "$ZERO32" \
  --max_staleness_sec 300 --max_deviation_bps 150

# --- Options engine and orderbook ----------------------------------------------
deploy MARKET flint_market --admin "$ADMIN" --oracle_guard "$GUARD" --protocol_fee_bps 5
deploy BOOK flint_book --market_contract "$MARKET" --min_notional_quote "$U"

# --- Demo inventory for the deployer (also the seed market maker) --------------
once MINT_TJQQQ call "$TJQQQ" mint --to "$ADMIN" --amount $((100000 * U))
once MINT_TUSDC call "$TUSDC" mint --to "$ADMIN" --amount $((10000000 * U))
once MINT_TSAFO call "$TSAFO" mint --to "$ADMIN" --amount $((100000 * U))
once FUND_ADAPTER call "$TJQQQ" mint --to "$ADAPTER" --amount $((5000 * U))

# --- Series ---------------------------------------------------------------------
series() { # KEY base strike half_life [adapter]
  local key=$1 base=$2 strike=$3 half_life=$4 adapter=${5:-}
  local args=(create_series --creator "$ADMIN" --base_asset "$base" --quote_asset "$TUSDC"
    --strike_price "$strike" --is_call --half_life_sec "$half_life")
  # Option<Address> arguments are passed to the CLI as a JSON string.
  [[ -n "$adapter" ]] && args+=(--yield_adapter "\"$adapter\"")
  once "$key" call "$MARKET" "${args[@]}"
  printf -v "$key" '%s' "$(get "$key")"
  echo "   $key = ${!key}"
}
series SERIES_WEEKLY "$TJQQQ" $((500 * U)) 604800 "$ADAPTER" # tJQQQ-C-500-7D
series SERIES_FAST "$TJQQQ" $((500 * U)) 300                 # tJQQQ-C-500-5M
series SERIES_XLM "$XLM" $((U / 2)) 604800                   # XLM-C-0.50-7D
series SERIES_DRILL "$TSAFO" $((100 * U)) 604800             # tSAFO-C-100-7D

# --- Seed asks (Write & Earn through the book) ----------------------------------
ask() { # KEY series collateral price_per_option ttl
  once "$1" call "$BOOK" mint_and_ask --seller "$ADMIN" --series_id "$2" \
    --collateral_amount "$3" --price_per_active_unit "$4" --ttl_sec "$5"
}
MONTH=2592000
ask ASK_W1 "$SERIES_WEEKLY" $((25 * U)) 245000000 $MONTH
ask ASK_W2 "$SERIES_WEEKLY" $((40 * U)) 258000000 $MONTH
ask ASK_W3 "$SERIES_WEEKLY" $((60 * U)) 274000000 $MONTH
ask ASK_W4 "$SERIES_WEEKLY" $((100 * U)) 295000000 $MONTH
ask ASK_F1 "$SERIES_FAST" $((20 * U)) 190000000 3600
ask ASK_F2 "$SERIES_FAST" $((30 * U)) 205000000 3600
ask ASK_X1 "$SERIES_XLM" $((1500 * U)) 9000 $MONTH
ask ASK_X2 "$SERIES_XLM" $((2000 * U)) 12000 $MONTH
ask ASK_D1 "$SERIES_DRILL" $((100 * U)) 60000000 $MONTH

# --- Clawback drill (FR-07) -------------------------------------------------------
# The tSAFO issuer claws 30% of the vault's tSAFO back. Only the tSAFO series is
# haircut and paused; every other series stays untouched and fully solvent.
# drill KEY cmd...: like `once`, and keeps the transaction hash as audit evidence.
drill() {
  local key=$1
  if [[ -z "$(get "$key")" ]]; then
    once "$@"
    put "${key}_TX" "$(grep -o 'tx/[0-9a-f]\{64\}' "$LOG" | tail -1 | cut -d/ -f2)"
  fi
}
drill DRILL_CLAWBACK call "$TSAFO" clawback --from "$MARKET" --amount $((30 * U))
drill DRILL_SYNC call "$MARKET" sync_clawback_haircut --series_id "$SERIES_DRILL"

cat >"$OUT" <<JSON
{
  "network": "$NETWORK",
  "networkPassphrase": "$PASSPHRASE",
  "rpcUrl": "$RPC_URL",
  "explorer": "https://stellar.expert/explorer/testnet",
  "deployer": "$ADMIN",
  "startLedger": $(get START_LEDGER),
  "contracts": {
    "market": "$MARKET",
    "book": "$BOOK",
    "oracleGuard": "$GUARD",
    "yieldAdapter": "$ADAPTER",
    "priceFeed": "$FEED",
    "tJQQQ": "$TJQQQ",
    "tUSDC": "$TUSDC",
    "tSAFO": "$TSAFO",
    "XLM": "$XLM"
  },
  "oracles": {
    "reflector": "$REFLECTOR",
    "redstone": "$REDSTONE",
    "chainlink": "$CHAINLINK"
  },
  "series": {
    "weekly": $SERIES_WEEKLY,
    "fast": $SERIES_FAST,
    "xlm": $SERIES_XLM,
    "drill": $SERIES_DRILL
  },
  "evidence": {
    "clawbackTx": "$(get DRILL_CLAWBACK_TX)",
    "haircutSyncTx": "$(get DRILL_SYNC_TX)"
  }
}
JSON
echo "wrote $OUT"
