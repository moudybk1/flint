// What others do between a call's simulation and its execution must not make it fail:
// a purchase on the weekly series (it uses the yield adapter) right after another transaction
// there, and several accounts opening a series at the same moment. Real Testnet transactions,
// about a minute.
//
//   node scripts/check-in-flight.ts
import assert from "node:assert/strict";

import { Keypair } from "@stellar/stellar-sdk";

import { CONTRACTS, DEPLOYMENT } from "../apps/web/src/lib/deployment.ts";
import { UNIT } from "../apps/web/src/lib/format.ts";
import { actions, ensureFunded, keypairSigner } from "../apps/web/src/lib/stellar.ts";

const HALF_LIFE = 301; // the guided demo takes the newest series that halves every 300 seconds: keep out of its way
const ROUNDS = 4;
const { weekly } = DEPLOYMENT.series;
const [writer, buyer, ...others] = Array.from({ length: 5 }, () => keypairSigner(Keypair.random()));
await Promise.all([writer, buyer, ...others].map((s) => ensureFunded(s.address)));

async function buyRightAfter() {
  await Promise.all([actions.faucet(writer, CONTRACTS.tJQQQ, writer.address), actions.faucet(buyer, CONTRACTS.tUSDC, buyer.address)]);
  const [order] = (await actions.mintAndAsk(writer, weekly, 2n * UNIT, 20n * UNIT, 3_600)).value;
  let bought = 0;
  for (let i = 0; i < ROUNDS; i++) {
    await actions.mint(writer, weekly, UNIT / 10n);
    await actions.fillAsk(buyer, order, UNIT / 10n, 3n * UNIT).then(() => bought++, (err) => console.log(`FAILED purchase ${i + 1}: ${err.message}`));
  }
  await actions.cancelAsk(writer, order);
  await actions.reclaim(writer, weekly);
  console.log(`bought ${bought} of ${ROUNDS} times right after another transaction on series #${weekly}`);
  return bought === ROUNDS;
}

async function openTogether() {
  const opened = await Promise.allSettled(others.map((s) => actions.createSeries(s, CONTRACTS.tJQQQ, CONTRACTS.tUSDC, 500n * UNIT, true, HALF_LIFE)));
  const ids = opened.flatMap((r) => (r.status === "fulfilled" ? [String(r.value.value)] : []));
  console.log(`${ids.length} of ${others.length} accounts opened a series at the same moment: #${ids.join(", #")}`);
  return new Set(ids).size === others.length;
}

const passed = await Promise.all([buyRightAfter(), openTogether()]);
assert(passed.every(Boolean), "a call failed because of what others did while it was in flight");
console.log("in flight ok");
