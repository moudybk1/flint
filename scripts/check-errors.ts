// What the contracts refuse must reach a person as the right sentence. Their error codes repeat, so this
// asks the live contracts and checks which table each answer is read from. One faucet payment is real;
// every other call is refused in simulation and never sent. About twenty seconds.
//
//   node scripts/check-errors.ts
import assert from "node:assert/strict";

import { Keypair } from "@stellar/stellar-sdk";

import { CONTRACTS, DEPLOYMENT } from "../apps/web/src/lib/deployment.ts";
import { UNIT } from "../apps/web/src/lib/format.ts";
import { actions, ensureFunded, keypairSigner, type Receipt } from "../apps/web/src/lib/stellar.ts";

const { weekly, xlm, drill } = DEPLOYMENT.series;
const s = keypairSigner(Keypair.random());
await ensureFunded(s.address);
await actions.faucet(s, CONTRACTS.tJQQQ, s.address);

const cases: [string, () => Promise<Receipt>, RegExp][] = [
  ["buy an offer that is gone", () => actions.fillAsk(s, 10n ** 12n, UNIT, UNIT), /ask is gone/],
  ["list for next to nothing", () => actions.placeAsk(s, weekly, 1n, UNIT, 3_600), /at least 1 tUSDC/],
  ["write on a paused series", () => actions.mint(s, drill, UNIT), /no longer accepts new mints/],
  ["write on it through the book", () => actions.mintAndAsk(s, drill, UNIT, UNIT, 3_600), /no longer accepts new mints/],
  ["write on a series that does not exist", () => actions.mint(s, 999_999, UNIT), /does not exist/],
  ["exercise without options", () => actions.exercise(s, weekly, UNIT), /fewer live options/],
  ["lock more tJQQQ than the wallet holds", () => actions.mint(s, weekly, 1_000n * UNIT), /Not enough balance/],
  ["the same through the book", () => actions.mintAndAsk(s, weekly, 1_000n * UNIT, UNIT, 3_600), /Not enough balance/],
  ["lock every XLM", () => actions.mint(s, xlm, 10_000n * UNIT), /Not enough XLM/],
  ["ask the faucet twice", () => actions.faucet(s, CONTRACTS.tJQQQ, s.address), /once every 5 minutes/],
];
for (const [what, call, expected] of cases) {
  const said = await call().then(() => "it was accepted", (err: Error) => err.message);
  assert.match(said, expected, what);
  console.log(`${what}: ${said}`);
}
console.log("errors ok");
