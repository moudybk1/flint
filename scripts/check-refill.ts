// Runs the demo keeper with a relayer that is low on XLM: it has to be refilled
// and still open and stock a series, and the guided demo has to run on that one, not on
// one that someone else opened, nor on a newer one that is still empty. Real Testnet
// transactions, about a minute.
//
//   node scripts/check-refill.ts
import assert from "node:assert/strict";

import { Keypair } from "@stellar/stellar-sdk";

import { CONTRACTS } from "../apps/web/src/lib/deployment.ts";
import { toNumber, UNIT } from "../apps/web/src/lib/format.ts";
import { keepDemoAlive } from "../apps/web/src/lib/server/relayer.ts";
import { invalidate, listSeries } from "../apps/web/src/lib/server/views.ts";
import { actions, arg, ensureFunded, flint, invoke, keypairSigner } from "../apps/web/src/lib/stellar.ts";

const key = Keypair.random();
process.env.FLINT_RELAYER_SECRET = key.secret(); // the keeper reads it on first use
const relayer = keypairSigner(key);
const other = Keypair.random().publicKey();
const xlm = async () => toNumber(await flint.balance(CONTRACTS.XLM, relayer.address));

await Promise.all([ensureFunded(relayer.address), ensureFunded(other)]);
await invoke(relayer, CONTRACTS.XLM, "transfer", [arg.address(relayer.address), arg.address(other), arg.i128(9_500n * UNIT)]);
const low = await xlm();
assert(low < 501, `the relayer should be low before the keeper runs, and holds ${low} XLM`);

const before = await listSeries();
assert(!before.some((s) => s.demo), "the demo runs on a series this relayer did not open");

const started = Date.now();
await keepDemoAlive(before);
const seconds = (Date.now() - started) / 1_000;
const after = await xlm();
const asks = (await flint.asks(await flint.seriesCount())).filter((a) => a.order.seller === relayer.address).length;
console.log(`${low.toFixed(0)} XLM before, ${after.toFixed(0)} after opening a series with ${asks} asks, ${seconds.toFixed(0)} s in the keeper`);
assert(after > 9_000, "the relayer was not refilled");
assert(asks > 0, "the keeper opened no stocked series");
const demo = (await listSeries()).find((s) => s.demo);
assert(demo && (await flint.series(demo.id)).creator === relayer.address, "the demo does not run on the relayer's series");

// Two server instances can both open a series, and only one of them gets its asks out.
const empty = Number((await actions.createSeries(relayer, CONTRACTS.tJQQQ, CONTRACTS.tUSDC, 500n * UNIT, true, 300)).value);
invalidate();
const kept = (await listSeries()).find((s) => s.demo);
console.log(`with an empty series #${empty} beside it, the demo runs on #${kept?.id}`);
assert.equal(kept?.id, demo.id, "the demo moved to a newer series that has nothing to buy");
console.log("refill ok");
