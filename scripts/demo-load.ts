// A crowd of fresh accounts runs the guided demo's steps on one new series:
// everyone lists at the same moment, everyone buys (in pairs after the same ask,
// which has enough for one), then half exercise while the other half reclaim,
// and the halves swap. Everyone has to get through every step, and the book may
// not offer more than its sellers still hold afterwards.
//
//   node scripts/demo-load.ts [visitors=12]   (an even number, 4 or more)
import { Keypair } from "@stellar/stellar-sdk";

import { sizeForExecution } from "../apps/web/src/lib/decay-math.ts";
import { CONTRACTS } from "../apps/web/src/lib/deployment.ts";
import { UNIT } from "../apps/web/src/lib/format.ts";
import { actions, ensureFunded, flint, keypairSigner, type Signer } from "../apps/web/src/lib/stellar.ts";

const HALF_LIFE = 301; // the guided demo takes the newest series that halves every 300 seconds: keep out of its way
const count = Number(process.argv[2] ?? 12);
const visitors = Array.from({ length: count }, () => keypairSigner(Keypair.random()));
await Promise.all(
  visitors.map(async (s) => {
    await ensureFunded(s.address);
    await actions.faucet(s, CONTRACTS.tJQQQ, s.address);
    await actions.faucet(s, CONTRACTS.tUSDC, s.address);
  }),
);
const id = Number((await actions.createSeries(visitors[0], CONTRACTS.tJQQQ, CONTRACTS.tUSDC, 500n * UNIT, true, HALF_LIFE)).value);

const landed: Record<string, number> = {};
let failed = 0;
async function step<T>(name: string, n: number, job: () => Promise<T>): Promise<T | undefined> {
  landed[name] ??= 0;
  try {
    const result = await job();
    landed[name]++;
    return result;
  } catch (err) {
    failed++;
    console.log(`FAILED visitor ${n + 1}, ${name}: ${(err as Error).message}`);
  }
}
/** One step for the visitors `who` picks, all at the same moment. */
const together = <T>(name: string, job: (s: Signer, n: number) => Promise<T>, who = (_n: number) => true) =>
  Promise.all(visitors.map((s, n) => (who(n) ? step(name, n, () => job(s, n)) : undefined)));
const even = (n: number) => n % 2 === 0;
const odd = (n: number) => !even(n);
const reclaim = (s: Signer) => actions.reclaim(s, id);
const exercise = async (s: Signer) => actions.exercise(s, id, sizeForExecution((await flint.account(s.address, id)).active_long, HALF_LIFE));

const orders = await together("write", async (s) => (await actions.mintAndAsk(s, id, UNIT, 20n * UNIT, 600)).value[0]);
// Each pair is after the same ask, and what one leaves is too little for the other, who has to move on to the next.
await together("buy", (s, n) => actions.fillFirst(s, [2, 3].map((next) => ({ orderId: orders[(n - (n % 2) + next) % count]!, qty: (UNIT * 7n) / 10n, maxQuote: 15n * UNIT }))));
// The first exercises pay out to writers whose reclaim was simulated before there was anything to pay.
await Promise.all([together("exercise", exercise, even), together("reclaim", reclaim, odd)]);
await Promise.all([together("exercise", exercise, odd), together("reclaim", reclaim, even)]);
// Everyone exercised all they held, listed options included. (3% covers the decay between the two reads.)
const asks = await flint.asks(id);
const holds = await Promise.all(asks.map(async (a) => (await flint.account(a.order.seller, id)).active_long));
const unbacked = asks.filter((a, i) => (a.active_qty_now * 97n) / 100n > holds[i]).length;
if (!asks.length || unbacked) failed++;
console.log(`${asks.length} asks left, ${unbacked} of them larger than what the seller holds`);
console.log(`series #${id}, ${count} visitors: ${Object.entries(landed).map(([name, n]) => `${name} ${n}`).join(", ")}; ${failed} failed`);
if (failed) process.exitCode = 1;
