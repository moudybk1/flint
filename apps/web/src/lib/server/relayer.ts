// What the server signs on Testnet: faucet drips for visitors, and a fresh
// five-minute series for the guided demo.
//
// The series is written by the relayer. Its key is generated on first use and stored in `apps/web/.data/relayer.json`
// (git-ignored), or read from FLINT_RELAYER_SECRET. It only ever holds
// Friendbot XLM, refilled when it runs low, and test tokens.
import fs from "node:fs";
import path from "node:path";
import { Keypair, StrKey } from "@stellar/stellar-sdk";

import { CONTRACTS } from "../deployment.ts";
import { toNumber, UNIT } from "../format.ts";
import { actions, ensureFunded, explain, flint, friendbot, keypairSigner, type Signer } from "../stellar.ts";
import type { FaucetResult, SeriesView } from "../types.ts";
import { dataDir } from "./store.ts";
import { demoSeries, getOrderbook, HttpError, invalidate } from "./views.ts";

let key: Keypair | undefined;
export function relayer(): Keypair {
  if (key) return key;
  if (process.env.FLINT_RELAYER_SECRET) return (key = Keypair.fromSecret(process.env.FLINT_RELAYER_SECRET));
  const file = path.join(dataDir(), "relayer.json");
  if (fs.existsSync(file)) return (key = Keypair.fromSecret(JSON.parse(fs.readFileSync(file, "utf8")).secret));
  key = Keypair.random();
  fs.writeFileSync(
    file,
    JSON.stringify({ note: "Testnet-only relayer key, generated on first run. Never fund it on mainnet.", public: key.publicKey(), secret: key.secret() }, null, 2),
    { mode: 0o600 },
  );
  return key;
}

// --- Faucet -------------------------------------------------------------------

/**
 * The token faucet asks nobody for a signature, so any funded account can send a drip. Each server
 * instance sends them from lanes of its own: throwaway accounts, kept in memory and funded by
 * Friendbot on first use. An account carries one transaction at a time (sequence numbers), so what
 * is shared is what queues: lanes are shared neither with the keeper below nor between instances.
 */
const lanes = Array.from({ length: 10 }, () => ({ signer: keypairSigner(Keypair.random()), jobs: 0, tail: Promise.resolve() as Promise<unknown> }));
/** About five ledgers of waiting on every lane, which still fits the route's 60 seconds. Also bounds what anonymous callers can start. */
const MAX_JOBS = 50;

/** Runs `job` on the least busy lane, after the jobs already on it. */
function onLane<T>(job: (signer: Signer) => Promise<T>): Promise<T> {
  const lane = lanes.reduce((least, l) => (l.jobs < least.jobs ? l : least));
  lane.jobs++;
  const run = lane.tail
    .then(() => ensureFunded(lane.signer.address))
    .then(() => job(lane.signer))
    .finally(() => lane.jobs--);
  lane.tail = run.catch(() => undefined);
  return run;
}

async function pay(symbol: "tJQQQ" | "tUSDC", address: string): Promise<FaucetResult["drips"][number]> {
  const send = () => onLane((signer) => actions.faucet(signer, CONTRACTS[symbol], address));
  try {
    // One more go, on another lane if this one is behind: the public RPC drops a request now and then.
    // The token pays an address once per five minutes, so a second try can never pay twice.
    const { hash, value } = await send().catch(send);
    return { symbol, amount: toNumber(value), hash };
  } catch (err) {
    return { symbol, error: explain(err) };
  }
}

/** Friendbot XLM for a new account plus one faucet drip of each demo token, all at once: a drip does not need the account to exist yet. */
export async function drip(address: unknown): Promise<FaucetResult> {
  if (typeof address !== "string" || !StrKey.isValidEd25519PublicKey(address)) {
    throw new HttpError(400, "Send { \"address\": \"G…\" } with a valid Stellar account address.");
  }
  if (lanes.reduce((n, l) => n + l.jobs, 0) >= MAX_JOBS) throw new HttpError(429, "The faucet is busy. Try again in a few seconds.");
  const [accountCreated, ...drips] = await Promise.all([ensureFunded(address), pay("tJQQQ", address), pay("tUSDC", address)]);
  invalidate();
  return { address, accountCreated, drips };
}

