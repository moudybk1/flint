// A server that just started must list every series without asking the contract about the old ones,
// and still say the same as the contract does. The demo leaves a series behind every ten minutes, so
// this is what keeps the first page load short. Read only, about fifteen seconds.
//
//   node scripts/check-old-series.ts
import assert from "node:assert/strict";

import { toNumber } from "../apps/web/src/lib/format.ts";
import { getPortfolio, listSeries } from "../apps/web/src/lib/server/views.ts";
import { flint, server } from "../apps/web/src/lib/stellar.ts";

let simulations = 0;
const simulate = server.simulateTransaction.bind(server);
server.simulateTransaction = (...args) => (simulations++, simulate(...args));

const started = performance.now();
const all = await listSeries();
const seconds = (performance.now() - started) / 1_000;
const old = all.filter((s) => s.seriesAgeSec > 41 * s.halfLifeSec);
console.log(`${all.length} series, ${old.length} of them run out: listed in ${seconds.toFixed(1)} s with ${simulations} simulations`);
assert(old.length > 0, "no series has run out yet, so there is nothing to check");
assert(simulations < 3 * (all.length - old.length) + 30, "the old series are read one by one again");

/** Up to 120 of them, spread evenly. */
const some = <T>(items: T[]) => items.filter((_, i) => i % Math.ceil(items.length / 120) === 0);
const each = async <T>(items: T[], check: (item: T) => Promise<void>) => {
  for (let i = 0; i < items.length; i += 20) await Promise.all(items.slice(i, i + 20).map(check));
};

const sample = some(old);
await each(sample, async (s) => {
  const [state, audit] = await Promise.all([flint.series(s.id), flint.audit(s.id)]);
  assert.deepEqual(
    [s.status, s.decayFactor, s.liveSupply, s.vaultBalance, s.unclaimedCollateral, s.solvent, s.solvencyRatio, s.collateralFactor, s.totalMinted, s.totalExercised],
    [["active", "settlement_only", "clawback_paused"][state.status], toNumber(state.decay_factor, 12), toNumber(audit.active_long_claims), toNumber(audit.vault_balance),
      toNumber(audit.unclaimed_short_collateral), audit.is_solvent, Number(audit.solvency_ratio_ppm) / 1e6, toNumber(audit.collateral_factor, 12), toNumber(state.total_minted), toNumber(state.total_exercised)],
    `series ${s.id} is listed differently from what the contract says`,
  );
});
console.log(`${sample.length} old series read the same from the contract`);

// Someone who wrote options in old series can still reclaim there, so none of their positions may go missing.
const writer = (await flint.series(old.at(-1)!.id)).creator;
const { positions } = await getPortfolio(writer);
const listed = new Map(positions.map((p) => [p.seriesId, p.claimable]));
let found = 0;
await each(sample, async (s) => {
  const { claimable: c, short_units, active_long } = await flint.account(writer, s.id);
  const some = short_units || active_long || c.collateral || c.proceeds || c.yield_amount;
  if (some) found++;
  assert.deepEqual(listed.get(s.id), some ? { collateral: toNumber(c.collateral), yield: toNumber(c.yield_amount), proceeds: toNumber(c.proceeds) } : undefined, `the position in series ${s.id}`);
});
console.log(`${found} old positions of ${writer.slice(0, 6)}… in the same series, none missing`);
console.log("old series ok");
