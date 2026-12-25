// What the contracts refuse must reach a person as the right sentence. Their error codes repeat, so this
// asks the live contracts and checks which table each answer is read from. Every one of these calls is
// refused in simulation and never sent. Then the most XLM the app offers to lock has to be accepted.
// About half a minute.
//
//   node scripts/check-errors.ts
import assert from "node:assert/strict";

import { Keypair } from "@stellar/stellar-sdk";

import { CONTRACTS, DEPLOYMENT } from "../apps/web/src/lib/deployment.ts";
import { UNIT } from "../apps/web/src/lib/format.ts";
import { actions, arg, ensureFunded, flint, invoke, keypairSigner, type Receipt } from "../apps/web/src/lib/stellar.ts";

const { weekly, xlm, drill } = DEPLOYMENT.series;
const s = keypairSigner(Keypair.random());
await ensureFunded(s.address);
await actions.faucet(s, CONTRACTS.tJQQQ, s.address);

const cases: [string, () => Promise<Receipt>, RegExp][] = [
  ["buy an offer that is gone", () => actions.fillAsk(s, 10n ** 12n, UNIT, UNIT), /ask is gone/],
  ["list for next to nothing", () => actions.placeAsk(s, weekly, 1n, UNIT, 3_600), /at least 1 tUSDC/],
  ["list options the wallet does not hold", () => actions.placeAsk(s, weekly, UNIT, UNIT, 3_600), /fewer live options/],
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

// Most of it goes to another account first, so that the weekly XLM series does not grow by 10,000 with every run.
const other = Keypair.random().publicKey();
await ensureFunded(other);
await invoke(s, CONTRACTS.XLM, "transfer", [arg.address(s.address), arg.address(other), arg.i128(9_980n * UNIT)]);
const most = await flint.spendableXlm(s.address);
assert.ok(most > 10n * UNIT && most < 20n * UNIT, `${most} is not what 20 XLM leaves to spend`);
await actions.mint(s, xlm, most);
console.log(`lock the most XLM on offer, ${Number(most) / 1e7} of 20: accepted`);
console.log("errors ok");
