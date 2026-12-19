// The Testnet relayer: a server-side account that pays for faucet drips and
// keeps a fresh five-minute series available for the guided demo.
//
// Its key is generated on first use and stored in `apps/web/.data/relayer.json`
// (git-ignored), or read from FLINT_RELAYER_SECRET. It only ever holds
// Friendbot XLM and test tokens.
import fs from "node:fs";
import path from "node:path";
import { Keypair, StrKey } from "@stellar/stellar-sdk";

import { CONTRACTS } from "../deployment.ts";
import { toNumber, UNIT } from "../format.ts";
import { actions, ensureFunded, explain, flint, keypairSigner } from "../stellar.ts";
import type { FaucetResult, SeriesView } from "../types.ts";
import { dataDir } from "./store.ts";
import { demoSeries, HttpError, invalidate } from "./views.ts";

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

// One relayer account means one transaction at a time (sequence numbers).
let tail: Promise<unknown> = Promise.resolve();
let waiting = 0;
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  waiting++;
  const run = tail.then(job, job).finally(() => waiting--);
  tail = run.catch(() => undefined);
  return run;
}

/** Friendbot XLM for a new account plus one faucet drip of each demo token. */
export function drip(address: unknown): Promise<FaucetResult> {
  if (typeof address !== "string" || !StrKey.isValidEd25519PublicKey(address)) {
    throw new HttpError(400, "Send { \"address\": \"G…\" } with a valid Stellar account address.");
  }
  // Bounds what an anonymous caller can make the relayer spend. The token
  // contract itself enforces one drip per address every five minutes.
  if (waiting >= 4) throw new HttpError(429, "The faucet is busy. Try again in a few seconds.");
  return enqueue(async () => {
    const signer = keypairSigner(relayer());
    const [accountCreated] = await Promise.all([ensureFunded(address), ensureFunded(signer.address)]);
    const drips: FaucetResult["drips"] = [];
    for (const symbol of ["tJQQQ", "tUSDC"] as const) {
      try {
        const { hash, value } = await actions.faucet(signer, CONTRACTS[symbol], address);
        drips.push({ symbol, amount: toNumber(value), hash });
      } catch (err) {
        drips.push({ symbol, error: explain(err) });
      }
    }
    invalidate();
    return { address, accountCreated, drips };
  });
}

// --- Demo keeper --------------------------------------------------------------

/** Two half-lives in, an ask holds a quarter of its options: time for a fresh series. */
const ROLL_AFTER_SEC = 10 * 60;
const SEED_ASKS = [
  { collateral: 4n * UNIT, price: 185_000_000n }, // 18.50 tUSDC per option
  { collateral: 4n * UNIT, price: 205_000_000n }, // 20.50
];
let rolling = false;
let lastAttempt = 0;

/** Creates and seeds a new five-minute series when the current one has mostly decayed. */
export function keepDemoAlive(all: SeriesView[]) {
  if (rolling || process.env.FLINT_DISABLE_KEEPER === "1" || Date.now() - lastAttempt < 60_000) return;
  const current = demoSeries(all);
  if (current && current.seriesAgeSec < ROLL_AFTER_SEC) return;
  rolling = true;
  enqueue(rollDemoSeries)
    .then((id) => console.log(`[keeper] demo series rolled to #${id}`))
    .catch((err) => console.warn("[keeper] roll failed:", explain(err)))
    .finally(() => {
      rolling = false;
      lastAttempt = Date.now();
    });
}

async function rollDemoSeries(): Promise<bigint> {
  const signer = keypairSigner(relayer());
  await ensureFunded(signer.address);
  const { value: id } = await actions.createSeries(signer, CONTRACTS.tJQQQ, CONTRACTS.tUSDC, 500n * UNIT, true, 300);
  // The faucet has a five-minute cooldown; a leftover balance from the last roll is fine too.
  await actions.faucet(signer, CONTRACTS.tJQQQ, signer.address).catch(() => undefined);
  let balance = await flint.balance(CONTRACTS.tJQQQ, signer.address);
  for (const { collateral, price } of SEED_ASKS) {
    if (balance < collateral) break;
    await actions.mintAndAsk(signer, Number(id), collateral, price, 3_600);
    balance -= collateral;
  }
  invalidate();
  return id;
}