// --- Demo keeper --------------------------------------------------------------

/** Two half-lives in, an ask holds a quarter of its options: time for a fresh series. */
const ROLL_AFTER_SEC = 10 * 60;
const SEED_ASKS = [
  { collateral: 4n * UNIT, price: 185_000_000n }, // 18.50 tUSDC per option
  { collateral: 4n * UNIT, price: 205_000_000n }, // 20.50
];
/** The guided demo buys from someone else's ask worth at least 2 tUSDC; keep twice that on offer. */
const MIN_OFFER_QUOTE = 4;
/** The demo token's faucet gives the relayer one drip per five minutes, and each stocking spends most of one. */
const FAUCET_COOLDOWN_SEC = 5 * 60;
/**
 * Half of what Friendbot gives. A roll is mostly rent, whose rate follows the size of Testnet's state: it went
 * from about 40 to 290 XLM within five hours of one day. This leaves many rolls for a Friendbot that is down.
 */
const LOW_XLM = 5_000n * UNIT;
let rolling = false;
let lastAttempt = 0;

/**
 * Keeps a five-minute series with the relayer's asks on it: opens a new one when the current
 * one has mostly decayed, and stocks a young one that has none. Anyone can open a series
 * (`pnpm verify:testnet` does), so a young series is not proof that there is something to buy.
 */
export async function keepDemoAlive(all: SeriesView[]): Promise<void> {
  if (rolling || process.env.FLINT_DISABLE_KEEPER === "1" || Date.now() - lastAttempt < 60_000) return;
  const current = demoSeries(all);
  const young = current && current.seriesAgeSec < ROLL_AFTER_SEC ? current : undefined;
  rolling = true;
  try {
    if (young && (await getOrderbook(young.id)).asks.some((a) => a.seller === relayer().publicKey() && a.total >= MIN_OFFER_QUOTE)) return;
    lastAttempt = Date.now();
    // Stock the series in place only while its roll is still a faucet cooldown away. Later than
    // that, the roll would find the relayer's drip spent and open a series it cannot stock.
    const inPlace = young && ROLL_AFTER_SEC - young.seriesAgeSec >= FAUCET_COOLDOWN_SEC;
    await stockDemoSeries(inPlace ? young.id : undefined);
  } catch (err) {
    lastAttempt = Date.now(); // a failed read waits a minute too, so a dead RPC is not retried on every request
    console.warn("[keeper] failed:", explain(err));
  } finally {
    rolling = false;
  }
}

/** Lists the relayer's asks on series `into`, or on a new five-minute series when there is none to use. */
async function stockDemoSeries(into?: number): Promise<void> {
  const signer = keypairSigner(relayer());
  await ensureFunded(signer.address);
  if ((await flint.balance(CONTRACTS.XLM, signer.address)) < LOW_XLM) {
    // What is left should still pay for this roll, so a refusal waits for the next one.
    await friendbot(signer.address).then(() => console.log("[keeper] relayer refilled"), (err) => console.warn("[keeper] refill failed:", explain(err)));
  }
  const id = into ?? Number((await actions.createSeries(signer, CONTRACTS.tJQQQ, CONTRACTS.tUSDC, 500n * UNIT, true, 300)).value);
  // The faucet has a five-minute cooldown; a leftover balance from the last roll is fine too.
  await actions.faucet(signer, CONTRACTS.tJQQQ, signer.address).catch(() => undefined);
  let balance = await flint.balance(CONTRACTS.tJQQQ, signer.address);
  let listed = 0;
  for (const { collateral, price } of SEED_ASKS) {
    if (balance < collateral) break;
    await actions.mintAndAsk(signer, id, collateral, price, 3_600);
    balance -= collateral;
    listed++;
  }
  invalidate();
  console.log(`[keeper] demo series #${id} ${into ? "stocked" : "opened"}: ${listed} of ${SEED_ASKS.length} asks listed`);
}
