// Lets several fresh accounts write and list on one new series at the same
// moment and checks that every listing landed under an order number of its own.
//
//   node scripts/listing-load.ts [writers=16]
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";

import { CONTRACTS } from "../apps/web/src/lib/deployment.ts";
import { UNIT } from "../apps/web/src/lib/format.ts";
import { actions, ensureFunded, flint, keypairSigner } from "../apps/web/src/lib/stellar.ts";

const count = Number(process.argv[2] ?? 16);
const writers = Array.from({ length: count }, () => keypairSigner(Keypair.random()));
await Promise.all(writers.map((s) => ensureFunded(s.address).then(() => actions.faucet(s, CONTRACTS.tJQQQ, s.address))));

// The guided demo takes the newest series that halves every 300 seconds; one second more keeps this one out of its way.
const id = Number((await actions.createSeries(writers[0], CONTRACTS.tJQQQ, CONTRACTS.tUSDC, 500n * UNIT, true, 301)).value);
const results = await Promise.allSettled(writers.map((s) => actions.mintAndAsk(s, id, UNIT, 20n * UNIT, 60)));
results.forEach((r, n) => r.status === "rejected" && console.log(`FAILED writer ${n + 1}: ${r.reason.message}`));

const landed = results.flatMap((r) => (r.status === "fulfilled" ? [r.value.value[0]] : []));
const onBook = new Set((await flint.asks(id)).map((a) => a.order.order_id));
console.log(`series #${id}: ${landed.length} of ${count} listings landed`);
assert.equal(landed.length, count);
assert.ok(landed.every((orderId) => onBook.has(orderId)), "a confirmed listing is missing from the book");
