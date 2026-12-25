// Chain reads shaped for the API, with a short cache so a page load costs a
// handful of RPC simulations rather than one per component.
import { StrKey } from "@stellar/stellar-sdk";

import { halfLifeLabel, SCALE } from "../decay-math.ts";
import { CONTRACTS, token } from "../deployment.ts";
import { toNumber } from "../format.ts";
import { flint, server, type AskView, type AssetHaircut, type GuardReport, type SeriesState, type SolvencyReport } from "../stellar.ts";
import type {
  AskRow, GuardAsset, GuardView, OracleStatus, OrderbookView, PortfolioView, Position, SeriesStatus, SeriesView, SolvencyView,
} from "../types.ts";
import { recordAsks, recordOracleTick, recordSeries, recordSnapshot, relayerAddress, seriesHistory } from "./store.ts";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Wraps a route handler: JSON out, errors as `{ error }` with a real status code. */
export async function respond(work: () => Promise<unknown> | unknown): Promise<Response> {
  try {
    return Response.json(await work(), { headers: { "cache-control": "no-store" } });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 502;
    const message = err instanceof Error ? err.message : "the RPC node did not answer";
    if (status >= 500) console.error("[api]", err);
    return Response.json({ error: status >= 500 ? `Could not reach Stellar Testnet: ${message}` : message }, { status });
  }
}

// --- Cache ------------------------------------------------------------------

/**
 * A read past its ttl is still served for this long while a fresh one loads behind it, so a page
 * never waits on the chain for data it already has. Views carry their chain timestamp, so decay
 * stays exact; anything else is at most one poll behind. `invalidate()` after a transaction drops
 * everything that can still change, so your own actions are never served stale.
 *
 * A serverless host freezes that reload once the response is out, and each instance has its own
 * cache, so there a read past its ttl waits for the chain instead.
 */
const STALE_MS = process.env.VERCEL ? 0 : 30_000;
const cache = new Map<string, { at: number; value: Promise<unknown>; next?: Promise<unknown> }>();
function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  const age = hit ? Date.now() - hit.at : Infinity;
  if (hit && age >= ttlMs && age < ttlMs + STALE_MS && !hit.next) {
    const next = (hit.next = load());
    next.then(
      () => cache.get(key) === hit && cache.set(key, { at: Date.now(), value: next }),
      () => (hit.next = undefined),
    );
  }
  if (hit && age < ttlMs + STALE_MS) return hit.value as Promise<T>;
  const value = load();
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.get(key)?.value === value && cache.delete(key));
  return value;
}

const LIVE_TTL = 4_000;
/** Demo series past the precision floor change only when someone reclaims from them. */
const RETIRED_TTL = 10 * 60_000;
/** Simulations sent to the RPC at once. The public one turns away a larger burst ("preflight queue full"). */
const RPC_BURST = 48;

/** `load` over `items`, `size` at a time, in order. */
async function inBatches<T, R>(items: T[], size: number, load: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(load))));
  return out;
}
const FLOOR = 1e-6; // MIN_DECAY_FACTOR / SCALE in the contract
const STATUS: SeriesStatus[] = ["active", "settlement_only", "clawback_paused"];
const ORACLE_STATUS: OracleStatus[] = ["healthy", "stale", "deviation"];
const SOURCES = ["Reflector", "RedStone", "Chainlink"] as const;
/** Guard assets whose three sources are this repo's mock feed. */
const MOCK_FEEDS = new Set(["tJQQQ"]);
/** A short-lived demo series with under 0.5% left (8 half-lives) is hidden by default. */
const isRetired = (halfLifeSec: number, ageSec: number) => halfLifeSec <= 3_600 && ageSec > 8 * halfLifeSec;
/** Past the contract's precision floor (20 half-lives) nothing about it changes any more. */
const isDead = (halfLifeSec: number, ageSec: number) => halfLifeSec <= 3_600 && ageSec > 20 * halfLifeSec;

const stamp = (asOf: number) => ({ asOf, ageSec: Math.max(0, Date.now() / 1000 - asOf) });
const restamp = <T extends { asOf: number }>(v: T): T => ({ ...v, ...stamp(v.asOf) });

// --- Series -----------------------------------------------------------------

type Loaded = { state: SeriesState; audit: SolvencyReport; asks: AskView[]; retired: boolean };
/** What the list shows of a series: the full audit is only read for one that is looked at. */
type Listed = Omit<Loaded, "audit"> & {
  audit: Pick<SolvencyReport, "vault_balance" | "active_long_claims" | "unclaimed_short_collateral" | "collateral_factor" | "solvency_ratio_ppm" | "is_solvent">;
};
const deadIds = new Set<number>();

function loadSeries(id: number): Promise<Loaded> {
  return cached(`series:${id}`, deadIds.has(id) ? RETIRED_TTL : LIVE_TTL, async () => {
    const [state, audit, asks] = await Promise.all([flint.series(id), flint.audit(id), flint.asks(id)]);
    const age = Number(state.last_update_ts - state.created_ts);
    const halfLife = Number(state.config.half_life_sec);
    if (isDead(halfLife, age)) deadIds.add(id);
    return { state, audit, asks, retired: isRetired(halfLife, age) };
  });
}

/**
 * The series that have run out, from one bulk read. The demo leaves one behind every ten minutes, so a server that
 * asked the contract about each, with three simulations, took longer to start with every day the app was used.
 *
 * Past 40 half-lives the 12 decimals of the decay factor are exactly zero: nothing is live, and all collateral that
 * is left waits for its writers. That needs no arithmetic. A series a clawback, a loss or a yield adapter has touched
 * does, and is left out, so the contract is asked about it.
 */
const spentSeries = (count: number) =>
  cached("spent", RETIRED_TTL, async () => {
    const now = Date.now() / 1000;
    const old = (await flint.storedSeries(count)).filter((s) => s !== undefined).filter((s) => now - Number(s.created_ts) > 40 * Number(s.config.half_life_sec));
    const haircuts = await flint.haircuts([...new Set(old.flatMap((s) => [s.config.base_asset, s.config.quote_asset]))]);
    const uncut = (asset: string, seen: AssetHaircut) => haircuts.get(asset)!.factor === seen.factor && haircuts.get(asset)!.epoch === seen.epoch;
    const spent = new Map<number, Listed>();
    for (const s of old) {
      const { is_call, base_asset, quote_asset, series_id } = s.config;
      const [collateral, proceeds] = is_call ? [base_asset, quote_asset] : [quote_asset, base_asset];
      const whole = s.adapter_shares === 0n && s.yield_unpaid === 0n && s.collateral_factor === SCALE && s.proceeds_factor === SCALE
        && uncut(collateral, s.collateral_haircut) && uncut(proceeds, s.proceeds_haircut)
        && s.liquid_collateral >= s.collateral_nominal && s.liquid_proceeds >= s.proceeds_nominal;
      if (!whole) continue;
      const id = Number(series_id);
      deadIds.add(id);
      spent.set(id, {
        state: { ...s, decay_factor: 0n },
        audit: {
          vault_balance: s.liquid_collateral, active_long_claims: 0n, unclaimed_short_collateral: s.collateral_nominal,
          collateral_factor: SCALE, solvency_ratio_ppm: 1_000_000n, is_solvent: true,
        },
        asks: [],
        retired: isRetired(Number(s.config.half_life_sec), now - Number(s.created_ts)),
      });
    }
    return spent;
  });

function strikeLabel(strike: number) {
  return strike >= 10 ? String(Math.round(strike * 100) / 100) : strike.toFixed(2);
}

function statusOf(state: SeriesState): SeriesStatus {
  const status = STATUS[state.status] ?? "active";
  return status === "active" && toNumber(state.decay_factor, 12) < FLOOR ? "settlement_only" : status;
}

/** `empty` keeps asks that have nothing left to sell: their seller can still take them back. */
function askRows(asks: AskView[], now: number, empty = false): AskRow[] {
  return asks
    .filter((a) => (empty || a.active_qty_now > 0n) && Number(a.order.expiry_ts) > now)
    .map((a) => ({
      orderId: a.order.order_id.toString(),
      seller: a.order.seller,
      price: toNumber(a.order.price_per_active_unit),
      qty: toNumber(a.active_qty_now),
      total: toNumber(a.total_quote_now),
      expiryTs: Number(a.order.expiry_ts),
      raw: { price: a.order.price_per_active_unit.toString(), qty: a.active_qty_now.toString() },
    }))
    .sort((a, b) => a.price - b.price || Number(a.orderId) - Number(b.orderId));
}

function shapeSeries({ state, audit, asks, retired }: Listed, guard: GuardView | null): SeriesView {
  const { config } = state;
  const base = token(config.base_asset);
  const quote = token(config.quote_asset);
  const asOf = Number(state.last_update_ts);
  const strike = toNumber(config.strike_price, quote.decimals);
  const halfLifeSec = Number(config.half_life_sec);
  const rows = askRows(asks, asOf);
  const oracle = guard?.assets.find((a) => a.asset === base.symbol) ?? null;
  return {
    ...stamp(asOf),
    id: Number(config.series_id),
    ticker: `${base.symbol}-${config.is_call ? "C" : "P"}-${strikeLabel(strike)}-${halfLifeLabel(halfLifeSec)}`,
    base,
    quote,
    collateral: config.is_call ? base : quote,
    isCall: config.is_call,
    strike,
    halfLifeSec,
    status: statusOf(state),
    createdTs: Number(state.created_ts),
    seriesAgeSec: asOf - Number(state.created_ts),
    decayFactor: toNumber(state.decay_factor, 12),
    liveSupply: toNumber(audit.active_long_claims),
    vaultBalance: toNumber(audit.vault_balance),
    unclaimedCollateral: toNumber(audit.unclaimed_short_collateral),
    totalMinted: toNumber(state.total_minted),
    totalExercised: toNumber(state.total_exercised),
    hasYield: config.yield_adapter !== null && config.yield_adapter !== undefined,
    bestAsk: rows[0]?.price ?? null,
    askDepth: rows.reduce((sum, a) => sum + a.qty, 0),
    askCount: rows.length,
    solvent: audit.is_solvent,
    solvencyRatio: Number(audit.solvency_ratio_ppm) / 1e6,
    collateralFactor: toNumber(audit.collateral_factor, 12),
    refPrice: oracle?.price ?? null,
    oracleStatus: oracle?.status ?? null,
    demo: false,
    retired,
    raw: { strike: config.strike_price.toString(), baseUnit: state.base_unit.toString() },
  };
}

/** Two half-lives in, an ask holds a quarter of its options: time for a fresh demo series. */
export const ROLL_AFTER_SEC = 10 * 60;
/** The guided demo buys from someone else's ask worth at least 2 tUSDC; keep twice that on offer. */
const MIN_OFFER_QUOTE = 4;
/** Whether the relayer still has something worth buying among these asks. */
export const isStocked = (asks: AskRow[]) => asks.some((a) => a.seller === relayerAddress() && a.total >= MIN_OFFER_QUOTE);

/** Every series, with the one the guided demo runs on marked. */
export async function listSeries(): Promise<SeriesView[]> {
  const count = await cached("series:count", LIVE_TTL, flint.seriesCount);
  const guard = await getGuard().catch(() => null);
  const ids = Array.from({ length: count }, (_, i) => i + 1);
  const spent = await spentSeries(count);
  // Each of the others is three simulations.
  const live = await inBatches(ids.filter((id) => !spent.has(id)), RPC_BURST / 3, loadSeries);
  // A stored entry is as current as the reads beside it.
  const asOf = live.reduce((last, l) => (l.state.last_update_ts > last ? l.state.last_update_ts : last), 0n) || BigInt(Math.floor(Date.now() / 1000));
  const rest = live.values();
  const loaded = ids.map((id): Listed => {
    const old = spent.get(id);
    return old ? { ...old, state: { ...old.state, last_update_ts: asOf } } : rest.next().value!;
  });
  const all = loaded.map((l) => shapeSeries(l, guard));
  // One of the relayer's. Anyone can open a five-minute series, at any strike, and nobody would stock it.
  // Two server instances can open one each at the same moment, so the newest with asks goes before a newer empty one.
  const opener = relayerAddress();
  const own = all.filter((s, i) => loaded[i].state.creator === opener && s.halfLifeSec === 300 && s.status === "active" && !s.retired).sort((a, b) => b.id - a.id);
  const demo = own.find((s) => s.seriesAgeSec < ROLL_AFTER_SEC && isStocked(askRows(loaded[s.id - 1].asks, s.asOf))) ?? own[0];
  if (demo) demo.demo = true;
  // An older five-minute series is superseded as soon as a fresh one exists.
  for (const v of all) if (demo && v !== demo && v.halfLifeSec === demo.halfLifeSec && v.base.id === demo.base.id && v.seriesAgeSec > 4 * v.halfLifeSec) v.retired = true;

  loaded.forEach(({ state, audit }, i) => {
    const v = all[i];
    if (v.retired) return;
    try {
      recordSeries({
        id: v.id, ticker: v.ticker, base: v.base.id, quote: v.quote.id, strike: v.raw.strike, isCall: v.isCall,
        halfLifeSec: v.halfLifeSec, adapter: state.config.yield_adapter ?? null, creator: state.creator,
        createdTs: v.createdTs, status: state.status,
      });
      recordSnapshot({
        id: v.id, ts: v.asOf, decay: v.decayFactor, claims: v.liveSupply, vault: v.vaultBalance,
        unclaimed: v.unclaimedCollateral, ratioPpm: Number(audit.solvency_ratio_ppm), status: state.status,
      });
    } catch (err) {
      console.warn("[indexer] snapshot skipped:", err instanceof Error ? err.message : err);
    }
  });
  return all;
}

async function oneSeries(id: number): Promise<{ loaded: Loaded; view: SeriesView }> {
  if (!Number.isInteger(id) || id < 1) throw new HttpError(400, "Series ids are positive whole numbers.");
  const count = await cached("series:count", LIVE_TTL, flint.seriesCount);
  if (id > count) throw new HttpError(404, `Series ${id} does not exist. The newest series is ${count}.`);
  const loaded = await loadSeries(id);
  return { loaded, view: shapeSeries(loaded, null) };
}

export async function getOrderbook(id: number): Promise<OrderbookView> {
  const { loaded, view } = await oneSeries(id);
  const asks = askRows(loaded.asks, view.asOf);
  try {
    recordAsks(id, view.asOf, asks.map((a) => ({ orderId: a.orderId, seller: a.seller, price: a.raw.price, qty: a.raw.qty, expiryTs: a.expiryTs })));
  } catch {
    /* the index is a cache; a failed write must not fail the read */
  }
  return { ...stamp(view.asOf), seriesId: id, halfLifeSec: view.halfLifeSec, asks };
}

export async function getSolvency(id: number): Promise<SolvencyView> {
  const { loaded, view } = await oneSeries(id);
  const a = loaded.audit;
  return {
    ...stamp(view.asOf),
    seriesId: id,
    status: view.status,
    solvent: a.is_solvent,
    solvencyRatio: Number(a.solvency_ratio_ppm) / 1e6,
    vaultBalance: toNumber(a.vault_balance),
    liquidCollateral: toNumber(a.liquid_collateral),
    adapterValue: toNumber(a.adapter_value),
    activeLongClaims: toNumber(a.active_long_claims),
    unclaimedShortCollateral: toNumber(a.unclaimed_short_collateral),
    accruedYield: toNumber(a.accrued_yield),
    surplusDust: toNumber(a.surplus_dust),
    proceedsVault: toNumber(a.proceeds_vault),
    proceedsClaimable: toNumber(a.proceeds_claimable),
    reserveTracked: toNumber(a.reserve_tracked),
    reserveActual: toNumber(a.reserve_actual),
    collateralFactor: toNumber(a.collateral_factor, 12),
    proceedsFactor: toNumber(a.proceeds_factor, 12),
    history: seriesHistory(id),
  };
}

// --- Oracle guard -----------------------------------------------------------

function shapeGuard(r: GuardReport): GuardAsset {
  return {
    asset: r.asset,
    status: ORACLE_STATUS[r.status] ?? "stale",
    price: r.price > 0n ? toNumber(r.price, 18) : null,
    freshCount: r.fresh_count,
    spreadBps: r.spread_bps,
    maxStalenessSec: Number(r.max_staleness_sec),
    maxDeviationBps: r.max_deviation_bps,
    mock: MOCK_FEEDS.has(r.asset),
    feeds: r.feeds.map((f) => ({
      source: SOURCES[f.source] ?? "Reflector",
      ok: f.ok,
      fresh: f.fresh,
      price: f.ok ? toNumber(f.price, 18) : null,
      ageSec: f.ok ? Number(f.age_sec) : null,
    })),
  };
}

export function getGuard(): Promise<GuardView> {
  return cached("guard", 5_000, async () => {
    const symbols = await cached("guard:assets", 60_000, flint.guardAssets);
    const reports = await Promise.all(symbols.map((s) => flint.guard(s)));
    const asOf = Number(reports[0]?.now ?? Math.floor(Date.now() / 1000));
    try {
      for (const r of reports) {
        for (const f of r.feeds) {
          recordOracleTick(r.asset, f.source, asOf, f.ok ? toNumber(f.price, 18) : null, f.ok ? Number(f.age_sec) : null, f.fresh);
        }
      }
    } catch {
      /* cache write only */
    }
    return { ...stamp(asOf), assets: reports.map(shapeGuard) };
  }).then(restamp);
}

// --- Portfolio --------------------------------------------------------------

export function getPortfolio(address: string): Promise<PortfolioView> {
  if (!StrKey.isValidEd25519PublicKey(address)) throw new HttpError(400, "That is not a Stellar account address (G…).");
  return cached(`portfolio:${address}`, 3_000, async () => {
    const all = await listSeries();
    const tokens = [CONTRACTS.tJQQQ, CONTRACTS.tUSDC, CONTRACTS.XLM, CONTRACTS.tSAFO].map(token);
    const dead = all.filter((s) => deadIds.has(s.id)).map((s) => s.id);
    const [xlm, balances, accounts] = await Promise.all([
      flint.spendableXlm(address).catch(() => null),
      Promise.all(tokens.map((t) => flint.balance(t.id, address))),
      // Of the many dead series, only those with a position are worth a simulation each.
      cached(`held:${address}`, 60_000, () => flint.heldAmong(address, dead)).then((held) =>
        inBatches(all.filter((s) => !deadIds.has(s.id) || held.has(s.id)), RPC_BURST, async (s) => ({
          s, a: await cached(`account:${address}:${s.id}`, deadIds.has(s.id) ? 60_000 : 3_000, () => flint.account(address, s.id)),
        }))),
    ]);
    const positions: Position[] = [];
    accounts.forEach(({ s, a }) => {
      const empty = a.active_long === 0n && a.short_units === 0n && a.claimable.collateral === 0n
        && a.claimable.proceeds === 0n && a.claimable.yield_amount === 0n;
      if (empty) return;
      positions.push({
        seriesId: s.id,
        ticker: s.ticker,
        halfLifeSec: s.halfLifeSec,
        status: s.status,
        activeLong: toNumber(a.active_long),
        shortUnits: toNumber(a.short_units),
        lockedCollateral: toNumber(a.locked_collateral),
        deposited: toNumber(a.deposited),
        claimable: {
          collateral: toNumber(a.claimable.collateral),
          yield: toNumber(a.claimable.yield_amount),
          proceeds: toNumber(a.claimable.proceeds),
        },
        raw: { activeLong: a.active_long.toString() },
      });
    });
    const asks = (
      await Promise.all(
        all.filter((s) => !s.retired).map(async (s) => {
          const { loaded } = await oneSeries(s.id);
          return askRows(loaded.asks, s.asOf, true)
            .filter((a) => a.seller === address)
            .map((a) => ({ ...a, seriesId: s.id, ticker: s.ticker, halfLifeSec: s.halfLifeSec }));
        }),
      )
    ).flat();
    const asOf = Math.max(...all.map((s) => s.asOf));
    return {
      ...stamp(asOf),
      address,
      exists: xlm !== null,
      balances: tokens.map((t, i) => ({ token: t, amount: toNumber(balances[i], t.decimals), spendable: toNumber(t.id === CONTRACTS.XLM ? xlm ?? 0n : balances[i], t.decimals) })),
      positions,
      asks,
    };
  }).then(restamp);
}

/** Drops cached reads after a transaction so the next poll shows its effect. */
export function invalidate() {
  // Dead series are kept: nothing about them changes, and re-reading every one after each transaction floods the RPC.
  for (const key of cache.keys()) if (!key.startsWith("guard") && key !== "spent" && !deadIds.has(Number(key.split(":")[1]))) cache.delete(key);
}

let lastFresh = 0;
/** `?fresh=1` skips the cache (clients send it right after a transaction). At most once a second. */
export function freshen(req: Request) {
  if (!new URL(req.url).searchParams.has("fresh") || Date.now() - lastFresh < 1_000) return;
  lastFresh = Date.now();
  invalidate();
}
